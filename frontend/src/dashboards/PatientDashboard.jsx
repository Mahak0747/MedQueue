import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  Calendar,
  Clock,
  Ticket,
  Users,
  PlusCircle,
  XCircle,
  RefreshCw,
  UserCog,
  CheckCircle2,
  AlertCircle,
  Building2,
} from "lucide-react";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import { useClinicToday } from "../utils/clock";

export default function PatientDashboard() {
  const { user, updateProfile } = useAuth();
  const { socket } = useSocket();
  const today = useClinicToday();

  const [appointments, setAppointments] = useState([]);
  const [clinics, setClinics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState("upcoming");
  const [toast, setToast] = useState({ type: "", message: "" });

  // Reschedule modal state
  const [rescheduleTarget, setRescheduleTarget] = useState(null);
  const [newDate, setNewDate] = useState("");
  const [availableSlots, setAvailableSlots] = useState([]);
  const [newSlot, setNewSlot] = useState("");
  const [rescheduling, setRescheduling] = useState(false);

  // Profile form state
  const [profileForm, setProfileForm] = useState({
    name: user?.name || "",
    phone: user?.phone || "",
    gender: user?.gender || "",
    dateOfBirth: user?.dateOfBirth || "",
    address: user?.address || "",
    password: "",
    currentPassword: "",
  });
  const [savingProfile, setSavingProfile] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [aptRes, clinicRes] = await Promise.all([
        api.get("/appointments/my"),
        api.get("/clinics"),
      ]);
      setAppointments(aptRes.data.appointments || []);
      setClinics(clinicRes.data.clinics || []);
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Real-time queue updates via Socket.IO
  useEffect(() => {
    if (!socket) return;
    const handleQueueUpdate = () => {
      loadData();
    };
    const handleConnect = () => {
      loadData();
    };
    socket.on("patient:queueUpdated", handleQueueUpdate);
    socket.on("connect", handleConnect);
    return () => {
      socket.off("patient:queueUpdated", handleQueueUpdate);
      socket.off("connect", handleConnect);
    };
  }, [socket, loadData]);

  const handleCancel = async (appointmentId) => {
    if (!window.confirm("Cancel this appointment? Your slot will be released for other patients.")) return;
    try {
      await api.patch(`/appointments/${appointmentId}/cancel`);
      setToast({ type: "success", message: "Appointment cancelled." });
      loadData();
    } catch (err) {
      setToast({ type: "error", message: err.message });
    }
  };

  const openReschedule = async (apt) => {
    setRescheduleTarget(apt);
    const initialDate = apt.appointmentDate || today;
    setNewDate(initialDate);
    setNewSlot("");
    try {
      const docId = apt.doctorId?._id || apt.doctorId;
      const { data } = await api.get(`/appointments/slots/${docId}?date=${initialDate}`);
      setAvailableSlots(data.slots || []);
    } catch {
      setAvailableSlots([]);
    }
  };

  const handleRescheduleDateChange = async (d) => {
    setNewDate(d);
    setNewSlot("");
    if (!rescheduleTarget) return;
    try {
      const docId = rescheduleTarget.doctorId?._id || rescheduleTarget.doctorId;
      const { data } = await api.get(`/appointments/slots/${docId}?date=${d}`);
      setAvailableSlots(data.slots || []);
    } catch {
      setAvailableSlots([]);
    }
  };

  const submitReschedule = async (e) => {
    e.preventDefault();
    if (!rescheduleTarget || !newSlot) return;
    setRescheduling(true);
    try {
      await api.patch(`/appointments/${rescheduleTarget._id}/reschedule`, {
        appointmentDate: newDate,
        appointmentSlot: newSlot,
      });
      setToast({ type: "success", message: "Appointment rescheduled. Check the new date, time and token below." });
      setRescheduleTarget(null);
      loadData();
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setRescheduling(false);
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      if (profileForm.password && profileForm.password.length < 8) {
        throw new Error("New password must be at least 8 characters.");
      }
      if (profileForm.password && !profileForm.currentPassword) {
        throw new Error("Enter your current password to set a new one.");
      }
      await updateProfile(profileForm);
      setProfileForm((p) => ({ ...p, password: "", currentPassword: "" }));
      setToast({ type: "success", message: "Profile updated successfully." });
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setSavingProfile(false);
    }
  };

  const activeStatuses = ["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"];
  // Upcoming = still active AND not from a past day (missed appointments belong to history)
  const isUpcoming = (a) => activeStatuses.includes(a.status) && a.appointmentDate >= today;
  const byWhen = (a, b) => (a.appointmentDate + a.appointmentSlot).localeCompare(b.appointmentDate + b.appointmentSlot);
  const upcomingAppointments = appointments.filter(isUpcoming).sort(byWhen);
  const historyAppointments = appointments.filter((a) => !isUpcoming(a)).sort((a, b) => byWhen(b, a));
  const activeToday = upcomingAppointments.find((a) => a.liveQueue);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Navbar />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-900">
              Welcome back, {user?.name}
            </h1>
            <p className="text-sm text-slate-600 mt-1">
              Track your live queue token, estimated wait time, and upcoming clinic visits.
            </p>
          </div>
          <Link to="/clinics" className="btn-primary">
            <PlusCircle className="w-4 h-4" /> Book New Appointment
          </Link>
        </div>

        {toast.message && (
          <div
            className={`flex items-center justify-between rounded-xl p-3.5 text-xs font-semibold ${
              toast.type === "success"
                ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                : "bg-red-50 border border-red-200 text-red-700"
            }`}
          >
            <span className="flex items-center gap-2">
              {toast.type === "success" ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
              {toast.message}
            </span>
            <button onClick={() => setToast({ type: "", message: "" })} className="underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Live Token Banner for Today's Active Queue */}
        {activeToday && (
          <div className="rounded-3xl bg-gradient-to-r from-navy-900 via-navy-800 to-brand-700 text-white p-6 sm:p-8 shadow-lg">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
              <div className="space-y-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/20 border border-teal-400/30 px-3 py-1 text-xs font-bold text-teal-300">
                  LIVE QUEUE STATUS • {activeToday.status.replace("_", " ")}
                </span>
                <h2 className="text-xl sm:text-2xl font-extrabold">
                  {activeToday.clinicId?.name} — {activeToday.doctorId?.userId?.name}
                </h2>
                <p className="text-sm text-slate-200">{activeToday.liveQueue.waitMessage}</p>
                <p className="text-[11px] text-slate-300 italic">{activeToday.liveQueue.disclaimer}</p>
              </div>

              <div className="grid grid-cols-3 gap-3 sm:gap-4 shrink-0">
                <div className="rounded-2xl bg-white/10 backdrop-blur border border-white/15 p-4 text-center">
                  <p className="text-[11px] uppercase tracking-wider text-teal-300 font-bold">Your Token</p>
                  <p className="text-3xl sm:text-4xl font-black mt-1">#{activeToday.tokenNumber}</p>
                </div>
                <div className="rounded-2xl bg-white/10 backdrop-blur border border-white/15 p-4 text-center">
                  <p className="text-[11px] uppercase tracking-wider text-slate-300 font-bold">Now Serving</p>
                  <p className="text-3xl sm:text-4xl font-black mt-1">
                    {activeToday.liveQueue.nowServing ? `#${activeToday.liveQueue.nowServing}` : "---"}
                  </p>
                </div>
                <div className="rounded-2xl bg-teal-600 p-4 text-center">
                  <p className="text-[11px] uppercase tracking-wider text-teal-100 font-bold">Ahead / Est.</p>
                  <p className="text-2xl sm:text-3xl font-black mt-1">
                    {activeToday.liveQueue.patientsAhead}{" "}
                    <span className="text-xs font-semibold">
                      ({activeToday.liveQueue.estimatedWaitMinutes ?? "--"}m)
                    </span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {[
            { id: "upcoming", label: `Upcoming Appointments (${upcomingAppointments.length})`, icon: Ticket },
            { id: "history", label: `Appointment History (${historyAppointments.length})`, icon: Calendar },
            { id: "clinics", label: `Available Clinics (${clinics.length})`, icon: Building2 },
            { id: "profile", label: "My Profile", icon: UserCog },
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition ${
                tab === t.id
                  ? "bg-navy-900 text-white shadow-sm"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              <t.icon className="w-4 h-4" /> {t.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="card-surface p-12 text-center text-sm text-slate-500">Loading your records...</div>
        ) : tab === "upcoming" ? (
          <div className="space-y-4">
            {upcomingAppointments.length === 0 ? (
              <div className="card-surface p-12 text-center space-y-3">
                <Ticket className="w-12 h-12 text-slate-300 mx-auto" />
                <h3 className="text-lg font-bold text-navy-900">No upcoming appointments</h3>
                <p className="text-sm text-slate-500">Browse clinics to book a time slot and receive your digital token.</p>
                <Link to="/clinics" className="btn-primary inline-flex">
                  Explore Clinics
                </Link>
              </div>
            ) : (
              upcomingAppointments.map((apt) => (
                <div key={apt._id} className="card-surface p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className="h-14 w-14 rounded-2xl bg-brand-50 border border-brand-100 flex flex-col items-center justify-center shrink-0">
                      <span className="text-[10px] font-bold text-brand-600 uppercase">Token</span>
                      <span className="text-lg font-black text-navy-900">#{apt.tokenNumber}</span>
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-extrabold text-navy-900">
                          {apt.doctorId?.userId?.name || "Doctor"}
                        </h3>
                        <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-bold text-teal-700">
                          {apt.status.replace("_", " ")}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-slate-600 mt-0.5">
                        {apt.clinicId?.name} • {apt.clinicId?.city}
                      </p>
                      <div className="flex flex-wrap gap-4 mt-2 text-xs text-slate-500">
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5" /> {apt.appointmentDate}
                        </span>
                        <span className="flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> {apt.appointmentSlot}
                        </span>
                        {apt.liveQueue && (
                          <span className="flex items-center gap-1 text-brand-700 font-semibold">
                            <Users className="w-3.5 h-3.5" /> {apt.liveQueue.patientsAhead} ahead (~
                            {apt.liveQueue.estimatedWaitMinutes ?? "--"} mins)
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {apt.status !== "IN_CONSULTATION" && (
                    <div className="flex items-center gap-2 self-end md:self-center">
                      {apt.visitType === "SCHEDULED" && (
                        <button
                          onClick={() => openReschedule(apt)}
                          className="btn-secondary !px-3 !py-2 text-xs"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Reschedule
                        </button>
                      )}
                      <button
                        onClick={() => handleCancel(apt._id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-100 transition"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Cancel
                      </button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        ) : tab === "history" ? (
          <div className="card-surface overflow-x-auto">
            {historyAppointments.length === 0 ? (
              <p className="p-10 text-center text-sm text-slate-500">No past appointment history yet.</p>
            ) : (
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3.5">Date & Slot</th>
                    <th className="px-5 py-3.5">Clinic & Doctor</th>
                    <th className="px-5 py-3.5">Token</th>
                    <th className="px-5 py-3.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {historyAppointments.map((apt) => (
                    <tr key={apt._id}>
                      <td className="px-5 py-3.5">
                        <p className="font-bold text-navy-900">{apt.appointmentDate}</p>
                        <p className="text-xs text-slate-500">{apt.appointmentSlot}</p>
                      </td>
                      <td className="px-5 py-3.5">
                        <p className="font-semibold text-slate-800">{apt.clinicId?.name}</p>
                        <p className="text-xs text-slate-500">{apt.doctorId?.userId?.name}</p>
                      </td>
                      <td className="px-5 py-3.5 font-mono font-bold">#{apt.tokenNumber}</td>
                      <td className="px-5 py-3.5">
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                          {apt.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        ) : tab === "clinics" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {clinics.map((c) => (
              <div key={c._id} className="card-surface p-6 flex flex-col justify-between">
                <div>
                  <h3 className="text-base font-extrabold text-navy-900">{c.name}</h3>
                  <p className="text-xs text-slate-500 mt-1">{c.address}, {c.city}</p>
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {c.specializations?.map((s) => (
                      <span key={s} className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
                <Link to={`/clinics/${c._id}`} className="btn-primary mt-5 text-xs">
                  Book Appointment
                </Link>
              </div>
            ))}
          </div>
        ) : (
          <div className="card-surface p-6 sm:p-8 max-w-2xl">
            <h3 className="text-lg font-extrabold text-navy-900 mb-4">Update Patient Profile</h3>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                  <input
                    value={profileForm.name}
                    onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone</label>
                  <input
                    value={profileForm.phone}
                    onChange={(e) => setProfileForm({ ...profileForm, phone: e.target.value })}
                    className="input-field"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Gender</label>
                  <select
                    value={profileForm.gender}
                    onChange={(e) => setProfileForm({ ...profileForm, gender: e.target.value })}
                    className="input-field"
                  >
                    <option value="">Select</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Date of Birth</label>
                  <input
                    type="date"
                    value={profileForm.dateOfBirth}
                    onChange={(e) => setProfileForm({ ...profileForm, dateOfBirth: e.target.value })}
                    className="input-field"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Address</label>
                <input
                  value={profileForm.address}
                  onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  New Password (min 8 characters; leave blank to keep current)
                </label>
                <input
                  type="password"
                  value={profileForm.password}
                  onChange={(e) => setProfileForm({ ...profileForm, password: e.target.value })}
                  className="input-field"
                  placeholder="••••••••"
                  minLength={8}
                  autoComplete="new-password"
                />
              </div>
              {profileForm.password && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Current Password (required to change it)</label>
                  <input
                    type="password"
                    value={profileForm.currentPassword}
                    onChange={(e) => setProfileForm({ ...profileForm, currentPassword: e.target.value })}
                    className="input-field"
                    autoComplete="current-password"
                  />
                </div>
              )}
              <button type="submit" disabled={savingProfile} className="btn-primary">
                {savingProfile ? "Saving..." : "Save Changes"}
              </button>
            </form>
          </div>
        )}

        {/* Reschedule Modal */}
        {rescheduleTarget && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-xl">
              <h3 className="text-lg font-extrabold text-navy-900">Reschedule Appointment</h3>
              <form onSubmit={submitReschedule} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">New Date</label>
                  <input
                    type="date"
                    value={newDate}
                    min={today}
                    onChange={(e) => handleRescheduleDateChange(e.target.value)}
                    className="input-field"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Available Slots</label>
                  {availableSlots.length === 0 ? (
                    <p className="text-xs text-slate-500">No slots available on this date.</p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                      {availableSlots.map((s) => (
                        <button
                          key={s.slot}
                          type="button"
                          disabled={!s.isAvailable}
                          onClick={() => setNewSlot(s.slot)}
                          className={`rounded-lg px-2.5 py-2 text-xs font-semibold border ${
                            !s.isAvailable
                              ? "bg-slate-100 text-slate-400 cursor-not-allowed"
                              : newSlot === s.slot
                              ? "bg-brand-600 text-white border-brand-600"
                              : "bg-white text-slate-700 border-slate-300"
                          }`}
                        >
                          {s.slot}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setRescheduleTarget(null)}
                    className="btn-secondary !py-2 text-xs"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={rescheduling || !newSlot}
                    className="btn-primary !py-2 text-xs"
                  >
                    {rescheduling ? "Updating..." : "Confirm Reschedule"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
