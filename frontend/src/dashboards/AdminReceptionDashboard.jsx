import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import {
  LayoutDashboard,
  UserPlus,
  Users,
  Calendar,
  BarChart3,
  Settings,
  Tv,
  CheckCircle2,
  AlertCircle,
  UserCheck,
  XCircle,
  Trash2,
  Plus,
  Activity,
  CalendarClock,
  CalendarCog,
} from "lucide-react";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import QueueBoard from "../components/QueueBoard";
import ScheduleEditor from "../components/ScheduleEditor";
import RescheduleModal from "../components/RescheduleModal";
import { Modal, StatusBadge } from "../components/ui";
import { useClinicToday, addDays } from "../utils/clock";

export default function AdminReceptionDashboard() {
  const { user, refreshUser } = useAuth();
  const { socket } = useSocket();

  const clinics = user?.clinics || [];
  const [selectedClinicId, setSelectedClinicId] = useState(clinics[0]?.clinicId || "");
  const clinicId = selectedClinicId || clinics[0]?.clinicId || "";
  const isAdmin = user?.role === "CLINIC_ADMIN";

  const [tab, setTab] = useState("operations");
  const today = useClinicToday();
  const [date, setDate] = useState("");
  const [rescheduleApt, setRescheduleApt] = useState(null);
  const [scheduleDoctor, setScheduleDoctor] = useState(null);
  const [rangeStart, setRangeStart] = useState("");
  const [rangeEnd, setRangeEnd] = useState("");
  useEffect(() => {
    if (today && !date) {
      setDate(today);
      setRangeEnd(today);
      setRangeStart(addDays(today, -6));
    }
  }, [today, date]);
  const [clinicDetails, setClinicDetails] = useState(null);
  const [doctors, setDoctors] = useState([]);
  const [staff, setStaff] = useState([]);
  const [appointments, setAppointments] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [toast, setToast] = useState({ type: "", message: "" });
  const [busy, setBusy] = useState(false);

  // Walk-in registration state
  const [walkInForm, setWalkInForm] = useState({
    doctorId: "",
    patientName: "",
    phone: "",
    email: "",
    reasonForVisit: "",
  });

  // Add staff state (Admin only)
  const [staffForm, setStaffForm] = useState({
    name: "",
    email: "",
    password: "",
    phone: "",
    role: "DOCTOR",
    specialization: "General Medicine",
    qualification: "MBBS, MD",
    experienceYears: 5,
    consultationDurationMinutes: 15,
    roomNumber: "Room 102",
  });

  // Clinic profile edit state
  const [clinicForm, setClinicForm] = useState({
    name: "",
    description: "",
    address: "",
    city: "",
    phone: "",
    specializationsText: "",
    allowWalkIns: true,
    allowDoctorScheduleEdit: true,
    defaultConsultationMinutes: 15,
    maxAdvanceBookingDays: 30,
  });

  // Register additional clinic state
  const [newClinicForm, setNewClinicForm] = useState({
    name: "",
    address: "",
    city: "",
    phone: "",
    description: "",
  });

  const loadAll = useCallback(async () => {
    if (!clinicId || !date || !rangeStart || !rangeEnd) return;
    try {
      const [clinicRes, staffRes, aptRes, analyticsRes] = await Promise.all([
        api.get(`/clinics/${clinicId}`),
        api.get(`/clinics/${clinicId}/staff`),
        api.get(`/appointments/clinic/${clinicId}?date=${date}`),
        api.get(`/analytics/clinic/${clinicId}?startDate=${rangeStart}&endDate=${rangeEnd}`),
      ]);

      const c = clinicRes.data.clinic;
      setClinicDetails(c);
      setDoctors(clinicRes.data.doctors || []);
      setStaff(staffRes.data.staff || []);
      setAppointments(aptRes.data.appointments || []);
      setAnalytics(analyticsRes.data);

      setClinicForm({
        name: c.name || "",
        description: c.description || "",
        address: c.address || "",
        city: c.city || "",
        phone: c.phone || "",
        specializationsText: (c.specializations || []).join(", "),
        allowWalkIns: c.settings?.allowWalkIns ?? true,
        allowDoctorScheduleEdit: c.settings?.allowDoctorScheduleEdit ?? true,
        defaultConsultationMinutes: c.settings?.defaultConsultationMinutes ?? 15,
        maxAdvanceBookingDays: c.settings?.maxAdvanceBookingDays ?? 30,
      });

      const docList = clinicRes.data.doctors || [];
      setWalkInForm((prev) => {
        const stillValid = docList.some((d) => d._id === prev.doctorId);
        if (stillValid) return prev;
        const firstAvail = docList.find((d) => d.isAvailableToday !== false) || docList[0];
        return { ...prev, doctorId: firstAvail ? firstAvail._id : "" };
      });
    } catch (err) {
      setToast({ type: "error", message: err.message });
    }
  }, [clinicId, date, rangeStart, rangeEnd]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!socket || !clinicId) return;
    const onStaffUpdate = () => loadAll();
    socket.on("queue:staffUpdated", onStaffUpdate);
    return () => socket.off("queue:staffUpdated", onStaffUpdate);
  }, [socket, clinicId, loadAll]);

  const handleWalkInSubmit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setToast({ type: "", message: "" });
    try {
      const { data } = await api.post("/appointments/walk-in", {
        clinicId,
        ...walkInForm,
      });
      setToast({
        type: "success",
        message: `Walk-in registered! Token #${data.appointment.tokenNumber} issued for ${data.patient.name}.`,
      });
      setWalkInForm((prev) => ({ ...prev, patientName: "", phone: "", email: "", reasonForVisit: "" }));
      loadAll();
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleCheckIn = async (appointmentId) => {
    setBusy(true);
    try {
      const { data } = await api.patch(`/appointments/${appointmentId}/check-in`);
      setToast({ type: "success", message: data.message });
      loadAll();
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelApt = async (appointmentId) => {
    setBusy(true);
    try {
      await api.patch(`/appointments/${appointmentId}/cancel`);
      setToast({ type: "success", message: "Appointment cancelled." });
      loadAll();
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleAddStaff = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post(`/clinics/${clinicId}/staff`, staffForm);
      setToast({ type: "success", message: data.message });
      setStaffForm((prev) => ({ ...prev, name: "", email: "", phone: "" }));
      loadAll();
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveStaff = async (member) => {
    if (!window.confirm(`Remove ${member.name} from this clinic?`)) return;
    setBusy(true);
    try {
      let res;
      try {
        res = await api.delete(`/clinics/${clinicId}/staff/${member.userId}`);
      } catch (err) {
        if (err.status === 409 && err.data?.activeAppointments) {
          const ok = window.confirm(`${err.message}\n\nCancel those appointments, notify the patients and remove the doctor?`);
          if (!ok) throw new Error("Removal cancelled. The doctor still has active appointments.");
          res = await api.delete(`/clinics/${clinicId}/staff/${member.userId}?cancelAppointments=true`);
        } else {
          throw err;
        }
      }
      setToast({ type: "success", message: res.data.message });
      loadAll();
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateClinic = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const specializations = clinicForm.specializationsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await api.put(`/clinics/${clinicId}`, {
        name: clinicForm.name,
        description: clinicForm.description,
        address: clinicForm.address,
        city: clinicForm.city,
        phone: clinicForm.phone,
        specializations,
        settings: {
          allowWalkIns: clinicForm.allowWalkIns,
          allowDoctorScheduleEdit: clinicForm.allowDoctorScheduleEdit,
          defaultConsultationMinutes: Number(clinicForm.defaultConsultationMinutes),
          maxAdvanceBookingDays: Number(clinicForm.maxAdvanceBookingDays),
        },
      });
      await refreshUser();
      setToast({ type: "success", message: "Clinic profile & settings updated." });
      loadAll();
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateNewClinic = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post("/clinics", newClinicForm);
      await refreshUser();
      setSelectedClinicId(data.clinic._id);
      setNewClinicForm({ name: "", address: "", city: "", phone: "", description: "" });
      setToast({ type: "success", message: "New clinic registered!" });
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setBusy(false);
    }
  };

  const todayStats = analytics?.todaySummary || {};

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Navbar />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Top Clinic Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-900">
              {clinicDetails?.name || "Clinic Operations"}
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              {isAdmin ? "Clinic Administrator" : "Reception Desk"} • {clinicDetails?.city}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {clinics.length > 1 && (
              <select
                value={clinicId}
                onChange={(e) => { setSelectedClinicId(e.target.value); setWalkInForm((prev) => ({ ...prev, doctorId: "" })); }}
                className="input-field !w-auto"
              >
                {clinics.map((c) => (
                  <option key={c.clinicId} value={c.clinicId}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <input
              type="date"
              aria-label="Working date"
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              className="input-field !w-auto"
            />
            {clinicId && (
              <Link to={`/display/${clinicId}`} target="_blank" className="btn-secondary text-xs">
                <Tv className="w-4 h-4" /> Open TV Display
              </Link>
            )}
          </div>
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

        {/* Real Database-Driven KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {[
            { label: "Appointments Today", val: todayStats.appointmentsToday ?? 0, color: "text-navy-900" },
            { label: "Completed", val: todayStats.completedToday ?? 0, color: "text-emerald-600" },
            { label: "Waiting Queue", val: todayStats.waitingToday ?? 0, color: "text-brand-600" },
            { label: "Cancelled", val: todayStats.cancelledToday ?? 0, color: "text-slate-500" },
            { label: "No-Shows", val: todayStats.noShowsToday ?? 0, color: "text-red-600" },
            { label: "Active Doctors", val: todayStats.activeDoctors ?? 0, color: "text-teal-600" },
            { label: "Avg Wait (min)", val: `${todayStats.averageWaitingTimeMinutes ?? 0}m`, color: "text-amber-600" },
          ].map((kpi) => (
            <div key={kpi.label} className="card-surface p-4">
              <p className="text-[11px] font-bold uppercase text-slate-500 truncate">{kpi.label}</p>
              <p className={`text-2xl font-black mt-1 ${kpi.color}`}>{kpi.val}</p>
            </div>
          ))}
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
          {[
            { id: "operations", label: "Appointments & Walk-In Desk", icon: LayoutDashboard },
            { id: "queues", label: "Live Queues", icon: Activity },
            { id: "staff", label: "Doctors & Staff", icon: Users },
            { id: "analytics", label: "Analytics & Trends", icon: BarChart3 },
            ...(isAdmin ? [{ id: "settings", label: "Clinic Settings", icon: Settings }] : []),
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-bold transition ${
                tab === t.id
                  ? "bg-navy-900 text-white"
                  : "bg-white text-slate-600 border border-slate-200 hover:bg-slate-50"
              }`}
            >
              <t.icon className="w-4 h-4" /> {t.label}
            </button>
          ))}
        </div>

        {tab === "operations" ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Walk-in Patient Registration Form */}
            <div className="lg:col-span-4">
              <div className="card-surface p-6">
                <h2 className="text-base font-extrabold text-navy-900 flex items-center gap-2 mb-4">
                  <UserPlus className="w-5 h-5 text-teal-600" /> Register Walk-In Patient
                </h2>
                {clinicDetails && clinicDetails.settings?.allowWalkIns === false ? (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs font-medium text-amber-800">
                    Walk-in patient registrations are currently disabled in Clinic Settings.
                  </div>
                ) : (
                <form onSubmit={handleWalkInSubmit} className="space-y-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Assign Doctor</label>
                    <select
                      required
                      value={walkInForm.doctorId}
                      onChange={(e) => setWalkInForm({ ...walkInForm, doctorId: e.target.value })}
                      className="input-field"
                    >
                      <option value="">Select Doctor</option>
                      {doctors.map((d) => (
                        <option key={d._id} value={d._id} disabled={d.isAvailableToday === false}>
                          {d.userId?.name} ({d.specialization}){d.isAvailableToday === false ? " — Unavailable Today" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Patient Full Name</label>
                    <input
                      required
                      value={walkInForm.patientName}
                      onChange={(e) => setWalkInForm({ ...walkInForm, patientName: e.target.value })}
                      className="input-field"
                      placeholder="Rohan Sharma"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number</label>
                    <input
                      required
                      value={walkInForm.phone}
                      onChange={(e) => setWalkInForm({ ...walkInForm, phone: e.target.value })}
                      className="input-field"
                      placeholder="+91-9876543210"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Email (Optional)</label>
                    <input
                      type="email"
                      value={walkInForm.email}
                      onChange={(e) => setWalkInForm({ ...walkInForm, email: e.target.value })}
                      className="input-field"
                      placeholder="patient@example.com"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Visit Reason</label>
                    <input
                      value={walkInForm.reasonForVisit}
                      onChange={(e) => setWalkInForm({ ...walkInForm, reasonForVisit: e.target.value })}
                      className="input-field"
                      placeholder="Walk-in Consultation"
                    />
                  </div>
                  <button type="submit" disabled={busy || !walkInForm.doctorId} className="btn-teal w-full">
                    Generate Token & Add to Queue
                  </button>
                </form>
                )}
              </div>
            </div>

            {/* Appointments & Check-in Table */}
            <div className="lg:col-span-8">
              <div className="card-surface overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                  <h2 className="text-base font-extrabold text-navy-900">
                    Appointments for {date} ({appointments.length})
                  </h2>
                </div>
                {appointments.length === 0 ? (
                  <p className="p-10 text-center text-sm text-slate-500">
                    No appointments scheduled for {date}.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                        <tr>
                          <th className="px-4 py-3">Token</th>
                          <th className="px-4 py-3">Patient</th>
                          <th className="px-4 py-3">Doctor & Slot</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {appointments.map((apt) => (
                          <tr key={apt._id}>
                            <td className="px-4 py-3 font-mono font-black text-navy-900">
                              #{apt.tokenNumber}
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-bold text-navy-900">{apt.patientId?.name}</p>
                              <p className="text-xs text-slate-500">{apt.patientId?.phone}</p>
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-semibold text-slate-800">{apt.doctorId?.userId?.name}</p>
                              <p className="text-xs text-slate-500">{apt.appointmentSlot}</p>
                            </td>
                            <td className="px-4 py-3">
                              <StatusBadge status={apt.status} />
                            </td>
                            <td className="px-4 py-3 text-right space-x-2">
                              {["BOOKED", "CONFIRMED", "NO_SHOW"].includes(apt.status) && apt.appointmentDate === today && (
                                <button
                                  disabled={busy}
                                  onClick={() => handleCheckIn(apt._id)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-teal-500"
                                >
                                  <UserCheck className="w-3.5 h-3.5" /> Check In
                                </button>
                              )}
                              {["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"].includes(apt.status) && apt.visitType === "SCHEDULED" && (
                                <button
                                  disabled={busy}
                                  onClick={() => setRescheduleApt(apt)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
                                >
                                  <CalendarClock className="w-3.5 h-3.5" /> Reschedule
                                </button>
                              )}
                              {["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"].includes(
                                apt.status
                              ) && (
                                <button
                                  disabled={busy}
                                  onClick={() => window.confirm(`Cancel token #${apt.tokenNumber} for ${apt.patientId?.name}?`) && handleCancelApt(apt._id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1.5 text-xs font-bold text-red-700 hover:bg-red-100"
                                >
                                  <XCircle className="w-3.5 h-3.5" /> Cancel
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : tab === "queues" ? (
          <div className="space-y-6">
            {doctors.length === 0 ? (
              <div className="card-surface p-10 text-center text-sm text-slate-500">
                No doctors in this clinic yet. Add a doctor under "Doctors & Staff".
              </div>
            ) : (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                {doctors.map((d) => (
                  <div key={`${d._id}-${date}`} className="card-surface p-5">
                    <QueueBoard
                      clinicId={clinicId}
                      doctorId={d._id}
                      date={date}
                      today={today}
                      compact
                      title={`${d.userId?.name || "Doctor"} · ${d.specialization}`}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : tab === "staff" ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {isAdmin && (
              <div className="lg:col-span-5">
                <div className="card-surface p-6">
                  <h2 className="text-base font-extrabold text-navy-900 mb-4">Add Doctor or Receptionist</h2>
                  <form onSubmit={handleAddStaff} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Staff Role</label>
                      <select
                        value={staffForm.role}
                        onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}
                        className="input-field"
                      >
                        <option value="DOCTOR">Doctor</option>
                        <option value="RECEPTIONIST">Receptionist</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                        <input
                          required
                          value={staffForm.name}
                          onChange={(e) => setStaffForm({ ...staffForm, name: e.target.value })}
                          className="input-field"
                          placeholder="Dr. Meera Rao"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Phone</label>
                        <input
                          value={staffForm.phone}
                          onChange={(e) => setStaffForm({ ...staffForm, phone: e.target.value })}
                          className="input-field"
                          placeholder="+91-9810011099"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Email</label>
                        <input
                          type="email"
                          required
                          value={staffForm.email}
                          onChange={(e) => setStaffForm({ ...staffForm, email: e.target.value })}
                          className="input-field"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">Initial Password (min 8 chars)</label>
                        <input
                          type="text"
                          required
                          minLength={8}
                          value={staffForm.password}
                          onChange={(e) => setStaffForm({ ...staffForm, password: e.target.value })}
                          className="input-field"
                        />
                      </div>
                    </div>

                    {staffForm.role === "DOCTOR" && (
                      <>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Specialization</label>
                            <input
                              required
                              value={staffForm.specialization}
                              onChange={(e) =>
                                setStaffForm({ ...staffForm, specialization: e.target.value })
                              }
                              className="input-field"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Room Number</label>
                            <input
                              value={staffForm.roomNumber}
                              onChange={(e) => setStaffForm({ ...staffForm, roomNumber: e.target.value })}
                              className="input-field"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Qualification</label>
                            <input
                              value={staffForm.qualification}
                              onChange={(e) =>
                                setStaffForm({ ...staffForm, qualification: e.target.value })
                              }
                              className="input-field"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                              Slot Duration (mins)
                            </label>
                            <input
                              type="number"
                              min={5}
                              max={120}
                              value={staffForm.consultationDurationMinutes}
                              onChange={(e) =>
                                setStaffForm({
                                  ...staffForm,
                                  consultationDurationMinutes: e.target.value,
                                })
                              }
                              className="input-field"
                            />
                          </div>
                        </div>
                      </>
                    )}

                    <button type="submit" disabled={busy} className="btn-primary w-full">
                      Add Staff Account
                    </button>
                  </form>
                </div>
              </div>
            )}

            <div className={isAdmin ? "lg:col-span-7" : "lg:col-span-12"}>
              <div className="card-surface overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="px-5 py-3.5">Staff Member</th>
                      <th className="px-5 py-3.5">Role</th>
                      <th className="px-5 py-3.5">Details</th>
                      {isAdmin && <th className="px-5 py-3.5 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {staff.map((s) => (
                      <tr key={s.staffId}>
                        <td className="px-5 py-3.5">
                          <p className="font-bold text-navy-900">{s.name}</p>
                          <p className="text-xs text-slate-500">{s.email}</p>
                        </td>
                        <td className="px-5 py-3.5">
                          <span className="rounded-full bg-brand-50 px-2.5 py-1 text-xs font-bold text-brand-700">
                            {s.role}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-xs text-slate-600">
                          {s.doctorProfile
                            ? `${s.doctorProfile.specialization} • ${s.doctorProfile.roomNumber}`
                            : s.phone || "Clinic Staff"}
                        </td>
                        {isAdmin && (
                          <td className="px-5 py-3.5 text-right">
                            {s.doctorProfile && (
                              <button
                                disabled={busy}
                                onClick={() => setScheduleDoctor({ ...s.doctorProfile, name: s.name })}
                                className="text-brand-700 hover:text-brand-900 p-1.5"
                                title="Edit schedule"
                                aria-label={`Edit schedule for ${s.name}`}
                              >
                                <CalendarCog className="w-4 h-4" />
                              </button>
                            )}
                            {s.role !== "CLINIC_ADMIN" && (
                              <button
                                disabled={busy}
                                onClick={() => handleRemoveStaff(s)}
                                className="text-red-600 hover:text-red-800 p-1.5"
                                title="Remove Staff"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : tab === "analytics" ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-xs font-bold text-slate-600">From
                <input type="date" className="input-field mt-1" max={rangeEnd} value={rangeStart} onChange={(e) => e.target.value && setRangeStart(e.target.value)} />
              </label>
              <label className="text-xs font-bold text-slate-600">To
                <input type="date" className="input-field mt-1" min={rangeStart} max={today} value={rangeEnd} onChange={(e) => e.target.value && setRangeEnd(e.target.value)} />
              </label>
              <p className="text-xs text-slate-500 pb-2">Figures are calculated from the appointment records in this range.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="card-surface p-5">
                <p className="text-xs font-bold uppercase text-slate-500">Range Total Appointments</p>
                <p className="text-3xl font-black text-navy-900 mt-1">
                  {analytics?.rangeSummary?.totalAppointments ?? 0}
                </p>
              </div>
              <div className="card-surface p-5">
                <p className="text-xs font-bold uppercase text-slate-500">Range Completed</p>
                <p className="text-3xl font-black text-emerald-600 mt-1">
                  {analytics?.rangeSummary?.completedAppointments ?? 0}
                </p>
              </div>
              <div className="card-surface p-5">
                <p className="text-xs font-bold uppercase text-slate-500">Range Cancelled / No-Show</p>
                <p className="text-3xl font-black text-red-600 mt-1">
                  {(analytics?.rangeSummary?.cancelledAppointments ?? 0) +
                    (analytics?.rangeSummary?.noShowAppointments ?? 0)}
                </p>
              </div>
              <div className="card-surface p-5">
                <p className="text-xs font-bold uppercase text-slate-500">Range Avg Wait Time</p>
                <p className="text-3xl font-black text-brand-600 mt-1">
                  {analytics?.rangeSummary?.averageWaitingTimeMinutes ?? 0} mins
                </p>
              </div>
            </div>

            {/* Visual Daily Trend Bars */}
            <div className="card-surface p-6">
              <h3 className="text-base font-extrabold text-navy-900 mb-4">Daily Appointment Volume</h3>
              {!analytics?.dailyTrends?.length ? (
                <p className="text-sm text-slate-500">No appointment records in selected range.</p>
              ) : (
                <div className="space-y-3">
                  {analytics.dailyTrends.map((day) => {
                    const maxVal = Math.max(...analytics.dailyTrends.map((d) => d.total), 1);
                    const pct = Math.round((day.total / maxVal) * 100);
                    return (
                      <div key={day.date} className="space-y-1">
                        <div className="flex justify-between text-xs font-semibold">
                          <span>{day.date}</span>
                          <span>
                            Total: {day.total} (Completed: {day.completed}, Cancelled: {day.cancelled}, No-Show:{" "}
                            {day.noShow})
                          </span>
                        </div>
                        <div className="h-3 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-brand-600 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Doctor-wise Statistics Table */}
            <div className="card-surface overflow-x-auto">
              <div className="px-6 py-4 border-b border-slate-100">
                <h3 className="text-base font-extrabold text-navy-900">Doctor-Wise Performance</h3>
              </div>
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-5 py-3">Doctor</th>
                    <th className="px-5 py-3">Specialization</th>
                    <th className="px-5 py-3">Total</th>
                    <th className="px-5 py-3">Completed</th>
                    <th className="px-5 py-3">No-Show</th>
                    <th className="px-5 py-3">Avg Wait</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(analytics?.doctorStats || []).map((doc) => (
                    <tr key={doc.doctorId}>
                      <td className="px-5 py-3 font-bold text-navy-900">{doc.doctorName}</td>
                      <td className="px-5 py-3 text-xs text-slate-600">{doc.specialization}</td>
                      <td className="px-5 py-3 font-semibold">{doc.total}</td>
                      <td className="px-5 py-3 text-emerald-700 font-bold">{doc.completed}</td>
                      <td className="px-5 py-3 text-red-600 font-semibold">{doc.noShow}</td>
                      <td className="px-5 py-3 font-mono">{doc.avgWaitMinutes}m</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7">
              <div className="card-surface p-6">
                <h2 className="text-base font-extrabold text-navy-900 mb-4">
                  Edit Clinic Profile & Operational Settings
                </h2>
                <form onSubmit={handleUpdateClinic} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Clinic Name</label>
                    <input
                      required
                      value={clinicForm.name}
                      onChange={(e) => setClinicForm({ ...clinicForm, name: e.target.value })}
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Description</label>
                    <textarea
                      rows={2}
                      value={clinicForm.description}
                      onChange={(e) => setClinicForm({ ...clinicForm, description: e.target.value })}
                      className="input-field"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">City</label>
                      <input
                        required
                        value={clinicForm.city}
                        onChange={(e) => setClinicForm({ ...clinicForm, city: e.target.value })}
                        className="input-field"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Phone</label>
                      <input
                        required
                        value={clinicForm.phone}
                        onChange={(e) => setClinicForm({ ...clinicForm, phone: e.target.value })}
                        className="input-field"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Address</label>
                    <input
                      required
                      value={clinicForm.address}
                      onChange={(e) => setClinicForm({ ...clinicForm, address: e.target.value })}
                      className="input-field"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      Specializations (comma-separated)
                    </label>
                    <input
                      value={clinicForm.specializationsText}
                      onChange={(e) =>
                        setClinicForm({ ...clinicForm, specializationsText: e.target.value })
                      }
                      className="input-field"
                    />
                  </div>
                  <div className="space-y-2 pt-2">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={clinicForm.allowWalkIns}
                        onChange={(e) =>
                          setClinicForm({ ...clinicForm, allowWalkIns: e.target.checked })
                        }
                      />
                      Allow Walk-In Patient Registration
                    </label>
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-700">
                      <input
                        type="checkbox"
                        checked={clinicForm.allowDoctorScheduleEdit}
                        onChange={(e) =>
                          setClinicForm({
                            ...clinicForm,
                            allowDoctorScheduleEdit: e.target.checked,
                          })
                        }
                      />
                      Allow Doctors to Edit Their Own Schedules
                    </label>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="block text-xs font-bold text-slate-700">Default consultation length (minutes)
                      <input type="number" min={5} max={120} className="input-field mt-1" value={clinicForm.defaultConsultationMinutes} onChange={(e) => setClinicForm({ ...clinicForm, defaultConsultationMinutes: e.target.value })} />
                    </label>
                    <label className="block text-xs font-bold text-slate-700">Patients can book up to (days ahead)
                      <input type="number" min={1} max={90} className="input-field mt-1" value={clinicForm.maxAdvanceBookingDays} onChange={(e) => setClinicForm({ ...clinicForm, maxAdvanceBookingDays: e.target.value })} />
                    </label>
                  </div>
                  <button type="submit" disabled={busy} className="btn-primary">
                    Save Clinic Configuration
                  </button>
                </form>
              </div>
            </div>

            <div className="lg:col-span-5">
              <div className="card-surface p-6">
                <h2 className="text-base font-extrabold text-navy-900 flex items-center gap-2 mb-4">
                  <Plus className="w-4 h-4 text-teal-600" /> Register Another Clinic Branch
                </h2>
                <form onSubmit={handleCreateNewClinic} className="space-y-3">
                  <input
                    required
                    placeholder="Branch Clinic Name"
                    value={newClinicForm.name}
                    onChange={(e) => setNewClinicForm({ ...newClinicForm, name: e.target.value })}
                    className="input-field"
                  />
                  <input
                    required
                    placeholder="City"
                    value={newClinicForm.city}
                    onChange={(e) => setNewClinicForm({ ...newClinicForm, city: e.target.value })}
                    className="input-field"
                  />
                  <input
                    required
                    placeholder="Address"
                    value={newClinicForm.address}
                    onChange={(e) => setNewClinicForm({ ...newClinicForm, address: e.target.value })}
                    className="input-field"
                  />
                  <input
                    required
                    placeholder="Contact Phone"
                    value={newClinicForm.phone}
                    onChange={(e) => setNewClinicForm({ ...newClinicForm, phone: e.target.value })}
                    className="input-field"
                  />
                  <button type="submit" disabled={busy} className="btn-teal w-full">
                    Create Clinic Branch
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}
      </main>
      {rescheduleApt && (
        <RescheduleModal
          appointment={rescheduleApt}
          onClose={() => setRescheduleApt(null)}
          onDone={(data) => {
            setRescheduleApt(null);
            setToast({ type: "success", message: data.message || "Appointment rescheduled." });
            loadAll();
          }}
        />
      )}
      {scheduleDoctor && (
        <Modal title={`Schedule: ${scheduleDoctor.name}`} wide onClose={() => setScheduleDoctor(null)}>
          <ScheduleEditor
            doctor={scheduleDoctor}
            onCancel={() => setScheduleDoctor(null)}
            onSaved={() => { loadAll(); }}
          />
        </Modal>
      )}
      <Footer />
    </div>
  );
}
