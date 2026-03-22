import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

import bcrypt
from jose import jwt, JWTError
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials

JWT_SECRET = os.getenv("JWT_SECRET", "change-me-in-production")
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_HOURS = 24

bearer_scheme = HTTPBearer()


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(plain: str, hashed: str) -> bool:
    return bcrypt.checkpw(plain.encode(), hashed.encode())


def create_token(username: str, role: str) -> str:
    expire = datetime.now(timezone.utc) + timedelta(hours=JWT_EXPIRE_HOURS)
    return jwt.encode(
        {"sub": username, "role": role, "exp": expire},
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )


def decode_token(token: str) -> Optional[tuple[str, str]]:
    """Returns (username, role) or None on failure."""
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        username = payload.get("sub")
        role = payload.get("role")
        if not username or not role:
            return None
        if role not in ("admin", "user"):
            return None
        return username, role
    except JWTError:
        return None


async def require_admin(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
) -> str:
    """Allows only admin-role tokens. Returns username."""
    result = decode_token(credentials.credentials)
    if not result:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    username, role = result
    if role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin access required")
    return username


async def require_any_auth(
    credentials: HTTPAuthorizationCredentials = Depends(bearer_scheme),
) -> tuple[str, str]:
    """Allows admin or user tokens. Returns (username, role)."""
    result = decode_token(credentials.credentials)
    if not result:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token")
    return result


async def create_initial_admin(db) -> None:
    """Create the admin user on first run if no admins exist."""
    if await db.admins.count_documents({}) > 0:
        return
    password = secrets.token_urlsafe(16)
    await db.admins.insert_one({
        "username": "admin",
        "password_hash": hash_password(password),
        "created_at": datetime.now(timezone.utc),
    })
    print("=" * 60)
    print("FIRST RUN — admin account created")
    print(f"  Username: admin")
    print(f"  Password: {password}")
    print("Save this password — it will not be shown again.")
    print("=" * 60)
