import { useEffect, useState, useCallback } from "react";
import { Device, getDevices, updateDevice, isAdmin } from "../api";
import { useNavigate } from "react-router-dom";

type StatusFilter = "" | "pending" | "accepted" | "blocked";

function StatusBadge({ status }: { status: string }) {
  return (
    <span className={`status-badge status-${status}`}>{status}</span>
  );
}

function LabelEditor({
  device,
  onSave,
}: {
  device: Device;
  onSave: (label: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(device.label ?? "");

  function save() {
    onSave(value);
    setEditing(false);
  }

  if (editing) {
    return (
      <div className="inline-edit">
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
          autoFocus
        />
        <button className="btn-primary btn-sm" onClick={save}>Save</button>
        <button className="btn-secondary btn-sm" onClick={() => setEditing(false)}>✕</button>
      </div>
    );
  }
  return (
    <span
      style={{ cursor: "pointer", color: device.label ? "var(--text)" : "var(--muted)" }}
      onClick={() => setEditing(true)}
      title="Click to edit label"
    >
      {device.label ?? "(no label)"}
    </span>
  );
}

export default function DeviceList() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [total, setTotal] = useState(0);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("pending");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const limit = 50;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await getDevices(statusFilter || undefined, page, limit);
      setDevices(data.devices);
      setTotal(data.total);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page]);

  useEffect(() => { load(); }, [load]);

  // Reset to page 1 when filter changes
  useEffect(() => { setPage(1); }, [statusFilter]);

  async function handleStatus(deviceId: string, status: string) {
    try {
      await updateDevice(deviceId, { status });
      load();
    } catch (e: any) {
      alert(e.message);
    }
  }

  async function handleLabel(deviceId: string, label: string) {
    try {
      await updateDevice(deviceId, { label });
      load();
    } catch (e: any) {
      alert(e.message);
    }
  }

  function viewEvents(deviceId: string) {
    navigate(`/events?device_id=${encodeURIComponent(deviceId)}`);
  }

  return (
    <div className="page">
      <div style={{ display: "flex", alignItems: "center", gap: 16, marginBottom: 20 }}>
        <h1 className="page-title" style={{ margin: 0 }}>Devices</h1>
        <span style={{ color: "var(--muted)", fontSize: 13 }}>{total} total</span>
        <button className="btn-secondary btn-sm" onClick={load}>Refresh</button>
      </div>

      <div className="filters">
        {(["", "pending", "accepted", "blocked"] as StatusFilter[]).map((s) => (
          <button
            key={s}
            className={`btn-sm ${statusFilter === s ? "btn-primary" : "btn-secondary"}`}
            onClick={() => setStatusFilter(s)}
          >
            {s === "" ? "All" : s.charAt(0).toUpperCase() + s.slice(1)}
          </button>
        ))}
      </div>

      {error && <div className="error">{error}</div>}
      {loading && <div className="loading">Loading…</div>}

      {!loading && (
        <div className="card" style={{ padding: 0, overflow: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Label</th>
                <th>Device ID</th>
                <th>Status</th>
                <th>Events</th>
                <th>Registered</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {devices.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ color: "var(--muted)", textAlign: "center", padding: 32 }}>
                    No devices
                  </td>
                </tr>
              )}
              {devices.map((d) => (
                <tr key={d.device_id}>
                  <td style={{ maxWidth: 180 }}>
                    {isAdmin()
                      ? <LabelEditor device={d} onSave={(label) => handleLabel(d.device_id, label)} />
                      : <span style={{ color: d.label ? "var(--text)" : "var(--muted)" }}>{d.label ?? "(no label)"}</span>
                    }
                  </td>
                  <td>
                    <span
                      className="mono"
                      title={d.device_id}
                      style={{ fontSize: 11 }}
                    >
                      {d.device_id.slice(0, 16)}…
                    </span>
                  </td>
                  <td><StatusBadge status={d.status} /></td>
                  <td>{d.event_count.toLocaleString()}</td>
                  <td style={{ color: "var(--muted)" }}>
                    {new Date(d.registered_at).toLocaleDateString()}
                  </td>
                  <td>
                    <div style={{ display: "flex", gap: 6 }}>
                      {isAdmin() && d.status !== "accepted" && (
                        <button
                          className="btn-success btn-sm"
                          onClick={() => handleStatus(d.device_id, "accepted")}
                        >
                          Accept
                        </button>
                      )}
                      {isAdmin() && d.status !== "blocked" && (
                        <button
                          className="btn-danger btn-sm"
                          onClick={() => handleStatus(d.device_id, "blocked")}
                        >
                          Block
                        </button>
                      )}
                      {isAdmin() && d.status !== "pending" && (
                        <button
                          className="btn-secondary btn-sm"
                          onClick={() => handleStatus(d.device_id, "pending")}
                        >
                          Pending
                        </button>
                      )}
                      <button
                        className="btn-secondary btn-sm"
                        onClick={() => viewEvents(d.device_id)}
                      >
                        Events →
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > limit && (
        <div className="pagination">
          <button
            className="btn-secondary btn-sm"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
          >
            ← Prev
          </button>
          <span>
            Page {page} of {Math.ceil(total / limit)}
          </span>
          <button
            className="btn-secondary btn-sm"
            disabled={page >= Math.ceil(total / limit)}
            onClick={() => setPage((p) => p + 1)}
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
}
