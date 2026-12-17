import express from "express";
import { z } from "zod";
import {
  getAvailableSlots,
  bookAppointment,
  registerWalkIn,
  checkInAppointment,
  getMyAppointments,
  getClinicAppointments,
  cancelAppointment,
  rescheduleAppointment,
} from "../controllers/appointmentController.js";
import { protect, authorizeRoles, requireClinicAccess } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { registerObjectIdParams } from "../middleware/validateObjectId.js";

const router = express.Router();
registerObjectIdParams(router, "doctorId", "clinicId", "appointmentId");

const objectId = (label) => z.string({ required_error: `${label} is required` }).regex(/^[a-f0-9]{24}$/i, `${label} is invalid`);
const dateRule = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD");
const slotRule = z.string().regex(/^\d{2}:\d{2} - \d{2}:\d{2}$/, "Slot must look like 09:00 - 09:15");

const bookSchema = z.object({
  clinicId: objectId("Clinic ID"),
  doctorId: objectId("Doctor ID"),
  appointmentDate: dateRule,
  appointmentSlot: slotRule,
  reasonForVisit: z.string().max(300).optional(),
  patientId: objectId("Patient ID").optional(),
});

const walkInSchema = z.object({
  clinicId: objectId("Clinic ID"),
  doctorId: objectId("Doctor ID"),
  patientName: z.string().trim().min(2, "Patient name is required").max(100),
  phone: z.string().trim().min(5, "Phone number is required").max(30),
  email: z.string().trim().email("Invalid email address").optional().or(z.literal("")),
  reasonForVisit: z.string().max(300).optional(),
});

const rescheduleSchema = z.object({
  appointmentDate: dateRule,
  appointmentSlot: slotRule,
});

router.get("/slots/:doctorId", getAvailableSlots);
router.get("/my", protect, authorizeRoles("PATIENT"), getMyAppointments);
router.get(
  "/clinic/:clinicId",
  protect,
  authorizeRoles("CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"),
  requireClinicAccess((req) => req.params.clinicId),
  getClinicAppointments
);
router.post(
  "/",
  protect,
  authorizeRoles("PATIENT", "CLINIC_ADMIN", "RECEPTIONIST"),
  validate(bookSchema),
  bookAppointment
);
router.post(
  "/walk-in",
  protect,
  authorizeRoles("CLINIC_ADMIN", "RECEPTIONIST"),
  validate(walkInSchema),
  registerWalkIn
);
router.patch(
  "/:appointmentId/check-in",
  protect,
  authorizeRoles("CLINIC_ADMIN", "RECEPTIONIST"),
  checkInAppointment
);
router.patch("/:appointmentId/cancel", protect, authorizeRoles("PATIENT", "CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"), cancelAppointment);
router.patch(
  "/:appointmentId/reschedule",
  protect,
  authorizeRoles("PATIENT", "CLINIC_ADMIN", "RECEPTIONIST"),
  validate(rescheduleSchema),
  rescheduleAppointment
);

export default router;
