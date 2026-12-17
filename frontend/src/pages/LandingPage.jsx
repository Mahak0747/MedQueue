import { Link } from "react-router-dom";
import {
  Activity,
  Clock,
  CalendarCheck,
  Monitor,
  Users,
  ShieldCheck,
  ArrowRight,
  CheckCircle2,
  Building2,
  Stethoscope,
  BellRing,
} from "lucide-react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import LiveQueuePreview from "../components/LiveQueuePreview";
import { useAuth } from "../context/AuthContext";
import { getDefaultRouteForRole } from "../routes/ProtectedRoute";

export default function LandingPage() {
  const { user } = useAuth();

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Navbar />

      {/* Hero Section */}
      <section className="relative overflow-hidden bg-gradient-to-br from-navy-900 via-navy-800 to-brand-700 text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 lg:py-28">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 rounded-full bg-teal-500/15 border border-teal-400/30 px-4 py-1.5 text-xs font-semibold text-teal-300">
                <Activity className="w-4 h-4" /> Real-Time Outpatient Queue & Appointment Platform
              </div>
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight leading-tight">
                Eliminate Waiting Room Chaos with <span className="text-teal-400">MedQueue</span>
              </h1>
              <p className="text-base sm:text-lg text-slate-200 max-w-2xl leading-relaxed">
                Connect patients, doctors, and clinic receptionists in one synchronized platform. Book verified time slots, track live token positions, estimate waiting times, and power waiting-room TV screens automatically.
              </p>
              <div className="flex flex-wrap items-center gap-4 pt-2">
                {user ? (
                  <Link to={getDefaultRouteForRole(user.role)} className="btn-teal !px-6 !py-3.5 text-base">
                    Go to Your Dashboard <ArrowRight className="w-5 h-5" />
                  </Link>
                ) : (
                  <>
                    <Link to="/register" className="btn-teal !px-6 !py-3.5 text-base">
                      Book an Appointment <ArrowRight className="w-5 h-5" />
                    </Link>
                    <Link
                      to="/register?role=CLINIC_ADMIN"
                      className="inline-flex items-center gap-2 rounded-xl border border-white/25 bg-white/10 px-6 py-3.5 text-base font-semibold text-white hover:bg-white/20 transition"
                    >
                      Register Your Clinic
                    </Link>
                  </>
                )}
                <Link
                  to="/clinics"
                  className="text-sm font-semibold text-teal-300 hover:text-white underline underline-offset-4 px-2"
                >
                  Explore Active Clinics →
                </Link>
              </div>
            </div>

            {/* Live Queue Preview Card */}
            <div className="lg:col-span-5">
              <LiveQueuePreview />
            </div>
          </div>
        </div>
      </section>

      {/* Product Introduction & How It Works */}
      <section className="py-20 bg-white border-b border-slate-200/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-3xl mx-auto mb-14">
            <p className="text-xs font-bold uppercase tracking-wider text-teal-600">How MedQueue Works</p>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-navy-900 mt-2">
              Four Seamless Steps from Booking to Consultation
            </h2>
            <p className="text-slate-600 mt-3">
              Designed for busy outpatient clinics, polyclinics, and multi-specialty centers seeking structured patient flow without manual token slips.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                step: "01",
                title: "Discover & Book",
                desc: "Patients filter clinics by city or specialization, inspect doctor schedules, and lock an open time slot.",
                icon: CalendarCheck,
              },
              {
                step: "02",
                title: "Atomic Digital Token",
                desc: "Every scheduled appointment or receptionist walk-in receives a unique sequential token per doctor and date.",
                icon: Activity,
              },
              {
                step: "03",
                title: "Live Queue Tracking",
                desc: "Patients monitor patients ahead and estimated waiting times in real time without refreshing their browser.",
                icon: Clock,
              },
              {
                step: "04",
                title: "Doctor & TV Sync",
                desc: "Doctors call next, skip, pause, or complete consultations while waiting room TV screens update automatically.",
                icon: Monitor,
              },
            ].map((item) => (
              <div key={item.step} className="card-surface p-6 hover:shadow-md transition">
                <div className="flex items-center justify-between mb-4">
                  <div className="h-11 w-11 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center">
                    <item.icon className="w-6 h-6" />
                  </div>
                  <span className="text-2xl font-extrabold text-slate-200">{item.step}</span>
                </div>
                <h3 className="text-lg font-bold text-navy-900">{item.title}</h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Patient & Clinic Benefits */}
      <section className="py-20 bg-slate-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <div className="card-surface p-8">
              <div className="inline-flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-1.5 text-xs font-bold text-brand-700 mb-4">
                <Users className="w-4 h-4" /> For Patients
              </div>
              <h3 className="text-2xl font-extrabold text-navy-900 mb-4">
                Transparent Wait Times & Hassle-Free Rescheduling
              </h3>
              <ul className="space-y-3 text-sm text-slate-700">
                {[
                  "Search verified clinics by city, location, and medical specialization",
                  "View real-time slot availability with zero double-booking conflicts",
                  "Track exact queue position, patients ahead, and estimated wait minutes",
                  "Receive instant in-app alerts when your token is called",
                  "Cancel or reschedule upcoming appointments in one click",
                ].map((benefit) => (
                  <li key={benefit} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-teal-600 shrink-0 mt-0.5" />
                    <span>{benefit}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="card-surface p-8">
              <div className="inline-flex items-center gap-2 rounded-lg bg-teal-50 px-3 py-1.5 text-xs font-bold text-teal-700 mb-4">
                <Building2 className="w-4 h-4" /> For Clinics & Doctors
              </div>
              <h3 className="text-2xl font-extrabold text-navy-900 mb-4">
                Centralized Multi-Clinic Operations & Analytics
              </h3>
              <ul className="space-y-3 text-sm text-slate-700">
                {[
                  "Strict multi-clinic isolation ensuring staff only access assigned clinic data",
                  "Unified receptionist desk for patient check-in and walk-in token generation",
                  "Doctor console to call next, skip, mark no-show, or pause/resume queues",
                  "Dedicated high-contrast Reception TV Display free of sensitive patient PII",
                  "Database-driven analytics tracking completions, no-shows, and wait trends",
                ].map((benefit) => (
                  <li key={benefit} className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-brand-600 shrink-0 mt-0.5" />
                    <span>{benefit}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Core Features Grid */}
      <section className="py-20 bg-white border-t border-slate-200/70">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="text-center max-w-2xl mx-auto mb-12">
            <h2 className="text-3xl font-extrabold text-navy-900">Built for Real-World Clinic Workflows</h2>
            <p className="text-slate-600 mt-2 text-sm">
              Every module is engineered around operational reliability, concurrency safety, and role-based access control.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              {
                icon: ShieldCheck,
                title: "Concurrency-Safe Booking",
                desc: "Database-level unique partial indexes and atomic counters eliminate double-booked slots and duplicate tokens.",
              },
              {
                icon: Stethoscope,
                title: "Doctor Schedule Controls",
                desc: "Configure weekly hours, consultation durations, room numbers, and daily availability toggles.",
              },
              {
                icon: BellRing,
                title: "Real-Time Socket.IO Events",
                desc: "Authenticated WebSocket rooms push live queue transitions to patients, receptionists, and doctors instantly.",
              },
            ].map((feat) => (
              <div key={feat.title} className="rounded-2xl border border-slate-200 p-6 bg-slate-50/50">
                <feat.icon className="w-7 h-7 text-brand-600 mb-3" />
                <h4 className="text-base font-bold text-navy-900">{feat.title}</h4>
                <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">{feat.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA Banner */}
      <section className="bg-navy-900 text-white py-16">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-5">
          <h2 className="text-3xl font-extrabold">Ready to Modernize Your Clinic Queue?</h2>
          <p className="text-slate-300 max-w-2xl mx-auto text-sm sm:text-base">
            Create a patient account to book your next visit or register a clinic administrator workspace in seconds.
          </p>
          <div className="flex flex-wrap justify-center gap-4 pt-2">
            <Link to="/register" className="btn-teal !px-6 !py-3">
              Create Free Account
            </Link>
            <Link to="/login" className="btn-secondary !px-6 !py-3">
              Sign In with Demo Account
            </Link>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
