import mongoose from "mongoose";

// Atomic per-clinic, per-doctor, per-date counter to guarantee unique sequential tokens
const tokenCounterSchema = new mongoose.Schema({
  clinicId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Clinic",
    required: true,
  },
  doctorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "DoctorProfile",
    required: true,
  },
  date: {
    type: String,
    required: true,
  },
  seq: {
    type: Number,
    default: 0,
  },
});

tokenCounterSchema.index({ clinicId: 1, doctorId: 1, date: 1 }, { unique: true });

export default mongoose.model("TokenCounter", tokenCounterSchema);
