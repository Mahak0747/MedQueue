import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { Search, MapPin, Stethoscope, Building2, ArrowRight, Tv } from "lucide-react";
import api from "../services/api";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";

export default function ClinicExplorerPage() {
  const [clinics, setClinics] = useState([]);
  const [search, setSearch] = useState("");
  const [city, setCity] = useState("");
  const [specialization, setSpecialization] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const fetchClinics = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (search) params.append("search", search);
      if (city) params.append("city", city);
      if (specialization) params.append("specialization", specialization);
      const { data } = await api.get(`/clinics?${params.toString()}`);
      setClinics(data.clinics || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [search, city, specialization]);

  useEffect(() => {
    fetchClinics();
  }, [fetchClinics]);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <Navbar />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-extrabold text-navy-900">Find Clinics & Book Appointments</h1>
          <p className="text-sm text-slate-600 mt-1">
            Search verified clinics by name, location, or medical specialization.
          </p>
        </div>

        {/* Filter Bar */}
        <div className="card-surface p-4 mb-8 grid grid-cols-1 md:grid-cols-4 gap-3">
          <div className="relative md:col-span-2">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search clinic name, description, or specialty..."
              className="input-field !pl-10"
            />
          </div>
          <div className="relative">
            <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              value={city}
              onChange={(e) => setCity(e.target.value)}
              placeholder="Filter by city (e.g. New Delhi)"
              className="input-field !pl-10"
            />
          </div>
          <div className="relative">
            <Stethoscope className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              value={specialization}
              onChange={(e) => setSpecialization(e.target.value)}
              placeholder="Specialization (e.g. Cardiology)"
              className="input-field !pl-10"
            />
          </div>
        </div>

        {error && (
          <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-700 mb-6">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[1, 2, 3].map((i) => (
              <div key={i} className="card-surface p-6 animate-pulse space-y-4">
                <div className="h-5 bg-slate-200 rounded w-2/3" />
                <div className="h-4 bg-slate-100 rounded w-full" />
                <div className="h-10 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : clinics.length === 0 ? (
          <div className="card-surface p-12 text-center">
            <Building2 className="w-12 h-12 text-slate-300 mx-auto mb-3" />
            <h3 className="text-lg font-bold text-navy-900">No clinics matched your filters</h3>
            <p className="text-sm text-slate-500 mt-1">Try clearing your city or specialization filters.</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {clinics.map((clinic) => (
              <div key={clinic._id} className="card-surface p-6 flex flex-col justify-between hover:shadow-md transition">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-lg font-extrabold text-navy-900">{clinic.name}</h3>
                    <span className="shrink-0 rounded-full bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-700">
                      {clinic.doctorCount} {clinic.doctorCount === 1 ? "Doctor" : "Doctors"}
                    </span>
                  </div>
                  <p className="flex items-center gap-1.5 text-xs text-slate-500 mt-1.5">
                    <MapPin className="w-3.5 h-3.5 text-brand-600 shrink-0" />
                    <span>
                      {clinic.address}, {clinic.city}
                    </span>
                  </p>
                  <p className="text-sm text-slate-600 mt-3 line-clamp-2">
                    {clinic.description || "Outpatient clinic with real-time queue tracking."}
                  </p>

                  <div className="flex flex-wrap gap-1.5 mt-4">
                    {(clinic.specializations || []).map((spec) => (
                      <span
                        key={spec}
                        className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-700"
                      >
                        {spec}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
                  <Link
                    to={`/display/${clinic._id}`}
                    target="_blank"
                    className="btn-secondary !px-3 !py-2 text-xs"
                    title="Open Waiting Room TV Screen"
                  >
                    <Tv className="w-3.5 h-3.5" /> TV Queue
                  </Link>
                  <Link to={`/clinics/${clinic._id}`} className="btn-primary !py-2 text-xs">
                    View Doctors & Book <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </main>
      <Footer />
    </div>
  );
}
