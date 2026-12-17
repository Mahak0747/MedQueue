import { HttpError } from "./httpError.js";

// All "calendar day" logic (today, slot times, queue dates) is evaluated in the clinic time zone,
// NOT in UTC and NOT in the server's OS time zone. Configure with APP_TIMEZONE (IANA name).
export const getTimezone = () => process.env.APP_TIMEZONE || "Asia/Kolkata";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const SLOT_RE = /^([01]\d|2[0-3]):[0-5]\d - ([01]\d|2[0-3]):[0-5]\d$/;

export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const isValidTime = (value) => typeof value === "string" && TIME_RE.test(value);
export const isValidSlotString = (value) => typeof value === "string" && SLOT_RE.test(value);

const isRealCalendarDate = (dateStr) => {
  if (!DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};

export const isValidDateStr = (value) => typeof value === "string" && isRealCalendarDate(value);

// Current wall-clock parts in the clinic time zone.
const nowParts = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: getTimezone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return {
    dateStr: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
};

export const todayStr = (date = new Date()) => nowParts(date).dateStr;
export const nowMinutes = (date = new Date()) => nowParts(date).minutes;

// Returns a validated YYYY-MM-DD string. No argument => today (clinic time zone).
// Invalid input throws a 400 HttpError (instead of a generic 500).
export const normalizeDateStr = (dateInput) => {
  if (dateInput === undefined || dateInput === null || dateInput === "") {
    return todayStr();
  }
  if (typeof dateInput === "string" && isRealCalendarDate(dateInput)) {
    return dateInput;
  }
  throw new HttpError(400, "Invalid date. Expected a real calendar date in YYYY-MM-DD format.");
};

export const addDaysToDateStr = (dateStr, days) => {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().split("T")[0];
};

export const daysBetween = (fromStr, toStr) => {
  const [y1, m1, d1] = fromStr.split("-").map(Number);
  const [y2, m2, d2] = toStr.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
};

export const getDayOfWeek = (dateStr) => {
  const [y, m, d] = dateStr.split("-").map(Number);
  return DAY_NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

export const timeToMinutes = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

// "09:30 - 09:45" -> 570 (start minute of day)
export const slotStartMinutes = (slot) => timeToMinutes(slot.split(" - ")[0]);

export const generateTimeSlots = (startTime, endTime, durationMinutes = 15) => {
  const slots = [];
  if (!isValidTime(startTime) || !isValidTime(endTime) || !(durationMinutes > 0)) return slots;
  let current = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  const fmt = (mins) => `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

  while (current + durationMinutes <= end) {
    slots.push(`${fmt(current)} - ${fmt(current + durationMinutes)}`);
    current += durationMinutes;
  }
  return slots;
};

export const formatTokenNumber = (seq) => String(seq).padStart(3, "0");
