import { Routes, Route, Navigate } from "react-router-dom";
import { isLoggedIn, isAdmin } from "./api";
import Login from "./components/Login";
import Layout from "./components/Layout";
import DeviceList from "./components/DeviceList";
import EventsView from "./components/EventsView";
import Settings from "./components/Settings";
import UserManagement from "./components/UserManagement";

function RequireAuth({ children }: { children: React.ReactNode }) {
  return isLoggedIn() ? <>{children}</> : <Navigate to="/login" replace />;
}

function RequireAdmin({ children }: { children: React.ReactNode }) {
  return isAdmin() ? <>{children}</> : <Navigate to="/devices" replace />;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route
        path="/"
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="/devices" replace />} />
        <Route path="devices" element={<DeviceList />} />
        <Route path="events" element={<EventsView />} />
        <Route path="settings" element={<Settings />} />
        <Route
          path="users"
          element={
            <RequireAdmin>
              <UserManagement />
            </RequireAdmin>
          }
        />
      </Route>
    </Routes>
  );
}
