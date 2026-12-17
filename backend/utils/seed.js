import "dotenv/config";
import mongoose from "mongoose";
import User from "../models/User.js";
import Clinic from "../models/Clinic.js";
import ClinicStaff from "../models/ClinicStaff.js";
import DoctorProfile from "../models/DoctorProfile.js";
import Appointment from "../models/Appointment.js";
import Queue from "../models/Queue.js";
import TokenCounter from "../models/TokenCounter.js";
import Notification from "../models/Notification.js";
import { todayStr, addDaysToDateStr, getDayOfWeek, formatTokenNumber } from "./dateHelpers.js";
import { generateNextToken } from "../services/tokenService.js";

/*
 * Safe to run any number of times, on any day:
 *  - users / clinics / staff / doctor profiles are looked up first and only created when missing
 *  - appointments are upserted on their natural unique key (clinic + doctor + date + token)
 *  - today's live queue is only created when no queue exists yet, so re-running never resets a running day
 */

const PASSWORD = "Password@123";

const upsertUser = async ({ name, email, phone, role, gender = "", address = "" }) => {
  let user = await User.findOne({ email: email.toLowerCase() });
  if (!user) {
    user = await User.create({ name, email: email.toLowerCase(), password: PASSWORD, phone, role, gender, address });
  }
  return user;
};

const ensureClinic = async (lookupEmail, data) => {
  let clinic = await Clinic.findOne({ email: lookupEmail });
  if (!clinic) clinic = await Clinic.create({ ...data, email: lookupEmail });
  return clinic;
};

const ensureStaff = async (clinicId, userId, role) =>
  ClinicStaff.findOneAndUpdate({ clinicId, userId }, { clinicId, userId, role, isActive: true }, { upsert: true, new: true });

const ensureDoctorProfile = async (clinicId, userId, fields) => {
  const existing = await DoctorProfile.findOne({ clinicId, userId });
  if (existing) return existing;
  return DoctorProfile.create({ clinicId, userId, isAvailableToday: true, isActive: true, ...fields });
};

// Idempotent appointment insert keyed by the unique token index
const ensureAppointment = async (clinicId, doctorId, date, tokenSeq, fields) => {
  const tokenNumber = formatTokenNumber(tokenSeq);
  const res = await Appointment.findOneAndUpdate(
    { clinicId, doctorId, appointmentDate: date, tokenNumber },
    { $setOnInsert: { clinicId, doctorId, appointmentDate: date, tokenNumber, tokenSequence: tokenSeq, visitType: "SCHEDULED", ...fields } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );
  await TokenCounter.updateOne({ clinicId, doctorId, date }, { $max: { seq: tokenSeq } }, { upsert: true });
  return res;
};

const findBookableDay = (doctor, fromDate) => {
  for (let i = 1; i <= 14; i += 1) {
    const d = addDaysToDateStr(fromDate, i);
    const row = doctor.schedule.find((s) => s.day === getDayOfWeek(d));
    if (row?.isAvailable) return d;
  }
  return null;
};

const seed = async () => {
  const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/medqueue";
  await mongoose.connect(uri);
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
  console.log(`Connected to ${uri} for seeding...`);

  // ---- Users ----
  const adminUser = await upsertUser({ name: "Vikram Malhotra", email: "admin@citycare.medqueue", phone: "+91-9810011001", role: "CLINIC_ADMIN", gender: "Male", address: "42 Healthcare Avenue, Sector 18" });
  const doctor1User = await upsertUser({ name: "Dr. Ananya Sharma", email: "dr.sharma@citycare.medqueue", phone: "+91-9810011002", role: "DOCTOR", gender: "Female" });
  const doctor2User = await upsertUser({ name: "Dr. Rohan Patel", email: "dr.patel@citycare.medqueue", phone: "+91-9810011003", role: "DOCTOR", gender: "Male" });
  const receptionistUser = await upsertUser({ name: "Neha Kapoor", email: "reception@citycare.medqueue", phone: "+91-9810011004", role: "RECEPTIONIST", gender: "Female" });
  const sunriseAdmin = await upsertUser({ name: "Meera Iyer", email: "admin@sunrise.medqueue", phone: "+91-9810011005", role: "CLINIC_ADMIN", gender: "Female" });
  const sunriseDoctorUser = await upsertUser({ name: "Dr. Karthik Rao", email: "dr.rao@sunrise.medqueue", phone: "+91-9810011006", role: "DOCTOR", gender: "Male" });

  const patient1 = await upsertUser({ name: "Aarav Verma", email: "aarav.verma@patient.medqueue", phone: "+91-9820022001", role: "PATIENT", gender: "Male", address: "B-14 Green Park, New Delhi" });
  const patient2 = await upsertUser({ name: "Priya Nair", email: "priya.nair@patient.medqueue", phone: "+91-9820022002", role: "PATIENT", gender: "Female", address: "204 Lotus Residency, New Delhi" });
  const patient3 = await upsertUser({ name: "Kabir Mehta", email: "kabir.mehta@patient.medqueue", phone: "+91-9820022003", role: "PATIENT", gender: "Male", address: "88 Civil Lines, New Delhi" });
  const patient4 = await upsertUser({ name: "Sneha Joshi", email: "sneha.joshi@patient.medqueue", phone: "+91-9820022004", role: "PATIENT", gender: "Female", address: "19 Vasant Kunj, New Delhi" });

  // ---- Clinics ----
  const clinic = await ensureClinic("contact@citycare.medqueue", {
    name: "CityCare Multi-Specialty Clinic",
    description: "Modern outpatient clinic offering General Medicine, Cardiology, and Preventive Health consultations with digital queue tracking.",
    address: "Plot 42, Healthcare Avenue, Connaught Place",
    city: "New Delhi",
    state: "Delhi",
    phone: "+91-11-40506070",
    specializations: ["General Medicine", "Cardiology"],
    adminId: adminUser._id,
  });
  const secondClinic = await ensureClinic("hello@sunrisehealth.medqueue", {
    name: "Sunrise Family Polyclinic",
    description: "Neighborhood family care center specializing in Internal Medicine.",
    address: "112 MG Road, Indiranagar",
    city: "Bengaluru",
    state: "Karnataka",
    phone: "+91-80-25501234",
    specializations: ["Internal Medicine"],
    adminId: sunriseAdmin._id,
  });

  // ---- Staff memberships (each clinic has its own administrator => demonstrates data isolation) ----
  await ensureStaff(clinic._id, adminUser._id, "CLINIC_ADMIN");
  await ensureStaff(clinic._id, doctor1User._id, "DOCTOR");
  await ensureStaff(clinic._id, doctor2User._id, "DOCTOR");
  await ensureStaff(clinic._id, receptionistUser._id, "RECEPTIONIST");
  await ensureStaff(secondClinic._id, sunriseAdmin._id, "CLINIC_ADMIN");
  await ensureStaff(secondClinic._id, sunriseDoctorUser._id, "DOCTOR");

  // ---- Doctor profiles ----
  const doc1 = await ensureDoctorProfile(clinic._id, doctor1User._id, {
    specialization: "General Medicine",
    qualification: "MBBS, MD (Internal Medicine)",
    experienceYears: 11,
    consultationDurationMinutes: 15,
    roomNumber: "Room 101",
    bio: "Senior General Physician focused on preventive care, diabetes, and hypertension management.",
  });
  const doc2 = await ensureDoctorProfile(clinic._id, doctor2User._id, {
    specialization: "Cardiology",
    qualification: "MBBS, MD, DM (Cardiology)",
    experienceYears: 14,
    consultationDurationMinutes: 20,
    roomNumber: "Room 204",
    bio: "Consultant Cardiologist specializing in non-invasive cardiac diagnostics and wellness.",
  });
  await ensureDoctorProfile(secondClinic._id, sunriseDoctorUser._id, {
    specialization: "Internal Medicine",
    qualification: "MBBS, MD",
    experienceYears: 9,
    consultationDurationMinutes: 15,
    roomNumber: "Room 12",
    bio: "Internal medicine physician for adults and seniors.",
  });

  // ---- Historical appointments (analytics) ----
  const today = todayStr();
  const hist = [
    { back: 3, seq: 1, patient: patient2, slot: "09:00 - 09:15", status: "COMPLETED", wait: 9, dur: 13 },
    { back: 2, seq: 1, patient: patient1, slot: "09:30 - 09:45", status: "COMPLETED", wait: 8, dur: 14 },
    { back: 2, seq: 2, patient: patient2, slot: "10:00 - 10:15", status: "COMPLETED", wait: 12, dur: 15 },
    { back: 1, seq: 1, patient: patient3, slot: "10:30 - 10:45", status: "COMPLETED", wait: 10, dur: 16 },
    { back: 1, seq: 2, patient: patient4, slot: "11:00 - 11:15", status: "NO_SHOW", wait: null, dur: null },
  ];
  for (const h of hist) {
    await ensureAppointment(clinic._id, doc1._id, addDaysToDateStr(today, -h.back), h.seq, {
      patientId: h.patient._id,
      appointmentSlot: h.slot,
      status: h.status,
      reasonForVisit: "Routine Health Check",
      waitTimeMinutes: h.wait,
      consultationDurationActualMinutes: h.dur,
    });
  }

  // ---- Today's live workflow for Dr. Ananya Sharma ----
  const queueExists = await Queue.exists({ clinicId: clinic._id, doctorId: doc1._id, date: today });
  if (!queueExists) {
    const now = Date.now();
    const at = (minAgo) => new Date(now - minAgo * 60000);

    const apt1 = await ensureAppointment(clinic._id, doc1._id, today, 1, {
      patientId: patient1._id, appointmentSlot: "09:00 - 09:15", status: "COMPLETED", reasonForVisit: "Fever & Seasonal Flu",
      checkedInAt: at(45), consultationStartedAt: at(38), consultationCompletedAt: at(24), waitTimeMinutes: 7, consultationDurationActualMinutes: 14,
    });
    const apt2 = await ensureAppointment(clinic._id, doc1._id, today, 2, {
      patientId: patient2._id, appointmentSlot: "09:15 - 09:30", status: "IN_CONSULTATION", reasonForVisit: "Blood Pressure Follow-up",
      checkedInAt: at(25), consultationStartedAt: at(8), waitTimeMinutes: 17,
    });
    const apt3 = await ensureAppointment(clinic._id, doc1._id, today, 3, {
      patientId: patient3._id, appointmentSlot: "09:30 - 09:45", status: "IN_QUEUE", reasonForVisit: "Annual Wellness Review", checkedInAt: at(12),
    });
    const apt4 = await ensureAppointment(clinic._id, doc1._id, today, 4, {
      patientId: patient4._id, appointmentSlot: "WALK-IN", status: "IN_QUEUE", visitType: "WALK_IN", reasonForVisit: "Migraine Consultation", checkedInAt: at(5),
    });

    const entry = (apt, order, status, joined, extra = {}) => ({
      appointmentId: apt._id, patientId: apt.patientId, tokenNumber: apt.tokenNumber, tokenSequence: apt.tokenSequence,
      queueOrder: order, status, visitType: apt.visitType, joinedAt: joined, ...extra,
    });

    try {
      await Queue.create({
        clinicId: clinic._id,
        doctorId: doc1._id,
        date: today,
        status: "ACTIVE",
        orderCounter: 4,
        currentAppointmentId: apt2._id,
        currentTokenNumber: apt2.tokenNumber,
        entries: [
          entry(apt1, 1, "COMPLETED", at(45), { calledAt: at(38), completedAt: at(24) }),
          entry(apt2, 2, "IN_CONSULTATION", at(25), { calledAt: at(8) }),
          entry(apt3, 3, "WAITING", at(12)),
          entry(apt4, 4, "WAITING", at(5)),
        ],
      });
    } catch (err) {
      if (err.code !== 11000) throw err; // another seed run created it first
    }

    if (!(await Notification.exists({ userId: patient3._id, relatedAppointmentId: apt3._id }))) {
      await Notification.create({
        userId: patient3._id, clinicId: clinic._id, title: "Checked In to Queue",
        message: "You are checked in for Dr. Ananya Sharma with Token #003.", type: "QUEUE_UPDATE", relatedAppointmentId: apt3._id,
      });
    }
  }

  // ---- Upcoming bookings so patient dashboards have something to show ----
  const upcoming = [
    { patient: patient1, doctor: doc1, slot: "10:00 - 10:15", reason: "Follow-up consultation" },
    { patient: patient2, doctor: doc2, slot: "11:00 - 11:20", reason: "Cardiac wellness check" },
  ];
  for (const u of upcoming) {
    const date = findBookableDay(u.doctor, today);
    if (!date) continue;
    const already = await Appointment.exists({
      patientId: u.patient._id, doctorId: u.doctor._id, appointmentDate: { $gt: today },
      status: { $in: ["BOOKED", "CONFIRMED"] },
    });
    if (already) continue;
    const slotTaken = await Appointment.exists({ doctorId: u.doctor._id, appointmentDate: date, appointmentSlot: u.slot, status: { $in: ["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"] } });
    if (slotTaken) continue;
    const { tokenSequence, tokenNumber } = await generateNextToken(clinic._id, u.doctor._id, date);
    await Appointment.create({
      patientId: u.patient._id, clinicId: clinic._id, doctorId: u.doctor._id, appointmentDate: date,
      appointmentSlot: u.slot, tokenNumber, tokenSequence, status: "CONFIRMED", reasonForVisit: u.reason,
    });
  }

  const counts = {
    users: await User.countDocuments(), clinics: await Clinic.countDocuments(), doctors: await DoctorProfile.countDocuments(),
    appointments: await Appointment.countDocuments(), queues: await Queue.countDocuments(),
  };
  console.log("Seed completed successfully!", JSON.stringify(counts));
  console.log(`Demo credentials (password for ALL accounts: ${PASSWORD}):`);
  console.log("  Clinic Admin (CityCare)  : admin@citycare.medqueue");
  console.log("  Doctor 1 (CityCare)      : dr.sharma@citycare.medqueue");
  console.log("  Doctor 2 (CityCare)      : dr.patel@citycare.medqueue");
  console.log("  Receptionist (CityCare)  : reception@citycare.medqueue");
  console.log("  Clinic Admin (Sunrise)   : admin@sunrise.medqueue");
  console.log("  Doctor (Sunrise)         : dr.rao@sunrise.medqueue");
  console.log("  Patient 1                : aarav.verma@patient.medqueue");
  console.log("  Patient 2                : priya.nair@patient.medqueue");
  console.log("  Patient 3                : kabir.mehta@patient.medqueue (waiting, Token #003)");
  console.log("  Patient 4                : sneha.joshi@patient.medqueue (waiting walk-in, Token #004)");

  await mongoose.disconnect();
};

seed()
  .then(() => process.exit(0))
  .catch(async (err) => {
    console.error("Seed error:", err);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  });
