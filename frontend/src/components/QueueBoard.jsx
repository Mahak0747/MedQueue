import { useState, useEffect, useCallback } from "react";
import { Play, CheckCircle2, SkipForward, UserX, PauseCircle, PlayCircle, Clock, Users } from "lucide-react";
import api from "../services/api";
import { useSocket } from "../context/SocketContext";
import { StatusBadge, Toast, Spinner, EmptyState } from "./ui";

/*
 * Live queue for ONE doctor on ONE day, with every queue operation.
 * Used by the doctor dashboard and by the admin/receptionist "Live Queues" tab.
 * Data comes from the API and is kept current by Socket.IO ("queue:staffUpdated").
 */
export default function QueueBoard({ clinicId, doctorId, date, today, title, compact = false }) {
  const { socket } = useSocket();
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState({ type: "", message: "" });
  const [pauseReason, setPauseReason] = useState("");

  const isToday = date === today;
  const base = `/queues/clinic/${clinicId}/doctor/${doctorId}`;

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`${base}?date=${date}`);
      setSnapshot(data.snapshot);
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setLoading(false);
    }
  }, [base, date]);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load]);

  useEffect(() => {
    if (!socket) return;
    const onUpdate = (p) => {
      if (String(p.doctorId) === String(doctorId) && p.date === date) setSnapshot(p.snapshot);
    };
    socket.on("queue:staffUpdated", onUpdate);
    // After a reconnect we may have missed events: refetch
    socket.on("connect", load);
    return () => {
      socket.off("queue:staffUpdated", onUpdate);
      socket.off("connect", load);
    };
  }, [socket, doctorId, date, load]);

  const act = async (endpoint, method = "POST", body = {}) => {
    setBusy(true);
    setToast({ type: "", message: "" });
    try {
      const { data } = await api({ url: `${base}${endpoint}`, method, data: { date, ...body } });
      if (data.snapshot) setSnapshot(data.snapshot);
      setToast({ type: "success", message: data.message });
    } catch (err) {
      setToast({ type: "error", message: err.message });
      load();
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <Spinner label="Loading queue..." />;
  if (!snapshot) return <Toast toast={toast} onClose={() => setToast({ type: "", message: "" })} />;

  const entries = snapshot.entries || [];
  const current = entries.find((e) => e.status === "IN_CONSULTATION");
  const waiting = entries.filter((e) => e.status === "WAITING");
  const finished = entries.filter((e) => ["COMPLETED", "NO_SHOW", "CANCELLED"].includes(e.status));
  const paused = snapshot.status === "PAUSED";
  const disabled = busy || !isToday;
  const doctorOff = snapshot.doctor && snapshot.doctor.isAvailableToday === false;

  return (
    <div className="space-y-4">
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-bold text-slate-900">{title}</h3>
            {snapshot.doctor?.roomNumber && <p className="text-xs text-slate-500">{snapshot.doctor.roomNumber}</p>}
          </div>
          <span className={`rounded-full px-3 py-1 text-xs font-bold ${paused ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}`}>
            {paused ? "PAUSED" : "ACTIVE"}
          </span>
        </div>
      )}
      <Toast toast={toast} onClose={() => setToast({ type: "", message: "" })} />

      {!isToday && (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
          You are viewing {date}. Queue actions are only available for today.
        </p>
      )}
      {doctorOff && isToday && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          This doctor is marked unavailable today, so patients cannot be called.
        </p>
      )}

      <div className="grid grid-cols-3 gap-3 text-center">
        <div className="rounded-xl bg-amber-50 p-3"><p className="text-2xl font-extrabold text-amber-700">{snapshot.stats.waiting}</p><p className="text-xs text-amber-700">Waiting</p></div>
        <div className="rounded-xl bg-teal-50 p-3"><p className="text-2xl font-extrabold text-teal-700">{snapshot.stats.inConsultation}</p><p className="text-xs text-teal-700">In room</p></div>
        <div className="rounded-xl bg-emerald-50 p-3"><p className="text-2xl font-extrabold text-emerald-700">{snapshot.stats.completed}</p><p className="text-xs text-emerald-700">Completed</p></div>
      </div>

      {/* Current patient */}
      <div className="rounded-2xl border border-teal-200 bg-teal-50/60 p-4">
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-teal-700">Now in consultation</p>
        {current ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-3xl font-extrabold text-teal-800">#{current.tokenNumber}</p>
              <p className="font-semibold text-slate-900">{current.patientId?.name || "Patient"}</p>
              <p className="text-xs text-slate-600">{current.appointmentId?.reasonForVisit || "-"}{current.patientId?.phone ? ` · ${current.patientId.phone}` : ""}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button disabled={disabled} className="btn-teal" onClick={() => act("/complete", "POST", { appointmentId: current.appointmentId?._id || current.appointmentId })}>
                <CheckCircle2 className="h-4 w-4" /> Complete
              </button>
              <button disabled={disabled} className="btn-secondary" onClick={() => act("/skip", "POST", { appointmentId: current.appointmentId?._id || current.appointmentId })}>
                <SkipForward className="h-4 w-4" /> Skip
              </button>
              <button disabled={disabled} className="btn-secondary text-rose-700" onClick={() => act("/no-show", "POST", { appointmentId: current.appointmentId?._id || current.appointmentId })}>
                <UserX className="h-4 w-4" /> No-show
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-600">Nobody is in the consultation room.</p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button disabled={disabled || paused || Boolean(current) || waiting.length === 0 || doctorOff} className="btn-primary" onClick={() => act("/call-next")}>
          <Play className="h-4 w-4" /> Call next patient
        </button>
        {paused ? (
          <button disabled={disabled} className="btn-teal" onClick={() => act("/status", "PATCH", { status: "ACTIVE" })}>
            <PlayCircle className="h-4 w-4" /> Resume queue
          </button>
        ) : (
          <>
            <input aria-label="Pause reason" disabled={disabled} value={pauseReason} onChange={(e) => setPauseReason(e.target.value)} placeholder="Pause reason (optional)" className="input-field !w-52" maxLength={120} />
            <button disabled={disabled} className="btn-secondary" onClick={() => { act("/status", "PATCH", { status: "PAUSED", pauseReason }); setPauseReason(""); }}>
              <PauseCircle className="h-4 w-4" /> Pause
            </button>
          </>
        )}
      </div>
      {paused && snapshot.pauseReason && <p className="text-xs text-amber-700">Paused: {snapshot.pauseReason}</p>}

      {/* Waiting list */}
      <div>
        <h4 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-slate-800"><Users className="h-4 w-4" /> Waiting ({waiting.length})</h4>
        {waiting.length === 0 ? (
          <EmptyState title="No patients are waiting" hint="Patients appear here after check-in or walk-in registration." />
        ) : (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
            {waiting.map((e, i) => (
              <li key={String(e.appointmentId?._id || e.appointmentId)} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 font-bold text-slate-700">#{e.tokenNumber}</span>
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{e.patientId?.name || "Patient"} {e.visitType === "WALK_IN" && <span className="ml-1 rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">WALK-IN</span>}</p>
                    <p className="flex items-center gap-1 text-xs text-slate-500"><Clock className="h-3 w-3" /> {i === 0 ? "Next" : `${e.patientsAhead} ahead`} · ~{e.estimatedWaitMinutes ?? "-"} min</p>
                  </div>
                </div>
                {!compact && (
                  <div className="flex gap-1.5">
                    <button disabled={disabled} className="btn-secondary !px-3 !py-1.5 text-xs" onClick={() => act("/skip", "POST", { appointmentId: e.appointmentId?._id || e.appointmentId })}>Skip</button>
                    <button disabled={disabled} className="btn-secondary !px-3 !py-1.5 text-xs text-rose-700" onClick={() => act("/no-show", "POST", { appointmentId: e.appointmentId?._id || e.appointmentId })}>No-show</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      {finished.length > 0 && (
        <details className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">Finished today ({finished.length})</summary>
          <ul className="mt-2 divide-y divide-slate-100">
            {finished.map((e) => (
              <li key={String(e.appointmentId?._id || e.appointmentId)} className="flex items-center justify-between py-2 text-sm">
                <span>#{e.tokenNumber} · {e.patientId?.name || "Patient"}</span>
                <StatusBadge status={e.status} />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
