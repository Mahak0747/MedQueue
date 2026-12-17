import DoctorProfile from "../models/DoctorProfile.js";
import Clinic from "../models/Clinic.js";
import Appointment from "../models/Appointment.js";
import AuditLog from "../models/AuditLog.js";
import { todayStr } from "../utils/dateHelpers.js";
import { ACTIVE_STATUSES, getScheduleSlotsForDate } from "../services/appointmentService.js";

export const listClinicDoctors = async (req, res, next) => {
  try {
    const { clinicId } = req.params;
    const doctors = await DoctorProfile.find({ clinicId, isActive: true })
      .select("-blockedSlots")
      .populate("userId", "name")
      .lean();
    res.json({ doctors });
  } catch (error) {
    next(error);
  }
};

export const getDoctorProfile = async (req, res, next) => {
  try {
    const doctor = await DoctorProfile.findById(req.params.doctorId)
      .select("-blockedSlots")
      .populate("userId", "name")
      .populate("clinicId", "name city address phone operatingHours settings")
      .lean();
    if (!doctor || !doctor.isActive) {
      return res.status(404).json({ message: "Doctor profile not found" });
    }
    res.json({ doctor });
  } catch (error) {
    next(error);
  }
};

const ADMIN_FIELDS = [
  "specialization",
  "qualification",
  "experienceYears",
  "consultationDurationMinutes",
  "roomNumber",
  "bio",
  "schedule",
  "blockedSlots",
  "isAvailableToday",
];
// A doctor may not rename their own specialization / credentials; the clinic admin controls those.
const DOCTOR_FIELDS = ["consultationDurationMinutes", "roomNumber", "bio", "schedule", "blockedSlots", "isAvailableToday"];

export const updateDoctorScheduleAndProfile = async (req, res, next) => {
  try {
    const { doctorId } = req.params;
    const doctor = await DoctorProfile.findById(doctorId);
    if (!doctor || !doctor.isActive) {
      return res.status(404).json({ message: "Doctor profile not found" });
    }

    const clinicIdStr = String(doctor.clinicId);
    if (!req.clinicIds || !req.clinicIds.includes(clinicIdStr)) {
      return res.status(403).json({ message: "Forbidden: Not authorized for this clinic" });
    }

    let allowedFields = ADMIN_FIELDS;
    if (req.user.role === "DOCTOR") {
      if (String(doctor.userId) !== String(req.user._id)) {
        return res.status(403).json({ message: "Forbidden: Doctors can only edit their own profile" });
      }
      const clinic = await Clinic.findById(doctor.clinicId).lean();
      if ((req.body.schedule || req.body.blockedSlots) && clinic && clinic.settings?.allowDoctorScheduleEdit === false) {
        return res.status(403).json({
          message: "Clinic administrator has disabled self-service schedule editing for doctors",
        });
      }
      allowedFields = DOCTOR_FIELDS;
    }

    const today = todayStr();

    // Blocking a slot that already has an active booking would silently strand that patient
    if (req.body.blockedSlots) {
      const newBlocks = req.body.blockedSlots.filter((b) => b.date >= today);
      for (const b of newBlocks) {
        const clash = await Appointment.exists({
          doctorId: doctor._id,
          appointmentDate: b.date,
          appointmentSlot: b.slot,
          status: { $in: ACTIVE_STATUSES },
        });
        if (clash) {
          return res.status(409).json({
            message: `Slot ${b.slot} on ${b.date} already has an active appointment. Reschedule or cancel it before blocking the slot.`,
          });
        }
      }
    }

    for (const field of allowedFields) {
      if (req.body[field] !== undefined && field !== "isAvailableToday") {
        doctor[field] = req.body[field];
      }
    }

    if (req.body.isAvailableToday !== undefined && allowedFields.includes("isAvailableToday")) {
      doctor.isAvailableToday = req.body.isAvailableToday;
      // The flag is valid for today only; maintenance resets it on the next day
      doctor.availabilityDate = req.body.isAvailableToday ? null : today;
    }

    await doctor.save();

    // Warn about already-booked future appointments that no longer fit the new weekly schedule
    let affectedAppointments = 0;
    if (req.body.schedule) {
      const future = await Appointment.find({
        doctorId: doctor._id,
        appointmentDate: { $gte: today },
        visitType: "SCHEDULED",
        status: { $in: ["BOOKED", "CONFIRMED"] },
      })
        .select("appointmentDate appointmentSlot")
        .lean();
      affectedAppointments = future.filter(
        (a) => !getScheduleSlotsForDate(doctor, a.appointmentDate).slots.includes(a.appointmentSlot)
      ).length;
    }

    await AuditLog.create({
      clinicId: doctor.clinicId,
      actorId: req.user._id,
      action: "UPDATE_DOCTOR_PROFILE",
      entityType: "DoctorProfile",
      entityId: String(doctor._id),
      details: { updatedFields: Object.keys(req.body) },
    });

    const updated = await DoctorProfile.findById(doctor._id).populate("userId", "name email phone").lean();
    res.json({
      message:
        affectedAppointments > 0
          ? `Schedule updated. ${affectedAppointments} existing appointment(s) no longer match the new schedule and may need rescheduling.`
          : "Doctor profile & schedule updated",
      doctor: updated,
      affectedAppointments,
    });
  } catch (error) {
    next(error);
  }
};
