import express from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { register, login, getMe, updateProfile } from "../controllers/authController.js";
import { protect } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";

const router = express.Router();

const isTestEnv = process.env.NODE_ENV === "test";

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.LOGIN_RATE_LIMIT_MAX) || (isTestEnv ? 200 : 15),
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many failed login attempts. Please try again in 15 minutes." },
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: isTestEnv ? 200 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many registration attempts from this IP. Please try again later." },
});

const passwordRule = z.string().min(8, "Password must be at least 8 characters").max(128, "Password is too long");

const registerSchema = z
  .object({
    name: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
    email: z.string().trim().email("Invalid email address"),
    password: passwordRule,
    phone: z.string().trim().max(30).optional(),
    role: z.enum(["PATIENT", "CLINIC_ADMIN"]).optional(),
    clinicName: z.string().trim().optional(),
    clinicAddress: z.string().trim().optional(),
    clinicCity: z.string().trim().optional(),
    clinicPhone: z.string().trim().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.role !== "CLINIC_ADMIN") return;
    const need = [
      ["clinicName", "Clinic name"],
      ["clinicAddress", "Clinic address"],
      ["clinicCity", "Clinic city"],
    ];
    for (const [key, label] of need) {
      if (!data[key] || data[key].length < 2) {
        ctx.addIssue({ code: "custom", path: [key], message: `${label} is required to register a clinic` });
      }
    }
    if (!(data.clinicPhone || data.phone)) {
      ctx.addIssue({ code: "custom", path: ["clinicPhone"], message: "A clinic contact phone is required" });
    }
  });

const loginSchema = z.object({
  email: z.string().trim().email("Invalid email address"),
  password: z.string().min(1, "Password is required").max(128),
});

const profileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(30).optional(),
  dateOfBirth: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Date of birth must be YYYY-MM-DD").optional(),
  gender: z.enum(["Male", "Female", "Other", "Prefer not to say", ""]).optional(),
  address: z.string().trim().max(300).optional(),
  currentPassword: z.string().max(128).optional().or(z.literal("")),
  password: passwordRule.optional().or(z.literal("")),
});

router.post("/register", registerLimiter, validate(registerSchema), register);
router.post("/login", loginLimiter, validate(loginSchema), login);
router.get("/me", protect, getMe);
router.put("/profile", protect, validate(profileSchema), updateProfile);

export default router;
