import { verifyToken } from "../utils/jwt.js";
import User from "../models/User.js";
import ClinicStaff from "../models/ClinicStaff.js";
import DoctorProfile from "../models/DoctorProfile.js";

export const protect = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return res.status(401).json({ message: "Unauthorized: Missing or invalid token" });
    }
    const token = authHeader.split(" ")[1];
    const decoded = verifyToken(token);
    const user = await User.findById(decoded.id);
    if (!user || !user.isActive) {
      return res.status(401).json({ message: "Unauthorized: User not found or inactive" });
    }
    req.user = user;

    if (["CLINIC_ADMIN", "DOCTOR", "RECEPTIONIST"].includes(user.role)) {
      const memberships = await ClinicStaff.find({ userId: user._id, isActive: true }).lean();
      req.clinicIds = memberships.map((m) => String(m.clinicId));
      req.staffMemberships = memberships;
      if (user.role === "DOCTOR") {
        const docProfiles = await DoctorProfile.find({ userId: user._id, isActive: true }).lean();
        req.doctorProfiles = docProfiles;
      }
    }
    next();
  } catch (error) {
    return res.status(401).json({ message: "Unauthorized: Invalid or expired token" });
  }
};

export const authorizeRoles = (...allowedRoles) => {
  return (req, res, next) => {
    if (!req.user || !allowedRoles.includes(req.user.role)) {
      return res.status(403).json({
        message: `Forbidden: Role ${req.user?.role || "UNKNOWN"} does not have access`,
      });
    }
    next();
  };
};

// Strict clinic-level isolation guard
export const requireClinicAccess = (clinicIdResolver) => {
  return async (req, res, next) => {
    try {
      const clinicId =
        typeof clinicIdResolver === "function"
          ? await clinicIdResolver(req)
          : req.params.clinicId || req.body.clinicId || req.query.clinicId;

      if (!clinicId) {
        return res.status(400).json({ message: "Clinic ID is required for this operation" });
      }

      const targetClinicId = String(clinicId);
      if (!req.clinicIds || !req.clinicIds.includes(targetClinicId)) {
        return res.status(403).json({
          message: "Forbidden: You do not have access to this clinic's records",
        });
      }
      req.targetClinicId = targetClinicId;
      next();
    } catch (error) {
      next(error);
    }
  };
};

// Verifies that :doctorId really is an active doctor of the clinic in the URL, and that a DOCTOR
// user only operates on their own profile. (requireClinicAccess alone only checks the clinic.)
export const requireDoctorInClinic = (clinicParam = "clinicId", doctorParam = "doctorId") => {
  return async (req, res, next) => {
    try {
      const profile = await DoctorProfile.findOne({
        _id: req.params[doctorParam],
        clinicId: req.params[clinicParam],
        isActive: true,
      }).lean();
      if (!profile) {
        return res.status(404).json({ message: "Doctor not found in this clinic" });
      }
      if (req.user.role === "DOCTOR" && String(profile.userId) !== String(req.user._id)) {
        return res.status(403).json({ message: "Forbidden: Doctors can only manage their own queue" });
      }
      req.doctorProfile = profile;
      next();
    } catch (error) {
      next(error);
    }
  };
};
