import { Link, useNavigate } from "react-router-dom";
import { Activity, LogOut, LayoutDashboard, Building2 } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import NotificationBell from "./NotificationBell";
import { getDefaultRouteForRole } from "../routes/ProtectedRoute";

export default function Navbar() {
  const { user, logout } = useAuth();
  const { connected } = useSocket();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
        <div className="flex items-center gap-6">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-navy-900 flex items-center justify-center text-teal-400 shadow-sm">
              <Activity className="w-5 h-5" />
            </div>
            <span className="text-xl font-extrabold tracking-tight text-navy-900">
              Med<span className="text-teal-600">Queue</span>
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-5 text-sm font-medium text-slate-600">
            <Link to="/clinics" className="hover:text-brand-600 flex items-center gap-1.5">
              <Building2 className="w-4 h-4" /> Find Clinics
            </Link>
            {user && (
              <Link
                to={getDefaultRouteForRole(user.role)}
                className="hover:text-brand-600 flex items-center gap-1.5"
              >
                <LayoutDashboard className="w-4 h-4" /> Dashboard
              </Link>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-3">
          {user ? (
            <>
              <span
                className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
                  connected ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${connected ? "bg-emerald-500" : "bg-amber-500"}`}
                />
                {connected ? "Live" : "Reconnecting"}
              </span>

              <NotificationBell />

              <div className="hidden sm:block text-right">
                <p className="text-xs font-bold text-navy-900">{user.name}</p>
                <p className="text-[11px] font-medium text-slate-500">{user.role.replace("_", " ")}</p>
              </div>

              <button
                onClick={handleLogout}
                className="btn-secondary !px-3 !py-2 text-xs"
                title="Log out"
              >
                <LogOut className="w-4 h-4" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2.5">
              <Link to="/login" className="btn-secondary !py-2">
                Log in
              </Link>
              <Link to="/register" className="btn-primary !py-2">
                Get Started
              </Link>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
