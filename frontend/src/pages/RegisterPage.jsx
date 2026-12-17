import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Activity, AlertCircle } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { getDefaultRouteForRole } from "../routes/ProtectedRoute";

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const initialRole = searchParams.get("role") === "CLINIC_ADMIN" ? "CLINIC_ADMIN" : "PATIENT";
  const [role, setRole] = useState(initialRole);
  const [form, setForm] = useState({
    name: "",
    email: "",
    password: "",
    phone: "",
    clinicName: "",
    clinicAddress: "",
    clinicCity: "",
    clinicPhone: "",
  });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (e) => {
    setForm((prev) => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const payload = {
        name: form.name,
        email: form.email,
        password: form.password,
        phone: form.phone,
        role,
        ...(role === "CLINIC_ADMIN"
          ? {
              clinicName: form.clinicName,
              clinicAddress: form.clinicAddress,
              clinicCity: form.clinicCity,
              clinicPhone: form.clinicPhone || form.phone,
            }
          : {}),
      };
      const user = await register(payload);
      navigate(getDefaultRouteForRole(user.role), { replace: true });
    } catch (err) {
      setError(err.message || "Registration failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-lg text-center">
        <Link to="/" className="inline-flex items-center gap-2.5 justify-center">
          <div className="h-10 w-10 rounded-xl bg-navy-900 flex items-center justify-center text-teal-400">
            <Activity className="w-6 h-6" />
          </div>
          <span className="text-2xl font-extrabold text-navy-900">
            Med<span className="text-teal-600">Queue</span>
          </span>
        </Link>
        <h2 className="mt-5 text-2xl font-extrabold text-navy-900">Create your MedQueue account</h2>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-lg">
        <div className="card-surface p-6 sm:p-8">
          {/* Role Switcher */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100 mb-6">
            <button
              type="button"
              onClick={() => setRole("PATIENT")}
              className={`py-2 text-xs font-bold rounded-lg transition ${
                role === "PATIENT" ? "bg-white text-navy-900 shadow-sm" : "text-slate-600"
              }`}
            >
              Patient Account
            </button>
            <button
              type="button"
              onClick={() => setRole("CLINIC_ADMIN")}
              className={`py-2 text-xs font-bold rounded-lg transition ${
                role === "CLINIC_ADMIN" ? "bg-white text-navy-900 shadow-sm" : "text-slate-600"
              }`}
            >
              Register a Clinic
            </button>
          </div>

          {error && (
            <div className="mb-4 flex items-center gap-2 rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-700">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                <input
                  name="name"
                  required
                  value={form.name}
                  onChange={handleChange}
                  className="input-field"
                  placeholder="Aarav Verma"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number</label>
                <input
                  name="phone"
                  required
                  value={form.phone}
                  onChange={handleChange}
                  className="input-field"
                  placeholder="+91-9876543210"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Email Address</label>
                <input
                  type="email"
                  name="email"
                  required
                  value={form.email}
                  onChange={handleChange}
                  className="input-field"
                  placeholder="name@example.com"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Password (min 8 chars)</label>
                <input
                  type="password"
                  name="password"
                  required
                  minLength={8}
                  value={form.password}
                  onChange={handleChange}
                  className="input-field"
                  placeholder="••••••••"
                />
              </div>
            </div>

            {role === "CLINIC_ADMIN" && (
              <div className="pt-3 border-t border-slate-100 space-y-4">
                <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
                  Initial Clinic Details
                </p>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Clinic Name</label>
                  <input
                    name="clinicName"
                    required
                    value={form.clinicName}
                    onChange={handleChange}
                    className="input-field"
                    placeholder="Metro Care Health Center"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">City</label>
                    <input
                      name="clinicCity"
                      required
                      value={form.clinicCity}
                      onChange={handleChange}
                      className="input-field"
                      placeholder="New Delhi"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Clinic Phone</label>
                    <input
                      name="clinicPhone"
                      required
                      value={form.clinicPhone}
                      onChange={handleChange}
                      className="input-field"
                      placeholder="011-40506070"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Street Address</label>
                  <input
                    name="clinicAddress"
                    required
                    value={form.clinicAddress}
                    onChange={handleChange}
                    className="input-field"
                    placeholder="42 Healthcare Avenue"
                  />
                </div>
              </div>
            )}

            <button type="submit" disabled={submitting} className="btn-primary w-full !py-3 mt-2">
              {submitting ? "Creating account..." : "Create Account"}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-slate-600">
            Already registered?{" "}
            <Link to="/login" className="font-bold text-brand-600 hover:text-brand-700">
              Log in here
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
