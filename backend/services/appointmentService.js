import Appointment from "../models/Appointment.js";
import Clinic from "../models/Clinic.js";
import {
  todayStr,
  nowMinutes,
  getDayOfWeek,
  generateTimeSlots,
  slotStartMinutes,
  daysBetween,
} from "../utils/dateHelpers.js";
import { HttpError } from "../utils/httpError.js";
import { removeAppointmentFromQueue, broadcastQueueState } from "./queueService.js";
import { createNotification } from "./notificationService.js";

// Appointment states that occupy a slot / count as "active"
export const ACTIVE_STATUSES = ["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"];
// Active states in which a patient has not yet been seen (can still be cancelled / rescheduled)
export const CANCELLABLE_STATUSES = ["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_QUEUE"];

// Computes the list of valid slot strings for a doctor on a date from the weekly schedule.
export const getScheduleSlotsForDate = (doctor, dateStr) => {
  const dayName = getDayOfWeek(dateStr);
  const daySchedule = (doctor.schedule || []).find((s) => s.day === dayName);
  if (!daySchedule || !daySchedule.isAvailable) {
    return { dayName, daySchedule: null, slots: [] };
  }
  const slots = generateTimeSlots(
    daySchedule.startTime,
    daySchedule.endTime,
    daySchedule.slotDurationMinutes || doctor.consultationDurationMinutes || 15
  );
  return { dayName, daySchedule, slots };
};

// Why a particular date can't be booked at all (or null when it's bookable in principle).
export const getDateRestriction = (doctor, clinic, dateStr) => {
  const today = todayStr();
  if (dateStr < today) return "Cannot book or reschedule appointments in the past.";
  const maxDays = clinic?.settings?.maxAdvanceBookingDays ?? 30;
  if (daysBetween(today, dateStr) > maxDays) {
    return `Appointments can only be booked up to ${maxDays} days in advance.`;
  }
  if (dateStr === today && doctor.isAvailableToday === false) {
    return "Doctor is marked unavailable for consultations today.";
  }
  return null;
};

// Full validation used when booking / rescheduling a scheduled slot.
export const validateDoctorSlotAvailability = async ({ doctor, clinic, dateStr, slotStr, excludeAppointmentId = null }) => {
  if (clinic && clinic.isActive === false) {
    return { valid: false, status: 400, message: "This clinic is not currently accepting appointments." };
  }

  const restriction = getDateRestriction(doctor, clinic, dateStr);
  if (restriction) return { valid: false, status: 400, message: restriction };

  const { dayName, slots } = getScheduleSlotsForDate(doctor, dateStr);
  if (slots.length === 0) {
    return { valid: false, status: 400, message: `Doctor is not available on ${dayName}s.` };
  }
  if (!slots.includes(slotStr)) {
    return { valid: false, status: 400, message: `Selected slot (${slotStr}) is outside the doctor's schedule.` };
  }

  if (dateStr === todayStr() && slotStartMinutes(slotStr) < nowMinutes()) {
    return { valid: false, status: 400, message: "This time slot has already started or passed. Please choose a later slot." };
  }

  const isBlocked = (doctor.blockedSlots || []).some((b) => b.date === dateStr && b.slot === slotStr);
  if (isBlocked) {
    return { valid: false, status: 400, message: `Selected slot (${slotStr}) is blocked by the doctor.` };
  }

  const conflictQuery = {
    doctorId: doctor._id,
    appointmentDate: dateStr,
    appointmentSlot: slotStr,
    visitType: "SCHEDULED",
    status: { $in: ACTIVE_STATUSES },
  };
  if (excludeAppointmentId) conflictQuery._id = { $ne: excludeAppointmentId };

  if (await Appointment.exists(conflictQuery)) {
    return { valid: false, status: 409, message: "This time slot is already booked. Please choose another slot." };
  }

  return { valid: true };
};

// One patient can hold only one active appointment per doctor per day.
export const findPatientConflict = async ({ patientId, doctorId, dateStr, excludeAppointmentId = null }) => {
  const q = { patientId, doctorId, appointmentDate: dateStr, status: { $in: ACTIVE_STATUSES } };
  if (excludeAppointmentId) q._id = { $ne: excludeAppointmentId };
  return Appointment.findOne(q).lean();
};

// Cancels an appointment and cleans up the live queue. Used by patients, staff and staff removal.
// `appointment` must be a Mongoose document.
export const cancelAppointmentRecord = async (appointment, { reason = "" } = {}) => {
  if (!CANCELLABLE_STATUSES.includes(appointment.status)) {
    throw new HttpError(
      400,
      appointment.status === "IN_CONSULTATION"
        ? "This consultation is already in progress and cannot be cancelled."
        : `Appointment is already ${appointment.status}`
    );
  }

  appointment.status = "CANCELLED";
  await appointment.save();

  const queueChanged = await removeAppointmentFromQueue(appointment, { entryStatus: "CANCELLED" });
  if (queueChanged) {
    await broadcastQueueState(appointment.clinicId, appointment.doctorId, appointment.appointmentDate);
  }

  await createNotification({
    userId: appointment.patientId,
    clinicId: appointment.clinicId,
    title: "Appointment Cancelled",
    message: `Your appointment (Token #${appointment.tokenNumber}) on ${appointment.appointmentDate} has been cancelled.${reason ? ` ${reason}` : ""}`,
    type: "APPOINTMENT_CANCELLED",
    relatedAppointmentId: appointment._id,
  });

  return appointment;
};

export const loadClinicForBooking = (clinicId) => Clinic.findById(clinicId);
