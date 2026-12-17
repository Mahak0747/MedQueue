# MedQueue – Smart Clinic Appointment & Queue Management System

MedQueue lets patients book clinic appointments and follow their place in the queue live, lets doctors run
their consultation queue, and gives clinic admins and receptionists one place to manage staff, schedules,
walk-ins, check-ins and analytics. Everything runs locally: **no paid APIs, no cloud services, no Docker.**

---

## 1. Features and roles

| Role | What they can do |
|---|---|
| **Patient** | Browse clinics and doctors, see each doctor's weekly availability and free slots, book / cancel / reschedule, see token + appointment details, track live queue position and estimated wait, appointment history, notifications, profile and password change |
| **Doctor** | Live queue for their own patients: call next, complete, skip, mark no-show, pause / resume. Today's and upcoming appointments, weekly schedule, "unavailable today" switch, blocked time slots |
| **Receptionist** | Register walk-ins, check patients in, cancel / reschedule appointments, run every doctor's queue (Live Queues tab), open the TV display |
| **Clinic admin** | Everything a receptionist can do, plus: add / remove doctors and receptionists, edit any doctor's schedule, clinic profile and settings (walk-ins, booking window, consultation length), analytics for any date range, register additional clinics |
| **Public reception display** | `/display/<clinicId>` – a TV-friendly page showing token numbers only (no patient names or contact details) |

Behaviour worth knowing:

* **Queue order is arrival order** (first checked-in, first served). A token number identifies a patient for the day and never changes; the queue position is tracked separately. *Skip* moves a patient behind the next waiting patient. A patient marked *no-show* who arrives late can be checked in again and joins the end of the queue.
* **One active appointment per patient, per doctor, per day.** A slot can only be held by one active appointment; cancelled and completed appointments free it.
* **"Today" is the clinic's calendar day** in the time zone set by `APP_TIMEZONE` (default `Asia/Kolkata`), not UTC.
* **"Unavailable today"** resets automatically the next day. Past appointments that were never attended are closed as *no-show* by a once-per-day housekeeping job.
* **Data isolation:** staff only ever see their own clinic(s); doctors only see their own patients and queue; the public display and public sockets carry token numbers only.

## 2. Technology stack

* **Backend:** Node.js (ES modules), Express 4, Mongoose 8 / MongoDB, Socket.IO 4, JWT, bcryptjs, Zod, Helmet, express-rate-limit
* **Frontend:** React 18, Vite 5, React Router 6, Tailwind CSS 3, Axios, socket.io-client, lucide-react
* **Database:** MongoDB Community Server, running locally. Developed and tested against MongoDB 8.0; 6.0 or newer is required because the booking indexes use partial filters with `$in`

## 3. Project structure

```
MedQueue/
├── README.md
├── .gitignore
├── backend/
│   ├── .env.example            copy to .env
│   ├── package.json
│   ├── server.js               Express app, Socket.IO bootstrap, daily maintenance hook
│   ├── config/db.js            MongoDB connection + index creation
│   ├── models/                 User, Clinic, ClinicStaff, DoctorProfile, Appointment, Queue,
│   │                           TokenCounter, Notification, AuditLog
│   ├── controllers/            auth, clinic, doctor, appointment, queue, analytics, notification
│   ├── routes/                 one router per controller (input validation with Zod)
│   ├── middleware/             auth (JWT, roles, clinic isolation), validate, ObjectId params, errors
│   ├── services/               queueService, appointmentService, tokenService,
│   │                           notificationService, maintenanceService
│   ├── socket/socketManager.js authenticated, role-scoped Socket.IO rooms
│   ├── utils/                  dateHelpers (clinic time zone), jwt, httpError, seed.js
│   └── tests/runTests.js       integration test suite (real MongoDB, real HTTP + sockets)
└── frontend/
    ├── .env.example            copy to .env
    ├── package.json, vite.config.js, tailwind.config.js, postcss.config.js, index.html
    └── src/
        ├── App.jsx, main.jsx, index.css
        ├── context/            AuthContext, SocketContext
        ├── routes/ProtectedRoute.jsx
        ├── services/api.js     Axios client
        ├── utils/clock.js      date helpers ("today" comes from the server)
        ├── components/         Navbar, Footer, NotificationBell, QueueBoard, ScheduleEditor,
        │                       RescheduleModal, LiveQueuePreview, ui (toast, modal, badges…)
        ├── pages/              Landing, Login, Register, ClinicExplorer, ClinicDetail, ReceptionDisplay
        └── dashboards/         Patient, Doctor, AdminReception
```

## 4. Prerequisites (Windows 10/11)

1. **Node.js 18 or newer** (LTS recommended) – <https://nodejs.org>. Check with `node -v`.
2. **MongoDB Community Server 6.0+** – <https://www.mongodb.com/try/download/community>. In the installer keep **"Install MongoDB as a Service"** ticked.
3. **Visual Studio Code** (optional) and **PowerShell**.

> PowerShell on many Windows machines blocks `npm.ps1`. Always type **`npm.cmd`** instead of `npm`, as shown below.

## 5. Local MongoDB

If you installed MongoDB as a service it is already running. Check it:

```powershell
Get-Service MongoDB
Test-NetConnection 127.0.0.1 -Port 27017
```

`Status : Running` and `TcpTestSucceeded : True` mean you are ready. If the service is stopped, start it from an **administrator** PowerShell:

```powershell
net start MongoDB
```

MedQueue uses `mongodb://127.0.0.1:27017/medqueue`. The database and its collections are created automatically.

## 6. Backend – install and start

```powershell
cd MedQueue\backend
copy .env.example .env
npm.cmd install
npm.cmd run seed
npm.cmd run dev
```

The API listens on **http://localhost:5000** (health check: <http://localhost:5000/api/health>).

Before first use, open `backend\.env` and replace `JWT_SECRET` with a long random value. One way to generate one:

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

(Without it the server still starts in development, but prints a warning; in production mode it refuses to start.)

## 7. Frontend – install and start

Open a **second** PowerShell window:

```powershell
cd MedQueue\frontend
copy .env.example .env
npm.cmd install
npm.cmd run dev
```

Open **http://localhost:5173** (http://127.0.0.1:5173 also works). Vite is configured to fail instead of silently switching ports if 5173 is taken.

## 8. Environment variables

**`backend/.env`**

| Variable | Default / example | Meaning |
|---|---|---|
| `PORT` | `5000` | API port |
| `NODE_ENV` | `development` | `production` enforces a strong `JWT_SECRET` and hides internal error details |
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/medqueue` | Main database |
| `MONGODB_TEST_URI` | `mongodb://127.0.0.1:27017/medqueue_test` | Database used (and **wiped**) by the tests |
| `JWT_SECRET` | *(you choose)* | Signs login tokens |
| `JWT_EXPIRES_IN` | `7d` | Token lifetime |
| `CLIENT_URL` | `http://localhost:5173,http://127.0.0.1:5173` | Allowed frontend origin(s), comma separated (CORS + Socket.IO) |
| `APP_TIMEZONE` | `Asia/Kolkata` | Clinic time zone (IANA name) used for "today", slot times and queue dates |

**`frontend/.env`** (Vite reads these only at start-up – restart `npm.cmd run dev` after editing)

| Variable | Default | Meaning |
|---|---|---|
| `VITE_API_URL` | `http://localhost:5000/api` | Backend REST base URL |
| `VITE_SOCKET_URL` | `http://localhost:5000` | Backend Socket.IO URL |

## 9. Seeding the database

```powershell
cd MedQueue\backend
npm.cmd run seed
```

The seed is **idempotent**: you can run it any number of times, on any day, without creating duplicates, and it never resets a queue that already exists for today. It creates two clinics (each with its own administrator, demonstrating data isolation), three doctors, a receptionist, four patients, a few days of history for the analytics, today's live queue for Dr. Ananya Sharma, and a couple of upcoming bookings.

## 10. Demo login credentials

These are exactly the accounts created by `backend/utils/seed.js`. **Password for every account: `Password@123`**

| Role | Email | Notes |
|---|---|---|
| Clinic admin | `admin@citycare.medqueue` | CityCare Multi-Specialty Clinic (New Delhi) |
| Doctor | `dr.sharma@citycare.medqueue` | Dr. Ananya Sharma, General Medicine |
| Doctor | `dr.patel@citycare.medqueue` | Dr. Rohan Patel, Cardiology |
| Receptionist | `reception@citycare.medqueue` | CityCare |
| Clinic admin | `admin@sunrise.medqueue` | Sunrise Family Polyclinic (Bengaluru) – a separate clinic |
| Doctor | `dr.rao@sunrise.medqueue` | Dr. Karthik Rao, Internal Medicine |
| Patient | `aarav.verma@patient.medqueue` | has history and an upcoming booking |
| Patient | `priya.nair@patient.medqueue` | currently in consultation (Token 002 on the seeding day) |
| Patient | `kabir.mehta@patient.medqueue` | waiting, Token 003 |
| Patient | `sneha.joshi@patient.medqueue` | waiting walk-in, Token 004 |

The live-queue seed data reflects the day you seeded; seed again on a new day to get a fresh "today" queue (existing data is kept).

## 11. Tests

The integration suite starts the real server and Socket.IO against a real MongoDB and talks to it over HTTP and WebSockets.

```powershell
cd MedQueue\backend
npm.cmd test
```

* MongoDB must be running. The suite uses `MONGODB_TEST_URI` (`medqueue_test`), **drops it at start and end**, and refuses to run if that URI points at `medqueue`.
* It covers authentication and JWT protection, role-based access and clinic isolation, booking / double-booking races / cancel / reschedule, walk-ins, check-in, queue ordering and every queue transition (including concurrent *call next*), the public display's privacy, Socket.IO authentication and room scoping, analytics, notifications, schedule validation, staff removal, daily maintenance, seed idempotency, and login rate limiting.
* Exit code is `0` only if every test passes.

Syntax check of the whole backend (optional): `node --check server.js`.

## 12. Production build

```powershell
# Frontend: optimised bundle in frontend\dist
cd MedQueue\frontend
npm.cmd run build
npm.cmd run preview        # serves the build on http://localhost:4173 (add it to CLIENT_URL first)

# Backend
cd MedQueue\backend
$env:NODE_ENV = "production"   # requires a strong JWT_SECRET in .env
npm.cmd start
```

No deployment configuration is included or required for local use.

## 13. Troubleshooting on Windows

| Symptom | Fix |
|---|---|
| `npm : File ...npm.ps1 cannot be loaded because running scripts is disabled` | Use `npm.cmd` (as in this README) instead of `npm`. |
| Backend prints `MongoDB Connection Error ... ECONNREFUSED` | MongoDB is not running. `Get-Service MongoDB`, then `net start MongoDB` in an administrator PowerShell. The URI uses `127.0.0.1` on purpose: newer Node versions resolve `localhost` to IPv6 `::1`, which MongoDB does not listen on by default. |
| `Port 5000 is already in use` | Find the process: `netstat -ano \| findstr :5000`, stop it with `taskkill /PID <pid> /F`, or set another `PORT` in `backend\.env` **and** update `VITE_API_URL` / `VITE_SOCKET_URL` in `frontend\.env`. |
| Browser shows a CORS error | The page's address must be listed in `CLIENT_URL`. If you open the app from another port or host, add it (comma separated) and restart the backend. |
| `Port 5173 is already in use` (Vite) | Close the other Vite window. The port is fixed so it always matches `CLIENT_URL`. |
| UI says "Cannot reach the MedQueue server" | Backend is not running, or `frontend\.env` points at the wrong URL. Restart `npm.cmd run dev` in `frontend` after editing `.env`. |
| Login says "Invalid email or password" for a demo account | Run `npm.cmd run seed` in `backend` (and make sure `MONGODB_URI` is the database you seeded). |
| "Too many requests" on login | Login is rate limited to 15 failed attempts per 15 minutes per address. Wait, or restart the backend. |
| Tests fail immediately with a connection error | Start MongoDB; check `MONGODB_TEST_URI`. |
| Times look off by hours | Set `APP_TIMEZONE` in `backend\.env` to your clinic's IANA zone (for example `Asia/Kolkata`) and restart. |
| Want a clean database | With `mongosh` or MongoDB Compass connect to `mongodb://127.0.0.1:27017`, drop the `medqueue` database, then run `npm.cmd run seed`. |
| Upgrading from an older zip with an existing `backend\.env` | Compare it with `.env.example`; new optional variables are `APP_TIMEZONE`, `MONGODB_TEST_URI` and a multi-origin `CLIENT_URL`. |

## 14. Known limitations

* There is no "forgot password" flow (no mail service is configured, by design). A clinic admin chooses the initial password for staff accounts. Patients registered at the desk as walk-ins get a random, unknown password, so they cannot log in; they are served and tracked by token and by the receptionist.
* Notifications are in-app only (bell icon + live sockets); no SMS or email.
* Estimated waiting time is a simple estimate (people ahead × average consultation length) and is labelled as such in the UI.
* Time zone is one per server (`APP_TIMEZONE`); clinics in different time zones on the same server are not supported.
