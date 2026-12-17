import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Activity, AlertCircle, Lock, Mail } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { getDefaultRouteForRole } from "../routes/ProtectedRoute";

const DEMO_ACCOUNTS = [
  { label: "Patient (Waiting #003)", email: "kabir.mehta@patient.medqueue", password: "Password@123" },
  { label: "Doctor (Dr. Sharma)", email: "dr.sharma@citycare.medqueue", password: "Password@123" },
  { label: "Clinic Admin", email: "admin@citycare.medqueue", password: "Password@123" },
  { label: "Receptionist", email: "reception@citycare.medqueue", password: "Password@123" },
];

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const user = await login(email, password);
      navigate(getDefaultRouteForRole(user.role), { replace: true });
    } catch (err) {
      setError(err.message || "Invalid login credentials");
    } finally {
      setSubmitting(false);
    }
  };

  const fillDemo = (acc) => {
    setEmail(acc.email);
    setPassword(acc.password);
    setError("");
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center">
        <Link to="/" className="inline-flex items-center gap-2.5 justify-center">
          <div className="h-10 w-10 rounded-xl bg-navy-900 flex items-center justify-center text-teal-400">
            <Activity className="w-6 h-6" />
          </div>
          <span className="text-2xl font-extrabold text-navy-900">
            Med<span className="text-teal-600">Queue</span>
          </span>
        </Link>
        <h2 className="mt-6 text-2xl font-extrabold text-navy-900">Sign in to your account</h2>
        <p className="mt-1.5 text-sm text-slate-600">
          Access your patient appointments, doctor queue console, or clinic operations.
        </p>
      </div>

      <div className="mt-8 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="card-surface p-6 sm:p-8">
          {error && (
            <div className="mb-4 flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Email Address</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="input-field !pl-10"
                  placeholder="you@example.com"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Password</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="input-field !pl-10"
                  placeholder="••••••••"
                />
              </div>
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full !py-3">
              {submitting ? "Signing in..." : "Sign In"}
            </button>
          </form>

          {/* Quick Demo Account Autofill */}
          <div className="mt-6 pt-5 border-t border-slate-100">
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-2.5">
              Quick Fill Seeded Demo Accounts
            </p>
            <div className="grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => fillDemo(acc)}
                  className="text-left rounded-xl border border-slate-200 bg-slate-50 hover:bg-brand-50 hover:border-brand-200 px-3 py-2 transition"
                >
                  <p className="text-xs font-bold text-navy-900 truncate">{acc.label}</p>
                  <p className="text-[11px] text-slate-500 truncate">{acc.email}</p>
                </button>
              ))}
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-slate-600">
            Don't have an account?{" "}
            <Link to="/register" className="font-bold text-brand-600 hover:text-brand-700">
              Register now
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
