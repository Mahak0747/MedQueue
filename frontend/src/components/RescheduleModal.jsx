import { useState, useEffect } from "react";
import api from "../services/api";
import { useClinicToday, addDays, formatDate } from "../utils/clock";
import { Modal, Toast, Spinner } from "./ui";

// Pick a new date and an available slot for an existing appointment, then PATCH /appointments/:id/reschedule
export default function RescheduleModal({ appointment, onClose, onDone }) {
  const today = useClinicToday();
  const doctorId = appointment.doctorId?._id || appointment.doctorId;
  const [date, setDate] = useState(appointment.appointmentDate);
  const [slots, setSlots] = useState(null);
  const [message, setMessage] = useState("");
  const [slot, setSlot] = useState("");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState({ type: "", message: "" });

  useEffect(() => {
    let alive = true;
    setSlots(null);
    setSlot("");
    api
      .get(`/appointments/slots/${doctorId}?date=${date}`)
      .then(({ data }) => {
        if (!alive) return;
        setSlots(data.slots || []);
        setMessage(data.message || "");
      })
      .catch((err) => alive && (setSlots([]), setToast({ type: "error", message: err.message })));
    return () => { alive = false; };
  }, [doctorId, date]);

  const submit = async () => {
    setSaving(true);
    try {
      const { data } = await api.patch(`/appointments/${appointment._id}/reschedule`, { appointmentDate: date, appointmentSlot: slot });
      onDone?.(data);
    } catch (err) {
      setToast({ type: "error", message: err.message });
      // the slot may have just been taken: refresh the list
      api.get(`/appointments/slots/${doctorId}?date=${date}`).then(({ data }) => setSlots(data.slots || [])).catch(() => {});
      setSlot("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title="Reschedule appointment" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">
        Currently {formatDate(appointment.appointmentDate)}, {appointment.appointmentSlot} (Token #{appointment.tokenNumber}). A new token is issued only if the date changes.
      </p>
      <Toast toast={toast} onClose={() => setToast({ type: "", message: "" })} />
      <label className="text-sm font-medium text-slate-700">New date
        <input type="date" className="input-field mt-1" min={today} max={addDays(today, 90)} value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </label>
      <div className="mt-4">
        {slots === null ? (
          <Spinner label="Loading slots..." />
        ) : slots.length === 0 ? (
          <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">{message || "No slots on this day."}</p>
        ) : (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {slots.map((s) => (
              <button key={s.slot} type="button" disabled={!s.isAvailable} onClick={() => setSlot(s.slot)}
                className={`rounded-lg border px-2 py-2 text-xs font-semibold transition ${slot === s.slot ? "border-brand-600 bg-brand-600 text-white" : s.isAvailable ? "border-slate-300 bg-white text-slate-700 hover:border-brand-500" : "cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300 line-through"}`}
                title={s.isAvailable ? "Available" : s.reason}>
                {s.slot.split(" - ")[0]}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="mt-5 flex justify-end gap-2">
        <button className="btn-secondary" onClick={onClose}>Keep current</button>
        <button className="btn-primary" disabled={!slot || saving} onClick={submit}>{saving ? "Rescheduling..." : "Confirm new time"}</button>
      </div>
    </Modal>
  );
}
