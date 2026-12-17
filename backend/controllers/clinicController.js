import Clinic from "../models/Clinic.js";
import ClinicStaff from "../models/ClinicStaff.js";
import DoctorProfile from "../models/DoctorProfile.js";
import User from "../models/User.js";
import Appointment from "../models/Appointment.js";
import AuditLog from "../models/AuditLog.js";
import { todayStr } from "../utils/dateHelpers.js";
import { ACTIVE_STATUSES, CANCELLABLE_STATUSES, cancelAppointmentRecord } from "../services/appointmentService.js";

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Public discovery endpoint for patients
export const listClinics = async (req, res, next) => {
  try {
    const { search, city, specialization } = req.query;
    const filter = { isActive: true };
    const rx = (value) => ({ $regex: escapeRegex(String(value).trim().slice(0, 80)), $options: "i" });

    if (typeof city === "string" && city.trim()) filter.city = rx(city);
    if (typeof specialization === "string" && specialization.trim()) filter.specializations = rx(specialization);
    if (typeof search === "string" && search.trim()) {
      const r = rx(search);
      filter.$or = [{ name: r }, { city: r }, { address: r }, { specializations: r }, { description: r }];
    }

    const clinics = await Clinic.find(filter).select("-adminId").sort({ createdAt: -1 }).limit(100).lean();

    const clinicIds = clinics.map((c) => c._id);
    const doctors = await DoctorProfile.find({ clinicId: { $in: clinicIds }, isActive: true })
      .populate("userId", "name")
      .lean();

    const enriched = clinics.map((clinic) => {
      const clinicDoctors = doctors.filter((d) => String(d.clinicId) === String(clinic._id));
      return {
        ...clinic,
        doctorCount: clinicDoctors.length,
        doctorsPreview: clinicDoctors.map((d) => ({
          _id: d._id,
          name: d.userId?.name,
          specialization: d.specialization,
          isAvailableToday: d.isAvailableToday,
        })),
      };
    });

    res.json({ clinics: enriched });
  } catch (error) {
    next(error);
  }
};

export const getClinicById = async (req, res, next) => {
  try {
    const clinic = await Clinic.findById(req.params.clinicId).select("-adminId").lean();
    if (!clinic || !clinic.isActive) {
      return res.status(404).json({ message: "Clinic not found" });
    }

    // Public endpoint: doctor name only (no personal email / phone)
    const doctors = await DoctorProfile.find({ clinicId: clinic._id, isActive: true })
      .select("-blockedSlots")
      .populate("userId", "name")
      .lean();

    res.json({ clinic, doctors });
  } catch (error) {
    next(error);
  }
};

export const createClinic = async (req, res, next) => {
  try {
    const { name, description, address, city, state, phone, email, specializations, operatingHours, settings } = req.body;

    const clinic = await Clinic.create({
      name,
      description: description || "",
      address,
      city,
      state: state || "",
      phone,
      email: email || req.user.email,
      specializations: specializations && specializations.length ? specializations : ["General Medicine"],
      ...(operatingHours ? { operatingHours } : {}),
      ...(settings ? { settings } : {}),
      adminId: req.user._id,
    });

    await ClinicStaff.create({
      clinicId: clinic._id,
      userId: req.user._id,
      role: "CLINIC_ADMIN",
    });

    await AuditLog.create({
      clinicId: clinic._id,
      actorId: req.user._id,
      action: "CREATE_CLINIC",
      entityType: "Clinic",
      entityId: String(clinic._id),
      details: { name: clinic.name },
    });

    res.status(201).json({ message: "Clinic registered successfully", clinic });
  } catch (error) {
    next(error);
  }
};

export const updateClinic = async (req, res, next) => {
  try {
    const { clinicId } = req.params;
    const body = req.body;
    const set = {};

    for (const key of ["name", "description", "address", "city", "state", "phone", "email", "specializations", "operatingHours"]) {
      if (body[key] !== undefined) set[key] = body[key];
    }
    // Merge settings key by key so a partial update never wipes the other settings
    if (body.settings) {
      for (const [k, v] of Object.entries(body.settings)) {
        set[`settings.${k}`] = v;
      }
    }

    if (Object.keys(set).length === 0) {
      return res.status(400).json({ message: "No valid fields supplied to update" });
    }

    const clinic = await Clinic.findByIdAndUpdate(clinicId, { $set: set }, { new: true, runValidators: true });
    if (!clinic) {
      return res.status(404).json({ message: "Clinic not found" });
    }

    await AuditLog.create({
      clinicId: clinic._id,
      actorId: req.user._id,
      action: "UPDATE_CLINIC",
      entityType: "Clinic",
      entityId: String(clinic._id),
      details: { updatedFields: Object.keys(set) },
    });

    res.json({ message: "Clinic updated successfully", clinic });
  } catch (error) {
    next(error);
  }
};

export const getClinicStaff = async (req, res, next) => {
  try {
    const { clinicId } = req.params;
    const staff = await ClinicStaff.find({ clinicId, isActive: true })
      .populate("userId", "name email phone role isActive createdAt")
      .lean();

    const doctorProfiles = await DoctorProfile.find({ clinicId, isActive: true }).lean();
    const docMap = new Map(doctorProfiles.map((d) => [String(d.userId), d]));

    const formatted = staff
      .filter((s) => s.userId)
      .map((s) => ({
        staffId: s._id,
        userId: s.userId._id,
        name: s.userId.name,
        email: s.userId.email,
        phone: s.userId.phone,
        role: s.role,
        doctorProfile: docMap.get(String(s.userId._id)) || null,
      }));

    res.json({ staff: formatted });
  } catch (error) {
    next(error);
  }
};

export const addClinicStaff = async (req, res, next) => {
  try {
    const { clinicId } = req.params;
    const {
      name,
      email,
      password,
      phone,
      role,
      specialization,
      qualification,
      experienceYears,
      consultationDurationMinutes,
      roomNumber,
      bio,
      schedule,
    } = req.body;

    const normalizedEmail = email.toLowerCase();
    let user = await User.findOne({ email: normalizedEmail });

    if (!user) {
      if (!password) {
        return res.status(400).json({ message: "An initial password is required for a new staff account" });
      }
      user = await User.create({
        name,
        email: normalizedEmail,
        password,
        phone: phone || "",
        role,
      });
    } else if (user.role !== role) {
      // Never silently change what an existing account is allowed to do
      return res.status(400).json({
        message:
          user.role === "PATIENT"
            ? "This email belongs to a registered patient account. Use a staff email address."
            : `This email already belongs to an account with role ${user.role}; it cannot be added as ${role}.`,
      });
    }

    const existingMembership = await ClinicStaff.findOne({ clinicId, userId: user._id });
    if (existingMembership && existingMembership.isActive) {
      return res.status(409).json({ message: "This user is already assigned to this clinic" });
    }

    if (existingMembership) {
      existingMembership.isActive = true;
      existingMembership.role = role;
      await existingMembership.save();
    } else {
      await ClinicStaff.create({ clinicId, userId: user._id, role });
    }

    let doctorProfile = null;
    if (role === "DOCTOR") {
      const clinic = await Clinic.findById(clinicId);
      const spec = specialization || "General Medicine";
      if (clinic && !clinic.specializations.includes(spec)) {
        clinic.specializations.push(spec);
        await clinic.save();
      }

      doctorProfile = await DoctorProfile.findOneAndUpdate(
        { clinicId, userId: user._id },
        {
          clinicId,
          userId: user._id,
          specialization: spec,
          qualification: qualification || "MBBS, MD",
          experienceYears: experienceYears ?? 5,
          consultationDurationMinutes: consultationDurationMinutes || clinic?.settings?.defaultConsultationMinutes || 15,
          roomNumber: roomNumber || "Room 101",
          bio: bio || "",
          ...(schedule ? { schedule } : {}),
          isActive: true,
        },
        { new: true, upsert: true, setDefaultsOnInsert: true, runValidators: true }
      );
    }

    await AuditLog.create({
      clinicId,
      actorId: req.user._id,
      action: `ADD_${role}`,
      entityType: "User",
      entityId: String(user._id),
      details: { name: user.name, email: user.email, role },
    });

    res.status(201).json({
      message: `${role === "DOCTOR" ? "Doctor" : "Receptionist"} added successfully`,
      staffMember: {
        userId: user._id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role,
        doctorProfile,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const removeClinicStaff = async (req, res, next) => {
  try {
    const { clinicId, userId } = req.params;
    const cancelAppointments = req.query.cancelAppointments === "true";

    if (String(userId) === String(req.user._id)) {
      return res.status(400).json({ message: "You cannot remove yourself as clinic admin" });
    }

    const membership = await ClinicStaff.findOne({ clinicId, userId, isActive: true });
    if (!membership) {
      return res.status(404).json({ message: "Staff member not found in this clinic" });
    }
    if (membership.role === "CLINIC_ADMIN") {
      return res.status(400).json({ message: "Clinic administrators cannot be removed from here" });
    }

    // A doctor with upcoming appointments cannot just disappear: those patients must be handled first.
    let cancelled = 0;
    if (membership.role === "DOCTOR") {
      const profile = await DoctorProfile.findOne({ clinicId, userId, isActive: true });
      if (profile) {
        const upcoming = await Appointment.find({
          doctorId: profile._id,
          appointmentDate: { $gte: todayStr() },
          status: { $in: ACTIVE_STATUSES },
        });
        if (upcoming.length > 0 && !cancelAppointments) {
          return res.status(409).json({
            message: `This doctor still has ${upcoming.length} active appointment(s) from today onwards. Cancel them first, or confirm removal to cancel them automatically and notify the patients.`,
            activeAppointments: upcoming.length,
          });
        }
        for (const apt of upcoming) {
          if (!CANCELLABLE_STATUSES.includes(apt.status)) {
            // A consultation currently in progress: let it finish, then removal can be repeated
            return res.status(409).json({
              message: "A consultation with this doctor is currently in progress. Complete it before removing the doctor.",
            });
          }
        }
        for (const apt of upcoming) {
          await cancelAppointmentRecord(apt, { reason: "The doctor is no longer available at this clinic." });
          cancelled += 1;
        }
      }
    }

    membership.isActive = false;
    await membership.save();
    await DoctorProfile.findOneAndUpdate({ clinicId, userId }, { isActive: false });

    await AuditLog.create({
      clinicId,
      actorId: req.user._id,
      action: "REMOVE_STAFF",
      entityType: "User",
      entityId: String(userId),
      details: { cancelledAppointments: cancelled },
    });

    res.json({
      message: cancelled
        ? `Staff member removed. ${cancelled} appointment(s) were cancelled and patients notified.`
        : "Staff member removed from clinic",
      cancelledAppointments: cancelled,
    });
  } catch (error) {
    next(error);
  }
};
