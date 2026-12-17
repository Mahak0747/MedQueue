import { useEffect, useState } from "react";
import api from "../services/api";

// Calendar helpers. "Today" comes from the server (clinic time zone) so the UI and API always agree.
export const localDateStr = (d = new Date()) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export const addDays = (dateStr, n) => {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().split("T")[0];
};

export const formatDate = (dateStr, opts = { weekday: "short", day: "numeric", month: "short", year: "numeric" }) => {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });
};

let todayPromise = null;
export const fetchClinicToday = () => {
  if (!todayPromise) {
    todayPromise = api
      .get("/health")
      .then(({ data }) => data.today || localDateStr())
      .catch(() => localDateStr());
  }
  return todayPromise;
};

// Returns the clinic's "today" (starts with the browser date, corrected as soon as the server answers).
export const useClinicToday = () => {
  const [today, setToday] = useState(localDateStr());
  useEffect(() => {
    let alive = true;
    fetchClinicToday().then((t) => alive && setToday(t));
    return () => {
      alive = false;
    };
  }, []);
  return today;
};

export const statusStyles = {
  BOOKED: "bg-blue-50 text-blue-700 border-blue-200",
  CONFIRMED: "bg-blue-50 text-blue-700 border-blue-200",
  CHECKED_IN: "bg-amber-50 text-amber-700 border-amber-200",
  IN_QUEUE: "bg-amber-50 text-amber-700 border-amber-200",
  WAITING: "bg-amber-50 text-amber-700 border-amber-200",
  IN_CONSULTATION: "bg-teal-50 text-teal-700 border-teal-200",
  COMPLETED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  CANCELLED: "bg-slate-100 text-slate-600 border-slate-200",
  NO_SHOW: "bg-rose-50 text-rose-700 border-rose-200",
};

export const statusLabel = (s) => (s || "").replace(/_/g, " ");
