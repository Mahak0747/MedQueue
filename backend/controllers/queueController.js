import mongoose from "mongoose";
import Queue from "../models/Queue.js";
import Appointment from "../models/Appointment.js";
import DoctorProfile from "../models/DoctorProfile.js";
import Clinic from "../models/Clinic.js";
import AuditLog from "../models/AuditLog.js";
import { normalizeDateStr, todayStr } from "../utils/dateHelpers.js";
import { HttpError } from "../utils/httpError.js";
import {
  buildQueueSnapshot,
  broadcastQueueState,
  getOrCreateQueue,
  nextQueueOrder,
  transitionEntry,
} from "../services/queueService.js";
import { createNotification } from "../services/notificationService.js";


// Live queue actions only make sense for today's queue
const requireToday = (dateStr) => {
  if (dateStr !== todayStr()) {
    throw new HttpError(400, "Queue actions are only available for today's queue.");
  }
};

const requireAppointmentId = (appointmentId) => {
  if (!appointmentId || !mongoose.Types.ObjectId.isValid(appointmentId)) {
    throw new HttpError(400, "A valid appointmentId is required");
  }
};

// Staff queue view (full patient details)
export const getStaffQueue = async (req, res, next) => {
  try {
    const { clinicId, doctorId } = req.params;
    const dateStr = normalizeDateStr(req.query.date);
    const snapshot = await buildQueueSnapshot(clinicId, doctorId, dateStr);
    res.json({ snapshot });
  } catch (error) {
    next(error);
  }
};

// Public reception display view (restricted public projection only)
export const getPublicClinicDisplay = async (req, res, next) => {
  try {
    const { clinicId } = req.params;
    const dateStr = normalizeDateStr(req.query.date);
    const clinic = await Clinic.findById(clinicId).select("name city address phone isActive").lean();
    if (!clinic || clinic.isActive === false) {
      return res.status(404).json({ message: "Clinic not found" });
    }

    const doctors = await DoctorProfile.find({ clinicId, isActive: true }).select("_id").lean();
    const queues = await Promise.all(
      doctors.map(async (doc) => (await buildQueueSnapshot(clinicId, doc._id, dateStr)).publicDisplay)
    );

    res.json({ clinic: { name: clinic.name, city: clinic.city, address: clinic.address, phone: clinic.phone }, date: dateStr, queues });
  } catch (error) {
    next(error);
  }
};

export const callNextPatient = async (req, res, next) => {
  try {
    const { clinicId, doctorId } = req.params;
    const dateStr = normalizeDateStr(req.body.date);
    requireToday(dateStr);

    if (req.doctorProfile?.isAvailableToday === false) {
      return res.status(400).json({ message: "Doctor is marked unavailable today. Mark the doctor available before calling patients." });
    }

    const queue = await getOrCreateQueue(clinicId, doctorId, dateStr);
    if (queue.status === "PAUSED") {
      return res.status(400).json({ message: "Queue is currently paused. Resume the queue before calling the next patient." });
    }

    const active = queue.entries.find((e) => e.status === "IN_CONSULTATION");
    if (active) {
      return res.status(400).json({
        message: `Token #${active.tokenNumber} is currently in consultation. Complete it or mark no-show first.`,
      });
    }

    const next = queue.entries
      .filter((e) => e.status === "WAITING")
      .sort((a, b) => a.queueOrder - b.queueOrder || a.tokenSequence - b.tokenSequence)[0];
    if (!next) {
      return res.status(400).json({ message: "No waiting patients in the queue" });
    }

    const now = new Date();
    // Atomic: succeeds only if the queue is still ACTIVE, nobody else is in consultation, and the
    // chosen entry is still WAITING. Two simultaneous "call next" requests can never both succeed.
    const updated = await transitionEntry(
      queue._id,
      next.appointmentId,
      ["WAITING"],
      { status: "IN_CONSULTATION", calledAt: now },
      { currentAppointmentId: next.appointmentId, currentTokenNumber: next.tokenNumber },
      { status: "ACTIVE", entries: { $not: { $elemMatch: { status: "IN_CONSULTATION" } } } }
    );
    if (!updated) {
      return res.status(409).json({ message: "The queue changed while calling the next patient. Please try again." });
    }

    const appointment = await Appointment.findById(next.appointmentId);
    if (appointment) {
      appointment.status = "IN_CONSULTATION";
      appointment.consultationStartedAt = now;
      if (appointment.checkedInAt) {
        appointment.waitTimeMinutes = Math.max(0, Math.round((now - appointment.checkedInAt) / 60000));
      }
      await appointment.save();
    }

    const doctor = await DoctorProfile.findById(doctorId).populate("userId", "name");
    await createNotification({
      userId: next.patientId,
      clinicId,
      title: "It's Your Turn! Token Called",
      message: `Token #${next.tokenNumber} is now being called by ${doctor?.userId?.name || "Doctor"} (${doctor?.roomNumber || "Consultation Room"}).`,
      type: "TOKEN_CALLED",
      relatedAppointmentId: next.appointmentId,
    });

    const snapshot = await broadcastQueueState(clinicId, doctorId, dateStr);
    res.json({ message: `Called Token #${next.tokenNumber}`, snapshot });
  } catch (error) {
    next(error);
  }
};

export const completeConsultation = async (req, res, next) => {
  try {
    const { clinicId, doctorId } = req.params;
    const { appointmentId, date } = req.body;
    const dateStr = normalizeDateStr(date);
    requireToday(dateStr);

    const queue = await getOrCreateQueue(clinicId, doctorId, dateStr);
    const target = appointmentId
      ? queue.entries.find((e) => String(e.appointmentId) === String(appointmentId))
      : queue.entries.find((e) => e.status === "IN_CONSULTATION");

    if (!target || target.status !== "IN_CONSULTATION") {
      return res.status(400).json({ message: "No active consultation found to complete" });
    }

    const now = new Date();
    const updated = await transitionEntry(
      queue._id,
      target.appointmentId,
      ["IN_CONSULTATION"],
      { status: "COMPLETED", completedAt: now },
      { currentAppointmentId: null, currentTokenNumber: null }
    );
    if (!updated) {
      return res.status(409).json({ message: "This consultation was already closed." });
    }

    const appointment = await Appointment.findById(target.appointmentId);
    if (appointment) {
      appointment.status = "COMPLETED";
      appointment.consultationCompletedAt = now;
      if (appointment.consultationStartedAt) {
        appointment.consultationDurationActualMinutes = Math.max(1, Math.round((now - appointment.consultationStartedAt) / 60000));
      }
      await appointment.save();
    }

    await createNotification({
      userId: target.patientId,
      clinicId,
      title: "Consultation Completed",
      message: `Your consultation for Token #${target.tokenNumber} has been marked completed. Thank you for visiting!`,
      type: "QUEUE_UPDATE",
      relatedAppointmentId: target.appointmentId,
    });

    const snapshot = await broadcastQueueState(clinicId, doctorId, dateStr);
    res.json({ message: `Consultation completed for Token #${target.tokenNumber}`, snapshot });
  } catch (error) {
    next(error);
  }
};

// Skip: the patient was called (or is waiting) but is not available right now.
// They stay in the queue but move back behind the next waiting patient. Token numbers never change.
export const skipPatient = async (req, res, next) => {
  try {
    const { clinicId, doctorId } = req.params;
    const { appointmentId, date } = req.body;
    const dateStr = normalizeDateStr(date);
    requireToday(dateStr);
    requireAppointmentId(appointmentId);

    const queue = await getOrCreateQueue(clinicId, doctorId, dateStr);
    const entry = queue.entries.find((e) => String(e.appointmentId) === String(appointmentId));
    if (!entry || !["WAITING", "IN_CONSULTATION"].includes(entry.status)) {
      return res.status(400).json({ message: "Patient entry cannot be skipped in its current state" });
    }

    const others = queue.entries
      .filter((e) => e.status === "WAITING" && String(e.appointmentId) !== String(appointmentId))
      .sort((a, b) => a.queueOrder - b.queueOrder);

    let newOrder;
    if (others.length === 0) {
      newOrder = await nextQueueOrder(queue._id);
    } else if (others.length === 1) {
      newOrder = others[0].queueOrder + 0.5;
    } else {
      newOrder = (others[0].queueOrder + others[1].queueOrder) / 2;
    }

    const clearCurrent = String(queue.currentAppointmentId) === String(appointmentId)
      ? { currentAppointmentId: null, currentTokenNumber: null }
      : {};
    const updated = await transitionEntry(
      queue._id,
      appointmentId,
      ["WAITING", "IN_CONSULTATION"],
      { status: "WAITING", queueOrder: newOrder, calledAt: null },
      clearCurrent
    );
    if (!updated) {
      return res.status(409).json({ message: "The queue changed. Please try again." });
    }

    await Appointment.findByIdAndUpdate(appointmentId, {
      status: "IN_QUEUE",
      consultationStartedAt: null,
      waitTimeMinutes: null,
      $inc: { skippedCount: 1 },
    });

    await createNotification({
      userId: entry.patientId,
      clinicId,
      title: "Token Skipped",
      message: `Token #${entry.tokenNumber} was temporarily skipped because you were unavailable when called. You remain in the queue.`,
      type: "QUEUE_UPDATE",
      relatedAppointmentId: appointmentId,
    });

    const snapshot = await broadcastQueueState(clinicId, doctorId, dateStr);
    res.json({ message: `Token #${entry.tokenNumber} skipped and moved back in queue`, snapshot });
  } catch (error) {
    next(error);
  }
};

export const markNoShow = async (req, res, next) => {
  try {
    const { clinicId, doctorId } = req.params;
    const { appointmentId, date } = req.body;
    const dateStr = normalizeDateStr(date);
    requireToday(dateStr);
    requireAppointmentId(appointmentId);

    const queue = await getOrCreateQueue(clinicId, doctorId, dateStr);
    const entry = queue.entries.find((e) => String(e.appointmentId) === String(appointmentId));
    if (!entry) {
      return res.status(404).json({ message: "Queue entry not found" });
    }
    if (!["WAITING", "IN_CONSULTATION"].includes(entry.status)) {
      return res.status(400).json({ message: `Cannot mark a ${entry.status.toLowerCase().replace("_", " ")} entry as no-show` });
    }

    const clearCurrent = String(queue.currentAppointmentId) === String(appointmentId)
      ? { currentAppointmentId: null, currentTokenNumber: null }
      : {};
    const updated = await transitionEntry(queue._id, appointmentId, ["WAITING", "IN_CONSULTATION"], { status: "NO_SHOW" }, clearCurrent);
    if (!updated) {
      return res.status(409).json({ message: "The queue changed. Please try again." });
    }

    await Appointment.findByIdAndUpdate(appointmentId, { status: "NO_SHOW" });

    await createNotification({
      userId: entry.patientId,
      clinicId,
      title: "Marked as No-Show",
      message: `Your appointment (Token #${entry.tokenNumber}) was marked as No-Show. Please contact the clinic desk if you arrived late.`,
      type: "QUEUE_UPDATE",
      relatedAppointmentId: appointmentId,
    });

    const snapshot = await broadcastQueueState(clinicId, doctorId, dateStr);
    res.json({ message: `Token #${entry.tokenNumber} marked as No-Show`, snapshot });
  } catch (error) {
    next(error);
  }
};

export const toggleQueuePause = async (req, res, next) => {
  try {
    const { clinicId, doctorId } = req.params;
    const { status, pauseReason, date } = req.body;
    const dateStr = normalizeDateStr(date);
    requireToday(dateStr);

    if (!["ACTIVE", "PAUSED"].includes(status)) {
      return res.status(400).json({ message: "Status must be ACTIVE or PAUSED" });
    }

    const queue = await getOrCreateQueue(clinicId, doctorId, dateStr);
    queue.status = status;
    queue.pauseReason = status === "PAUSED" ? String(pauseReason || "Short break").slice(0, 200) : "";
    await queue.save();

    await AuditLog.create({
      clinicId,
      actorId: req.user._id,
      action: status === "PAUSED" ? "PAUSE_QUEUE" : "RESUME_QUEUE",
      entityType: "Queue",
      entityId: String(queue._id),
      details: { pauseReason: queue.pauseReason },
    });

    const snapshot = await broadcastQueueState(clinicId, doctorId, dateStr);
    res.json({ message: status === "PAUSED" ? "Queue paused" : "Queue resumed", snapshot });
  } catch (error) {
    next(error);
  }
};
