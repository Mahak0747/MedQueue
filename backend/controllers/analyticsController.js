import mongoose from "mongoose";
import Appointment from "../models/Appointment.js";
import DoctorProfile from "../models/DoctorProfile.js";
import { normalizeDateStr, todayStr, addDaysToDateStr, daysBetween } from "../utils/dateHelpers.js";

export const getClinicAnalytics = async (req, res, next) => {
  try {
    const { clinicId } = req.params;
    const today = todayStr();
    const startDate = req.query.startDate ? normalizeDateStr(req.query.startDate) : addDaysToDateStr(today, -6);
    const endDate = req.query.endDate ? normalizeDateStr(req.query.endDate) : today;
    if (startDate > endDate) {
      return res.status(400).json({ message: "Start date must be on or before end date" });
    }
    if (daysBetween(startDate, endDate) > 366) {
      return res.status(400).json({ message: "Date range cannot exceed 366 days" });
    }

    const clinicObjId = new mongoose.Types.ObjectId(clinicId);
    // Doctors see analytics for their own patients only
    const doctorScope =
      req.user.role === "DOCTOR"
        ? { doctorId: { $in: (req.doctorProfiles || []).filter((p) => String(p.clinicId) === String(clinicId)).map((p) => p._id) } }
        : {};

    // Today's operational summary
    const todayAppointments = await Appointment.find({
      clinicId: clinicObjId,
      appointmentDate: today,
      ...doctorScope,
    }).lean();

    const activeDoctorsCount = await DoctorProfile.countDocuments({
      clinicId: clinicObjId,
      isActive: true,
      isAvailableToday: true,
      ...(doctorScope.doctorId ? { _id: doctorScope.doctorId } : {}),
    });

    const todayWaitTimes = todayAppointments
      .map((a) => a.waitTimeMinutes)
      .filter((w) => typeof w === "number");
    const todayAvgWait = todayWaitTimes.length
      ? Math.round(todayWaitTimes.reduce((s, v) => s + v, 0) / todayWaitTimes.length)
      : 0;

    const todaySummary = {
      appointmentsToday: todayAppointments.length,
      completedToday: todayAppointments.filter((a) => a.status === "COMPLETED").length,
      upcomingToday: todayAppointments.filter((a) => ["BOOKED", "CONFIRMED"].includes(a.status)).length,
      waitingToday: todayAppointments.filter((a) => ["CHECKED_IN", "IN_QUEUE"].includes(a.status)).length,
      inConsultationToday: todayAppointments.filter((a) => a.status === "IN_CONSULTATION").length,
      cancelledToday: todayAppointments.filter((a) => a.status === "CANCELLED").length,
      noShowsToday: todayAppointments.filter((a) => a.status === "NO_SHOW").length,
      activeDoctors: activeDoctorsCount,
      averageWaitingTimeMinutes: todayAvgWait,
    };

    // Date-range analytics
    const rangeAppointments = await Appointment.find({
      clinicId: clinicObjId,
      appointmentDate: { $gte: startDate, $lte: endDate },
      ...doctorScope,
    })
      .populate({ path: "doctorId", populate: { path: "userId", select: "name" } })
      .lean();

    const rangeWaitTimes = rangeAppointments
      .map((a) => a.waitTimeMinutes)
      .filter((w) => typeof w === "number");
    const rangeAvgWait = rangeWaitTimes.length
      ? Math.round(rangeWaitTimes.reduce((s, v) => s + v, 0) / rangeWaitTimes.length)
      : 0;

    const rangeSummary = {
      startDate,
      endDate,
      totalAppointments: rangeAppointments.length,
      completedAppointments: rangeAppointments.filter((a) => a.status === "COMPLETED").length,
      cancelledAppointments: rangeAppointments.filter((a) => a.status === "CANCELLED").length,
      noShowAppointments: rangeAppointments.filter((a) => a.status === "NO_SHOW").length,
      walkInAppointments: rangeAppointments.filter((a) => a.visitType === "WALK_IN").length,
      scheduledAppointments: rangeAppointments.filter((a) => a.visitType === "SCHEDULED").length,
      averageWaitingTimeMinutes: rangeAvgWait,
      averageConsultationMinutes: (() => {
        const d = rangeAppointments.map((a) => a.consultationDurationActualMinutes).filter((v) => typeof v === "number");
        return d.length ? Math.round(d.reduce((x, y) => x + y, 0) / d.length) : 0;
      })(),
    };

    // Doctor-wise breakdown
    const doctorMap = new Map();
    for (const apt of rangeAppointments) {
      const docId = String(apt.doctorId?._id || apt.doctorId);
      const docName = apt.doctorId?.userId?.name || "Doctor";
      const spec = apt.doctorId?.specialization || "General";
      if (!doctorMap.has(docId)) {
        doctorMap.set(docId, {
          doctorId: docId,
          doctorName: docName,
          specialization: spec,
          total: 0,
          completed: 0,
          cancelled: 0,
          noShow: 0,
          waitSum: 0,
          waitCount: 0,
        });
      }
      const rec = doctorMap.get(docId);
      rec.total += 1;
      if (apt.status === "COMPLETED") rec.completed += 1;
      if (apt.status === "CANCELLED") rec.cancelled += 1;
      if (apt.status === "NO_SHOW") rec.noShow += 1;
      if (typeof apt.waitTimeMinutes === "number") {
        rec.waitSum += apt.waitTimeMinutes;
        rec.waitCount += 1;
      }
    }

    const doctorStats = Array.from(doctorMap.values()).map((d) => ({
      doctorId: d.doctorId,
      doctorName: d.doctorName,
      specialization: d.specialization,
      total: d.total,
      completed: d.completed,
      cancelled: d.cancelled,
      noShow: d.noShow,
      avgWaitMinutes: d.waitCount ? Math.round(d.waitSum / d.waitCount) : 0,
    }));

    // Daily trend
    const dailyMap = new Map();
    for (const apt of rangeAppointments) {
      const d = apt.appointmentDate;
      if (!dailyMap.has(d)) {
        dailyMap.set(d, { date: d, total: 0, completed: 0, cancelled: 0, noShow: 0 });
      }
      const row = dailyMap.get(d);
      row.total += 1;
      if (apt.status === "COMPLETED") row.completed += 1;
      if (apt.status === "CANCELLED") row.cancelled += 1;
      if (apt.status === "NO_SHOW") row.noShow += 1;
    }

    const dailyTrends = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));

    res.json({
      today,
      todaySummary,
      rangeSummary,
      doctorStats,
      dailyTrends,
    });
  } catch (error) {
    next(error);
  }
};
