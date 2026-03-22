import { useEffect, useState, useCallback } from "react";
import {
  UserAccount,
  Device,
  getUsers,
  createUser,
  deleteUser,
  grantDevice,
  revokeDevice,
  getDevices,
} from "../api";

function DeviceVisibility({
  user,
  allDevices,
  onChanged,
}: {
  user: UserAccount;
  allDevices: Device[];
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);

  async function toggle(deviceId: string, currently: boolean) {
    setBusy(deviceId);
    try {
      if (currently) {
        await revokeDevice(user.username, deviceId);
      } else {
        await grantDevice(user.username, deviceId);
      }
      onChanged();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(null);
    }
  }

  if (allDevices.length === 0) {
    return <span style={{ color: "var(--muted)", fontSize: 12 }}>No devices registered</span>;
  }

  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
      {allDevices.map((d) => {
        const allowed = user.allowed_devices.includes(d.device_id);
        return (
          <button
            key={d.device_id}
            className={allowed ? "btn-success btn-sm" : "btn-secondary btn-sm"}
            disabled={busy === d.device_id}
            onClick={() => toggle(d.device_id, allowed)}
            title={d.device_id}
          >
            {allowed ? "✓ " : ""}{d.label ?? d.device_id.slice(0, 12) + "…"}
          </button>
        );
      })}
    </div>
  );
}

export default function UserManagement() {
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [allDevices, setAllDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Create user form
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");

  // Expanded user (for device visibility)
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [usersData, devicesData] = await Promise.all([
        getUsers(),
        getDevices(undefined, 1, 200),
      ]);
      setUsers(usersData.users);
      setAllDevices(devicesData.devices);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreateError("");
    setCreating(true);
    try {
      await createUser(newUsername.trim(), newPassword);
      setNewUsername("");
      setNewPassword("");
      load();
    } catch (e: any) {
      setCreateError(e.message);
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(username: string) {
    if (!confirm(`Delete user "${username}"?`)) return;
    try {
      await deleteUser(username);
      if (expanded === username) setExpanded(null);
      load();
    } catch (e: any) {
      alert(e.message);
    }
  }

  return (
    <div className="page">
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 20 }}>
        <h1 className="page-title" style={{ margin: 0 }}>Users</h1>
        <span style={{ color: "var(--muted)", fontSize: 13 }}>{users.length} total</span>
        <button className="btn-secondary btn-sm" onClick={load}>Refresh</button>
      </div>

      {/* Create user */}
      <div className="card" style={{ marginBottom: 20 }}>
        <h2 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12 }}>Create user</h2>
        <form onSubmit={handleCreate} style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
          <div className="filter-group">
            <label>Username</label>
            <input
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="username"
              required
            />
          </div>
          <div className="filter-group">
            <label>Password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="min 8 characters"
              required
              minLength={8}
            />
          </div>
          <button className="btn-primary" type="submit" disabled={creating}>
            {creating ? "Creating…" : "Create"}
          </button>
        </form>
        {createError && <div className="error" style={{ marginTop: 8 }}>{createError}</div>}
      </div>

      {error && <div className="error">{error}</div>}
      {loading && <div className="loading">Loading…</div>}

      {!loading && (
        <div className="card" style={{ padding: 0, overflow: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Username</th>
                <th>Created</th>
                <th>Device access</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ color: "var(--muted)", textAlign: "center", padding: 32 }}>
                    No users yet
                  </td>
                </tr>
              )}
              {users.map((u) => (
                <>
                  <tr key={u.username}>
                    <td style={{ fontWeight: 500 }}>{u.username}</td>
                    <td style={{ color: "var(--muted)" }}>
                      {new Date(u.created_at).toLocaleDateString()}
                    </td>
                    <td style={{ color: "var(--muted)" }}>
                      {u.allowed_devices.length} of {allDevices.length} device{allDevices.length !== 1 ? "s" : ""}
                    </td>
                    <td>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          className="btn-secondary btn-sm"
                          onClick={() => setExpanded(expanded === u.username ? null : u.username)}
                        >
                          {expanded === u.username ? "Hide devices" : "Manage devices"}
                        </button>
                        <button
                          className="btn-danger btn-sm"
                          onClick={() => handleDelete(u.username)}
                        >
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                  {expanded === u.username && (
                    <tr key={u.username + "-devices"}>
                      <td colSpan={4} style={{ background: "var(--bg)", padding: "12px 16px" }}>
                        <DeviceVisibility
                          user={u}
                          allDevices={allDevices}
                          onChanged={load}
                        />
                      </td>
                    </tr>
                  )}
                </>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
