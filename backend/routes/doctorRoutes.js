import express from "express";
import { z } from "zod";
import {
  listClinicDoctors,
  getDoctorProfile,
  updateDoctorScheduleAndProfile,
} from "../controllers/doctorController.js";
import { protect, authorizeRoles } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { registerObjectIdParams } from "../middleware/validateObjectId.js";
import { scheduleSchema } from "./clinicRoutes.js";

const router = express.Router();
registerObjectIdParams(router, "clinicId", "doctorId");

const updateDoctorSchema = z
  .object({
    specialization: z.string().trim().min(2).max(80).optional(),
    qualification: z.string().max(120).optional(),
    experienceYears: z.coerce.number().min(0).max(70).optional(),
    consultationDurationMinutes: z.coerce.number().int().min(5).max(120).optional(),
    roomNumber: z.string().trim().max(40).optional(),
    bio: z.string().max(1000).optional(),
    schedule: scheduleSchema.optional(),
    blockedSlots: z
      .array(
        z.object({
          date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Blocked date must be YYYY-MM-DD"),
          slot: z.string().regex(/^\d{2}:\d{2} - \d{2}:\d{2}$/, "Blocked slot must look like 09:00 - 09:15"),
          reason: z.string().max(200).optional(),
        })
      )
      .max(500)
      .optional(),
    isAvailableToday: z.boolean().optional(),
  })
  .strict();

router.get("/clinic/:clinicId", listClinicDoctors);
router.get("/:doctorId", getDoctorProfile);
router.put(
  "/:doctorId",
  protect,
  authorizeRoles("CLINIC_ADMIN", "DOCTOR"),
  validate(updateDoctorSchema),
  updateDoctorScheduleAndProfile
);

export default router;
