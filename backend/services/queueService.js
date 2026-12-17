import mongoose from "mongoose";
import Queue from "../models/Queue.js";
import Appointment from "../models/Appointment.js";
import DoctorProfile from "../models/DoctorProfile.js";
import { normalizeDateStr } from "../utils/dateHelpers.js";
import { emitQueueUpdate } from "../socket/socketManager.js";

export const getOrCreateQueue = async (clinicId, doctorId, dateStr) => {
  const normalizedDate = normalizeDateStr(dateStr);
  let queue = await Queue.findOne({ clinicId, doctorId, date: normalizedDate });
  if (!queue) {
    try {
      queue = await Queue.create({
        clinicId,
        doctorId,
        date: normalizedDate,
        status: "ACTIVE",
        entries: [],
      });
    } catch (err) {
      if (err.code === 11000) {
        queue = await Queue.findOne({ clinicId, doctorId, date: normalizedDate });
      } else {
        throw err;
      }
    }
  }
  return queue;
};

// Atomically reserve the next queueOrder value for a queue
export const nextQueueOrder = async (queueId) => {
  const q = await Queue.findByIdAndUpdate(queueId, { $inc: { orderCounter: 1 } }, { new: true }).select("orderCounter").lean();
  return q.orderCounter;
};

export const calculateWaitEstimate = ({
  patientsAhead,
  consultationDurationMinutes = 15,
  queueStatus = "ACTIVE",
  hasActiveConsultation = false,
  isDoctorAvailable = true,
}) => {
  const disclaimer = "Estimated waiting time only; not a guaranteed consultation time.";
  if (!isDoctorAvailable) {
    return {
      estimatedMinutes: null,
      message: "Doctor is currently marked unavailable. Waiting time paused.",
      disclaimer,
    };
  }
  const activeBuffer = hasActiveConsultation ? Math.ceil(consultationDurationMinutes / 2) : 0;
  const base = Math.max(0, patientsAhead * consultationDurationMinutes + activeBuffer);

  if (queueStatus === "PAUSED") {
    return {
      estimatedMinutes: base,
      message: `Queue is currently paused. Approximately ${base} minutes remaining once resumed.`,
      disclaimer,
    };
  }

  return {
    estimatedMinutes: base,
    message:
      base === 0
        ? "You are next in line. Please be ready near the consultation room."
        : `Approximately ${base} minutes remaining.`,
    disclaimer,
  };
};

const byOrder = (a, b) => a.queueOrder - b.queueOrder || a.tokenSequence - b.tokenSequence;

// Builds the queue view. Read-only: never creates a Queue document just because someone looked at it.
export const buildQueueSnapshot = async (clinicId, doctorId, dateStr) => {
  const normalizedDate = normalizeDateStr(dateStr);
  const [queueDoc, doctor] = await Promise.all([
    Queue.findOne({ clinicId, doctorId, date: normalizedDate })
      .populate("entries.patientId", "name phone email")
      .populate("entries.appointmentId", "appointmentSlot status reasonForVisit visitType")
      .lean(),
    DoctorProfile.findById(doctorId).populate("userId", "name").lean(),
  ]);

  const queue = queueDoc || {
    _id: null,
    status: "ACTIVE",
    pauseReason: "",
    entries: [],
  };

  const entries = (queue.entries || []).slice().sort(byOrder);
  const waitingEntries = entries.filter((e) => e.status === "WAITING");
  const currentEntry = entries.find((e) => e.status === "IN_CONSULTATION") || null;
  const completedCount = entries.filter((e) => e.status === "COMPLETED").length;
  const avgDuration = doctor?.consultationDurationMinutes || 15;
  const doctorAvailable = doctor?.isAvailableToday ?? true;

  // Public-safe projection: token numbers and counts only (no names, phones, emails or reasons)
  const publicDisplay = {
    clinicId: String(clinicId),
    doctorId: String(doctorId),
    doctorName: doctor?.userId?.name || "Doctor",
    specialization: doctor?.specialization || "",
    roomNumber: doctor?.roomNumber || "",
    date: normalizedDate,
    queueStatus: queue.status,
    pauseReason: queue.pauseReason || "",
    doctorAvailable,
    nowServing: currentEntry ? currentEntry.tokenNumber : null,
    nextToken: waitingEntries[0] ? waitingEntries[0].tokenNumber : null,
    waitingTokens: waitingEntries.map((e) => e.tokenNumber),
    waitingCount: waitingEntries.length,
    completedCount,
    estimatedWaitPerNewPatientMinutes: calculateWaitEstimate({
      patientsAhead: waitingEntries.length,
      consultationDurationMinutes: avgDuration,
      queueStatus: queue.status,
      hasActiveConsultation: Boolean(currentEntry),
      isDoctorAvailable: doctorAvailable,
    }).estimatedMinutes,
  };

  // Staff projection (includes patient details needed for clinic operations)
  const staffEntries = entries.map((e) => {
    const patientsAhead = e.status === "WAITING" ? waitingEntries.filter((w) => w.queueOrder < e.queueOrder).length : 0;
    const estimate = calculateWaitEstimate({
      patientsAhead,
      consultationDurationMinutes: avgDuration,
      queueStatus: queue.status,
      hasActiveConsultation: Boolean(currentEntry),
      isDoctorAvailable: doctorAvailable,
    });
    return {
      ...e,
      patientsAhead,
      estimatedWaitMinutes: e.status === "WAITING" ? estimate.estimatedMinutes : 0,
    };
  });

  return {
    queueId: queue._id,
    clinicId: String(clinicId),
    doctorId: String(doctorId),
    date: normalizedDate,
    status: queue.status,
    pauseReason: queue.pauseReason || "",
    currentTokenNumber: currentEntry ? currentEntry.tokenNumber : null,
    currentAppointmentId: currentEntry ? currentEntry.appointmentId?._id || currentEntry.appointmentId : null,
    doctor: doctor
      ? {
          _id: doctor._id,
          name: doctor.userId?.name,
          specialization: doctor.specialization,
          roomNumber: doctor.roomNumber,
          consultationDurationMinutes: avgDuration,
          isAvailableToday: doctorAvailable,
        }
      : null,
    entries: staffEntries,
    publicDisplay,
    stats: {
      waiting: waitingEntries.length,
      inConsultation: currentEntry ? 1 : 0,
      completed: completedCount,
      noShow: entries.filter((e) => e.status === "NO_SHOW").length,
      totalInQueue: staffEntries.length,
    },
  };
};

export const broadcastQueueState = async (clinicId, doctorId, dateStr) => {
  const snapshot = await buildQueueSnapshot(clinicId, doctorId, dateStr);
  emitQueueUpdate({
    clinicId: String(clinicId),
    doctorId: String(doctorId),
    date: snapshot.date,
    snapshot,
  });
  return snapshot;
};

const idEq = (a, b) => String(a) === String(b);

// Check a patient in: put their appointment into the live queue (arrival order).
// Safe to call concurrently: the entry is only added if it is not already there.
export const addAppointmentToQueue = async (appointment) => {
  const dateStr = normalizeDateStr(appointment.appointmentDate);
  const queue = await getOrCreateQueue(appointment.clinicId, appointment.doctorId, dateStr);
  const existing = queue.entries.find((e) => idEq(e.appointmentId, appointment._id));

  if (existing && ["NO_SHOW", "CANCELLED"].includes(existing.status)) {
    // Late arrival after a no-show (or a re-booked slot on the same day): back to the end of the line
    const order = await nextQueueOrder(queue._id);
    await transitionEntry(queue._id, appointment._id, ["NO_SHOW", "CANCELLED"], {
      status: "WAITING",
      queueOrder: order,
      tokenNumber: appointment.tokenNumber,
      tokenSequence: appointment.tokenSequence,
      joinedAt: new Date(),
      calledAt: null,
      completedAt: null,
    });
  } else if (!existing) {
    const order = await nextQueueOrder(queue._id);
    await Queue.updateOne(
      { _id: queue._id, "entries.appointmentId": { $ne: appointment._id } },
      {
        $push: {
          entries: {
            appointmentId: appointment._id,
            patientId: appointment.patientId,
            tokenNumber: appointment.tokenNumber,
            tokenSequence: appointment.tokenSequence,
            queueOrder: order,
            status: "WAITING",
            visitType: appointment.visitType || "SCHEDULED",
            joinedAt: new Date(),
          },
        },
      }
    );
  }

  await Appointment.findByIdAndUpdate(appointment._id, {
    status: "IN_QUEUE",
    checkedInAt: appointment.checkedInAt || new Date(),
  });

  return broadcastQueueState(appointment.clinicId, appointment.doctorId, dateStr);
};

// Atomically move one queue entry from one of `fromStatuses` to a new state.
// Returns the updated queue document, or null if the entry was not in an allowed state
// (for example because another request changed it first).
export const transitionEntry = async (queueId, appointmentId, fromStatuses, fields, extraQueueSet = {}, extraFilter = {}) => {
  const set = { ...extraQueueSet };
  for (const [k, v] of Object.entries(fields)) set[`entries.$[e].${k}`] = v;
  return Queue.findOneAndUpdate(
    {
      _id: queueId,
      ...extraFilter,
      entries: { $elemMatch: { appointmentId: new mongoose.Types.ObjectId(String(appointmentId)), status: { $in: fromStatuses } } },
    },
    { $set: set },
    {
      new: true,
      arrayFilters: [{ "e.appointmentId": new mongoose.Types.ObjectId(String(appointmentId)), "e.status": { $in: fromStatuses } }],
    }
  );
};

// Remove a (cancelled / rescheduled-away) appointment from its day's queue.
// Returns true if the queue changed.
export const removeAppointmentFromQueue = async (appointment, { entryStatus = "CANCELLED" } = {}) => {
  const queue = await Queue.findOne({
    clinicId: appointment.clinicId,
    doctorId: appointment.doctorId,
    date: appointment.appointmentDate,
  }).lean();
  if (!queue) return false;
  const entry = queue.entries.find((e) => idEq(e.appointmentId, appointment._id));
  if (!entry) return false;

  const clearCurrent = idEq(queue.currentAppointmentId, appointment._id)
    ? { currentAppointmentId: null, currentTokenNumber: null }
    : {};

  const updated = await transitionEntry(
    queue._id,
    appointment._id,
    ["WAITING", "IN_CONSULTATION"],
    { status: entryStatus },
    clearCurrent
  );
  return Boolean(updated);
};
