import mongoose from "mongoose";

const appointmentSchema = new mongoose.Schema(
  {
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    clinicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Clinic",
      required: true,
      index: true,
    },
    doctorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "DoctorProfile",
      required: true,
      index: true,
    },
    appointmentDate: {
      type: String, // YYYY-MM-DD
      required: true,
      index: true,
    },
    appointmentSlot: {
      type: String, // e.g., "09:30 - 09:45" or "WALK-IN"
      required: true,
    },
    tokenNumber: {
      type: String, // e.g., "001"
      required: true,
    },
    tokenSequence: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: [
        "BOOKED",
        "CONFIRMED",
        "CHECKED_IN",
        "IN_QUEUE",
        "IN_CONSULTATION",
        "COMPLETED",
        "CANCELLED",
        "NO_SHOW",
      ],
      default: "CONFIRMED",
      index: true,
    },
    visitType: {
      type: String,
      enum: ["SCHEDULED", "WALK_IN"],
      default: "SCHEDULED",
    },
    reasonForVisit: {
      type: String,
      default: "General Consultation",
      trim: true,
    },
    checkedInAt: {
      type: Date,
      default: null,
    },
    consultationStartedAt: {
      type: Date,
      default: null,
    },
    consultationCompletedAt: {
      type: Date,
      default: null,
    },
    waitTimeMinutes: {
      type: Number,
      default: null,
    },
    consultationDurationActualMinutes: {
      type: Number,
      default: null,
    },
    skippedCount: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

// Prevent double-booking of the same doctor, date, and scheduled slot for active appointments
appointmentSchema.index(
  { doctorId: 1, appointmentDate: 1, appointmentSlot: 1 },
  {
    unique: true,
    partialFilterExpression: {
      visitType: "SCHEDULED",
      status: { $in: ["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"] },
    },
  }
);

// A patient can hold only one active appointment per doctor per day
appointmentSchema.index(
  { patientId: 1, doctorId: 1, appointmentDate: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["BOOKED", "CONFIRMED", "CHECKED_IN", "IN_QUEUE", "IN_CONSULTATION"] },
    },
  }
);

// Fast lookups for dashboards
appointmentSchema.index({ patientId: 1, appointmentDate: -1 });
appointmentSchema.index({ clinicId: 1, appointmentDate: 1, status: 1 });

// Prevent duplicate token numbers for the same clinic, doctor, and date
appointmentSchema.index(
  { clinicId: 1, doctorId: 1, appointmentDate: 1, tokenNumber: 1 },
  { unique: true }
);

export default mongoose.model("Appointment", appointmentSchema);
