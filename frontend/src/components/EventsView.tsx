import { useEffect, useState, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { PhoneEvent, Device, getEvents, getDevices, ALL_EVENT_TYPES, EventFilters } from "../api";

function fmt(iso: string): string {
  return new Date(iso).toLocaleString();
}

function fmtDuration(ms: number | null): string {
  if (ms == null) return "";
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60_000).toFixed(1)}m`;
}

export default function EventsView() {
  const [searchParams] = useSearchParams();

  const [events, setEvents] = useState<PhoneEvent[]>([]);
  const [total, setTotal] = useState(0);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const limit = 100;

  // Filters
  const [deviceId, setDeviceId] = useState(searchParams.get("device_id") ?? "");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selectedTypes, setSelectedTypes] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");

  // Load device list for the filter dropdown
  useEffect(() => {
    getDevices(undefined, 1, 200)
      .then((d) => setDevices(d.devices))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const filters: EventFilters = { page, limit };
      if (deviceId) filters.device_id = deviceId;
      if (fromDate) filters.from_ts = new Date(fromDate).getTime();
      if (toDate) filters.to_ts = new Date(toDate).getTime();
      if (selectedTypes.size > 0) filters.types = [...selectedTypes].join(",");
      if (search.trim()) filters.search = search.trim();

      const data = await getEvents(filters);
      setEvents(data.events);
      setTotal(data.total);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [page, deviceId, fromDate, toDate, selectedTypes, search]);

  useEffect(() => { load(); }, [load]);

  // Reset page when filters change
  function applyFilters() {
    setPage(1);
    load();
  }

  function toggleType(t: string) {
    setSelectedTypes((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  }

  function deviceLabel(id: string): string {
    const d = devices.find((x) => x.device_id === id);
    return d?.label ?? id.slice(0, 12) + "…";
  }

  const totalPages = Math.ceil(total / limit);

  return (
    <div className="page">
      <h1 className="page-title">Events</h1>

      {/* Filters */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="filters" style={{ marginBottom: 12 }}>
          <div className="filter-group">
            <label>Device</label>
            <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
              <option value="">All devices</option>
              {devices.map((d) => (
                <option key={d.device_id} value={d.device_id}>
                  {d.label ?? d.device_id.slice(0, 16) + "…"}
                </option>
              ))}
            </select>
          </div>

          <div className="filter-group">
            <label>From</label>
            <input
              type="datetime-local"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>

          <div className="filter-group">
            <label>To</label>
            <input
              type="datetime-local"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>

          <div className="filter-group wide">
            <label>Search (package / app name)</label>
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && applyFilters()}
              placeholder="e.g. com.example or Chrome"
            />
          </div>

          <button className="btn-primary" onClick={applyFilters}>
            Search
          </button>
          <button
            className="btn-secondary"
            onClick={() => {
              setDeviceId("");
              setFromDate("");
              setToDate("");
              setSelectedTypes(new Set());
              setSearch("");
              setPage(1);
            }}
          >
            Clear
          </button>
        </div>

        {/* Event type filter */}
        <div>
          <label style={{ marginBottom: 6 }}>
            Event types{" "}
            <span style={{ color: "var(--muted)" }}>
              ({selectedTypes.size === 0 ? "all" : selectedTypes.size + " selected"})
            </span>
            <button
              className="btn-secondary btn-sm"
              style={{ marginLeft: 8 }}
              onClick={() => setSelectedTypes(new Set())}
            >
              Clear
            </button>
          </label>
          <div className="tag-list">
            {ALL_EVENT_TYPES.map((t) => (
              <span
                key={t}
                className={`tag ${selectedTypes.has(t) ? "active" : ""}`}
                onClick={() => toggleType(t)}
              >
                {t}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Results header */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          marginBottom: 8,
          color: "var(--muted)",
          fontSize: 13,
        }}
      >
        <span>
          {total.toLocaleString()} event{total !== 1 ? "s" : ""}
          {total > 0 && ` — showing page ${page} of ${totalPages}`}
        </span>
      </div>

      {error && <div className="error">{error}</div>}
      {loading && <div className="loading">Loading…</div>}

      {!loading && (
        <div className="card" style={{ padding: 0, overflow: "auto" }}>
          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Type</th>
                <th>Device</th>
                <th>App</th>
                <th>Package</th>
                <th>Duration</th>
                <th>Extra</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    style={{ color: "var(--muted)", textAlign: "center", padding: 32 }}
                  >
                    No events
                  </td>
                </tr>
              )}
              {events.map((e) => (
                <tr key={e.id}>
                  <td className="mono" style={{ whiteSpace: "nowrap", color: "var(--muted)" }}>
                    {fmt(e.timestamp)}
                  </td>
                  <td>
                    <span
                      className="mono"
                      style={{
                        fontSize: 11,
                        color: e.type.startsWith("APP_")
                          ? "var(--accent)"
                          : e.type.startsWith("BATTERY_")
                          ? "var(--yellow)"
                          : e.type.startsWith("SCREEN_")
                          ? "var(--green)"
                          : "var(--text)",
                      }}
                    >
                      {e.type}
                    </span>
                  </td>
                  <td style={{ color: "var(--muted)", fontSize: 12 }}>
                    {deviceLabel(e.device_id)}
                  </td>
                  <td>{e.app_label}</td>
                  <td className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>
                    {e.package_name}
                  </td>
                  <td style={{ color: "var(--muted)" }}>{fmtDuration(e.duration_ms)}</td>
                  <td
                    className="mono"
                    style={{ fontSize: 11, color: "var(--muted)", maxWidth: 200 }}
                    title={e.extra_json ?? ""}
                  >
                    {e.extra_json}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <div className="pagination">
          <button
            className="btn-secondary btn-sm"
            disabled={page === 1}
            onClick={() => setPage((p) => p - 1)}
          >
            ← Prev
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button
            className="btn-secondary btn-sm"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next →
          </button>
          <span style={{ marginLeft: "auto" }}>
            {((page - 1) * limit + 1).toLocaleString()}–
            {Math.min(page * limit, total).toLocaleString()} of {total.toLocaleString()}
          </span>
        </div>
      )}
    </div>
  );
}
