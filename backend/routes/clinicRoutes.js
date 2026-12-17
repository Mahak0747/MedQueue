import express from "express";
import { z } from "zod";
import {
  listClinics,
  getClinicById,
  createClinic,
  updateClinic,
  getClinicStaff,
  addClinicStaff,
  removeClinicStaff,
} from "../controllers/clinicController.js";
import { protect, authorizeRoles, requireClinicAccess } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { registerObjectIdParams } from "../middleware/validateObjectId.js";

const router = express.Router();
registerObjectIdParams(router, "clinicId", "userId");

const timeRule = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM (24h)");
const weekdayRule = z.enum(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);

export const scheduleRowSchema = z
  .object({
    day: weekdayRule,
    isAvailable: z.boolean(),
    startTime: timeRule,
    endTime: timeRule,
    slotDurationMinutes: z.coerce.number().int().min(5).max(120),
  })
  .refine((r) => !r.isAvailable || r.startTime < r.endTime, {
    message: "End time must be after start time",
    path: ["endTime"],
  });

export const scheduleSchema = z
  .array(scheduleRowSchema)
  .max(7)
  .refine((rows) => new Set(rows.map((r) => r.day)).size === rows.length, { message: "Each weekday may appear only once" });

const operatingHoursSchema = z
  .array(
    z
      .object({ day: weekdayRule, isOpen: z.boolean(), openTime: timeRule, closeTime: timeRule })
      .refine((r) => !r.isOpen || r.openTime < r.closeTime, { message: "Closing time must be after opening time", path: ["closeTime"] })
  )
  .max(7);

const settingsSchema = z
  .object({
    defaultConsultationMinutes: z.coerce.number().int().min(5).max(120).optional(),
    allowWalkIns: z.boolean().optional(),
    allowDoctorScheduleEdit: z.boolean().optional(),
    maxAdvanceBookingDays: z.coerce.number().int().min(1).max(90).optional(),
  })
  .strict();

const createClinicSchema = z.object({
  name: z.string().trim().min(2, "Clinic name is required").max(120),
  description: z.string().max(1000).optional(),
  address: z.string().trim().min(3, "Address is required").max(300),
  city: z.string().trim().min(2, "City is required").max(100),
  state: z.string().max(100).optional(),
  phone: z.string().trim().min(5, "Phone is required").max(30),
  email: z.string().email().optional().or(z.literal("")),
  specializations: z.array(z.string().trim().min(1).max(80)).max(30).optional(),
  operatingHours: operatingHoursSchema.optional(),
  settings: settingsSchema.optional(),
});

const updateClinicSchema = createClinicSchema.partial();

const addStaffSchema = z.object({
  name: z.string().trim().min(2, "Staff name is required").max(100),
  email: z.string().trim().email("Valid email is required"),
  password: z.string().min(8, "Password must be at least 8 characters").max(128).optional(),
  phone: z.string().max(30).optional(),
  role: z.enum(["DOCTOR", "RECEPTIONIST"]),
  specialization: z.string().trim().min(2).max(80).optional(),
  qualification: z.string().max(120).optional(),
  experienceYears: z.coerce.number().min(0).max(70).optional(),
  consultationDurationMinutes: z.coerce.number().min(5).max(120).optional(),
  roomNumber: z.string().max(40).optional(),
  bio: z.string().max(1000).optional(),
  schedule: scheduleSchema.optional(),
});

router.get("/", listClinics);
router.get("/:clinicId", getClinicById);
router.post("/", protect, authorizeRoles("CLINIC_ADMIN"), validate(createClinicSchema), createClinic);
router.put(
  "/:clinicId",
  protect,
  authorizeRoles("CLINIC_ADMIN"),
  requireClinicAccess((req) => req.params.clinicId),
  validate(updateClinicSchema),
  updateClinic
);
router.get(
  "/:clinicId/staff",
  protect,
  authorizeRoles("CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"),
  requireClinicAccess((req) => req.params.clinicId),
  getClinicStaff
);
router.post(
  "/:clinicId/staff",
  protect,
  authorizeRoles("CLINIC_ADMIN"),
  requireClinicAccess((req) => req.params.clinicId),
  validate(addStaffSchema),
  addClinicStaff
);
router.delete(
  "/:clinicId/staff/:userId",
  protect,
  authorizeRoles("CLINIC_ADMIN"),
  requireClinicAccess((req) => req.params.clinicId),
  removeClinicStaff
);

export default router;
