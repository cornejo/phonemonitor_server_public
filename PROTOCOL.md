# App–Server Protocol

## Overview

The app batches events from its local SQLite database and uploads them to a configured server via signed, gzip-compressed HTTP POST requests.

A Python/FastAPI server and React frontend are included in this repository (`server/`, `frontend/`, `docker-compose.yml`).

---


## Authentication / Integrity

### Device identity

On first run the app generates an **ECDSA P-256** key pair inside the Android Keystore (StrongBox if available, TEE-backed otherwise). The key never leaves the secure element.

**Device ID** = SHA-256 of the DER-encoded public key, lowercase hex (64 chars).

### Signed requests

Every event upload is:
1. JSON-serialised
2. Gzip-compressed
3. ECDSA SHA-256 signed over the compressed bytes

The signature covers the exact bytes sent over the wire, so any tampering is detectable.

Headers sent with every request:
```
X-Device-ID: <64-char hex device ID>
X-Signature: <base64 DER ECDSA signature>
Content-Encoding: gzip
Content-Type: application/json
```

---

## Registration

**One-time, on first run with a configured server URL.**

```
POST /api/v1/register
Content-Type: application/json

{
  "device_id": "<64-char hex>",
  "public_key": "<base64 DER SubjectPublicKeyInfo>"
}
```

The server verifies that `device_id == SHA-256(public_key_DER)` and stores the device as `pending`.

**Response `200`:**
```json
{ "status": "pending" | "accepted" | "blocked" }
```

Once registered, the server admin must accept the device (via the web UI) before event uploads are stored.

**10-minute timeout:** if the device has not been accepted within 10 minutes of first registration, the app disables uploads automatically. The user can re-enable in Settings → Re-enable Upload.

---

## Event Upload

```
POST /api/v1/events
X-Device-ID: <device-id>
X-Signature: <base64 signature over gzip body>
Content-Encoding: gzip
Content-Type: application/json

<gzip-compressed JSON batch>
```

**Batch payload (before compression):**
```json
{
  "device_id": "<device-id>",
  "events": [
    {
      "id": 1,
      "timestamp": 1700000000000,
      "type": "APP_FOREGROUND",
      "packageName": "com.example.app",
      "appLabel": "Example App",
      "durationMs": null,
      "extraJson": null,
      "uploaded": false
    }
  ]
}
```

**Responses:**

| Code | Meaning | App behaviour |
|------|---------|---------------|
| `200` | Events accepted | Mark events as `uploaded = 1` in local DB |
| `401` | Device not accepted (pending or blocked) | Check 10-min timeout; retry next cycle |
| `404` | Device not registered | Re-register next cycle |

The app retransmits the batch on the next trigger cycle until it receives `200`.

---

## Batch Triggers

Configurable in the app's Settings screen. Any combination may be enabled.

| Trigger | Default | Description |
|---------|---------|-------------|
| Time interval | **On, 5 min** | Upload every N minutes (1/5/15/30/60 min options) |
| Event count | Off | Upload when ≥ N events are pending |
| Screen off | Off | Upload each time the screen turns off |

If no trigger is enabled, the app falls back to 5-minute intervals.

---

## Batch Upload Triggers (settings keys)

| MonitoringPrefs key | Default | Description |
|---------------------|---------|-------------|
| `batch_on_time` | `true` | Enable time-based trigger |
| `batch_time_interval_ms` | `300000` | Interval in ms |
| `batch_on_size` | `false` | Enable size-based trigger |
| `batch_size_threshold` | `100` | Pending event count threshold |
| `batch_on_screen_off` | `false` | Upload on screen-off |

---

## Event Types

| Type | Description |
|---|---|
| `APP_FOREGROUND` | App moved to foreground |
| `APP_BACKGROUND` | App moved to background |
| `SCREEN_ON` | Screen turned on |
| `SCREEN_OFF` | Screen turned off |
| `SCREEN_UNLOCKED` | Screen unlocked |
| `NOTIFICATION_POSTED` | Notification appeared |
| `NOTIFICATION_REMOVED` | Notification dismissed/cleared |
| `CALL_STATE_IDLE` | Phone call ended / no call |
| `CALL_STATE_RINGING` | Incoming call ringing |
| `CALL_STATE_OFFHOOK` | Call answered / outgoing |
| `SMS_RECEIVED` | SMS message received |
| `BATTERY_LEVEL` | Battery level polled |
| `BATTERY_CHARGING_STARTED` | Device plugged in |
| `BATTERY_DISCHARGING_STARTED` | Device unplugged |
| `BATTERY_LOW` | Battery low warning |
| `MOTION_IDLE` | Device motion stopped (requires accelerometer) |
| `MOTION_ACTIVE` | Device motion detected (requires accelerometer) |
| `INACTIVITY_STARTED` | Device idle for configured threshold (requires accelerometer) |
| `INACTIVITY_ENDED` | Device active again after idle period (requires accelerometer) |
| `APP_INSTALLED` | App installed |
| `APP_UPDATED` | App updated |
| `APP_UNINSTALLED` | App uninstalled |
| `USAGE_STATS_SNAPSHOT` | Periodic dump of per-app foreground usage |
| `PERMISSION_GRANTED` | A monitored permission was granted |
| `PERMISSION_REVOKED` | A monitored permission was revoked |
| `MONITORING_STARTED` | Monitoring service started |
| `MONITORING_STOPPED` | Monitoring service stopped (system/crash) |
| `MONITORING_STOPPED_BY_USER` | User manually stopped monitoring |
| `MONITORING_STOP_DENIED` | User attempted to stop but was blocked |

---

## `extraJson` Schemas by Event Type

### `BATTERY_LEVEL`
```json
{ "percent": 85, "current_ua": -50000, "charge_uah": 2800000 }
```

### `INACTIVITY_STARTED` / `INACTIVITY_ENDED`
```json
{ "idleMinutes": 5 }
```

### `PERMISSION_GRANTED` / `PERMISSION_REVOKED`
```json
{ "permission": "READ_CALL_LOG", "granted": true }
```

### `MONITORING_STARTED`
Snapshot of all monitored permission states at startup:
```json
{
  "READ_CALL_LOG": true,
  "READ_PHONE_STATE": true,
  "READ_SMS": false,
  "POST_NOTIFICATIONS": true,
  "USAGE_ACCESS": true,
  "NOTIFICATION_ACCESS": true,
  "BATTERY_OPT_EXEMPT": false
}
```

### `USAGE_STATS_SNAPSHOT`
```json
[
  { "pkg": "com.example.app", "fg_ms": 125000, "last_used": 1700000000000 }
]
```

---

## Admin API

All admin endpoints require a JWT bearer token from `/api/v1/admin/auth/login`.

Tokens carry a `role` claim (`"admin"` or `"user"`). Endpoints that require `role=admin` return `403` for user-role tokens.

### Auth

| Method | Path | Role | Description |
|--------|------|------|-------------|
| `POST` | `/api/v1/admin/auth/login` | — | Obtain JWT (`{ username, password }`) → `{ access_token, token_type, role }` |
| `POST` | `/api/v1/admin/auth/change-password` | any | Change own password (`{ current_password, new_password }`) |

### Devices

| Method | Path | Role | Description |
|--------|------|------|-------------|
| `GET` | `/api/v1/admin/devices` | any | List devices (`?status_filter=pending\|accepted\|blocked&page&limit`). Users see only their permitted devices. |
| `PATCH` | `/api/v1/admin/devices/{id}` | admin | Update device (`{ status?, label? }`) |

### Events

| Method | Path | Role | Description |
|--------|------|------|-------------|
| `GET` | `/api/v1/admin/events` | any | Query events with filters (see below). Users see only events from their permitted devices. |

#### Event query parameters

| Param | Type | Description |
|-------|------|-------------|
| `device_id` | string | Filter to one device |
| `device_label` | string | Resolve device by label instead of ID (exact match, case-insensitive) |
| `from_ts` | int (unix ms) | Start of time range |
| `to_ts` | int (unix ms) | End of time range |
| `types` | string | Comma-separated event type names |
| `search` | string | Substring match on package_name or app_label |
| `page` | int | Page number (default 1) |
| `limit` | int | Results per page (default 100) |

### User management

| Method | Path | Role | Description |
|--------|------|------|-------------|
| `GET` | `/api/v1/admin/users` | admin | List all user accounts |
| `POST` | `/api/v1/admin/users` | admin | Create a user account (`{ username, password }`) |
| `DELETE` | `/api/v1/admin/users/{username}` | admin | Delete a user account |
| `POST` | `/api/v1/admin/users/{username}/devices/{device_id}` | admin | Grant a device to a user |
| `DELETE` | `/api/v1/admin/users/{username}/devices/{device_id}` | admin | Revoke a device from a user |
