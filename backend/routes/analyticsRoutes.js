import express from "express";
import { getClinicAnalytics } from "../controllers/analyticsController.js";
import { protect, authorizeRoles, requireClinicAccess } from "../middleware/auth.js";

const router = express.Router();

router.get(
  "/clinic/:clinicId",
  protect,
  authorizeRoles("CLINIC_ADMIN", "RECEPTIONIST", "DOCTOR"),
  requireClinicAccess((req) => req.params.clinicId),
  getClinicAnalytics
);

export default router;
