import { useState, useEffect } from "react";
import { Save } from "lucide-react";
import api from "../services/api";
import { Toast } from "./ui";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const normalize = (schedule = []) =>
  DAYS.map((day) => {
    const row = schedule.find((r) => r.day === day);
    return row
      ? { day, isAvailable: Boolean(row.isAvailable), startTime: row.startTime, endTime: row.endTime, slotDurationMinutes: row.slotDurationMinutes || 15 }
      : { day, isAvailable: false, startTime: "09:00", endTime: "17:00", slotDurationMinutes: 15 };
  });

/*
 * Edits one doctor's weekly schedule, room and consultation length via PUT /doctors/:id.
 * Doctors use it on their own profile; clinic admins use it for any doctor of their clinic.
 */
export default function ScheduleEditor({ doctor, onSaved, onCancel, showAvailabilityToggle = true }) {
  const [rows, setRows] = useState(normalize(doctor?.schedule));
  const [room, setRoom] = useState(doctor?.roomNumber || "");
  const [duration, setDuration] = useState(doctor?.consultationDurationMinutes || 15);
  const [availableToday, setAvailableToday] = useState(doctor?.isAvailableToday ?? true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState({ type: "", message: "" });

  useEffect(() => {
    setRows(normalize(doctor?.schedule));
    setRoom(doctor?.roomNumber || "");
    setDuration(doctor?.consultationDurationMinutes || 15);
    setAvailableToday(doctor?.isAvailableToday ?? true);
  }, [doctor]);

  const update = (i, patch) => setRows((rs) => rs.map((r, idx) => (idx === i ? { ...r, ...patch } : r)));
  const setAllSlotLength = (v) => setRows((rs) => rs.map((r) => ({ ...r, slotDurationMinutes: Number(v) })));

  const save = async (e) => {
    e.preventDefault();
    for (const r of rows) {
      if (r.isAvailable && r.startTime >= r.endTime) {
        setToast({ type: "error", message: `${r.day}: end time must be after start time.` });
        return;
      }
    }
    if (!room.trim()) {
      setToast({ type: "error", message: "Room number is required." });
      return;
    }
    setSaving(true);
    try {
      const { data } = await api.put(`/doctors/${doctor._id}`, {
        schedule: rows.map((r) => ({ ...r, slotDurationMinutes: Number(r.slotDurationMinutes) })),
        roomNumber: room.trim(),
        consultationDurationMinutes: Number(duration),
        ...(showAvailabilityToggle ? { isAvailableToday: availableToday } : {}),
      });
      setToast({ type: "success", message: data.message });
      onSaved?.(data);
    } catch (err) {
      setToast({ type: "error", message: err.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-4">
      <Toast toast={toast} onClose={() => setToast({ type: "", message: "" })} />
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium text-slate-700">Room
          <input className="input-field mt-1" value={room} onChange={(e) => setRoom(e.target.value)} maxLength={40} />
        </label>
        <label className="text-sm font-medium text-slate-700">Avg. consultation (min)
          <input type="number" min={5} max={120} className="input-field mt-1" value={duration} onChange={(e) => setDuration(e.target.value)} />
        </label>
        <label className="text-sm font-medium text-slate-700">Appointment slot length
          <select className="input-field mt-1" value={rows.find((r) => r.isAvailable)?.slotDurationMinutes || 15} onChange={(e) => setAllSlotLength(e.target.value)}>
            {[10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m} minutes</option>)}
          </select>
        </label>
      </div>
      {showAvailabilityToggle && (
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" checked={availableToday} onChange={(e) => setAvailableToday(e.target.checked)} className="h-4 w-4 rounded" />
          Available for consultations today (switches back on automatically tomorrow)
        </label>
      )}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500">
            <tr><th className="px-3 py-2">Day</th><th className="px-3 py-2">Working</th><th className="px-3 py-2">From</th><th className="px-3 py-2">To</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r, i) => (
              <tr key={r.day} className={r.isAvailable ? "" : "bg-slate-50/60 text-slate-400"}>
                <td className="px-3 py-2 font-medium">{r.day}</td>
                <td className="px-3 py-2"><input aria-label={`${r.day} working`} type="checkbox" checked={r.isAvailable} onChange={(e) => update(i, { isAvailable: e.target.checked })} className="h-4 w-4 rounded" /></td>
                <td className="px-3 py-2"><input aria-label={`${r.day} start`} type="time" disabled={!r.isAvailable} value={r.startTime} onChange={(e) => update(i, { startTime: e.target.value })} className="input-field !w-32 !py-1.5" /></td>
                <td className="px-3 py-2"><input aria-label={`${r.day} end`} type="time" disabled={!r.isAvailable} value={r.endTime} onChange={(e) => update(i, { endTime: e.target.value })} className="input-field !w-32 !py-1.5" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end gap-2">
        {onCancel && <button type="button" className="btn-secondary" onClick={onCancel}>Close</button>}
        <button type="submit" disabled={saving} className="btn-primary"><Save className="h-4 w-4" /> {saving ? "Saving..." : "Save schedule"}</button>
      </div>
    </form>
  );
}
