import mongoose from "mongoose";

const operatingHourSchema = new mongoose.Schema(
  {
    day: {
      type: String,
      enum: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
      required: true,
    },
    isOpen: { type: Boolean, default: true },
    openTime: { type: String, default: "09:00" },
    closeTime: { type: String, default: "18:00" },
  },
  { _id: false }
);

const clinicSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Clinic name is required"],
      trim: true,
    },
    description: {
      type: String,
      default: "",
    },
    address: {
      type: String,
      required: [true, "Address is required"],
      trim: true,
    },
    city: {
      type: String,
      required: [true, "City is required"],
      trim: true,
      index: true,
    },
    state: {
      type: String,
      trim: true,
      default: "",
    },
    phone: {
      type: String,
      required: [true, "Contact phone is required"],
      trim: true,
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
      default: "",
    },
    specializations: {
      type: [String],
      default: ["General Medicine"],
      index: true,
    },
    operatingHours: {
      type: [operatingHourSchema],
      default: () => [
        { day: "Monday", isOpen: true, openTime: "09:00", closeTime: "18:00" },
        { day: "Tuesday", isOpen: true, openTime: "09:00", closeTime: "18:00" },
        { day: "Wednesday", isOpen: true, openTime: "09:00", closeTime: "18:00" },
        { day: "Thursday", isOpen: true, openTime: "09:00", closeTime: "18:00" },
        { day: "Friday", isOpen: true, openTime: "09:00", closeTime: "18:00" },
        { day: "Saturday", isOpen: true, openTime: "09:00", closeTime: "14:00" },
        { day: "Sunday", isOpen: false, openTime: "09:00", closeTime: "14:00" },
      ],
    },
    settings: {
      defaultConsultationMinutes: { type: Number, default: 15, min: 5, max: 120 },
      allowWalkIns: { type: Boolean, default: true },
      allowDoctorScheduleEdit: { type: Boolean, default: true },
      maxAdvanceBookingDays: { type: Number, default: 30, min: 1, max: 90 },
    },
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

clinicSchema.index({ name: "text", city: "text", specializations: "text" });

export default mongoose.model("Clinic", clinicSchema);
