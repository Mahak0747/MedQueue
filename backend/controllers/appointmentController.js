import crypto from "crypto";
import Appointment from "../models/Appointment.js";
import DoctorProfile from "../models/DoctorProfile.js";
import Clinic from "../models/Clinic.js";
import User from "../models/User.js";
import AuditLog from "../models/AuditLog.js";
import {
  normalizeDateStr,
  todayStr,
  nowMinutes,
  slotStartMinutes,
  isValidSlotString,
} from "../utils/dateHelpers.js";
import { HttpError } from "../utils/httpError.js";
import { generateNextToken, releaseToken } from "../services/tokenService.js";
import {
  addAppointmentToQueue,
  broadcastQueueState,
  calculateWaitEstimate,
  buildQueueSnapshot,
  removeAppointmentFromQueue,
} from "../services/queueService.js";
import {
  ACTIVE_STATUSES,
  CANCELLABLE_STATUSES,
  getScheduleSlotsForDate,
  getDateRestriction,
  validateDoctorSlotAvailability,
  findPatientConflict,
  cancelAppointmentRecord,
} from "../services/appointmentService.js";
import { createNotification } from "../services/notificationService.js";

const POPULATE_DOCTOR = { path: "doctorId", populate: { path: "userId", select: "name" } };

const staffCanAccessClinic = (req, clinicId) => Boolean(req.clinicIds && req.clinicIds.includes(String(clinicId)));

// A DOCTOR may only act on appointments of their own doctor profile(s)
const doctorOwnsAppointment = (req, appointment) =>
  (req.doctorProfiles || []).some((p) => String(p._id) === String(appointment.doctorId));

const assertAppointmentAccess = (req, appointment) => {
  if (req.user.role === "PATIENT") {
    if (String(appointment.patientId) !== String(req.user._id)) {
      throw new HttpError(403, "Forbidden: Not your appointment");
    }
    return;
  }
  if (!staffCanAccessClinic(req, appointment.clinicId)) {
    throw new HttpError(403, "Forbidden: Clinic access denied");
  }
  if (req.user.role === "DOCTOR" && !doctorOwnsAppointment(req, appointment)) {
    throw new HttpError(403, "Forbidden: Doctors can only manage their own appointments");
  }
};

export const getAvailableSlots = async (req, res, next) => {
  try {
    const { doctorId } = req.params;
    const dateStr = normalizeDateStr(req.query.date);
    const doctor = await DoctorProfile.findById(doctorId).lean();
    if (!doctor || !doctor.isActive) {
      return res.status(404).json({ message: "Doctor not found" });
    }
    const clinic = await Clinic.findById(doctor.clinicId).lean();
    const dayName = getScheduleSlotsForDate(doctor, dateStr).dayName;

    const restriction = clinic?.isActive === false ? "This clinic is not currently accepting appointments." : getDateRestriction(doctor, clinic, dateStr);
    if (restriction) {
      return res.json({ date: dateStr, day: dayName, slots: [], isAvailable: false, message: restriction });
    }

    const { slots: allSlots } = getScheduleSlotsForDate(doctor, dateStr);
    if (allSlots.length === 0) {
      return res.json({
        date: dateStr,
        day: dayName,
        slots: [],
        isAvailable: false,
        message: `Doctor is not available on ${dayName}s.`,
      });
    }

    const booked = await Appointment.find({
      doctorId,
      appointmentDate: dateStr,
      visitType: "SCHEDULED",
      status: { $in: ACTIVE_STATUSES },
    })
      .select("appointmentSlot")
      .lean();

    const bookedSet = new Set(booked.map((a) => a.appointmentSlot));
    const blockedSet = new Set((doctor.blockedSlots || []).filter((b) => b.date === dateStr).map((b) => b.slot));
    const isToday = dateStr === todayStr();
    const currentMinutes = nowMinutes();

    const slots = allSlots.map((slot) => {
      let reason = null;
      if (bookedSet.has(slot)) reason = "BOOKED";
      else if (blockedSet.has(slot)) reason = "BLOCKED";
      else if (isToday && slotStartMinutes(slot) < currentMinutes) reason = "PAST";
      return { slot, isAvailable: reason === null, reason };
    });

    res.json({ date: dateStr, day: dayName, isAvailable: slots.some((s) => s.isAvailable), slots });
  } catch (error) {
    next(error);
  }
};

export const bookAppointment = async (req, res, next) => {
  let issuedToken = null;
  try {
    const { clinicId, doctorId, appointmentDate, appointmentSlot, reasonForVisit, patientId: bodyPatientId } = req.body;
    const dateStr = normalizeDateStr(appointmentDate);

    if (!isValidSlotString(appointmentSlot)) {
      return res.status(400).json({ message: "Appointment slot must look like 09:00 - 09:15" });
    }

    let targetPatientId = req.user._id;
    if (req.user.role !== "PATIENT") {
      if (!staffCanAccessClinic(req, clinicId)) {
        return res.status(403).json({ message: "Forbidden: Clinic access denied" });
      }
      if (!bodyPatientId) {
        return res.status(400).json({ message: "Patient ID is required when booking on behalf of a patient" });
      }
      const patient = await User.findOne({ _id: bodyPatientId, role: "PATIENT", isActive: true }).lean();
      if (!patient) {
        return res.status(404).json({ message: "Patient account not found" });
      }
      targetPatientId = patient._id;
    }

    const [doctor, clinic] = await Promise.all([
      DoctorProfile.findOne({ _id: doctorId, clinicId, isActive: true }).populate("userId", "name"),
      Clinic.findById(clinicId),
    ]);
    if (!doctor || !clinic) {
      return res.status(404).json({ message: "Doctor not found in this clinic" });
    }

    const slotValidation = await validateDoctorSlotAvailability({ doctor, clinic, dateStr, slotStr: appointmentSlot });
    if (!slotValidation.valid) {
      return res.status(slotValidation.status).json({ message: slotValidation.message });
    }

    if (await findPatientConflict({ patientId: targetPatientId, doctorId, dateStr })) {
      return res.status(409).json({ message: "You already have an active appointment with this doctor on that date." });
    }

    issuedToken = await generateNextToken(clinicId, doctorId, dateStr);

    let appointment;
    try {
      appointment = await Appointment.create({
        patientId: targetPatientId,
        clinicId,
        doctorId,
        appointmentDate: dateStr,
        appointmentSlot,
        tokenNumber: issuedToken.tokenNumber,
        tokenSequence: issuedToken.tokenSequence,
        status: "CONFIRMED",
        visitType: "SCHEDULED",
        reasonForVisit: (reasonForVisit || "").trim() || "General Consultation",
      });
    } catch (err) {
      if (err.code === 11000) {
        await releaseToken(clinicId, doctorId, dateStr, issuedToken.tokenSequence);
        const slotTaken = Object.keys(err.keyPattern || {}).includes("appointmentSlot");
        return res.status(409).json({
          message: slotTaken
            ? "This time slot was just booked by someone else. Please choose another slot."
            : "You already have an active appointment with this doctor on that date.",
        });
      }
      throw err;
    }

    await createNotification({
      userId: targetPatientId,
      clinicId,
      title: "Appointment Confirmed",
      message: `Your appointment with ${doctor.userId?.name || "Doctor"} on ${dateStr} (${appointmentSlot}) is confirmed. Token #${appointment.tokenNumber}.`,
      type: "APPOINTMENT_CONFIRMED",
      relatedAppointmentId: appointment._id,
    });

    const populated = await Appointment.findById(appointment._id)
      .populate("clinicId", "name city address phone")
      .populate(POPULATE_DOCTOR)
      .populate("patientId", "name email phone")
      .lean();

    res.status(201).json({ message: "Appointment booked successfully", appointment: populated });
  } catch (error) {
    next(error);
  }
};

export const registerWalkIn = async (req, res, next) => {
  let issuedToken = null;
  try {
    const { clinicId, doctorId, patientName, phone, email, reasonForVisit } = req.body;
    const dateStr = todayStr();

    if (!staffCanAccessClinic(req, clinicId)) {
      return res.status(403).json({ message: "Forbidden: Clinic access denied" });
    }

    const clinic = await Clinic.findById(clinicId);
    if (!clinic || clinic.isActive === false || !clinic.settings?.allowWalkIns) {
      return res.status(400).json({ message: "Walk-in registrations are disabled for this clinic" });
    }

    const doctor = await DoctorProfile.findOne({ _id: doctorId, clinicId, isActive: true }).populate("userId", "name");
    if (!doctor) {
      return res.status(404).json({ message: "Doctor not found in this clinic" });
    }
    if (doctor.isAvailableToday === false) {
      return res.status(400).json({ message: "Doctor is currently marked unavailable today" });
    }
    if (getScheduleSlotsForDate(doctor, dateStr).slots.length === 0) {
      return res.status(400).json({ message: "Doctor does not hold consultations today according to their weekly schedule" });
    }

    const cleanPhone = phone.trim();
    const cleanEmail = email && email.trim() ? email.toLowerCase().trim() : "";

    let patient = null;
    if (cleanEmail) {
      const byEmail = await User.findOne({ email: cleanEmail });
      if (byEmail && byEmail.role !== "PATIENT") {
        return res.status(409).json({ message: "This email belongs to a staff account and cannot be used for a patient." });
      }
      patient = byEmail;
    }
    if (!patient) {
      patient = await User.findOne({ phone: cleanPhone, role: "PATIENT", isActive: true });
    }
    if (!patient) {
      const digits = cleanPhone.replace(/\D/g, "") || "0000";
      patient = await User.create({
        name: patientName.trim(),
        email: cleanEmail || `walkin_${digits}_${Date.now()}_${crypto.randomBytes(3).toString("hex")}@medqueue.local`,
        phone: cleanPhone,
        // Walk-in accounts are created by the desk; a random password keeps them non-guessable
        password: crypto.randomBytes(18).toString("base64url"),
        role: "PATIENT",
      });
    }

    const clash = await findPatientConflict({ patientId: patient._id, doctorId, dateStr });
    if (clash) {
      return res.status(409).json({
        message: `${patient.name} already has an active appointment today with this doctor (Token #${clash.tokenNumber}). Use Check In on that appointment instead.`,
      });
    }

    issuedToken = await generateNextToken(clinicId, doctorId, dateStr);

    let appointment;
    try {
      appointment = await Appointment.create({
        patientId: patient._id,
        clinicId,
        doctorId,
        appointmentDate: dateStr,
        appointmentSlot: "WALK-IN",
        tokenNumber: issuedToken.tokenNumber,
        tokenSequence: issuedToken.tokenSequence,
        status: "CHECKED_IN",
        visitType: "WALK_IN",
        reasonForVisit: (reasonForVisit || "").trim() || "Walk-in Consultation",
        checkedInAt: new Date(),
      });
    } catch (err) {
      await releaseToken(clinicId, doctorId, dateStr, issuedToken.tokenSequence);
      throw err;
    }

    const snapshot = await addAppointmentToQueue(appointment);

    await createNotification({
      userId: patient._id,
      clinicId,
      title: "Walk-In Token Generated",
      message: `You have been added to ${doctor.userId?.name || "Doctor"}'s queue. Token #${appointment.tokenNumber}.`,
      type: "WALK_IN_REGISTERED",
      relatedAppointmentId: appointment._id,
    });

    await AuditLog.create({
      clinicId,
      actorId: req.user._id,
      action: "WALK_IN_REGISTERED",
      entityType: "Appointment",
      entityId: String(appointment._id),
      details: { patientName: patient.name, tokenNumber: appointment.tokenNumber },
    });

    const fresh = await Appointment.findById(appointment._id).lean();
    res.status(201).json({
      message: "Walk-in patient registered and added to queue",
      appointment: fresh,
      patient: { id: patient._id, name: patient.name, phone: patient.phone },
      snapshot,
    });
  } catch (error) {
    next(error);
  }
};

export const checkInAppointment = async (req, res, next) => {
  try {
    const appointment = await Appointment.findById(req.params.appointmentId);
    if (!appointment) {
      return res.status(404).json({ message: "Appointment not found" });
    }
    if (!staffCanAccessClinic(req, appointment.clinicId)) {
      return res.status(403).json({ message: "Forbidden: Clinic access denied" });
    }
    if (appointment.appointmentDate !== todayStr()) {
      return res.status(400).json({
        message: `Check-in is only possible on the appointment day (${appointment.appointmentDate}).`,
      });
    }
    if (["IN_QUEUE", "CHECKED_IN", "IN_CONSULTATION"].includes(appointment.status)) {
      return res.status(409).json({ message: "This patient is already checked in." });
    }
    if (!["BOOKED", "CONFIRMED", "NO_SHOW"].includes(appointment.status)) {
      return res.status(400).json({ message: `Cannot check in an appointment with status ${appointment.status}` });
    }

    const doctor = await DoctorProfile.findOne({ _id: appointment.doctorId, isActive: true }).lean();
    if (!doctor) {
      return res.status(400).json({ message: "The doctor for this appointment is no longer active at this clinic." });
    }

    // A late arrival that was marked no-show starts a fresh wait
    if (appointment.status === "NO_SHOW") appointment.checkedInAt = null;
    appointment.checkedInAt = appointment.checkedInAt || new Date();

    const snapshot = await addAppointmentToQueue(appointment);

    await createNotification({
      userId: appointment.patientId,
      clinicId: appointment.clinicId,
      title: "Checked In to Queue",
      message: `You are checked in with Token #${appointment.tokenNumber}.`,
      type: "QUEUE_UPDATE",
      relatedAppointmentId: appointment._id,
    });

    res.json({ message: "Patient checked in and added to live queue", snapshot });
  } catch (error) {
    next(error);
  }
};

export const getMyAppointments = async (req, res, next) => {
  try {
    const appointments = await Appointment.find({ patientId: req.user._id })
      .populate("clinicId", "name city address phone")
      .populate(POPULATE_DOCTOR)
      .sort({ appointmentDate: -1, appointmentSlot: 1 })
      .limit(300)
      .lean();

    const today = todayStr();
    const snapshotCache = new Map();
    const getSnapshot = (clinicId, doctorId) => {
      const key = `${clinicId}|${doctorId}`;
      if (!snapshotCache.has(key)) snapshotCache.set(key, buildQueueSnapshot(clinicId, doctorId, today));
      return snapshotCache.get(key);
    };

    const enriched = await Promise.all(
      appointments.map(async (apt) => {
        const liveStatuses = ["CONFIRMED", "BOOKED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"];
        if (apt.appointmentDate !== today || !liveStatuses.includes(apt.status) || !apt.clinicId || !apt.doctorId) {
          return apt;
        }
        const snapshot = await getSnapshot(apt.clinicId._id || apt.clinicId, apt.doctorId._id || apt.doctorId);
        const entry = snapshot.entries.find((e) => String(e.appointmentId?._id || e.appointmentId) === String(apt._id));
        const patientsAhead = entry ? entry.patientsAhead : snapshot.stats.waiting;
        const estimate = calculateWaitEstimate({
          patientsAhead,
          consultationDurationMinutes: snapshot.doctor?.consultationDurationMinutes || 15,
          queueStatus: snapshot.status,
          hasActiveConsultation: Boolean(snapshot.currentTokenNumber),
          isDoctorAvailable: snapshot.doctor?.isAvailableToday ?? true,
        });
        return {
          ...apt,
          roomNumber: snapshot.doctor?.roomNumber || "",
          liveQueue: {
            nowServing: snapshot.publicDisplay.nowServing,
            queueStatus: snapshot.status,
            pauseReason: snapshot.pauseReason,
            inQueue: Boolean(entry && ["WAITING", "IN_CONSULTATION"].includes(entry.status)),
            queueEntryStatus: entry?.status || "NOT_CHECKED_IN",
            patientsAhead,
            estimatedWaitMinutes: estimate.estimatedMinutes,
            waitMessage: estimate.message,
            disclaimer: estimate.disclaimer,
          },
        };
      })
    );

    res.json({ appointments: enriched });
  } catch (error) {
    next(error);
  }
};

export const getClinicAppointments = async (req, res, next) => {
  try {
    const { clinicId } = req.params;
    const { date, doctorId, status } = req.query;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 300, 1), 1000);

    const filter = { clinicId };
    if (date) filter.appointmentDate = normalizeDateStr(date);
    if (status) {
      if (![...ACTIVE_STATUSES, "COMPLETED", "CANCELLED", "NO_SHOW"].includes(status)) {
        return res.status(400).json({ message: "Unknown appointment status filter" });
      }
      filter.status = status;
    }

    if (req.user.role === "DOCTOR") {
      // A doctor sees only their own patients, never the rest of the clinic
      const own = (req.doctorProfiles || []).filter((p) => String(p.clinicId) === String(clinicId)).map((p) => String(p._id));
      if (doctorId && !own.includes(String(doctorId))) {
        return res.status(403).json({ message: "Forbidden: Doctors can only view their own appointments" });
      }
      filter.doctorId = doctorId ? doctorId : { $in: own };
    } else if (doctorId) {
      filter.doctorId = doctorId;
    }

    const appointments = await Appointment.find(filter)
      .populate("patientId", "name email phone gender")
      .populate(POPULATE_DOCTOR)
      .sort({ appointmentDate: -1, tokenSequence: 1 })
      .limit(limit)
      .lean();

    res.json({ appointments });
  } catch (error) {
    next(error);
  }
};

export const cancelAppointment = async (req, res, next) => {
  try {
    const appointment = await Appointment.findById(req.params.appointmentId);
    if (!appointment) {
      return res.status(404).json({ message: "Appointment not found" });
    }
    assertAppointmentAccess(req, appointment);

    await cancelAppointmentRecord(appointment);
    res.json({ message: "Appointment cancelled", appointment });
  } catch (error) {
    next(error);
  }
};

export const rescheduleAppointment = async (req, res, next) => {
  let newToken = null;
  try {
    const { appointmentDate, appointmentSlot } = req.body;
    const newDate = normalizeDateStr(appointmentDate);
    if (!isValidSlotString(appointmentSlot)) {
      return res.status(400).json({ message: "Appointment slot must look like 09:00 - 09:15" });
    }

    const appointment = await Appointment.findById(req.params.appointmentId);
    if (!appointment) {
      return res.status(404).json({ message: "Appointment not found" });
    }
    assertAppointmentAccess(req, appointment);

    if (!CANCELLABLE_STATUSES.includes(appointment.status)) {
      return res.status(400).json({ message: `Cannot reschedule an appointment with status ${appointment.status}` });
    }
    if (appointment.visitType !== "SCHEDULED") {
      return res.status(400).json({ message: "Walk-in appointments cannot be rescheduled to a scheduled slot" });
    }

    const oldDate = appointment.appointmentDate;
    const oldSlot = appointment.appointmentSlot;
    if (oldDate === newDate && oldSlot === appointmentSlot) {
      return res.status(400).json({ message: "Please choose a different date or time slot." });
    }

    const [doctor, clinic] = await Promise.all([
      DoctorProfile.findOne({ _id: appointment.doctorId, clinicId: appointment.clinicId, isActive: true }).populate("userId", "name"),
      Clinic.findById(appointment.clinicId),
    ]);
    if (!doctor || !clinic) {
      return res.status(404).json({ message: "Doctor not found in this clinic" });
    }

    const slotValidation = await validateDoctorSlotAvailability({
      doctor,
      clinic,
      dateStr: newDate,
      slotStr: appointmentSlot,
      excludeAppointmentId: appointment._id,
    });
    if (!slotValidation.valid) {
      return res.status(slotValidation.status).json({ message: slotValidation.message });
    }
    if (
      oldDate !== newDate &&
      (await findPatientConflict({ patientId: appointment.patientId, doctorId: appointment.doctorId, dateStr: newDate, excludeAppointmentId: appointment._id }))
    ) {
      return res.status(409).json({ message: "This patient already has an active appointment with this doctor on that date." });
    }

    // Keep the old state to clean up the queue only AFTER the new booking is safely saved.
    const previousSnapshot = { _id: appointment._id, clinicId: appointment.clinicId, doctorId: appointment.doctorId, appointmentDate: oldDate };
    const wasCheckedIn = ["CHECKED_IN", "IN_QUEUE"].includes(appointment.status);

    // A token belongs to (doctor, date): keep it for a same-day slot change, issue a new one for a new date
    if (oldDate !== newDate) {
      newToken = await generateNextToken(appointment.clinicId, appointment.doctorId, newDate);
      appointment.tokenSequence = newToken.tokenSequence;
      appointment.tokenNumber = newToken.tokenNumber;
    }
    appointment.appointmentDate = newDate;
    appointment.appointmentSlot = appointmentSlot;
    appointment.status = "CONFIRMED";
    appointment.checkedInAt = null;
    appointment.consultationStartedAt = null;
    appointment.waitTimeMinutes = null;
    appointment.skippedCount = 0;

    try {
      await appointment.save();
    } catch (err) {
      if (newToken) await releaseToken(appointment.clinicId, appointment.doctorId, newDate, newToken.tokenSequence);
      if (err.code === 11000) {
        return res.status(409).json({ message: "That slot was just taken by someone else. Please choose another slot." });
      }
      throw err;
    }

    // Now that the move succeeded, remove the patient from the old day's queue (if they were checked in)
    if (wasCheckedIn) {
      const removed = await removeAppointmentFromQueue(previousSnapshot, { entryStatus: "CANCELLED" });
      if (removed) await broadcastQueueState(previousSnapshot.clinicId, previousSnapshot.doctorId, oldDate);
    }
    if (wasCheckedIn && newDate === todayStr()) {
      // They were already at the clinic: put them straight back into today's queue
      appointment.checkedInAt = new Date();
      await addAppointmentToQueue(appointment);
    }

    await createNotification({
      userId: appointment.patientId,
      clinicId: appointment.clinicId,
      title: "Appointment Rescheduled",
      message: `Rescheduled from ${oldDate} ${oldSlot} to ${newDate} (${appointmentSlot}). Token #${appointment.tokenNumber}.`,
      type: "APPOINTMENT_RESCHEDULED",
      relatedAppointmentId: appointment._id,
    });

    const updatedAppointment = await Appointment.findById(appointment._id)
      .populate("clinicId", "name city address phone")
      .populate(POPULATE_DOCTOR)
      .populate("patientId", "name email phone")
      .lean();

    res.json({ message: "Appointment rescheduled", appointment: updatedAppointment });
  } catch (error) {
    next(error);
  }
};
