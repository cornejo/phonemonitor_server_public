import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { logout, isAdmin } from "../api";

export default function Layout() {
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate("/login");
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <nav
        style={{
          background: "var(--surface)",
          borderBottom: "1px solid var(--border)",
          padding: "0 24px",
          display: "flex",
          alignItems: "center",
          gap: 24,
          height: 48,
        }}
      >
        <span style={{ fontWeight: 700, fontSize: 15, color: "var(--text)" }}>
          Phone Monitor
        </span>
        <NavLink
          to="/devices"
          style={({ isActive }) => ({
            color: isActive ? "var(--accent)" : "var(--muted)",
            fontSize: 14,
          })}
        >
          Devices
        </NavLink>
        <NavLink
          to="/events"
          style={({ isActive }) => ({
            color: isActive ? "var(--accent)" : "var(--muted)",
            fontSize: 14,
          })}
        >
          Events
        </NavLink>
        {isAdmin() && (
          <NavLink
            to="/users"
            style={({ isActive }) => ({
              color: isActive ? "var(--accent)" : "var(--muted)",
              fontSize: 14,
            })}
          >
            Users
          </NavLink>
        )}
        <div style={{ flex: 1 }} />
        <NavLink
          to="/settings"
          style={({ isActive }) => ({
            color: isActive ? "var(--accent)" : "var(--muted)",
            fontSize: 14,
          })}
        >
          Settings
        </NavLink>
        <button className="btn-secondary btn-sm" onClick={handleLogout}>
          Sign out
        </button>
      </nav>
      <main style={{ flex: 1 }}>
        <Outlet />
      </main>
    </div>
  );
}
