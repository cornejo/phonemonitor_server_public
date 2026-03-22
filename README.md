# Phone Monitor — Server

Server-side component of the Phone Monitor system. Receives signed event batches from Android devices, stores them in MongoDB, and exposes a management API with a React frontend.

The Android client app lives in a separate repository. The communication protocol between client and server is documented in [PROTOCOL.md](PROTOCOL.md).

---

## Architecture

```
Android app  ──ECDSA-signed HTTPS──►  FastAPI server  ──►  MongoDB
                                            │
                                      React frontend
                                      (served as static files)
```

- **Device auth**: ECDSA P-256 signatures (keys generated in Android Keystore, never leave the device)
- **Admin/user auth**: JWT bearer tokens (HS256, 24 h expiry)
- **Storage**: MongoDB via Motor (async)
- **Frontend**: React app served as static files from the same container

---

## Roles

| Role | Can do |
|------|--------|
| `admin` | Full access — manage devices, query all events, manage users |
| `user` | Read-only access, scoped to an explicitly granted list of devices |

The initial admin account is created on first run with a random password printed to stdout.

---

## Quickstart

### Prerequisites

- Docker and Docker Compose
- The React frontend build output in `frontend/` (separate repository — build it first or copy the `dist/` output manually)

### 1. Set a JWT secret

```bash
cp .env_example .env
# Generate a strong secret:
python3 -c "import secrets; print(secrets.token_hex(32))"
# Paste the result into .env as JWT_SECRET=<value>
```

### 2. Build and start

```bash
docker compose up --build
```

The server listens on **port 7000** (mapped from container port 8000).

### 3. Retrieve the admin password

On first run, the admin password is printed to the container logs:

```
docker compose logs app
```

Look for the block:

```
============================================================
FIRST RUN — admin account created
  Username: admin
  Password: <generated>
Save this password — it will not be shown again.
============================================================
```

---

## Configuration

| Environment variable | Default | Description |
|----------------------|---------|-------------|
| `JWT_SECRET` | `change-me-in-production` | **Must be overridden in production.** Used to sign and verify JWTs. |
| `MONGO_URI` | `mongodb://localhost:27017/phonemon` | MongoDB connection string. |

---

## API Overview

Full OpenAPI docs available at `/api/docs` when the server is running.

### Device endpoints (no user auth — verified by ECDSA)

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/v1/register` | Register a new device (body: `{ device_id, public_key }`) |
| `POST` | `/api/v1/events` | Upload a signed event batch |

### Auth

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/v1/admin/auth/login` | Obtain JWT (`{ username, password }`) |
| `POST` | `/api/v1/admin/auth/change-password` | Change own password |

### Admin endpoints (JWT, role=admin)

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/v1/admin/devices` | List devices (`?status_filter=pending\|accepted\|blocked&page&limit`) |
| `PATCH` | `/api/v1/admin/devices/{id}` | Update device status or label |
| `GET` | `/api/v1/admin/events` | Query events with filters |
| `GET` | `/api/v1/admin/users` | List user accounts |
| `POST` | `/api/v1/admin/users` | Create a user account |
| `DELETE` | `/api/v1/admin/users/{username}` | Delete a user account |
| `POST` | `/api/v1/admin/users/{username}/devices/{device_id}` | Grant device access to a user |
| `DELETE` | `/api/v1/admin/users/{username}/devices/{device_id}` | Revoke device access from a user |

---

## Device lifecycle

1. App sends `POST /api/v1/register` → device stored as `pending`
2. Admin accepts the device via the web UI (status → `accepted`)
3. App uploads signed event batches to `POST /api/v1/events`
4. Admin can block a device at any time (status → `blocked`)

> **Note:** If a device is not accepted within 10 minutes of registration, the Android app disables uploads automatically. The user can re-enable from Settings → Re-enable Upload.

---

## Project structure

```
.
├── Dockerfile              # Multi-stage build: React frontend + Python server
├── docker-compose.yml      # MongoDB + app services
├── .env_example            # Environment variable template
├── PROTOCOL.md             # App–server protocol specification
└── server/
    ├── main.py             # FastAPI application and route handlers
    ├── auth.py             # JWT and password utilities, initial admin creation
    ├── crypto_utils.py     # ECDSA signature verification, device ID derivation
    ├── models.py           # Pydantic request/response models
    └── requirements.txt    # Python dependencies
```

---

## Security notes

- **Set `JWT_SECRET`** before deploying. The default value `change-me-in-production` is intentionally weak and must be replaced.
- Device private keys never leave the Android Keystore. The server only stores and verifies public keys.
- Passwords are hashed with bcrypt.
- Event uploads are rejected unless the ECDSA signature over the compressed body is valid.
- The OpenAPI UI and schema are disabled (`docs_url=None`, `openapi_url=None`).
