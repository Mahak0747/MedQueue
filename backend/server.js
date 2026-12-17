import "dotenv/config";
import http from "http";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import rateLimit from "express-rate-limit";

import { connectDB } from "./config/db.js";
import { initSocket } from "./socket/socketManager.js";
import { notFound, errorHandler } from "./middleware/errorHandler.js";
import { todayStr, getTimezone } from "./utils/dateHelpers.js";
import { assertJwtSecretConfigured } from "./utils/jwt.js";
import { dailyMaintenanceMiddleware, runDailyMaintenance } from "./services/maintenanceService.js";

import authRoutes from "./routes/authRoutes.js";
import clinicRoutes from "./routes/clinicRoutes.js";
import doctorRoutes from "./routes/doctorRoutes.js";
import appointmentRoutes from "./routes/appointmentRoutes.js";
import queueRoutes from "./routes/queueRoutes.js";
import notificationRoutes from "./routes/notificationRoutes.js";
import analyticsRoutes from "./routes/analyticsRoutes.js";

assertJwtSecretConfigured();

const app = express();
const server = http.createServer(app);

// CLIENT_URL may hold several comma-separated origins (e.g. localhost and 127.0.0.1 variants of the Vite URL)
const clientOrigins = (process.env.CLIENT_URL || "http://localhost:5173,http://127.0.0.1:5173")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use(helmet());
app.use(cors({ origin: clientOrigins, credentials: true }));
app.use(express.json({ limit: "1mb" }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === "test" ? 100000 : 1500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many requests, please try again later." },
});
app.use("/api", apiLimiter);

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    service: "MedQueue API",
    timestamp: new Date().toISOString(),
    // The clinic's calendar day / zone, so the UI agrees with the server about what "today" is
    today: todayStr(),
    timezone: getTimezone(),
  });
});

// Once per calendar day: reset "unavailable today" flags and close out stale appointments
app.use("/api", dailyMaintenanceMiddleware);

app.use("/api/auth", authRoutes);
app.use("/api/clinics", clinicRoutes);
app.use("/api/doctors", doctorRoutes);
app.use("/api/appointments", appointmentRoutes);
app.use("/api/queues", queueRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/analytics", analyticsRoutes);

app.use(notFound);
app.use(errorHandler);

initSocket(server, clientOrigins);

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  await connectDB();
  await runDailyMaintenance();
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.error(`Port ${PORT} is already in use. Stop the other process or change PORT in backend/.env.`);
      process.exit(1);
    }
    throw err;
  });
  server.listen(PORT, () => {
    console.log(`MedQueue Backend running on http://localhost:${PORT} (clinic time zone: ${process.env.APP_TIMEZONE || "Asia/Kolkata"})`);
  });
};

if (process.env.NODE_ENV !== "test") {
  startServer();
}

export { app, server };
