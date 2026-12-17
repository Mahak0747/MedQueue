import { useState, useEffect, useCallback, useRef } from "react";
import { useParams } from "react-router-dom";
import { Activity, Clock, AlertTriangle, RefreshCw } from "lucide-react";
import api from "../services/api";
import { useSocket } from "../context/SocketContext";

export default function ReceptionDisplayPage() {
  const { clinicId } = useParams();
  const { socket, connected } = useSocket();
  const [clinic, setClinic] = useState(null);
  const [queues, setQueues] = useState([]);
  const [now, setNow] = useState(new Date());
  const [error, setError] = useState("");
  const displayDate = useRef("");

  const fetchDisplay = useCallback(async () => {
    try {
      const { data } = await api.get(`/queues/public/${clinicId}`);
      setClinic(data.clinic);
      displayDate.current = data.date;
      setQueues(data.queues || []);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  }, [clinicId]);

  useEffect(() => {
    fetchDisplay();
    const clockTimer = setInterval(() => setNow(new Date()), 1000);
    // A wall display runs for days: re-sync every minute (also rolls over to the new day after midnight)
    const syncTimer = setInterval(fetchDisplay, 60000);
    return () => {
      clearInterval(clockTimer);
      clearInterval(syncTimer);
    };
  }, [fetchDisplay]);

  useEffect(() => {
    if (!socket || !clinicId) return;
    socket.emit("join:publicQueue", { clinicId });

    const handlePublicUpdate = ({ publicDisplay }) => {
      if (!publicDisplay || (displayDate.current && publicDisplay.date !== displayDate.current)) return;
      setQueues((prev) => {
        const idx = prev.findIndex((q) => q.doctorId === publicDisplay.doctorId);
        if (idx === -1) return [...prev, publicDisplay];
        const updated = [...prev];
        updated[idx] = publicDisplay;
        return updated;
      });
    };

    const handleReconnect = () => {
      socket.emit("join:publicQueue", { clinicId });
      fetchDisplay();
    };

    socket.on("queue:publicUpdated", handlePublicUpdate);
    socket.on("connect", handleReconnect);

    return () => {
      socket.emit("leave:publicQueue", { clinicId });
      socket.off("queue:publicUpdated", handlePublicUpdate);
      socket.off("connect", handleReconnect);
    };
  }, [socket, clinicId, fetchDisplay]);

  return (
    <div className="min-h-screen bg-navy-900 text-white flex flex-col justify-between p-6 sm:p-10 select-none">
      {/* Top TV Header */}
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-navy-700 pb-6">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-2xl bg-teal-500/20 border border-teal-400/40 flex items-center justify-center text-teal-400">
            <Activity className="w-8 h-8" />
          </div>
          <div>
            <p className="text-xs font-bold uppercase tracking-widest text-teal-400">
              MedQueue Live Token Board
            </p>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight">
              {clinic?.name || "Clinic Waiting Display"}
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-6">
          <div className="text-right">
            <p className="text-2xl sm:text-3xl font-extrabold font-mono text-white">
              {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </p>
            <p className="text-xs text-slate-400">
              {now.toLocaleDateString([], { weekday: "long", year: "numeric", month: "short", day: "numeric" })}
            </p>
          </div>
          <button
            onClick={fetchDisplay}
            className="rounded-xl bg-navy-800 border border-navy-700 p-3 text-slate-300 hover:text-white"
            title="Refresh Board"
          >
            <RefreshCw className={`w-5 h-5 ${connected ? "text-teal-400" : "text-amber-400"}`} />
          </button>
        </div>
      </header>

      {error && (
        <div className="my-6 rounded-2xl bg-red-900/40 border border-red-500/50 p-4 text-red-200 text-sm">
          {error}
        </div>
      )}

      {/* Doctor Queue Boards */}
      <main className="my-8 flex-1 grid grid-cols-1 lg:grid-cols-2 gap-8">
        {queues.length === 0 ? (
          <div className="col-span-full flex items-center justify-center rounded-3xl bg-navy-800/60 border border-navy-700 p-12 text-center">
            <p className="text-xl text-slate-400">No active doctor queues configured for today.</p>
          </div>
        ) : (
          queues.map((q) => (
            <div
              key={q.doctorId}
              className="rounded-3xl bg-navy-800 border border-navy-700 p-6 sm:p-8 flex flex-col justify-between shadow-2xl"
            >
              <div>
                <div className="flex items-start justify-between gap-4 border-b border-navy-700 pb-4">
                  <div>
                    <h2 className="text-2xl sm:text-3xl font-extrabold text-white">{q.doctorName}</h2>
                    <p className="text-sm sm:text-base font-semibold text-teal-400 mt-1">
                      {q.specialization} • {q.roomNumber}
                    </p>
                  </div>
                  <span
                    className={`rounded-full px-4 py-1.5 text-xs sm:text-sm font-extrabold uppercase tracking-wider ${
                      q.queueStatus === "PAUSED"
                        ? "bg-amber-500/20 text-amber-300 border border-amber-400/40"
                        : "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
                    }`}
                  >
                    {q.queueStatus}
                  </span>
                </div>

                {q.queueStatus === "PAUSED" && (
                  <div className="mt-4 flex items-center gap-2 rounded-xl bg-amber-500/15 border border-amber-400/30 px-4 py-2.5 text-amber-200 text-sm">
                    <AlertTriangle className="w-5 h-5 shrink-0" />
                    <span>Queue Paused: {q.pauseReason || "Doctor will resume shortly"}</span>
                  </div>
                )}

                {/* Huge Token Callout */}
                <div className="grid grid-cols-2 gap-5 my-6">
                  <div className="rounded-2xl bg-teal-600 p-6 text-center shadow-lg">
                    <p className="text-xs sm:text-sm font-extrabold uppercase tracking-widest text-teal-100">
                      NOW SERVING
                    </p>
                    <p className="text-5xl sm:text-7xl font-black tracking-tight text-white mt-2">
                      {q.nowServing || "---"}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-navy-900 border border-navy-700 p-6 text-center">
                    <p className="text-xs sm:text-sm font-extrabold uppercase tracking-widest text-brand-100">
                      NEXT TOKEN
                    </p>
                    <p className="text-5xl sm:text-7xl font-black tracking-tight text-teal-400 mt-2">
                      {q.nextToken || "---"}
                    </p>
                  </div>
                </div>
              </div>

              {/* Waiting Tokens Strip */}
              <div className="rounded-2xl bg-navy-900/90 border border-navy-700 p-4">
                <div className="flex items-center justify-between text-xs uppercase tracking-wider text-slate-400 mb-2.5">
                  <span>Waiting Queue ({q.waitingCount})</span>
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" /> Est. Wait ~{q.estimatedWaitPerNewPatientMinutes} mins
                  </span>
                </div>
                {q.waitingTokens?.length > 0 ? (
                  <div className="flex flex-wrap gap-2.5">
                    {q.waitingTokens.map((tok) => (
                      <span
                        key={tok}
                        className="rounded-xl bg-navy-800 border border-navy-600 px-4 py-2 text-lg sm:text-xl font-extrabold text-white"
                      >
                        {tok}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-slate-500">No tokens currently waiting.</p>
                )}
              </div>
            </div>
          ))
        )}
      </main>

      <footer className="border-t border-navy-800 pt-4 flex items-center justify-between text-xs text-slate-400">
        <span>Please proceed to the consultation room when your token number is called.</span>
        <span>Privacy Protected • Token Numbers Only</span>
      </footer>
    </div>
  );
}
