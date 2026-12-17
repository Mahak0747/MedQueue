import User from "../models/User.js";
import ClinicStaff from "../models/ClinicStaff.js";
import Clinic from "../models/Clinic.js";
import DoctorProfile from "../models/DoctorProfile.js";
import bcrypt from "bcryptjs";
import { signToken } from "../utils/jwt.js";

const DUMMY_HASH = bcrypt.hashSync("medqueue-dummy-password", 10);

const buildUserPayload = async (user) => {
  const base = {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    role: user.role,
    dateOfBirth: user.dateOfBirth,
    gender: user.gender,
    address: user.address,
  };

  if (["CLINIC_ADMIN", "DOCTOR", "RECEPTIONIST"].includes(user.role)) {
    const memberships = await ClinicStaff.find({ userId: user._id, isActive: true })
      .populate("clinicId", "name city address phone specializations settings")
      .lean();
    base.clinics = memberships
      .filter((m) => m.clinicId)
      .map((m) => ({
        clinicId: m.clinicId._id,
        name: m.clinicId.name,
        city: m.clinicId.city,
        address: m.clinicId.address,
        staffRole: m.role,
        settings: m.clinicId.settings,
      }));

    if (user.role === "DOCTOR") {
      const profiles = await DoctorProfile.find({ userId: user._id, isActive: true })
        .populate("clinicId", "name city")
        .lean();
      base.doctorProfiles = profiles;
    }
  }
  return base;
};

export const register = async (req, res, next) => {
  try {
    const { name, email, password, phone, role, clinicName, clinicAddress, clinicCity, clinicPhone } = req.body;
    const normalizedEmail = email.toLowerCase();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      return res.status(409).json({ message: "An account with this email already exists" });
    }

    // Only PATIENT or CLINIC_ADMIN can self-register; Doctors/Receptionists are added by a Clinic Admin
    const finalRole = role === "CLINIC_ADMIN" ? "CLINIC_ADMIN" : "PATIENT";

    const user = await User.create({
      name,
      email: normalizedEmail,
      password,
      phone: phone || "",
      role: finalRole,
    });

    if (finalRole === "CLINIC_ADMIN") {
      try {
        const clinic = await Clinic.create({
          name: clinicName,
          address: clinicAddress,
          city: clinicCity,
          phone: clinicPhone || phone,
          email: normalizedEmail,
          adminId: user._id,
        });
        await ClinicStaff.create({
          clinicId: clinic._id,
          userId: user._id,
          role: "CLINIC_ADMIN",
        });
      } catch (clinicErr) {
        // Do not leave a half-registered admin account behind
        await ClinicStaff.deleteMany({ userId: user._id });
        await Clinic.deleteMany({ adminId: user._id });
        await User.deleteOne({ _id: user._id });
        throw clinicErr;
      }
    }

    const token = signToken({ id: user._id, role: user.role });
    const userPayload = await buildUserPayload(user);

    res.status(201).json({
      message: "Registration successful",
      token,
      user: userPayload,
    });
  } catch (error) {
    next(error);
  }
};

export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: email.toLowerCase() }).select("+password");
    if (!user || !user.isActive) {
      // Burn the same bcrypt time so response time does not reveal whether the email exists
      await bcrypt.compare(password, DUMMY_HASH);
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password" });
    }

    const token = signToken({ id: user._id, role: user.role });
    const userPayload = await buildUserPayload(user);

    res.json({
      message: "Login successful",
      token,
      user: userPayload,
    });
  } catch (error) {
    next(error);
  }
};

export const getMe = async (req, res, next) => {
  try {
    const userPayload = await buildUserPayload(req.user);
    res.json({ user: userPayload });
  } catch (error) {
    next(error);
  }
};

export const updateProfile = async (req, res, next) => {
  try {
    const { name, phone, dateOfBirth, gender, address, password, currentPassword } = req.body;
    const user = await User.findById(req.user._id).select("+password");

    if (password) {
      if (!currentPassword || !(await user.comparePassword(currentPassword))) {
        return res.status(400).json({ message: "Current password is required and must be correct to set a new password" });
      }
      user.password = password;
    }

    if (name) user.name = name;
    if (phone !== undefined) user.phone = phone;
    if (dateOfBirth !== undefined) user.dateOfBirth = dateOfBirth;
    if (gender !== undefined) user.gender = gender;
    if (address !== undefined) user.address = address;

    await user.save();
    const userPayload = await buildUserPayload(user);
    res.json({ message: "Profile updated successfully", user: userPayload });
  } catch (error) {
    next(error);
  }
};
