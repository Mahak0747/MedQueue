import Appointment from "../models/Appointment.js";
import DoctorProfile from "../models/DoctorProfile.js";
import Queue from "../models/Queue.js";
import { todayStr } from "../utils/dateHelpers.js";

let lastRunDate = null;
let running = null;

// Housekeeping that must happen once per calendar day (clinic time zone):
//  1. "Unavailable today" flags on doctors are switched back on.
//  2. Appointments from earlier days that were never completed are closed out so they do not linger
//     in "upcoming" lists: never-attended -> NO_SHOW, consultation started but never closed -> COMPLETED.
//  3. Matching stale entries in past queues are closed too.
export const runDailyMaintenance = async ({ force = false } = {}) => {
  const today = todayStr();
  if (!force && lastRunDate === today) return { skipped: true };
  if (running) return running;

  running = (async () => {
    const result = {};

    const avail = await DoctorProfile.updateMany(
      { isAvailableToday: false, availabilityDate: { $ne: today } },
      { $set: { isAvailableToday: true, availabilityDate: null } }
    );
    result.doctorsReset = avail.modifiedCount;

    const noShows = await Appointment.updateMany(
      { appointmentDate: { $lt: today }, status: { $in: ["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"] } },
      { $set: { status: "NO_SHOW" } }
    );
    const completed = await Appointment.updateMany(
      { appointmentDate: { $lt: today }, status: "IN_CONSULTATION" },
      { $set: { status: "COMPLETED" } }
    );
    result.appointmentsClosedNoShow = noShows.modifiedCount;
    result.appointmentsClosedCompleted = completed.modifiedCount;

    await Queue.updateMany(
      { date: { $lt: today }, "entries.status": "WAITING" },
      { $set: { "entries.$[e].status": "NO_SHOW" } },
      { arrayFilters: [{ "e.status": "WAITING" }] }
    );
    await Queue.updateMany(
      { date: { $lt: today }, "entries.status": "IN_CONSULTATION" },
      {
        $set: {
          "entries.$[e].status": "COMPLETED",
          currentAppointmentId: null,
          currentTokenNumber: null,
        },
      },
      { arrayFilters: [{ "e.status": "IN_CONSULTATION" }] }
    );

    lastRunDate = today;
    return result;
  })();

  try {
    return await running;
  } finally {
    running = null;
  }
};

// Express middleware: triggers the daily job on the first request after midnight (and after startup).
export const dailyMaintenanceMiddleware = (req, res, next) => {
  if (lastRunDate === todayStr()) return next();
  runDailyMaintenance().then(
    () => next(),
    (err) => {
      console.error("Daily maintenance failed:", err.message);
      next();
    }
  );
};

// Test helper
export const resetMaintenanceState = () => {
  lastRunDate = null;
};
