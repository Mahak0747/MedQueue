import mongoose from "mongoose";

const clinicStaffSchema = new mongoose.Schema(
  {
    clinicId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Clinic",
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ["CLINIC_ADMIN", "DOCTOR", "RECEPTIONIST"],
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

clinicStaffSchema.index({ clinicId: 1, userId: 1 }, { unique: true });

export default mongoose.model("ClinicStaff", clinicStaffSchema);
