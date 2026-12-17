import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../services/api";
import { useSocket } from "../context/SocketContext";

/*
 * Landing-page widget. Shows the REAL public queue (token numbers only) of the busiest doctor of the
 * first listed clinic. If nothing is set up yet, it says so instead of showing made-up numbers.
 */
export default function LiveQueuePreview() {
  const { socket } = useSocket();
  const [state, setState] = useState({ loading: true, clinic: null, queue: null, error: "" });

  const load = async () => {
    try {
      const { data: list } = await api.get("/clinics");
      const clinic = list.clinics?.[0];
      if (!clinic) return setState({ loading: false, clinic: null, queue: null, error: "" });
      const { data } = await api.get(`/queues/public/${clinic._id}`);
      const queue = [...(data.queues || [])].sort((a, b) => b.waitingCount + (b.nowServing ? 1 : 0) - (a.waitingCount + (a.nowServing ? 1 : 0)))[0] || null;
      setState({ loading: false, clinic: { id: clinic._id, name: data.clinic.name }, queue, error: "" });
    } catch (err) {
      setState({ loading: false, clinic: null, queue: null, error: err.message });
    }
  };

  useEffect(() => {
    load();
  }, []);

  useEffect(() => {
    if (!socket || !state.clinic) return;
    socket.emit("join:publicQueue", { clinicId: state.clinic.id });
    const onUpdate = ({ publicDisplay }) => {
      if (publicDisplay && state.queue && publicDisplay.doctorId === state.queue.doctorId) {
        setState((s) => ({ ...s, queue: publicDisplay }));
      }
    };
    socket.on("queue:publicUpdated", onUpdate);
    return () => socket.off("queue:publicUpdated", onUpdate);
  }, [socket, state.clinic, state.queue?.doctorId]);

  const { loading, clinic, queue, error } = state;
  const paused = queue?.queueStatus === "PAUSED";

  return (
    <div className="rounded-3xl bg-white text-slate-900 p-6 sm:p-8 shadow-2xl border border-slate-200">
      <div className="flex items-center justify-between border-b border-slate-100 pb-4 mb-5">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-teal-600">Live queue</p>
          <h3 className="text-lg font-extrabold text-navy-900">{clinic?.name || "MedQueue"}</h3>
          {queue && <p className="text-xs text-slate-500">{queue.doctorName} · {queue.roomNumber}</p>}
        </div>
        {queue && (
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${paused ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"}`}>
            <span className={`h-2 w-2 rounded-full animate-pulse ${paused ? "bg-amber-500" : "bg-emerald-500"}`} /> {paused ? "PAUSED" : "ACTIVE"}
          </span>
        )}
      </div>

      {loading ? (
        <p className="py-10 text-center text-sm text-slate-500">Loading live queue...</p>
      ) : error ? (
        <p className="py-10 text-center text-sm text-slate-500">The live queue is unavailable right now ({error}).</p>
      ) : !queue ? (
        <p className="py-10 text-center text-sm text-slate-500">No clinics or doctors have been set up yet. Register a clinic to see a live queue here.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 mb-5">
            <div className="rounded-2xl bg-navy-900 text-white p-4 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-300">Now serving</p>
              <p className="text-4xl font-extrabold mt-1">{queue.nowServing || "--"}</p>
            </div>
            <div className="rounded-2xl bg-brand-50 border border-brand-100 p-4 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-brand-700">Next token</p>
              <p className="text-4xl font-extrabold text-navy-900 mt-1">{queue.nextToken || "--"}</p>
            </div>
          </div>
          <div className="space-y-2 text-sm">
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5">
              <span className="font-semibold text-slate-700">Waiting</span>
              <span className="font-bold text-amber-700">{queue.waitingCount}</span>
            </div>
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5">
              <span className="font-semibold text-slate-700">Completed today</span>
              <span className="font-bold text-emerald-700">{queue.completedCount}</span>
            </div>
          </div>
          <Link to={`/display/${clinic.id}`} className="mt-4 block text-center text-xs font-bold text-brand-700 hover:underline">Open full reception display</Link>
        </>
      )}
    </div>
  );
}
