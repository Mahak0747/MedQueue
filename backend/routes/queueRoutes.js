import express from "express";
import {
  getStaffQueue,
  getPublicClinicDisplay,
  callNextPatient,
  completeConsultation,
  skipPatient,
  markNoShow,
  toggleQueuePause,
} from "../controllers/queueController.js";
import { protect, authorizeRoles, requireClinicAccess, requireDoctorInClinic } from "../middleware/auth.js";
import { registerObjectIdParams } from "../middleware/validateObjectId.js";

const router = express.Router();
registerObjectIdParams(router, "clinicId", "doctorId");

// Public reception display endpoint (strictly non-sensitive token data)
router.get("/public/:clinicId", getPublicClinicDisplay);

// Protected clinic staff queue operations
router.get(
  "/clinic/:clinicId/doctor/:doctorId",
  protect,
  authorizeRoles("CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"),
  requireClinicAccess((req) => req.params.clinicId),
  requireDoctorInClinic(),
  getStaffQueue
);

router.post(
  "/clinic/:clinicId/doctor/:doctorId/call-next",
  protect,
  authorizeRoles("DOCTOR", "CLINIC_ADMIN", "RECEPTIONIST"),
  requireClinicAccess((req) => req.params.clinicId),
  requireDoctorInClinic(),
  callNextPatient
);

router.post(
  "/clinic/:clinicId/doctor/:doctorId/complete",
  protect,
  authorizeRoles("DOCTOR", "CLINIC_ADMIN", "RECEPTIONIST"),
  requireClinicAccess((req) => req.params.clinicId),
  requireDoctorInClinic(),
  completeConsultation
);

router.post(
  "/clinic/:clinicId/doctor/:doctorId/skip",
  protect,
  authorizeRoles("DOCTOR", "CLINIC_ADMIN", "RECEPTIONIST"),
  requireClinicAccess((req) => req.params.clinicId),
  requireDoctorInClinic(),
  skipPatient
);

router.post(
  "/clinic/:clinicId/doctor/:doctorId/no-show",
  protect,
  authorizeRoles("DOCTOR", "CLINIC_ADMIN", "RECEPTIONIST"),
  requireClinicAccess((req) => req.params.clinicId),
  requireDoctorInClinic(),
  markNoShow
);

router.patch(
  "/clinic/:clinicId/doctor/:doctorId/status",
  protect,
  authorizeRoles("DOCTOR", "CLINIC_ADMIN", "RECEPTIONIST"),
  requireClinicAccess((req) => req.params.clinicId),
  requireDoctorInClinic(),
  toggleQueuePause
);

export default router;
