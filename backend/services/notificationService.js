import Notification from "../models/Notification.js";
import { emitToUser } from "../socket/socketManager.js";

export const createNotification = async ({
  userId,
  clinicId = null,
  title,
  message,
  type = "SYSTEM",
  relatedAppointmentId = null,
}) => {
  if (!userId) return null;
  const notification = await Notification.create({
    userId,
    clinicId,
    title,
    message,
    type,
    relatedAppointmentId,
  });
  emitToUser(String(userId), "notification:new", notification);
  return notification;
};
