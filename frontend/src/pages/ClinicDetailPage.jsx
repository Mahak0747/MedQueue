import { useState, useEffect } from "react";
import { useClinicToday, addDays } from "../utils/clock";
import { useParams, useNavigate, Link } from "react-router-dom";
import {
  MapPin,
  Phone,
  Clock,
  Stethoscope,
  Calendar,
  CheckCircle2,
  AlertCircle,
  Tv,
  Award,
} from "lucide-react";
import api from "../services/api";
import { useAuth } from "../context/AuthContext";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";

export default function ClinicDetailPage() {
  const { clinicId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [clinic, setClinic] = useState(null);
  const [doctors, setDoctors] = useState([]);
  const [selectedDoctor, setSelectedDoctor] = useState(null);
  const today = useClinicToday();
  const [date, setDate] = useState("");
  const [slotMessage, setSlotMessage] = useState("");
  useEffect(() => { if (today && !date) setDate(today); }, [today, date]);
  const [slots, setSlots] = useState([]);
  const [selectedSlot, setSelectedSlot] = useState("");
  const [reason, setReason] = useState("");
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [booking, setBooking] = useState(false);
  const [feedback, setFeedback] = useState({ type: "", message: "" });

  useEffect(() => {
    const loadClinic = async () => {
      try {
        const { data } = await api.get(`/clinics/${clinicId}`);
        setClinic(data.clinic);
        setDoctors(data.doctors || []);
        if (data.doctors?.length) {
          setSelectedDoctor(data.doctors[0]);
        }
      } catch (err) {
        setFeedback({ type: "error", message: err.message });
      }
    };
    loadClinic();
  }, [clinicId]);

  useEffect(() => {
    if (!selectedDoctor || !date) return;
    const loadSlots = async () => {
      setLoadingSlots(true);
      setSelectedSlot("");
      try {
        const { data } = await api.get(`/appointments/slots/${selectedDoctor._id}?date=${date}`);
        setSlots(data.slots || []);
        setSlotMessage(data.message || "");
      } catch {
        setSlots([]);
        setSlotMessage("Could not load slots. Please try again.");
      } finally {
        setLoadingSlots(false);
      }
    };
    loadSlots();
  }, [selectedDoctor, date]);

  const handleBook = async (e) => {
    e.preventDefault();
    if (!user) {
      navigate("/login");
      return;
    }
    if (user.role !== "PATIENT") {
      setFeedback({ type: "error", message: "Please log in with a Patient account to book online." });
      return;
    }
    if (!selectedSlot) {
      setFeedback({ type: "error", message: "Please select an available time slot." });
      return;
    }

    setBooking(true);
    setFeedback({ type: "", message: "" });
    try {
      const { data } = await api.post("/appointments", {
        clinicId,
        doctorId: selectedDoctor._id,
        appointmentDate: date,
        appointmentSlot: selectedSlot,
        reasonForVisit: reason || "General Consultation",
      });
      setFeedback({
        type: "success",
        message: `Appointment confirmed! Token #${data.appointment.tokenNumber} issued for ${date} (${selectedSlot}).`,
      });
      // Refresh slots
      const refreshed = await api.get(`/appointments/slots/${selectedDoctor._id}?date=${date}`);
      setSlots(refreshed.data.slots || []);
      setSelectedSlot("");
      setReason("");
    } catch (err) {
      setFeedback({ type: "error", message: err.message });
      // Someone may have just taken the slot: show the current availability
      api.get(`/appointments/slots/${selectedDoctor._id}?date=${date}`).then(({ data }) => setSlots(data.slots || [])).catch(() => {});
      setSelectedSlot("");
    } finally {
      setBooking(false);
    }
  };

  if (!clinic) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-50">
        <Navbar />
        <div className="flex-1 flex items-center justify-center">
          <div className="animate-spin rounded-full h-10 w-10 border-4 border-brand-600 border-t-transparent" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Navbar />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
        {/* Clinic Header */}
        <div className="card-surface p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <div className="flex flex-wrap gap-2 mb-2">
              {clinic.specializations?.map((s) => (
                <span key={s} className="rounded-full bg-brand-50 px-3 py-1 text-xs font-bold text-brand-700">
                  {s}
                </span>
              ))}
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-900">{clinic.name}</h1>
            <p className="text-sm text-slate-600 mt-2 max-w-2xl">{clinic.description}</p>
            <div className="flex flex-wrap gap-5 mt-4 text-xs text-slate-600">
              <span className="flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-teal-600" /> {clinic.address}, {clinic.city}
              </span>
              <span className="flex items-center gap-1.5">
                <Phone className="w-4 h-4 text-teal-600" /> {clinic.phone}
              </span>
            </div>
          </div>
          <Link to={`/display/${clinic._id}`} target="_blank" className="btn-secondary shrink-0">
            <Tv className="w-4 h-4" /> Live Reception Display
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          {/* Doctor Selection List */}
          <div className="lg:col-span-5 space-y-4">
            <h2 className="text-lg font-extrabold text-navy-900">1. Select a Doctor</h2>
            {doctors.length === 0 ? (
              <div className="card-surface p-6 text-sm text-slate-500">
                No doctors are currently listed for this clinic.
              </div>
            ) : (
              doctors.map((doc) => {
                const isSelected = selectedDoctor?._id === doc._id;
                return (
                  <div
                    key={doc._id}
                    onClick={() => setSelectedDoctor(doc)}
                    className={`card-surface p-5 cursor-pointer transition border-2 ${
                      isSelected ? "border-brand-600 bg-brand-50/30" : "border-transparent hover:border-slate-300"
                    }`}
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="text-base font-extrabold text-navy-900">{doc.userId?.name}</h3>
                        <p className="text-xs font-semibold text-teal-700 flex items-center gap-1 mt-0.5">
                          <Stethoscope className="w-3.5 h-3.5" /> {doc.specialization}
                        </p>
                      </div>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          doc.isAvailableToday
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {doc.isAvailableToday ? "Available Today" : "Unavailable Today"}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 mt-2">{doc.bio}</p>
                    <div className="flex flex-wrap gap-4 mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500">
                      <span className="flex items-center gap-1">
                        <Award className="w-3.5 h-3.5" /> {doc.qualification} ({doc.experienceYears} yrs)
                      </span>
                      <span className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" /> ~{doc.consultationDurationMinutes} min/visit
                      </span>
                    </div>
                    <p className="mt-2 text-[11px] text-slate-500">
                      <span className="font-semibold text-slate-600">Weekly availability: </span>
                      {(doc.schedule || []).filter((r) => r.isAvailable).map((r) => `${r.day.slice(0, 3)} ${r.startTime}-${r.endTime}`).join(" · ") || "No working days set"}
                    </p>
                  </div>
                );
              })
            )}
          </div>

          {/* Slot Picker & Confirmation */}
          <div className="lg:col-span-7">
            <div className="card-surface p-6 sm:p-8">
              <h2 className="text-lg font-extrabold text-navy-900 mb-5">
                2. Choose Date & Available Slot
              </h2>

              {feedback.message && (
                <div
                  className={`mb-5 flex items-start gap-2.5 rounded-xl p-4 text-xs font-semibold ${
                    feedback.type === "success"
                      ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                      : "bg-red-50 border border-red-200 text-red-700"
                  }`}
                >
                  {feedback.type === "success" ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  )}
                  <div className="space-y-1">
                    <p>{feedback.message}</p>
                    {feedback.type === "success" && (
                      <Link to="/patient/dashboard" className="underline text-emerald-900 block">
                        View your digital token in Patient Dashboard →
                      </Link>
                    )}
                  </div>
                </div>
              )}

              <form onSubmit={handleBook} className="space-y-5">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-brand-600" /> Appointment Date
                  </label>
                  <input
                    type="date"
                    value={date}
                    min={today}
                    max={addDays(today, clinic?.settings?.maxAdvanceBookingDays ?? 30)}
                    onChange={(e) => setDate(e.target.value)}
                    className="input-field max-w-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-2">
                    Available Time Slots {selectedDoctor ? `for ${selectedDoctor.userId?.name}` : ""}
                  </label>
                  {loadingSlots ? (
                    <p className="text-xs text-slate-500">Loading schedule...</p>
                  ) : slots.length === 0 ? (
                    <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs text-slate-600">
                      {selectedDoctor?.isAvailableToday === false && date === today
                        ? "This doctor is marked unavailable today. Please choose another date or doctor."
                        : slotMessage || "No consultation slots scheduled for this date. Try selecting another weekday."}
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 max-h-64 overflow-y-auto p-1">
                      {slots.map((item) => (
                        <button
                          key={item.slot}
                          type="button"
                          disabled={!item.isAvailable}
                          onClick={() => setSelectedSlot(item.slot)}
                          className={`rounded-xl px-3 py-2 text-xs font-semibold border transition ${
                            !item.isAvailable
                              ? "bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed line-through"
                              : selectedSlot === item.slot
                              ? "bg-brand-600 text-white border-brand-600 shadow-sm"
                              : "bg-white text-slate-700 border-slate-300 hover:border-brand-500"
                          }`}
                        >
                          {item.slot}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Reason for Visit (Optional)
                  </label>
                  <input
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="e.g., Routine Checkup, Follow-up Consultation"
                    className="input-field"
                  />
                </div>

                <button
                  type="submit"
                  disabled={booking || !selectedSlot || !selectedDoctor}
                  className="btn-primary w-full !py-3"
                >
                  {booking
                    ? "Confirming & Generating Token..."
                    : user
                    ? "Confirm Appointment & Get Digital Token"
                    : "Sign In to Book Appointment"}
                </button>
              </form>
            </div>
          </div>
        </div>
      </main>
      <Footer />
    </div>
  );
}
