import mongoose from "mongoose";
import { Server } from "socket.io";
import { verifyToken } from "../utils/jwt.js";
import User from "../models/User.js";
import ClinicStaff from "../models/ClinicStaff.js";
import DoctorProfile from "../models/DoctorProfile.js";

let ioInstance = null;

const MAX_ROOMS_PER_SOCKET = 25;
const isId = (v) => typeof v === "string" && mongoose.Types.ObjectId.isValid(v) && /^[a-f0-9]{24}$/i.test(v);

/*
 * Room model
 *  user:<userId>                      private room of one logged-in user (notifications, own queue position)
 *  clinicStaff:<clinicId>             CLINIC_ADMIN / RECEPTIONIST members of that clinic -> FULL queue snapshots
 *  doctorQueue:<clinicId>:<doctorId>  the DOCTOR who owns that profile -> FULL snapshot of THEIR queue only
 *  publicClinic:<clinicId>            anyone (TV display, patients) -> token numbers only, no personal data
 *  publicDoctor:<clinicId>:<doctorId> anyone -> token numbers only for one doctor
 */
export const initSocket = (httpServer, corsOrigin) => {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: corsOrigin || "http://localhost:5173",
      methods: ["GET", "POST"],
      credentials: true,
    },
  });

  // Connection authentication.
  //  - A token, when supplied, MUST be valid (invalid tokens are rejected).
  //  - Without a token only the anonymous "display mode" is allowed, which can only ever join public rooms.
  ioInstance.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      const displayMode = socket.handshake.auth?.displayMode === true;

      if (token) {
        const decoded = verifyToken(token);
        const user = await User.findById(decoded.id).lean();
        if (!user || !user.isActive) {
          return next(new Error("Unauthorized socket user"));
        }
        socket.user = user;
        socket.staffMemberships = [];
        if (["CLINIC_ADMIN", "DOCTOR", "RECEPTIONIST"].includes(user.role)) {
          socket.staffMemberships = await ClinicStaff.find({ userId: user._id, isActive: true }).lean();
        }
        return next();
      }

      if (displayMode) {
        socket.isPublicDisplay = true;
        socket.staffMemberships = [];
        return next();
      }

      return next(new Error("Authentication token required"));
    } catch (err) {
      return next(new Error("Invalid socket authentication token"));
    }
  });

  ioInstance.on("connection", (socket) => {
    if (socket.user) {
      socket.join(`user:${socket.user._id}`);
    }

    const roomBudgetLeft = () => socket.rooms.size < MAX_ROOMS_PER_SOCKET;

    // Admin / receptionist operations room (full queue data for every doctor of the clinic)
    socket.on("join:clinicStaff", async (payload) => {
      const clinicId = payload?.clinicId;
      if (!socket.user || !isId(clinicId)) {
        return socket.emit("room:error", { message: "Forbidden: authentication required" });
      }
      // Re-check membership live so removed staff lose access without reconnecting
      const membership = await ClinicStaff.findOne({
        userId: socket.user._id,
        clinicId,
        isActive: true,
        role: { $in: ["CLINIC_ADMIN", "RECEPTIONIST"] },
      }).lean();
      if (!membership || !roomBudgetLeft()) {
        return socket.emit("room:error", { message: "Forbidden: Not authorized for this clinic staff room" });
      }
      socket.join(`clinicStaff:${clinicId}`);
      socket.emit("room:joined", { room: `clinicStaff:${clinicId}` });
    });

    // Doctor room: only for the doctor's own profile
    socket.on("join:doctorQueue", async (payload) => {
      const { clinicId, doctorId } = payload || {};
      if (!socket.user || socket.user.role !== "DOCTOR" || !isId(clinicId) || !isId(doctorId)) {
        return socket.emit("room:error", { message: "Forbidden: not a doctor queue room" });
      }
      const profile = await DoctorProfile.findOne({ _id: doctorId, clinicId, userId: socket.user._id, isActive: true }).lean();
      const membership = profile
        ? await ClinicStaff.findOne({ userId: socket.user._id, clinicId, isActive: true }).lean()
        : null;
      if (!profile || !membership || !roomBudgetLeft()) {
        return socket.emit("room:error", { message: "Forbidden: Not authorized for this doctor queue" });
      }
      socket.join(`doctorQueue:${clinicId}:${doctorId}`);
      socket.emit("room:joined", { room: `doctorQueue:${clinicId}:${doctorId}` });
    });

    // Public display / patient queue room (token data only, no personal information)
    socket.on("join:publicQueue", (payload) => {
      const { clinicId, doctorId } = payload || {};
      if (!isId(clinicId) || (doctorId !== undefined && !isId(doctorId)) || !roomBudgetLeft()) return;
      socket.join(`publicClinic:${clinicId}`);
      if (doctorId) {
        socket.join(`publicDoctor:${clinicId}:${doctorId}`);
      }
      socket.emit("room:joined", { room: `publicClinic:${clinicId}` });
    });

    socket.on("leave:publicQueue", (payload) => {
      const { clinicId, doctorId } = payload || {};
      if (!isId(clinicId)) return;
      socket.leave(`publicClinic:${clinicId}`);
      if (isId(doctorId)) socket.leave(`publicDoctor:${clinicId}:${doctorId}`);
    });
  });

  return ioInstance;
};

export const getIO = () => ioInstance;

export const emitToUser = (userId, event, payload) => {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${userId}`).emit(event, payload);
};

export const emitQueueUpdate = ({ clinicId, doctorId, date, snapshot }) => {
  if (!ioInstance) return;

  const staffPayload = { clinicId, doctorId, date, snapshot };

  // Full snapshot (patient names / phones) only to verified staff of this clinic,
  // and to the one doctor who owns this queue.
  ioInstance.to(`clinicStaff:${clinicId}`).to(`doctorQueue:${clinicId}:${doctorId}`).emit("queue:staffUpdated", staffPayload);

  // Public-safe projection only (token numbers; no names, phones, emails or reasons)
  const publicPayload = { clinicId, doctorId, date, publicDisplay: snapshot.publicDisplay };
  ioInstance.to(`publicClinic:${clinicId}`).to(`publicDoctor:${clinicId}:${doctorId}`).emit("queue:publicUpdated", publicPayload);

  // Each patient gets ONLY their own position, in their own private room
  for (const entry of snapshot.entries || []) {
    const patientUserId = entry.patientId?._id || entry.patientId;
    if (!patientUserId) continue;
    ioInstance.to(`user:${patientUserId}`).emit("patient:queueUpdated", {
      clinicId,
      doctorId,
      date,
      appointmentId: entry.appointmentId?._id || entry.appointmentId,
      tokenNumber: entry.tokenNumber,
      status: entry.status,
      patientsAhead: entry.patientsAhead,
      estimatedWaitMinutes: entry.estimatedWaitMinutes,
      nowServing: snapshot.publicDisplay.nowServing,
      queueStatus: snapshot.status,
    });
  }
};
