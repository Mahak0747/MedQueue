import mongoose from "mongoose";

const scheduleSlotSchema = new mongoose.Schema(
  {
    day: {
      type: String,
      enum: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      required: true,
    },
    isAvailable: { type: Boolean, default: true },
    startTime: { type: String, default: "09:00" },
    endTime: { type: String, default: "17:00" },
    slotDurationMinutes: { type: Number, default: 15, min: 5, max: 120 },
  },
  { _id: false }
);

const doctorProfileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    clinicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Clinic",
      required: true,
      index: true,
    },
    specialization: {
      type: String,
      required: [true, "Specialization is required"],
      trim: true,
    },
    qualification: {
      type: String,
      default: "MBBS, MD",
      trim: true,
    },
    experienceYears: {
      type: Number,
      default: 5,
      min: 0,
    },
    consultationDurationMinutes: {
      type: Number,
      default: 15,
      min: 5,
      max: 120,
    },
    roomNumber: {
      type: String,
      default: "Room 101",
      trim: true,
    },
    bio: {
      type: String,
      default: "",
    },
    schedule: {
      type: [scheduleSlotSchema],
      default: () => [
        { day: "Monday", isAvailable: true, startTime: "09:00", endTime: "17:00", slotDurationMinutes: 15 },
        { day: "Tuesday", isAvailable: true, startTime: "09:00", endTime: "17:00", slotDurationMinutes: 15 },
        { day: "Wednesday", isAvailable: true, startTime: "09:00", endTime: "17:00", slotDurationMinutes: 15 },
        { day: "Thursday", isAvailable: true, startTime: "09:00", endTime: "17:00", slotDurationMinutes: 15 },
        { day: "Friday", isAvailable: true, startTime: "09:00", endTime: "17:00", slotDurationMinutes: 15 },
        { day: "Saturday", isAvailable: true, startTime: "09:00", endTime: "13:00", slotDurationMinutes: 15 },
        { day: "Sunday", isAvailable: false, startTime: "09:00", endTime: "13:00", slotDurationMinutes: 15 },
      ],
    },
    blockedSlots: {
      type: [
        {
          date: { type: String, required: true },
          slot: { type: String, required: true },
          reason: { type: String, default: "Unavailable" },
        },
      ],
      default: [],
    },
    // "Unavailable today" is a same-day flag: availabilityDate records the day it was switched off,
    // and the daily maintenance job turns it back on automatically on the next day.
    isAvailableToday: {
      type: Boolean,
      default: true,
    },
    availabilityDate: {
      type: String,
      default: null,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

doctorProfileSchema.index({ clinicId: 1, userId: 1 }, { unique: true });

export default mongoose.model("DoctorProfile", doctorProfileSchema);
