/*
 * MedQueue integration tests.
 *
 * Runs the real Express app + Socket.IO server against a REAL MongoDB (MONGODB_TEST_URI).
 * WARNING: the test database is dropped at the start and at the end. Never point it at medqueue.
 *
 * Run with:  npm test   (Windows PowerShell: npm.cmd test)
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { io as ioClient } from "socket.io-client";

dotenv.config();
process.env.NODE_ENV = "test";
process.env.LOGIN_RATE_LIMIT_MAX = "8";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEST_URI = process.env.MONGODB_TEST_URI || "mongodb://127.0.0.1:27017/medqueue_test";
if (/\/medqueue(\?|$)/.test(TEST_URI)) {
  console.error("Refusing to run: MONGODB_TEST_URI points at the real 'medqueue' database. Use medqueue_test.");
  process.exit(1);
}

// ---------------------------------------------------------------------------------------------
// Boot: connect, wipe, rebuild indexes (dropDatabase also drops the unique indexes the tests rely on)
// ---------------------------------------------------------------------------------------------
const { server } = await import("../server.js");
const { default: Appointment } = await import("../models/Appointment.js");
const { default: Queue } = await import("../models/Queue.js");
const { default: DoctorProfile } = await import("../models/DoctorProfile.js");
const { default: Notification } = await import("../models/Notification.js");
const { generateNextToken } = await import("../services/tokenService.js");
const { runDailyMaintenance } = await import("../services/maintenanceService.js");
const { signToken } = await import("../utils/jwt.js");
const { todayStr, addDaysToDateStr, getDayOfWeek } = await import("../utils/dateHelpers.js");

try {
  await mongoose.connect(TEST_URI, { serverSelectionTimeoutMS: 5000 });
} catch (err) {
  console.error(`Cannot connect to MongoDB at ${TEST_URI}\n${err.message}\nStart MongoDB first (see README).`);
  process.exit(2);
}
await mongoose.connection.db.dropDatabase();
await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));

await new Promise((resolve) => server.listen(0, resolve));
const port = server.address().port;
const BASE = `http://127.0.0.1:${port}`;

const api = async (urlPath, { method = "GET", token, body } = {}) => {
  const res = await fetch(`${BASE}/api${urlPath}`, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  return { status: res.status, data };
};

// ---------------------------------------------------------------------------------------------
// Tiny test runner: every test runs even if an earlier one failed; exit code reflects the result.
// ---------------------------------------------------------------------------------------------
const results = [];
let n = 0;
const test = async (name, fn) => {
  n += 1;
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  [PASS] ${String(n).padStart(2, "0")}. ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.log(`  [FAIL] ${String(n).padStart(2, "0")}. ${name}\n         ${String(err.stack || err.message).split("\n").slice(0, 6).join("\n         ")}`);
  }
};

const FULL_WEEK = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => ({
  day,
  isAvailable: true,
  startTime: "09:00",
  endTime: "17:00",
  slotDurationMinutes: 15,
}));

const today = todayStr();
const futureDay = addDaysToDateStr(today, 2); // a future date; every weekday is open in FULL_WEEK
const futureDay2 = addDaysToDateStr(today, 3);
const S = {}; // shared state between tests

console.log(`Running MedQueue Integration Tests (clinic time zone date: ${today}) ...`);

// ============================== AUTHENTICATION & AUTHORIZATION ===================================
await test("Clinic admin registration creates clinic + staff membership", async () => {
  const r = await api("/auth/register", {
    method: "POST",
    body: {
      name: "Test Admin", email: "admin1@test.com", password: "Password@123", phone: "9999999991", role: "CLINIC_ADMIN",
      clinicName: "Alpha Clinic", clinicAddress: "101 Main St", clinicCity: "Delhi", clinicPhone: "011-223344",
    },
  });
  assert.equal(r.status, 201);
  assert.ok(r.data.token);
  assert.equal(r.data.user.role, "CLINIC_ADMIN");
  assert.equal(r.data.user.clinics.length, 1);
  assert.equal(r.data.user.password, undefined, "password must never be returned");
  S.adminToken = r.data.token;
  S.clinic1 = r.data.user.clinics[0].clinicId;
});

await test("Second clinic admin registers (used for isolation tests)", async () => {
  const r = await api("/auth/register", {
    method: "POST",
    body: { name: "Second Admin", email: "admin2@test.com", password: "Password@123", role: "CLINIC_ADMIN", clinicName: "Beta Clinic", clinicAddress: "202 Oak St", clinicCity: "Mumbai", clinicPhone: "022-111222" },
  });
  assert.equal(r.status, 201);
  S.admin2Token = r.data.token;
  S.clinic2 = r.data.user.clinics[0].clinicId;
});

await test("Registration validation: clinic fields required, no privileged self-registration, weak/duplicate rejected", async () => {
  const noClinic = await api("/auth/register", { method: "POST", body: { name: "No Clinic", email: "nc@test.com", password: "Password@123", role: "CLINIC_ADMIN" } });
  assert.equal(noClinic.status, 400);
  assert.equal(await mongoose.model("User").countDocuments({ email: "nc@test.com" }), 0, "no orphan admin account");

  const doctorSelf = await api("/auth/register", { method: "POST", body: { name: "Sneaky Doc", email: "sneaky@test.com", password: "Password@123", role: "DOCTOR" } });
  assert.equal(doctorSelf.status, 400);

  const weak = await api("/auth/register", { method: "POST", body: { name: "Weak Pw", email: "weak@test.com", password: "short" } });
  assert.equal(weak.status, 400);

  const dup = await api("/auth/register", { method: "POST", body: { name: "Dup Admin", email: "ADMIN1@test.com", password: "Password@123" } });
  assert.equal(dup.status, 409, "email uniqueness is case-insensitive");
});

await test("Login: wrong password 401, correct password works, passwords are bcrypt-hashed", async () => {
  const bad = await api("/auth/login", { method: "POST", body: { email: "admin1@test.com", password: "WrongPassword" } });
  assert.equal(bad.status, 401);
  const unknown = await api("/auth/login", { method: "POST", body: { email: "nobody@test.com", password: "Password@123" } });
  assert.equal(unknown.status, 401);
  assert.equal(unknown.data.message, bad.data.message, "no user enumeration");
  const ok = await api("/auth/login", { method: "POST", body: { email: "admin1@test.com", password: "Password@123" } });
  assert.equal(ok.status, 200);
  const raw = await mongoose.connection.db.collection("users").findOne({ email: "admin1@test.com" });
  assert.match(raw.password, /^\$2[aby]\$/, "stored password must be a bcrypt hash");
});

await test("JWT protection: missing / garbage / tampered tokens are rejected", async () => {
  assert.equal((await api("/auth/me")).status, 401);
  assert.equal((await api("/auth/me", { token: "garbage" })).status, 401);
  const tampered = S.adminToken.slice(0, -3) + (S.adminToken.endsWith("abc") ? "xyz" : "abc");
  assert.equal((await api("/auth/me", { token: tampered })).status, 401);
  assert.equal((await api("/auth/me", { token: S.adminToken })).status, 200);
  assert.equal((await api("/notifications")).status, 401);
});

// ============================== STAFF, DOCTORS, ISOLATION =========================================
await test("Admin adds doctors + receptionist; staff roles cannot be silently changed", async () => {
  const addDoc = (email, name, extra = {}) =>
    api(`/clinics/${S.clinic1}/staff`, {
      method: "POST", token: S.adminToken,
      body: { name, email, password: "Password@123", role: "DOCTOR", specialization: "General Medicine", consultationDurationMinutes: 15, roomNumber: "Room 1", schedule: FULL_WEEK, ...extra },
    });
  const d1 = await addDoc("doc1@test.com", "Dr. Test One");
  assert.equal(d1.status, 201);
  S.doctor1 = d1.data.staffMember.doctorProfile._id;
  S.doctor1UserId = d1.data.staffMember.userId;
  const d2 = await addDoc("doc2@test.com", "Dr. Test Two", { roomNumber: "Room 2" });
  assert.equal(d2.status, 201);
  S.doctor2 = d2.data.staffMember.doctorProfile._id;

  const rec = await api(`/clinics/${S.clinic1}/staff`, { method: "POST", token: S.adminToken, body: { name: "Rita Reception", email: "rec@test.com", password: "Password@123", role: "RECEPTIONIST" } });
  assert.equal(rec.status, 201);

  const mismatch = await api(`/clinics/${S.clinic1}/staff`, { method: "POST", token: S.adminToken, body: { name: "x y", email: "doc1@test.com", role: "RECEPTIONIST" } });
  assert.equal(mismatch.status, 400, "an existing DOCTOR account can't be re-added as RECEPTIONIST");

  const noPw = await api(`/clinics/${S.clinic1}/staff`, { method: "POST", token: S.adminToken, body: { name: "No Pw", email: "nopw@test.com", role: "RECEPTIONIST" } });
  assert.equal(noPw.status, 400, "new staff accounts need an explicit password");

  const login = async (email) => (await api("/auth/login", { method: "POST", body: { email, password: "Password@123" } })).data.token;
  S.doc1Token = await login("doc1@test.com");
  S.doc2Token = await login("doc2@test.com");
  S.recToken = await login("rec@test.com");
});

await test("Clinic data isolation: another clinic's admin gets 403 everywhere", async () => {
  const t = S.admin2Token;
  const attempts = [
    api(`/clinics/${S.clinic1}/staff`, { token: t }),
    api(`/appointments/clinic/${S.clinic1}`, { token: t }),
    api(`/analytics/clinic/${S.clinic1}`, { token: t }),
    api(`/queues/clinic/${S.clinic1}/doctor/${S.doctor1}`, { token: t }),
    api(`/queues/clinic/${S.clinic1}/doctor/${S.doctor1}/call-next`, { token: t, method: "POST", body: {} }),
    api(`/appointments/walk-in`, { token: t, method: "POST", body: { clinicId: S.clinic1, doctorId: S.doctor1, patientName: "Intruder", phone: "1234567" } }),
    api(`/clinics/${S.clinic1}`, { token: t, method: "PUT", body: { name: "Hijacked" } }),
    api(`/doctors/${S.doctor1}`, { token: t, method: "PUT", body: { roomNumber: "Hijacked" } }),
    api(`/clinics/${S.clinic1}/staff/${S.doctor1UserId}`, { token: t, method: "DELETE" }),
  ];
  for (const r of await Promise.all(attempts)) assert.equal(r.status, 403);

  // Own clinic id but another clinic's doctor id must not work either
  const crossDoc = await api(`/queues/clinic/${S.clinic2}/doctor/${S.doctor1}`, { token: t });
  assert.equal(crossDoc.status, 404);
  assert.notEqual((await api(`/clinics/${S.clinic1}`)).data.clinic.name, "Hijacked");
});

await test("Role-based access: patients cannot use staff routes; doctors only touch their own queue/profile", async () => {
  const p = await api("/auth/register", { method: "POST", body: { name: "Patient One", email: "p1@test.com", password: "Password@123", phone: "9000000001" } });
  const p2 = await api("/auth/register", { method: "POST", body: { name: "Patient Two", email: "p2@test.com", password: "Password@123", phone: "9000000002" } });
  const p3 = await api("/auth/register", { method: "POST", body: { name: "Patient Three", email: "p3@test.com", password: "Password@123", phone: "9000000003" } });
  S.p1Token = p.data.token; S.p2Token = p2.data.token; S.p3Token = p3.data.token;
  S.p1Id = p.data.user.id; S.p2Id = p2.data.user.id; S.p3Id = p3.data.user.id;

  assert.equal((await api(`/clinics/${S.clinic1}/staff`, { token: S.p1Token })).status, 403);
  assert.equal((await api(`/analytics/clinic/${S.clinic1}`, { token: S.p1Token })).status, 403);
  assert.equal((await api(`/queues/clinic/${S.clinic1}/doctor/${S.doctor1}/call-next`, { method: "POST", token: S.p1Token, body: {} })).status, 403);
  assert.equal((await api(`/appointments/walk-in`, { method: "POST", token: S.p1Token, body: { clinicId: S.clinic1, doctorId: S.doctor1, patientName: "X Y", phone: "12345" } })).status, 403);
  assert.equal((await api(`/appointments/my`, { token: S.adminToken })).status, 403, "/my is patient-only");

  // Doctor 2 cannot operate doctor 1's queue, nor edit their profile
  assert.equal((await api(`/queues/clinic/${S.clinic1}/doctor/${S.doctor1}/call-next`, { method: "POST", token: S.doc2Token, body: {} })).status, 403);
  assert.equal((await api(`/queues/clinic/${S.clinic1}/doctor/${S.doctor1}`, { token: S.doc2Token })).status, 403);
  assert.equal((await api(`/doctors/${S.doctor1}`, { method: "PUT", token: S.doc2Token, body: { roomNumber: "Mine now" } })).status, 403);
  // invalid ids -> clean 400, not 500
  assert.equal((await api(`/clinics/not-an-id`)).status, 400);
});

await test("Doctors only see their own patients in the appointment list", async () => {
  const mine = await api(`/appointments/clinic/${S.clinic1}`, { token: S.doc2Token });
  assert.equal(mine.status, 200);
  assert.ok(mine.data.appointments.every((a) => String(a.doctorId?._id) === S.doctor2));
  const other = await api(`/appointments/clinic/${S.clinic1}?doctorId=${S.doctor1}`, { token: S.doc2Token });
  assert.equal(other.status, 403);
});

// ============================== BOOKING =====================================================
await test("Slots API: schedule slots, invalid dates rejected, past days empty", async () => {
  const r = await api(`/appointments/slots/${S.doctor1}?date=${futureDay}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.slots.length, 32); // 09:00-17:00 in 15 minute slots
  assert.ok(r.data.slots.every((s) => s.isAvailable));
  const past = await api(`/appointments/slots/${S.doctor1}?date=${addDaysToDateStr(today, -1)}`);
  assert.equal(past.data.slots.length, 0);
  assert.equal((await api(`/appointments/slots/${S.doctor1}?date=2026-02-31`)).status, 400);
  assert.equal((await api(`/appointments/slots/${S.doctor1}?date=banana`)).status, 400);
});

await test("Concurrent booking of the same slot: exactly one 201 and one 409; no token gap", async () => {
  const book = (token, slot = "10:00 - 10:15", date = futureDay) =>
    api("/appointments", { method: "POST", token, body: { clinicId: S.clinic1, doctorId: S.doctor1, appointmentDate: date, appointmentSlot: slot, reasonForVisit: "Checkup" } });
  const [a, b] = await Promise.all([book(S.p1Token), book(S.p2Token)]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  S.win = a.status === 201 ? { res: a, token: S.p1Token, id: S.p1Id, other: S.p2Token } : { res: b, token: S.p2Token, id: S.p2Id, other: S.p1Token };
  S.winApt = S.win.res.data.appointment;
  assert.equal(S.winApt.tokenNumber, "001");

  // The loser's failed attempt must not burn a token number: next booking gets 002
  const next = await book(S.p3Token, "11:00 - 11:15");
  assert.equal(next.status, 201);
  assert.equal(next.data.appointment.tokenNumber, "002", "token released after the failed concurrent booking");
  S.p3Apt = next.data.appointment;
});

await test("Booking validation: past, too far ahead, outside schedule, bad formats, duplicates", async () => {
  const mk = (over) => api("/appointments", { method: "POST", token: S.p1Token, body: { clinicId: S.clinic1, doctorId: S.doctor2, appointmentDate: futureDay2, appointmentSlot: "09:00 - 09:15", ...over } });
  assert.equal((await mk({ appointmentDate: addDaysToDateStr(today, -1) })).status, 400);
  assert.equal((await mk({ appointmentDate: addDaysToDateStr(today, 45) })).status, 400, "beyond maxAdvanceBookingDays");
  assert.equal((await mk({ appointmentSlot: "03:00 - 03:15" })).status, 400, "outside doctor's schedule");
  assert.equal((await mk({ appointmentSlot: "09:07 - 09:22" })).status, 400, "not on the slot grid");
  assert.equal((await mk({ appointmentSlot: "nonsense" })).status, 400);
  assert.equal((await mk({ appointmentDate: "2026-02-31" })).status, 400);
  assert.equal((await mk({ doctorId: "ffffffffffffffffffffffff" })).status, 404);
  assert.equal((await mk({ appointmentDate: today, appointmentSlot: "09:00 - 09:15" })).status, 400, "today's 09:00 slot has passed (or is outside the clinic day)");

  const ok = await mk({});
  assert.equal(ok.status, 201);
  const dupSameDay = await mk({ appointmentSlot: "09:15 - 09:30" });
  assert.equal(dupSameDay.status, 409, "one active appointment per patient per doctor per day");
});

await test("Staff booking on behalf of a patient requires a real PATIENT account", async () => {
  const body = (patientId) => ({ clinicId: S.clinic1, doctorId: S.doctor2, appointmentDate: futureDay2, appointmentSlot: "09:30 - 09:45", patientId });
  assert.equal((await api("/appointments", { method: "POST", token: S.adminToken, body: body("ffffffffffffffffffffffff") })).status, 404);
  assert.equal((await api("/appointments", { method: "POST", token: S.adminToken, body: body(S.doctor1UserId) })).status, 404, "a doctor account is not a patient");
  const ok = await api("/appointments", { method: "POST", token: S.recToken, body: body(S.p2Id) });
  assert.equal(ok.status, 201);
  assert.equal(String(ok.data.appointment.patientId._id), S.p2Id);
});

await test("Cancellation: owner only, frees the slot, completed appointments never block bookings", async () => {
  assert.equal((await api(`/appointments/${S.winApt._id}/cancel`, { method: "PATCH", token: S.win.other })).status, 403);
  const c = await api(`/appointments/${S.winApt._id}/cancel`, { method: "PATCH", token: S.win.token });
  assert.equal(c.status, 200);
  assert.equal((await api(`/appointments/${S.winApt._id}/cancel`, { method: "PATCH", token: S.win.token })).status, 400, "already cancelled");

  // The cancelled slot can be booked again straight away
  const rebook = await api("/appointments", { method: "POST", token: S.win.other, body: { clinicId: S.clinic1, doctorId: S.doctor1, appointmentDate: futureDay, appointmentSlot: "10:00 - 10:15" } });
  assert.equal(rebook.status, 201);

  // A COMPLETED appointment must not block that slot for another booking either
  await Appointment.updateOne({ _id: rebook.data.appointment._id }, { status: "COMPLETED" });
  const again = await api("/appointments", { method: "POST", token: S.win.token, body: { clinicId: S.clinic1, doctorId: S.doctor1, appointmentDate: futureDay, appointmentSlot: "10:00 - 10:15" } });
  assert.equal(again.status, 201, "completed appointment must not block the slot");
  S.winApt2 = again.data.appointment;
});

await test("Rescheduling: new date => new token, same-day change keeps token, old slot released, ownership enforced", async () => {
  const id = S.winApt2._id;
  assert.equal((await api(`/appointments/${id}/reschedule`, { method: "PATCH", token: S.win.other, body: { appointmentDate: futureDay, appointmentSlot: "12:00 - 12:15" } })).status, 403);

  const sameDay = await api(`/appointments/${id}/reschedule`, { method: "PATCH", token: S.win.token, body: { appointmentDate: futureDay, appointmentSlot: "10:30 - 10:45" } });
  assert.equal(sameDay.status, 200);
  assert.equal(sameDay.data.appointment.appointmentSlot, "10:30 - 10:45");
  assert.equal(sameDay.data.appointment.tokenNumber, S.winApt2.tokenNumber, "same-day slot change keeps token");
  const slots = (await api(`/appointments/slots/${S.doctor1}?date=${futureDay}`)).data.slots;
  assert.equal(slots.find((s) => s.slot === "10:00 - 10:15").isAvailable, true, "old slot freed");
  assert.equal(slots.find((s) => s.slot === "10:30 - 10:45").isAvailable, false);

  const newDay = await api(`/appointments/${id}/reschedule`, { method: "PATCH", token: S.win.token, body: { appointmentDate: futureDay2, appointmentSlot: "10:30 - 10:45" } });
  assert.equal(newDay.status, 200);
  assert.equal(newDay.data.appointment.appointmentDate, futureDay2);
  assert.equal(newDay.data.appointment.tokenNumber, "001", "first token of the new date");

  assert.equal((await api(`/appointments/${id}/reschedule`, { method: "PATCH", token: S.win.token, body: { appointmentDate: futureDay2, appointmentSlot: "10:30 - 10:45" } })).status, 400, "no-op reschedule");
  // Slot already taken by someone else -> 409 and the appointment is unchanged
  const taken = await api(`/appointments/${id}/reschedule`, { method: "PATCH", token: S.win.token, body: { appointmentDate: futureDay, appointmentSlot: "11:00 - 11:15" } });
  assert.equal(taken.status, 409);
  const after = await Appointment.findById(id).lean();
  assert.equal(after.appointmentDate, futureDay2);
  assert.equal(after.status, "CONFIRMED");
});

// ============================== WALK-INS, CHECK-IN, QUEUE ====================================
const walkIn = (name, phone, over = {}) =>
  api("/appointments/walk-in", { method: "POST", token: S.adminToken, body: { clinicId: S.clinic1, doctorId: S.doctor1, patientName: name, phone, reasonForVisit: "Visit", ...over } });
const doctorQ = (suffix, method = "POST", body = {}, token = S.doc1Token) =>
  api(`/queues/clinic/${S.clinic1}/doctor/${S.doctor1}${suffix}`, { method, token, body: { date: today, ...body } });
const snapshot = async () => (await api(`/queues/clinic/${S.clinic1}/doctor/${S.doctor1}?date=${today}`, { token: S.adminToken })).data.snapshot;

await test("Walk-in registration issues sequential unique tokens and enters the queue", async () => {
  const w1 = await walkIn("WalkIn Patient A", "8888888881");
  assert.equal(w1.status, 201);
  assert.equal(w1.data.appointment.tokenNumber, "001");
  assert.equal(w1.data.appointment.status, "IN_QUEUE");
  S.walkA = w1.data.appointment;
  const w2 = await walkIn("WalkIn Patient B", "8888888882");
  assert.equal(w2.data.appointment.tokenNumber, "002");
  S.walkB = w2.data.appointment;

  assert.equal((await walkIn("WalkIn Patient A", "8888888881")).status, 409, "same person cannot take a second active token with the same doctor");
  assert.equal((await walkIn("Staff Clash", "5555555", { email: "rec@test.com" })).status, 409, "staff email can't become a walk-in patient");
  assert.equal((await walkIn("X", "1")).status, 400, "validation");
});

await test("Check-in: today only, idempotent, queue order is ARRIVAL order (not token order)", async () => {
  // Two scheduled appointments for today: S1 gets the lower token, S2 the higher one
  const mkToday = async (patientId, slot) => {
    const t = await generateNextToken(S.clinic1, S.doctor1, today);
    return Appointment.create({ patientId, clinicId: S.clinic1, doctorId: S.doctor1, appointmentDate: today, appointmentSlot: slot, tokenNumber: t.tokenNumber, tokenSequence: t.tokenSequence, status: "CONFIRMED" });
  };
  const s1 = await mkToday(S.p1Id, "16:00 - 16:15"); // token 003
  const s2 = await mkToday(S.p2Id, "16:15 - 16:30"); // token 004
  S.s1 = s1; S.s2 = s2;
  assert.equal(s1.tokenNumber, "003");
  assert.equal(s2.tokenNumber, "004");

  assert.equal((await api(`/appointments/${S.p3Apt._id}/check-in`, { method: "PATCH", token: S.recToken })).status, 400, "future appointment cannot be checked in early");
  assert.equal((await api(`/appointments/${s2._id}/check-in`, { method: "PATCH", token: S.p2Token })).status, 403, "patients cannot check themselves in");
  assert.equal((await api(`/appointments/${s2._id}/check-in`, { method: "PATCH", token: S.admin2Token })).status, 403, "other clinic's staff cannot");

  // S2 arrives first, then S1
  assert.equal((await api(`/appointments/${s2._id}/check-in`, { method: "PATCH", token: S.recToken })).status, 200);
  assert.equal((await api(`/appointments/${s1._id}/check-in`, { method: "PATCH", token: S.recToken })).status, 200);
  assert.equal((await api(`/appointments/${s1._id}/check-in`, { method: "PATCH", token: S.recToken })).status, 409, "double check-in rejected");

  const snap = await snapshot();
  assert.deepEqual(snap.publicDisplay.waitingTokens, ["001", "002", "004", "003"], "first come, first served");
});

await test("Public reception display exposes tokens only (no names, phones, emails, reasons)", async () => {
  const r = await api(`/queues/public/${S.clinic1}?date=${today}`);
  assert.equal(r.status, 200);
  const q = r.data.queues.find((x) => x.doctorId === S.doctor1);
  assert.deepEqual(q.waitingTokens, ["001", "002", "004", "003"]);
  assert.equal(q.nextToken, "001");
  const text = JSON.stringify(r.data);
  for (const secret of ["WalkIn Patient", "8888888881", "Patient One", "p1@test.com", "Visit", "9000000001"]) {
    assert.ok(!text.includes(secret), `public payload leaked: ${secret}`);
  }
  assert.equal((await api(`/queues/public/${S.clinic1}?date=nope`)).status, 400);
  // Reading a queue must not create queue documents for untouched days
  const before = await Queue.countDocuments();
  await api(`/queues/public/${S.clinic1}?date=${addDaysToDateStr(today, 5)}`);
  assert.equal(await Queue.countDocuments(), before);
});

await test("Queue flow: pause blocks call-next, resume, call, state guards, complete", async () => {
  assert.equal((await doctorQ("/status", "PATCH", { status: "PAUSED", pauseReason: "Emergency round" })).status, 200);
  assert.equal((await doctorQ("/call-next")).status, 400);
  assert.equal((await doctorQ("/status", "PATCH", { status: "BOGUS" })).status, 400);
  assert.equal((await doctorQ("/status", "PATCH", { status: "ACTIVE" })).status, 200);

  const c1 = await doctorQ("/call-next");
  assert.equal(c1.status, 200);
  assert.equal(c1.data.snapshot.currentTokenNumber, "001");
  assert.equal((await doctorQ("/call-next")).status, 400, "cannot call while someone is in consultation");

  assert.equal((await doctorQ("/complete", "POST", { appointmentId: S.walkB._id })).status, 400, "a merely WAITING patient cannot be completed");

  assert.equal((await doctorQ("/complete")).status, 200);
  assert.equal((await doctorQ("/complete")).status, 400, "nothing left to complete");
  assert.equal((await doctorQ("/complete", "POST", { appointmentId: S.walkA._id })).status, 400, "cannot complete twice");
  assert.equal((await doctorQ("/no-show", "POST", { appointmentId: S.walkA._id })).status, 400, "cannot flip a completed visit to no-show");
  assert.equal((await Appointment.findById(S.walkA._id)).status, "COMPLETED");

  const future = await api(`/queues/clinic/${S.clinic1}/doctor/${S.doctor1}/call-next`, { method: "POST", token: S.doc1Token, body: { date: futureDay } });
  assert.equal(future.status, 400, "queue actions apply to today's queue only");
});

await test("Concurrent 'call next' calls exactly one patient", async () => {
  const [a, b] = await Promise.all([doctorQ("/call-next"), doctorQ("/call-next")]);
  assert.equal([a.status, b.status].filter((s) => s === 200).length, 1, `statuses: ${a.status}/${b.status}`);
  const q = await Queue.findOne({ clinicId: S.clinic1, doctorId: S.doctor1, date: today }).lean();
  assert.equal(q.entries.filter((e) => e.status === "IN_CONSULTATION").length, 1);
  assert.equal(await Appointment.countDocuments({ doctorId: S.doctor1, appointmentDate: today, status: "IN_CONSULTATION" }), 1);
  assert.equal((await snapshot()).currentTokenNumber, "002");
});

await test("Skip keeps the patient in the queue (token unchanged), no-show removes, late arrival can re-check-in", async () => {
  assert.equal((await doctorQ("/complete")).status, 200); // finish 002
  const call = await doctorQ("/call-next"); // 004 (S2 arrived first)
  assert.equal(call.data.snapshot.currentTokenNumber, "004");

  const skip = await doctorQ("/skip", "POST", { appointmentId: S.s2._id });
  assert.equal(skip.status, 200);
  assert.equal(skip.data.snapshot.currentTokenNumber, null);
  const apt = await Appointment.findById(S.s2._id).lean();
  assert.equal(apt.status, "IN_QUEUE");
  assert.equal(apt.skippedCount, 1);
  assert.equal(apt.tokenSequence, 4, "token sequence is immutable");
  const q = await Queue.findOne({ clinicId: S.clinic1, doctorId: S.doctor1, date: today }).lean();
  assert.equal(q.entries.find((e) => e.tokenNumber === "004").tokenSequence, 4);
  assert.deepEqual((await snapshot()).publicDisplay.waitingTokens, ["003", "004"], "skipped patient goes behind the next waiting patient");

  assert.equal((await doctorQ("/skip", "POST", { appointmentId: S.walkA._id })).status, 400, "completed patient can't be skipped");
  assert.equal((await doctorQ("/skip", "POST", {})).status, 400, "appointmentId required");

  assert.equal((await doctorQ("/call-next")).data.snapshot.currentTokenNumber, "003");
  const ns = await doctorQ("/no-show", "POST", { appointmentId: S.s1._id });
  assert.equal(ns.status, 200);
  assert.equal(ns.data.snapshot.currentTokenNumber, null);
  assert.equal((await Appointment.findById(S.s1._id)).status, "NO_SHOW");
  assert.equal((await doctorQ("/no-show", "POST", { appointmentId: S.s1._id })).status, 400, "already no-show");

  // She turns up late: reception checks her in again and she waits at the END of the line
  assert.equal((await api(`/appointments/${S.s1._id}/check-in`, { method: "PATCH", token: S.recToken })).status, 200);
  assert.deepEqual((await snapshot()).publicDisplay.waitingTokens, ["004", "003"]);
});

await test("Cancelling a queued appointment removes it from the live queue; in-consultation cannot be cancelled", async () => {
  assert.equal((await api(`/appointments/${S.s1._id}/cancel`, { method: "PATCH", token: S.p1Token })).status, 200);
  assert.deepEqual((await snapshot()).publicDisplay.waitingTokens, ["004"]);
  const q = await Queue.findOne({ clinicId: S.clinic1, doctorId: S.doctor1, date: today }).lean();
  assert.equal(q.entries.find((e) => e.tokenNumber === "003").status, "CANCELLED");

  assert.equal((await doctorQ("/call-next")).status, 200); // 004 now in consultation
  assert.equal((await api(`/appointments/${S.s2._id}/cancel`, { method: "PATCH", token: S.p2Token })).status, 400);
  assert.equal((await doctorQ("/complete")).status, 200);
});

await test("Reschedule of a checked-in appointment never loses the queue entry on failure", async () => {
  const t = await generateNextToken(S.clinic1, S.doctor1, today);
  const a = await Appointment.create({ patientId: S.p3Id, clinicId: S.clinic1, doctorId: S.doctor1, appointmentDate: today, appointmentSlot: "16:30 - 16:45", tokenNumber: t.tokenNumber, tokenSequence: t.tokenSequence, status: "CONFIRMED" });
  assert.equal((await api(`/appointments/${a._id}/check-in`, { method: "PATCH", token: S.recToken })).status, 200);
  const bad = await api(`/appointments/${a._id}/reschedule`, { method: "PATCH", token: S.p3Token, body: { appointmentDate: futureDay, appointmentSlot: "03:00 - 03:15" } });
  assert.equal(bad.status, 400);
  assert.ok((await snapshot()).publicDisplay.waitingTokens.includes(t.tokenNumber), "failed reschedule left the queue untouched");
  const good = await api(`/appointments/${a._id}/reschedule`, { method: "PATCH", token: S.p3Token, body: { appointmentDate: futureDay2, appointmentSlot: "15:00 - 15:15" } });
  assert.equal(good.status, 200);
  assert.ok(!(await snapshot()).publicDisplay.waitingTokens.includes(t.tokenNumber), "moved to another day => out of today's queue");
  assert.equal(good.data.appointment.status, "CONFIRMED");
});

// ============================== ANALYTICS, NOTIFICATIONS ======================================
await test("Analytics are derived from real database records", async () => {
  const r = await api(`/analytics/clinic/${S.clinic1}`, { token: S.adminToken });
  assert.equal(r.status, 200);
  const t = r.data.todaySummary;
  const count = (status) => Appointment.countDocuments({ clinicId: S.clinic1, appointmentDate: today, status });
  assert.equal(t.appointmentsToday, await Appointment.countDocuments({ clinicId: S.clinic1, appointmentDate: today }));
  assert.equal(t.completedToday, await count("COMPLETED"));
  assert.equal(t.cancelledToday, await count("CANCELLED"));
  assert.equal(t.noShowsToday, await count("NO_SHOW"));
  assert.ok(t.completedToday >= 3);
  assert.ok(r.data.rangeSummary.walkInAppointments >= 2);
  assert.equal((await api(`/analytics/clinic/${S.clinic1}?startDate=2026-05-01&endDate=2026-01-01`, { token: S.adminToken })).status, 400);
  assert.equal((await api(`/analytics/clinic/${S.clinic1}?startDate=2020-01-01&endDate=${today}`, { token: S.adminToken })).status, 400, "range cap");
  const d2 = await api(`/analytics/clinic/${S.clinic1}`, { token: S.doc2Token });
  assert.equal(d2.status, 200);
  assert.equal(d2.data.todaySummary.appointmentsToday, 0, "a doctor's analytics are scoped to their own patients");
});

await test("Notifications: delivered per user, readable only by their owner", async () => {
  const mine = await api("/notifications", { token: S.p2Token });
  assert.equal(mine.status, 200);
  assert.ok(mine.data.notifications.some((x) => x.type === "TOKEN_CALLED"));
  assert.ok(mine.data.unreadCount > 0);
  const id = mine.data.notifications[0]._id;
  assert.equal((await api(`/notifications/${id}/read`, { method: "PATCH", token: S.p1Token })).status, 404, "other users cannot touch it");
  assert.equal((await api(`/notifications/${id}/read`, { method: "PATCH", token: S.p2Token })).status, 200);
  await api("/notifications/read-all", { method: "PATCH", token: S.p2Token });
  assert.equal((await api("/notifications", { token: S.p2Token })).data.unreadCount, 0);
});

// ============================== SOCKET.IO ====================================================
const connect = (auth) =>
  new Promise((resolve) => {
    const s = ioClient(BASE, { auth, transports: ["websocket"], reconnection: false, forceNew: true });
    s.once("connect", () => resolve({ s, ok: true }));
    s.once("connect_error", (err) => resolve({ s, ok: false, err }));
  });
const waitFor = (s, event, ms = 1500) =>
  new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    s.once(event, (payload) => { clearTimeout(t); resolve(payload); });
  });

await test("Socket.IO authentication: no token / bad token rejected, anonymous display mode is public-only", async () => {
  assert.equal((await connect({})).ok, false);
  assert.equal((await connect({ token: "garbage" })).ok, false);
  const anon = await connect({ displayMode: true });
  assert.equal(anon.ok, true);
  const err = waitFor(anon.s, "room:error");
  anon.s.emit("join:clinicStaff", { clinicId: S.clinic1 });
  assert.ok(await err, "anonymous display can never join the staff room");
  anon.s.close();
});

await test("Socket.IO rooms: staff get full snapshots, public gets tokens only, outsiders get nothing", async () => {
  const pub = await connect({ displayMode: true });
  const staff = await connect({ token: S.adminToken });
  const rec = await connect({ token: S.recToken });
  const outsider = await connect({ token: S.admin2Token });
  const doc1 = await connect({ token: S.doc1Token });
  const doc2 = await connect({ token: S.doc2Token });
  const patientIn = await connect({ token: S.p2Token });
  assert.ok([pub, staff, rec, outsider, doc1, doc2, patientIn].every((c) => c.ok));

  const outsiderErr = waitFor(outsider.s, "room:error");
  const doc2Err = waitFor(doc2.s, "room:error");
  pub.s.emit("join:publicQueue", { clinicId: S.clinic1 });
  pub.s.emit("join:publicQueue", { clinicId: "not-an-id" }); // malformed ids ignored
  staff.s.emit("join:clinicStaff", { clinicId: S.clinic1 });
  rec.s.emit("join:clinicStaff", { clinicId: S.clinic1 });
  outsider.s.emit("join:clinicStaff", { clinicId: S.clinic1 });
  doc1.s.emit("join:doctorQueue", { clinicId: S.clinic1, doctorId: S.doctor1 });
  doc2.s.emit("join:doctorQueue", { clinicId: S.clinic1, doctorId: S.doctor1 }); // not their profile
  assert.ok(await outsiderErr, "other clinic's admin must be refused");
  assert.ok(await doc2Err, "doctor 2 must be refused doctor 1's room");
  await new Promise((r) => setTimeout(r, 300));

  const got = {
    pub: waitFor(pub.s, "queue:publicUpdated"),
    staff: waitFor(staff.s, "queue:staffUpdated"),
    rec: waitFor(rec.s, "queue:staffUpdated"),
    outsider: waitFor(outsider.s, "queue:staffUpdated"),
    outsiderPublic: waitFor(outsider.s, "queue:publicUpdated"),
    doc1: waitFor(doc1.s, "queue:staffUpdated"),
    doc2: waitFor(doc2.s, "queue:staffUpdated"),
    patientOwn: waitFor(patientIn.s, "patient:queueUpdated"),
  };

  const w = await walkIn("Socket Walkin", "7777777771");
  assert.equal(w.status, 201);

  const r = Object.fromEntries(await Promise.all(Object.entries(got).map(async ([k, v]) => [k, await v])));
  assert.ok(r.staff?.snapshot?.entries?.length, "admin receives full snapshot");
  assert.ok(r.rec?.snapshot, "receptionist receives full snapshot");
  assert.ok(r.doc1?.snapshot, "owning doctor receives their snapshot");
  assert.equal(r.doc2, null, "other doctor receives nothing");
  assert.equal(r.outsider, null, "other clinic's staff receive nothing");
  assert.equal(r.outsiderPublic, null);
  assert.ok(r.pub?.publicDisplay);
  const pubText = JSON.stringify(r.pub);
  for (const secret of ["Socket Walkin", "WalkIn Patient", "Patient One", "Patient Two", "7777777771", "8888888881", "@test.com", "\"patientId\"", "phone", "email"]) assert.ok(!pubText.includes(secret), `public socket payload leaked ${secret}`);
  assert.ok(JSON.stringify(r.staff).includes("Socket Walkin"), "staff payload does contain patient details");
  // p2's only queue entry today is Token 004 (S2): a patient's payload describes only their own entry
  assert.ok(r.patientOwn === null || String(r.patientOwn.appointmentId) === String(S.s2._id));

  for (const c of [pub, staff, rec, outsider, doc1, doc2, patientIn]) c.s.close();
});

await test("A patient receives live position updates on their private channel only", async () => {
  const w = await walkIn("Live Patient", "7777777772");
  const walkUserId = String((await Appointment.findById(w.data.appointment._id).lean()).patientId);
  const walkToken = signToken({ id: walkUserId, role: "PATIENT" }); // walk-in accounts have random passwords
  const mine = await connect({ token: walkToken });
  const other = await connect({ token: S.p3Token });
  const mineEvt = waitFor(mine.s, "patient:queueUpdated");
  const otherEvt = waitFor(other.s, "patient:queueUpdated");
  assert.equal((await doctorQ("/status", "PATCH", { status: "PAUSED", pauseReason: "Lunch" })).status, 200);
  const e = await mineEvt;
  assert.ok(e && String(e.appointmentId) === w.data.appointment._id, "own event received");
  assert.equal(e.queueStatus, "PAUSED");
  // p3 still has an old (cancelled / moved-away) entry in today's queue, so p3 may get a refresh for THAT entry,
  // but never anything about the walk-in's appointment or anyone else's.
  const o = await otherEvt;
  if (o) {
    const owned = await Appointment.findById(o.appointmentId).lean();
    assert.equal(String(owned.patientId), S.p3Id, "events on a private channel only describe the recipient's own appointment");
    assert.notEqual(String(o.appointmentId), w.data.appointment._id);
    assert.ok(!["WAITING", "IN_CONSULTATION"].includes(o.status), `p3's stale entry should not look active (got ${o.status})`);
  }
  assert.equal((await doctorQ("/status", "PATCH", { status: "ACTIVE" })).status, 200);
  mine.s.close(); other.s.close();
});

// ============================== SCHEDULE, AVAILABILITY, STAFF REMOVAL, MAINTENANCE =============
await test("Doctor schedule editing: validated, role-limited, warns about affected bookings", async () => {
  const put = (token, body, id = S.doctor1) => api(`/doctors/${id}`, { method: "PUT", token, body });
  assert.equal((await put(S.doc1Token, { schedule: [{ day: "Monday", isAvailable: true, startTime: "25:00", endTime: "17:00", slotDurationMinutes: 15 }] })).status, 400);
  assert.equal((await put(S.doc1Token, { schedule: [{ day: "Monday", isAvailable: true, startTime: "17:00", endTime: "09:00", slotDurationMinutes: 15 }] })).status, 400);
  assert.equal((await put(S.doc1Token, { consultationDurationMinutes: 2 })).status, 400);
  assert.equal((await put(S.doc1Token, { hackerField: 1 })).status, 400, "unknown fields rejected");
  assert.equal((await put(S.p1Token, { roomNumber: "X" })).status, 403);

  const own = await put(S.doc1Token, { roomNumber: "Room 77", specialization: "Cardiology" });
  assert.equal(own.status, 200);
  assert.equal(own.data.doctor.roomNumber, "Room 77");
  assert.equal(own.data.doctor.specialization, "General Medicine", "a doctor cannot change their own specialization");
  const adm = await put(S.adminToken, { specialization: "Family Medicine" });
  assert.equal(adm.data.doctor.specialization, "Family Medicine");

  const day = getDayOfWeek(futureDay2);
  const sched = FULL_WEEK.map((r) => (r.day === day ? { ...r, isAvailable: false } : r));
  const warn = await put(S.adminToken, { schedule: sched });
  assert.equal(warn.status, 200);
  assert.ok(warn.data.affectedAppointments >= 1, "existing bookings on the closed day are reported");
  assert.equal((await api(`/appointments/slots/${S.doctor1}?date=${futureDay2}`)).data.slots.length, 0);
  await put(S.adminToken, { schedule: FULL_WEEK });

  const clash = await put(S.adminToken, { blockedSlots: [{ date: futureDay2, slot: "10:30 - 10:45", reason: "x" }] });
  assert.equal(clash.status, 409, "cannot block a slot that already has a booking");
  const block = await put(S.adminToken, { blockedSlots: [{ date: futureDay, slot: "14:00 - 14:15", reason: "Surgery" }] });
  assert.equal(block.status, 200);
  const blocked = await api("/appointments", { method: "POST", token: S.p3Token, body: { clinicId: S.clinic1, doctorId: S.doctor1, appointmentDate: futureDay, appointmentSlot: "14:00 - 14:15" } });
  assert.equal(blocked.status, 400);
  await put(S.adminToken, { blockedSlots: [] });
});

await test("Clinic settings merge (partial update keeps other settings); validation", async () => {
  const upd = await api(`/clinics/${S.clinic1}`, { method: "PUT", token: S.adminToken, body: { settings: { maxAdvanceBookingDays: 60 } } });
  assert.equal(upd.status, 200);
  assert.equal(upd.data.clinic.settings.maxAdvanceBookingDays, 60);
  assert.equal(upd.data.clinic.settings.allowWalkIns, true, "untouched settings survive");
  assert.equal(upd.data.clinic.settings.defaultConsultationMinutes, 15);
  assert.equal((await api(`/clinics/${S.clinic1}`, { method: "PUT", token: S.adminToken, body: { settings: { maxAdvanceBookingDays: 500 } } })).status, 400);
  assert.equal((await api(`/clinics/${S.clinic1}`, { method: "PUT", token: S.recToken, body: { name: "Rec rename" } })).status, 403);
  const bad = await api(`/clinics/${S.clinic1}`, { method: "PUT", token: S.adminToken, body: { operatingHours: [{ day: "Monday", isOpen: true, openTime: "18:00", closeTime: "09:00" }] } });
  assert.equal(bad.status, 400);
  assert.equal((await api(`/clinics?search=${encodeURIComponent("(((")}`)).status, 200, "regex metacharacters are escaped");
  assert.ok((await api(`/clinics?search=alpha`)).data.clinics.length >= 1);
});

await test("'Unavailable today' blocks walk-ins/slots and resets automatically on the next day", async () => {
  assert.equal((await api(`/doctors/${S.doctor2}`, { method: "PUT", token: S.doc2Token, body: { isAvailableToday: false } })).status, 200);
  assert.equal((await DoctorProfile.findById(S.doctor2).lean()).availabilityDate, today);
  const w = await api("/appointments/walk-in", { method: "POST", token: S.adminToken, body: { clinicId: S.clinic1, doctorId: S.doctor2, patientName: "Unlucky", phone: "6666666" } });
  assert.equal(w.status, 400);
  assert.equal((await api(`/appointments/slots/${S.doctor2}?date=${today}`)).data.slots.length, 0);

  await DoctorProfile.updateOne({ _id: S.doctor2 }, { availabilityDate: addDaysToDateStr(today, -1) }); // "set yesterday"
  const res = await runDailyMaintenance({ force: true });
  assert.equal(res.doctorsReset, 1);
  assert.equal((await DoctorProfile.findById(S.doctor2).lean()).isAvailableToday, true);
});

await test("Daily maintenance closes stale appointments from earlier days", async () => {
  const yesterday = addDaysToDateStr(today, -1);
  const mk = (patientId, status, seq, slot) =>
    Appointment.create({ patientId, clinicId: S.clinic1, doctorId: S.doctor2, appointmentDate: yesterday, appointmentSlot: slot, tokenNumber: `00${seq}`, tokenSequence: seq, status });
  const a = await mk(S.p1Id, "CONFIRMED", 1, "09:00 - 09:15");
  const b = await mk(S.p2Id, "IN_CONSULTATION", 2, "09:15 - 09:30");
  const done = await mk(S.p3Id, "COMPLETED", 3, "09:30 - 09:45");
  await runDailyMaintenance({ force: true });
  assert.equal((await Appointment.findById(a._id)).status, "NO_SHOW");
  assert.equal((await Appointment.findById(b._id)).status, "COMPLETED");
  assert.equal((await Appointment.findById(done._id)).status, "COMPLETED");
  const my = await api("/appointments/my", { token: S.p1Token });
  assert.equal(my.data.appointments.find((x) => x._id === String(a._id)).status, "NO_SHOW");
});

await test("Removing a doctor with active appointments is blocked unless confirmed; cancels + notifies on confirm", async () => {
  const add = await api(`/clinics/${S.clinic1}/staff`, { method: "POST", token: S.adminToken, body: { name: "Dr. Leaving", email: "leaving@test.com", password: "Password@123", role: "DOCTOR", schedule: FULL_WEEK } });
  const leavingUserId = add.data.staffMember.userId;
  const leavingDoc = add.data.staffMember.doctorProfile._id;
  const book = await api("/appointments", { method: "POST", token: S.p3Token, body: { clinicId: S.clinic1, doctorId: leavingDoc, appointmentDate: futureDay, appointmentSlot: "09:00 - 09:15" } });
  assert.equal(book.status, 201);

  const blocked = await api(`/clinics/${S.clinic1}/staff/${leavingUserId}`, { method: "DELETE", token: S.adminToken });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.activeAppointments, 1);
  assert.equal((await api(`/clinics/${S.clinic1}/staff/${S.doctor1UserId}`, { method: "DELETE", token: S.recToken })).status, 403);

  const ok = await api(`/clinics/${S.clinic1}/staff/${leavingUserId}?cancelAppointments=true`, { method: "DELETE", token: S.adminToken });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.cancelledAppointments, 1);
  assert.equal((await Appointment.findById(book.data.appointment._id)).status, "CANCELLED");
  assert.ok(await Notification.exists({ userId: S.p3Id, type: "APPOINTMENT_CANCELLED", relatedAppointmentId: book.data.appointment._id }));
  assert.equal((await api(`/doctors/${leavingDoc}`)).status, 404, "removed doctor is no longer listed");
  const staff = (await api(`/clinics/${S.clinic1}/staff`, { token: S.adminToken })).data.staff;
  const adminRow = staff.find((s) => s.role === "CLINIC_ADMIN");
  assert.equal((await api(`/clinics/${S.clinic1}/staff/${adminRow.userId}`, { method: "DELETE", token: S.adminToken })).status, 400);
});

await test("Profile update: password change needs the current password", async () => {
  assert.equal((await api("/auth/profile", { method: "PUT", token: S.p1Token, body: { password: "NewPassword@1" } })).status, 400);
  assert.equal((await api("/auth/profile", { method: "PUT", token: S.p1Token, body: { password: "NewPassword@1", currentPassword: "nope" } })).status, 400);
  const ok = await api("/auth/profile", { method: "PUT", token: S.p1Token, body: { name: "Patient One Renamed", gender: "Male", password: "NewPassword@1", currentPassword: "Password@123" } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.name, "Patient One Renamed");
  assert.equal((await api("/auth/login", { method: "POST", body: { email: "p1@test.com", password: "NewPassword@1" } })).status, 200);
});

// ============================== SEED SCRIPT ===================================================
await test("Seed script is idempotent (runs twice, no duplicates, no errors) and demo logins work", async () => {
  const seedUri = TEST_URI.replace(/\/([^/?]+)(\?|$)/, "/$1_seedcheck$2");
  const conn = await mongoose.createConnection(seedUri).asPromise();
  await conn.dropDatabase();
  const run = () => spawnSync(process.execPath, [path.join(__dirname, "..", "utils", "seed.js")], { env: { ...process.env, MONGODB_URI: seedUri, NODE_ENV: "development" }, encoding: "utf8", timeout: 60000 });
  const counts = async () => {
    const out = {};
    for (const c of ["users", "clinics", "clinicstaffs", "doctorprofiles", "appointments", "queues", "tokencounters", "notifications"]) out[c] = await conn.db.collection(c).countDocuments();
    return out;
  };
  const r1 = run();
  assert.equal(r1.status, 0, r1.stderr || r1.stdout);
  const c1 = await counts();
  const r2 = run();
  assert.equal(r2.status, 0, r2.stderr || r2.stdout);
  assert.deepEqual(await counts(), c1, "second run must not create duplicates");
  assert.ok(c1.users === 10 && c1.clinics === 2 && c1.queues === 1);

  const bcrypt = (await import("bcryptjs")).default;
  const emails = ["admin@citycare.medqueue", "dr.sharma@citycare.medqueue", "dr.patel@citycare.medqueue", "reception@citycare.medqueue", "admin@sunrise.medqueue", "dr.rao@sunrise.medqueue", "aarav.verma@patient.medqueue", "priya.nair@patient.medqueue", "kabir.mehta@patient.medqueue", "sneha.joshi@patient.medqueue"];
  for (const email of emails) {
    const u = await conn.db.collection("users").findOne({ email });
    assert.ok(u, `${email} seeded`);
    assert.ok(await bcrypt.compare("Password@123", u.password), `${email} password`);
  }
  await conn.dropDatabase();
  await conn.close();
});

// ============================== RATE LIMITING (last: it locks the test IP out of failed logins) ==
await test("Login rate limiting kicks in after repeated failures", async () => {
  let limited = false;
  for (let i = 0; i < 15 && !limited; i += 1) {
    const r = await api("/auth/login", { method: "POST", body: { email: "admin1@test.com", password: `wrong-${i}` } });
    if (r.status === 429) limited = true;
  }
  assert.ok(limited, "expected a 429 after too many failed logins");
});

// ---------------------------------------------------------------------------------------------
await mongoose.connection.db.dropDatabase();
await mongoose.disconnect();
await new Promise((resolve) => server.close(resolve));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} tests passed.`);
if (failed.length) {
  console.log("FAILED:", failed.map((f) => f.name).join(" | "));
  process.exit(1);
}
console.log("All MedQueue integration tests passed successfully!");
process.exit(0);
