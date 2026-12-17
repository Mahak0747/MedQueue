import mongoose from "mongoose";

const queueEntrySchema = new mongoose.Schema(
  {
    appointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Appointment",
      required: true,
    },
    patientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    tokenNumber: {
      type: String,
      required: true,
    },
    tokenSequence: {
      type: Number,
      required: true,
    },
    // Position in the live queue (arrival order, first come first served). Lower = served earlier.
    // Kept separate from tokenSequence so a token number never changes once issued.
    queueOrder: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: ["WAITING", "IN_CONSULTATION", "COMPLETED", "NO_SHOW", "CANCELLED"],
      default: "WAITING",
    },
    visitType: {
      type: String,
      enum: ["SCHEDULED", "WALK_IN"],
      default: "SCHEDULED",
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
    calledAt: {
      type: Date,
      default: null,
    },
    completedAt: {
      type: Date,
      default: null,
    },
  },
  { _id: false }
);

const queueSchema = new mongoose.Schema(
  {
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
    date: {
      type: String, // YYYY-MM-DD
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["ACTIVE", "PAUSED", "CLOSED"],
      default: "ACTIVE",
    },
    pauseReason: {
      type: String,
      default: "",
    },
    currentAppointmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Appointment",
      default: null,
    },
    currentTokenNumber: {
      type: String,
      default: null,
    },
    // Monotonic counter used to hand out queueOrder values atomically
    orderCounter: {
      type: Number,
      default: 0,
    },
    entries: {
      type: [queueEntrySchema],
      default: [],
    },
  },
  { timestamps: true }
);

queueSchema.index({ clinicId: 1, doctorId: 1, date: 1 }, { unique: true });

export default mongoose.model("Queue", queueSchema);
