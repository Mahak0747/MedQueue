import { useState, useEffect, useCallback } from "react";
import { Calendar, Users, Sliders, Stethoscope, Ban, Trash2, Plus } from "lucide-react";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useSocket } from "../context/SocketContext";
import { useClinicToday, addDays, formatDate } from "../utils/clock";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import QueueBoard from "../components/QueueBoard";
import ScheduleEditor from "../components/ScheduleEditor";
import { StatusBadge, Toast, Spinner, EmptyState } from "../components/ui";

const TABS = [
  { id: "queue", label: "Live queue", icon: Users },
  { id: "appointments", label: "Appointments", icon: Calendar },
  { id: "schedule", label: "Availability & schedule", icon: Sliders },
];

function BlockedSlots({ doctor, today, onChanged }) {
  const [date, setDate] = useState(addDays(today, 1));
  const [slots, setSlots] = useState([]);
  const [slot, setSlot] = useState("");
  const [reason, setReason] = useState("");
  const [toast, setToast] = useState({ type: "", message: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get(`/appointments/slots/${doctor._id}?date=${date}`)
      .then(({ data }) => { setSlots((data.slots || []).filter((s) => s.isAvailable)); setSlot(""); })
      .catch(() => setSlots([]));
  }, [doctor._id, date, doctor.blockedSlots]);

  const upcoming = (doctor.blockedSlots || []).filter((b) => b.date >= today).sort((a, b) => (a.date + a.slot).localeCompare(b.date + b.slot));

  const save = async (blockedSlots, okMessage) => {
    setBusy(true);
    try {
      await api.put(`/doctors/${doctor._id}`, { blockedSlots });
      setToast({ type: "success", message: okMessage });
      await onChanged();
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card-surface p-5">
      <h3 className="mb-1 flex items-center gap-2 font-bold text-slate-900"><Ban className="h-4 w-4" /> Block individual slots</h3>
      <p className="mb-3 text-xs text-slate-500">Use this for meetings, procedures or time off. Blocked slots cannot be booked by patients. Slots that already have a booking cannot be blocked.</p>
      <Toast toast={toast} onClose={() => setToast({ type: "", message: "" })} />
      <div className="grid gap-3 sm:grid-cols-4">
        <input type="date" aria-label="Date to block" className="input-field" min={today} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        <select aria-label="Slot to block" className="input-field" value={slot} onChange={(e) => setSlot(e.target.value)}>
          <option value="">{slots.length ? "Choose a free slot" : "No free slots that day"}</option>
          {slots.map((s) => <option key={s.slot} value={s.slot}>{s.slot}</option>)}
        </select>
        <input className="input-field" placeholder="Reason (optional)" maxLength={120} value={reason} onChange={(e) => setReason(e.target.value)} />
        <button className="btn-primary" disabled={!slot || busy}
          onClick={() => save([...(doctor.blockedSlots || []), { date, slot, reason }], `Blocked ${slot} on ${date}.`).then(() => { setReason(""); })}>
          <Plus className="h-4 w-4" /> Block
        </button>
      </div>
      {upcoming.length > 0 && (
        <ul className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
          {upcoming.map((b) => (
            <li key={b.date + b.slot} className="flex items-center justify-between px-3 py-2">
              <span><strong>{formatDate(b.date)}</strong> · {b.slot}{b.reason ? ` · ${b.reason}` : ""}</span>
              <button aria-label="Remove block" disabled={busy} className="text-rose-600 hover:text-rose-800"
                onClick={() => save((doctor.blockedSlots || []).filter((x) => !(x.date === b.date && x.slot === b.slot)), "Block removed.")}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function DoctorDashboard() {
  const { user, refreshUser } = useAuth();
  const { socket } = useSocket();
  const today = useClinicToday();

  const profiles = user?.doctorProfiles || [];
  const [selectedProfileId, setSelectedProfileId] = useState(profiles[0]?._id || "");
  const activeProfile = profiles.find((p) => p._id === selectedProfileId) || profiles[0] || null;
  const clinicId = activeProfile?.clinicId?._id || activeProfile?.clinicId;
  const doctorId = activeProfile?._id;

  const [tab, setTab] = useState("queue");
  const [date, setDate] = useState("");
  const [appointments, setAppointments] = useState(null);
  const [aptDateFilter, setAptDateFilter] = useState("today");
  const [toast, setToast] = useState({ type: "", message: "" });
  const [availBusy, setAvailBusy] = useState(false);

  useEffect(() => { if (today && !date) setDate(today); }, [today, date]);

  const loadAppointments = useCallback(async () => {
    if (!clinicId || !doctorId) return;
    try {
      const qs = aptDateFilter === "today" ? `&date=${today}` : "";
      const { data } = await api.get(`/appointments/clinic/${clinicId}?doctorId=${doctorId}${qs}&limit=200`);
      setAppointments(data.appointments || []);
    } catch (err) {
      setToast({ type: "error", message: err.message });
      setAppointments([]);
    }
  }, [clinicId, doctorId, aptDateFilter, today]);

  useEffect(() => { if (tab === "appointments") loadAppointments(); }, [tab, loadAppointments]);

  // Keep the appointment list current when the queue changes
  useEffect(() => {
    if (!socket || tab !== "appointments") return;
    const h = () => loadAppointments();
    socket.on("queue:staffUpdated", h);
    return () => socket.off("queue:staffUpdated", h);
  }, [socket, tab, loadAppointments]);

  const toggleAvailability = async () => {
    setAvailBusy(true);
    try {
      await api.put(`/doctors/${doctorId}`, { isAvailableToday: !(activeProfile.isAvailableToday ?? true) });
      await refreshUser();
      setToast({ type: "success", message: activeProfile.isAvailableToday === false ? "You are available for consultations again." : "Marked unavailable for today. This resets automatically tomorrow." });
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setAvailBusy(false);
    }
  };

  if (!activeProfile) {
    return (
      <div className="min-h-screen bg-slate-50">
        <Navbar />
        <main className="mx-auto max-w-3xl px-4 py-16">
          <EmptyState title="No active doctor profile" hint="Your account is not linked to an active clinic. Ask your clinic administrator to add you as a doctor." />
        </main>
      </div>
    );
  }

  const available = activeProfile.isAvailableToday ?? true;

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />
      <main className="mx-auto max-w-5xl px-4 py-6">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 text-2xl font-extrabold text-slate-900"><Stethoscope className="h-6 w-6 text-brand-600" /> {user.name}</h1>
            <p className="text-sm text-slate-500">{activeProfile.specialization} · {activeProfile.clinicId?.name} · {activeProfile.roomNumber}</p>
          </div>
          <div className="flex items-center gap-2">
            {profiles.length > 1 && (
              <select aria-label="Clinic" className="input-field !w-56" value={activeProfile._id} onChange={(e) => setSelectedProfileId(e.target.value)}>
                {profiles.map((p) => <option key={p._id} value={p._id}>{p.clinicId?.name}</option>)}
              </select>
            )}
            <button onClick={toggleAvailability} disabled={availBusy} className={available ? "btn-secondary" : "btn-teal"}>
              {available ? "Mark unavailable today" : "Mark available again"}
            </button>
          </div>
        </header>

        <Toast toast={toast} onClose={() => setToast({ type: "", message: "" })} />
        {!available && <p className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">You are marked unavailable today: patients cannot book today's slots or be called. This switches back on automatically tomorrow.</p>}

        <nav className="mb-5 flex gap-1 overflow-x-auto rounded-xl bg-white p-1 shadow-sm ring-1 ring-slate-200" aria-label="Doctor sections">
          {TABS.map(({ id, label, icon: Icon }) => (
            <button key={id} onClick={() => setTab(id)} className={`flex items-center gap-2 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition ${tab === id ? "bg-brand-600 text-white" : "text-slate-600 hover:bg-slate-100"}`}>
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </nav>

        {tab === "queue" && (
          <section className="card-surface p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold text-slate-900">Live queue</h2>
              <label className="flex items-center gap-2 text-sm text-slate-600">Day
                <input type="date" className="input-field !w-40 !py-1.5" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
                {date !== today && <button className="btn-secondary !px-3 !py-1.5 text-xs" onClick={() => setDate(today)}>Today</button>}
              </label>
            </div>
            {date && <QueueBoard key={`${doctorId}-${date}`} clinicId={clinicId} doctorId={doctorId} date={date} today={today} />}
          </section>
        )}

        {tab === "appointments" && (
          <section className="card-surface p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-bold text-slate-900">My appointments</h2>
              <div className="flex rounded-lg bg-slate-100 p-1 text-xs font-semibold">
                {[["today", "Today"], ["all", "Recent & upcoming"]].map(([v, l]) => (
                  <button key={v} onClick={() => { setAppointments(null); setAptDateFilter(v); }} className={`rounded-md px-3 py-1.5 ${aptDateFilter === v ? "bg-white shadow text-slate-900" : "text-slate-500"}`}>{l}</button>
                ))}
              </div>
            </div>
            {appointments === null ? <Spinner /> : appointments.length === 0 ? (
              <EmptyState title="No appointments found" hint={aptDateFilter === "today" ? "Nothing is booked for today yet." : "No appointments on record."} />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2 pr-3">Date</th><th className="pr-3">Slot</th><th className="pr-3">Token</th><th className="pr-3">Patient</th><th className="pr-3">Reason</th><th>Status</th></tr></thead>
                  <tbody className="divide-y divide-slate-100">
                    {appointments.map((a) => (
                      <tr key={a._id}>
                        <td className="py-2 pr-3 whitespace-nowrap">{formatDate(a.appointmentDate, { day: "numeric", month: "short" })}</td>
                        <td className="pr-3 whitespace-nowrap">{a.appointmentSlot}</td>
                        <td className="pr-3 font-bold">#{a.tokenNumber}</td>
                        <td className="pr-3"><p className="font-medium text-slate-900">{a.patientId?.name}</p><p className="text-xs text-slate-500">{a.patientId?.phone}</p></td>
                        <td className="pr-3 text-slate-600">{a.reasonForVisit}</td>
                        <td><StatusBadge status={a.status} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {tab === "schedule" && (
          <div className="space-y-5">
            <section className="card-surface p-5">
              <h2 className="mb-1 font-bold text-slate-900">Weekly schedule</h2>
              <p className="mb-4 text-xs text-slate-500">Patients can only book inside these hours. Changing the slot length re-cuts future slots; existing bookings are kept and flagged if they no longer fit.</p>
              <ScheduleEditor doctor={activeProfile} showAvailabilityToggle={false} onSaved={refreshUser} />
            </section>
            <BlockedSlots doctor={activeProfile} today={today} onChanged={refreshUser} />
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
