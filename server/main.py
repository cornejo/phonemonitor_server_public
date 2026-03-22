"""
Phone Monitor Server
====================
FastAPI application that:
  - Receives device registrations (public key → pending status)
  - Receives signed, gzip-compressed event batches from registered devices
  - Exposes an admin API for device management and event querying
  - Exposes a read-only user API scoped to permitted devices
  - Serves the React frontend as static files

Authentication:
  - Device requests: verified by ECDSA signature (no user auth required)
  - Admin API: JWT bearer token with role="admin"
  - User API (read-only): JWT bearer token with role="user"
"""

import gzip
import json
import os
import re
from datetime import datetime, timezone
from typing import Optional

from bson import ObjectId
from fastapi import Depends, FastAPI, HTTPException, Request, status
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from motor.motor_asyncio import AsyncIOMotorClient

from auth import (
    create_initial_admin,
    create_token,
    hash_password,
    require_admin,
    require_any_auth,
    verify_password,
)
from crypto_utils import device_id_from_public_key, verify_signature
from models import (
    ChangePasswordRequest,
    CreateUserRequest,
    DeviceOut,
    DevicesResponse,
    DeviceUpdate,
    EventOut,
    EventsResponse,
    LoginRequest,
    RegisterRequest,
    RegisterResponse,
    TokenResponse,
    UserOut,
    UsersResponse,
)

# ── App setup ─────────────────────────────────────────────────────────────────

app = FastAPI(title="Phone Monitor", docs_url=None, redoc_url=None, openapi_url=None)

MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017/phonemon")
_client: Optional[AsyncIOMotorClient] = None


def get_db():
    return _client["phonemon"]


@app.on_event("startup")
async def startup():
    global _client
    _client = AsyncIOMotorClient(MONGO_URI)
    db = get_db()

    # Indexes
    await db.events.create_index([("device_id", 1), ("timestamp", -1)])
    await db.events.create_index([("type", 1)])
    await db.devices.create_index([("status", 1)])
    await db.users.create_index([("username", 1)], unique=True)

    await create_initial_admin(db)


@app.on_event("shutdown")
async def shutdown():
    if _client:
        _client.close()


# ── Helpers ───────────────────────────────────────────────────────────────────

async def _get_allowed_devices(db, username: str) -> Optional[list[str]]:
    """For a user account, return their allowed device list. Returns None for admins (no restriction)."""
    user = await db.users.find_one({"username": username})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user.get("allowed_devices", [])


# ── Device endpoints (no admin auth — verified by ECDSA signature) ────────────

@app.post("/api/v1/register", response_model=RegisterResponse)
async def register_device(req: RegisterRequest):
    db = get_db()

    # Verify the device_id matches the public key
    expected_id = device_id_from_public_key(req.public_key)
    if expected_id != req.device_id:
        raise HTTPException(status_code=400, detail="device_id does not match public_key")

    existing = await db.devices.find_one({"_id": req.device_id})
    if existing:
        return RegisterResponse(status=existing["status"])

    now = datetime.now(timezone.utc)
    await db.devices.insert_one({
        "_id": req.device_id,
        "public_key": req.public_key,
        "status": "pending",
        "registered_at": now,
        "updated_at": now,
        "label": None,
        "event_count": 0,
    })
    return RegisterResponse(status="pending")


@app.post("/api/v1/events")
async def receive_events(request: Request):
    db = get_db()

    device_id = request.headers.get("X-Device-ID")
    signature = request.headers.get("X-Signature")

    if not device_id or not signature:
        raise HTTPException(status_code=400, detail="Missing X-Device-ID or X-Signature headers")

    device = await db.devices.find_one({"_id": device_id})
    if not device:
        raise HTTPException(status_code=404, detail="Device not registered")

    if device["status"] != "accepted":
        raise HTTPException(status_code=401, detail={"status": device["status"]})

    # Read raw body (still gzip-compressed — we verify signature over compressed bytes)
    raw_body = await request.body()

    if not verify_signature(device["public_key"], raw_body, signature):
        raise HTTPException(status_code=403, detail="Invalid signature")

    # Decompress
    content_encoding = request.headers.get("content-encoding", "")
    if "gzip" in content_encoding:
        try:
            body_bytes = gzip.decompress(raw_body)
        except Exception:
            raise HTTPException(status_code=400, detail="Failed to decompress body")
    else:
        body_bytes = raw_body

    try:
        batch = json.loads(body_bytes)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON")

    events = batch.get("events", [])
    if not events:
        return {"accepted": 0}

    now = datetime.now(timezone.utc)
    docs = []
    for e in events:
        ts_ms = e.get("timestamp", 0)
        docs.append({
            "device_id": device_id,
            "local_id": e.get("id"),
            "timestamp": datetime.fromtimestamp(ts_ms / 1000, tz=timezone.utc),
            "received_at": now,
            "type": e.get("type", "UNKNOWN"),
            "package_name": e.get("packageName"),
            "app_label": e.get("appLabel"),
            "duration_ms": e.get("durationMs"),
            "extra_json": e.get("extraJson"),
        })

    if docs:
        await db.events.insert_many(docs)
        await db.devices.update_one(
            {"_id": device_id},
            {"$inc": {"event_count": len(docs)}},
        )

    return {"accepted": len(docs)}


# ── Admin auth ────────────────────────────────────────────────────────────────

@app.post("/api/v1/admin/auth/login", response_model=TokenResponse)
async def login(req: LoginRequest):
    db = get_db()

    # Check admin accounts first
    admin = await db.admins.find_one({"username": req.username})
    if admin and verify_password(req.password, admin["password_hash"]):
        return TokenResponse(access_token=create_token(req.username, "admin"), role="admin")

    # Check user accounts
    user = await db.users.find_one({"username": req.username})
    if user and verify_password(req.password, user["password_hash"]):
        return TokenResponse(access_token=create_token(req.username, "user"), role="user")

    raise HTTPException(status_code=401, detail="Invalid credentials")


@app.post("/api/v1/admin/auth/change-password")
async def change_password(
    req: ChangePasswordRequest,
    auth: tuple = Depends(require_any_auth),
):
    username, role = auth
    db = get_db()

    collection = db.admins if role == "admin" else db.users
    account = await collection.find_one({"username": username})
    if not account or not verify_password(req.current_password, account["password_hash"]):
        raise HTTPException(status_code=401, detail="Current password is incorrect")
    if len(req.new_password) < 8:
        raise HTTPException(status_code=400, detail="New password must be at least 8 characters")
    await collection.update_one(
        {"username": username},
        {"$set": {"password_hash": hash_password(req.new_password)}},
    )
    return {"ok": True}


# ── Admin: devices ────────────────────────────────────────────────────────────

@app.get("/api/v1/admin/devices", response_model=DevicesResponse)
async def list_devices(
    status_filter: Optional[str] = None,
    page: int = 1,
    limit: int = 50,
    auth: tuple = Depends(require_any_auth),
):
    username, role = auth
    db = get_db()
    query = {}
    if status_filter and status_filter in ("pending", "accepted", "blocked"):
        query["status"] = status_filter

    if role == "user":
        allowed = await _get_allowed_devices(db, username)
        query["_id"] = {"$in": allowed}

    total = await db.devices.count_documents(query)
    cursor = db.devices.find(query).sort("registered_at", -1).skip((page - 1) * limit).limit(limit)
    docs = await cursor.to_list(length=limit)

    devices = [
        DeviceOut(
            device_id=d["_id"],
            label=d.get("label"),
            status=d["status"],
            registered_at=d["registered_at"],
            updated_at=d["updated_at"],
            event_count=d.get("event_count", 0),
        )
        for d in docs
    ]
    return DevicesResponse(devices=devices, total=total)


@app.patch("/api/v1/admin/devices/{device_id}")
async def update_device(
    device_id: str,
    update: DeviceUpdate,
    _: str = Depends(require_admin),
):
    db = get_db()
    changes: dict = {"updated_at": datetime.now(timezone.utc)}
    if update.status is not None:
        if update.status not in ("pending", "accepted", "blocked"):
            raise HTTPException(status_code=400, detail="Invalid status")
        changes["status"] = update.status
    if update.label is not None:
        changes["label"] = update.label

    result = await db.devices.update_one({"_id": device_id}, {"$set": changes})
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Device not found")
    return {"ok": True}


# ── Admin: events ─────────────────────────────────────────────────────────────

@app.get("/api/v1/admin/events", response_model=EventsResponse)
async def list_events(
    device_id: Optional[str] = None,
    device_label: Optional[str] = None,  # resolve label → device_id
    from_ts: Optional[int] = None,   # unix ms
    to_ts: Optional[int] = None,     # unix ms
    types: Optional[str] = None,     # comma-separated EventType names
    search: Optional[str] = None,    # substring match on package_name or app_label
    page: int = 1,
    limit: int = 100,
    auth: tuple = Depends(require_any_auth),
):
    username, role = auth
    db = get_db()
    query: dict = {}

    # Resolve device label to device_id
    if device_label and not device_id:
        matched = await db.devices.find_one(
            {"label": {"$regex": f"^{re.escape(device_label)}$", "$options": "i"}}
        )
        if matched:
            device_id = matched["_id"]
        else:
            return EventsResponse(events=[], total=0, page=page, limit=limit)

    # Apply per-user device visibility
    if role == "user":
        allowed = await _get_allowed_devices(db, username)
        if device_id:
            if device_id not in allowed:
                return EventsResponse(events=[], total=0, page=page, limit=limit)
        else:
            query["device_id"] = {"$in": allowed}
    elif device_id:
        query["device_id"] = device_id

    if device_id and "device_id" not in query:
        query["device_id"] = device_id

    if from_ts is not None:
        query.setdefault("timestamp", {})["$gte"] = datetime.fromtimestamp(from_ts / 1000, tz=timezone.utc)
    if to_ts is not None:
        query.setdefault("timestamp", {})["$lte"] = datetime.fromtimestamp(to_ts / 1000, tz=timezone.utc)
    if types:
        type_list = [t.strip() for t in types.split(",") if t.strip()]
        if type_list:
            query["type"] = {"$in": type_list}
    if search:
        escaped_search = re.escape(search)
        query["$or"] = [
            {"package_name": {"$regex": escaped_search, "$options": "i"}},
            {"app_label": {"$regex": escaped_search, "$options": "i"}},
        ]

    total = await db.events.count_documents(query)
    cursor = db.events.find(query).sort("timestamp", -1).skip((page - 1) * limit).limit(limit)
    docs = await cursor.to_list(length=limit)

    events = [
        EventOut(
            id=str(d["_id"]),
            device_id=d["device_id"],
            local_id=d.get("local_id"),
            timestamp=d["timestamp"],
            received_at=d["received_at"],
            type=d["type"],
            package_name=d.get("package_name"),
            app_label=d.get("app_label"),
            duration_ms=d.get("duration_ms"),
            extra_json=d.get("extra_json"),
        )
        for d in docs
    ]
    return EventsResponse(events=events, total=total, page=page, limit=limit)


# ── Admin: user management ────────────────────────────────────────────────────

@app.get("/api/v1/admin/users", response_model=UsersResponse)
async def list_users(_: str = Depends(require_admin)):
    db = get_db()
    docs = await db.users.find({}).sort("created_at", 1).to_list(length=1000)
    users = [
        UserOut(
            username=d["username"],
            created_at=d["created_at"],
            allowed_devices=d.get("allowed_devices", []),
        )
        for d in docs
    ]
    return UsersResponse(users=users, total=len(users))


@app.post("/api/v1/admin/users", response_model=UserOut)
async def create_user(req: CreateUserRequest, _: str = Depends(require_admin)):
    db = get_db()
    if len(req.password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")
    existing = await db.users.find_one({"username": req.username})
    if existing:
        raise HTTPException(status_code=409, detail="Username already exists")
    # Also block reuse of admin usernames
    admin_exists = await db.admins.find_one({"username": req.username})
    if admin_exists:
        raise HTTPException(status_code=409, detail="Username already exists")

    now = datetime.now(timezone.utc)
    await db.users.insert_one({
        "username": req.username,
        "password_hash": hash_password(req.password),
        "created_at": now,
        "allowed_devices": [],
    })
    return UserOut(username=req.username, created_at=now, allowed_devices=[])


@app.delete("/api/v1/admin/users/{username}")
async def delete_user(username: str, _: str = Depends(require_admin)):
    db = get_db()
    result = await db.users.delete_one({"username": username})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    return {"ok": True}


@app.post("/api/v1/admin/users/{username}/devices/{device_id}")
async def grant_device(username: str, device_id: str, _: str = Depends(require_admin)):
    db = get_db()
    device = await db.devices.find_one({"_id": device_id})
    if not device:
        raise HTTPException(status_code=404, detail="Device not found")
    result = await db.users.update_one(
        {"username": username},
        {"$addToSet": {"allowed_devices": device_id}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    return {"ok": True}


@app.delete("/api/v1/admin/users/{username}/devices/{device_id}")
async def revoke_device(username: str, device_id: str, _: str = Depends(require_admin)):
    db = get_db()
    result = await db.users.update_one(
        {"username": username},
        {"$pull": {"allowed_devices": device_id}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    return {"ok": True}


# ── Serve React frontend ──────────────────────────────────────────────────────

STATIC_DIR = os.path.join(os.path.dirname(__file__), "static")

if os.path.isdir(STATIC_DIR):
    app.mount("/assets", StaticFiles(directory=os.path.join(STATIC_DIR, "assets")), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def serve_spa(full_path: str):
        """Serve index.html for all non-API routes (React Router support)."""
        index = os.path.join(STATIC_DIR, "index.html")
        if os.path.isfile(index):
            return FileResponse(index)
        return {"detail": "Frontend not built"}
