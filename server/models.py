from pydantic import BaseModel, Field
from typing import Optional
from datetime import datetime


# ── Device ────────────────────────────────────────────────────────────────────

class RegisterRequest(BaseModel):
    device_id: str
    public_key: str  # base64 DER-encoded SubjectPublicKeyInfo


class RegisterResponse(BaseModel):
    status: str  # "pending" | "accepted" | "blocked"


class DeviceOut(BaseModel):
    device_id: str
    label: Optional[str] = None
    status: str
    registered_at: datetime
    updated_at: datetime
    event_count: int = 0


class DeviceUpdate(BaseModel):
    status: Optional[str] = None  # "accepted" | "blocked" | "pending"
    label: Optional[str] = None


# ── Events ────────────────────────────────────────────────────────────────────

class EventOut(BaseModel):
    id: str
    device_id: str
    local_id: Optional[int] = None
    timestamp: datetime
    received_at: datetime
    type: str
    package_name: Optional[str] = None
    app_label: Optional[str] = None
    duration_ms: Optional[int] = None
    extra_json: Optional[str] = None


class EventsResponse(BaseModel):
    events: list[EventOut]
    total: int
    page: int
    limit: int


class DevicesResponse(BaseModel):
    devices: list[DeviceOut]
    total: int


# ── Auth ──────────────────────────────────────────────────────────────────────

class LoginRequest(BaseModel):
    username: str
    password: str


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str  # "admin" | "user"


# ── Users ─────────────────────────────────────────────────────────────────────

class CreateUserRequest(BaseModel):
    username: str
    password: str


class UserOut(BaseModel):
    username: str
    created_at: datetime
    allowed_devices: list[str] = []


class UsersResponse(BaseModel):
    users: list[UserOut]
    total: int
