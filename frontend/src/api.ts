const BASE = "/api/v1";

function token(): string | null {
  return localStorage.getItem("token");
}

function authHeaders(): HeadersInit {
  const t = token();
  return t ? { Authorization: `Bearer ${t}`, "Content-Type": "application/json" } : {};
}

async function handle(res: Response) {
  if (res.status === 401) {
    localStorage.removeItem("token");
    window.location.href = "/login";
    throw new Error("Unauthorized");
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `HTTP ${res.status}`);
  }
  return res.json();
}

// ── Auth ──────────────────────────────────────────────────────────────────────

export async function login(username: string, password: string): Promise<string> {
  const res = await fetch(`${BASE}/admin/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const data = await handle(res);
  localStorage.setItem("token", data.access_token);
  localStorage.setItem("role", data.role ?? "admin");
  return data.access_token;
}

export function logout() {
  localStorage.removeItem("token");
  localStorage.removeItem("role");
}

export function getRole(): "admin" | "user" {
  return (localStorage.getItem("role") ?? "admin") as "admin" | "user";
}

export function isAdmin(): boolean {
  return getRole() === "admin";
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await handle(
    await fetch(`${BASE}/admin/auth/change-password`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ current_password: currentPassword, new_password: newPassword }),
    })
  );
}

export function isLoggedIn(): boolean {
  return !!token();
}

// ── Devices ───────────────────────────────────────────────────────────────────

export interface Device {
  device_id: string;
  label: string | null;
  status: "pending" | "accepted" | "blocked";
  registered_at: string;
  updated_at: string;
  event_count: number;
}

export async function getDevices(statusFilter?: string, page = 1, limit = 50) {
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (statusFilter) params.set("status_filter", statusFilter);
  return handle(
    await fetch(`${BASE}/admin/devices?${params}`, { headers: authHeaders() })
  ) as Promise<{ devices: Device[]; total: number }>;
}

export async function updateDevice(deviceId: string, update: { status?: string; label?: string }) {
  return handle(
    await fetch(`${BASE}/admin/devices/${encodeURIComponent(deviceId)}`, {
      method: "PATCH",
      headers: authHeaders(),
      body: JSON.stringify(update),
    })
  );
}

// ── Events ────────────────────────────────────────────────────────────────────

export interface PhoneEvent {
  id: string;
  device_id: string;
  local_id: number | null;
  timestamp: string;
  received_at: string;
  type: string;
  package_name: string | null;
  app_label: string | null;
  duration_ms: number | null;
  extra_json: string | null;
}

export interface EventFilters {
  device_id?: string;
  device_label?: string;
  from_ts?: number;
  to_ts?: number;
  types?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export async function getEvents(filters: EventFilters = {}) {
  const params = new URLSearchParams();
  if (filters.device_id) params.set("device_id", filters.device_id);
  if (filters.device_label) params.set("device_label", filters.device_label);
  if (filters.from_ts != null) params.set("from_ts", String(filters.from_ts));
  if (filters.to_ts != null) params.set("to_ts", String(filters.to_ts));
  if (filters.types) params.set("types", filters.types);
  if (filters.search) params.set("search", filters.search);
  params.set("page", String(filters.page ?? 1));
  params.set("limit", String(filters.limit ?? 100));
  return handle(
    await fetch(`${BASE}/admin/events?${params}`, { headers: authHeaders() })
  ) as Promise<{ events: PhoneEvent[]; total: number; page: number; limit: number }>;
}

// ── Users ─────────────────────────────────────────────────────────────────────

export interface UserAccount {
  username: string;
  created_at: string;
  allowed_devices: string[];
}

export async function getUsers() {
  return handle(
    await fetch(`${BASE}/admin/users`, { headers: authHeaders() })
  ) as Promise<{ users: UserAccount[]; total: number }>;
}

export async function createUser(username: string, password: string) {
  return handle(
    await fetch(`${BASE}/admin/users`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ username, password }),
    })
  ) as Promise<UserAccount>;
}

export async function deleteUser(username: string) {
  return handle(
    await fetch(`${BASE}/admin/users/${encodeURIComponent(username)}`, {
      method: "DELETE",
      headers: authHeaders(),
    })
  );
}

export async function grantDevice(username: string, deviceId: string) {
  return handle(
    await fetch(
      `${BASE}/admin/users/${encodeURIComponent(username)}/devices/${encodeURIComponent(deviceId)}`,
      { method: "POST", headers: authHeaders() }
    )
  );
}

export async function revokeDevice(username: string, deviceId: string) {
  return handle(
    await fetch(
      `${BASE}/admin/users/${encodeURIComponent(username)}/devices/${encodeURIComponent(deviceId)}`,
      { method: "DELETE", headers: authHeaders() }
    )
  );
}

// ── Constants ─────────────────────────────────────────────────────────────────

export const ALL_EVENT_TYPES = [
  "APP_FOREGROUND", "APP_BACKGROUND",
  "SCREEN_ON", "SCREEN_OFF", "SCREEN_UNLOCKED",
  "NOTIFICATION_POSTED", "NOTIFICATION_REMOVED",
  "CALL_STATE_IDLE", "CALL_STATE_RINGING", "CALL_STATE_OFFHOOK",
  "SMS_RECEIVED",
  "BATTERY_LEVEL", "BATTERY_CHARGING_STARTED", "BATTERY_DISCHARGING_STARTED", "BATTERY_LOW",
  "MOTION_IDLE", "MOTION_ACTIVE", "INACTIVITY_STARTED", "INACTIVITY_ENDED",
  "APP_INSTALLED", "APP_UPDATED", "APP_UNINSTALLED",
  "USAGE_STATS_SNAPSHOT",
  "PERMISSION_GRANTED", "PERMISSION_REVOKED",
  "MONITORING_STARTED", "MONITORING_STOPPED", "MONITORING_STOPPED_BY_USER", "MONITORING_STOP_DENIED",
];
