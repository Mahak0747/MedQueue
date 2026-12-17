import { Activity } from "lucide-react";
import { Link } from "react-router-dom";

export default function Footer() {
  return (
    <footer className="bg-navy-900 text-slate-300 border-t border-navy-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-2">
            <div className="flex items-center gap-2.5 mb-3">
              <div className="h-8 w-8 rounded-lg bg-teal-600/20 border border-teal-500/30 flex items-center justify-center text-teal-400">
                <Activity className="w-5 h-5" />
              </div>
              <span className="text-lg font-extrabold text-white">MedQueue</span>
            </div>
            <p className="text-sm text-slate-400 max-w-md leading-relaxed">
              Smart Clinic Appointment Booking & Real-Time Queue Management System. Streamlining outpatient workflows, reducing waiting room congestion, and keeping patients informed at every step.
            </p>
          </div>
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-white mb-3">Platform</h4>
            <ul className="space-y-2 text-sm">
              <li><Link to="/clinics" className="hover:text-teal-400">Discover Clinics</Link></li>
              <li><Link to="/register" className="hover:text-teal-400">Patient Registration</Link></li>
              <li><Link to="/register?role=CLINIC_ADMIN" className="hover:text-teal-400">Register Your Clinic</Link></li>
            </ul>
          </div>
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-white mb-3">Operations</h4>
            <ul className="space-y-2 text-sm text-slate-400">
              <li>Real-Time Socket.IO Queues</li>
              <li>Atomic Digital Tokens</li>
              <li>Waiting Room TV Display</li>
              <li>Clinic Analytics</li>
            </ul>
          </div>
        </div>
        <div className="mt-10 pt-6 border-t border-navy-800 flex flex-col sm:flex-row items-center justify-between text-xs text-slate-400">
          <p>© {new Date().getFullYear()} MedQueue Healthcare Workflow Platform. All rights reserved.</p>
          <p className="mt-2 sm:mt-0">Workflow Management System — Not for medical diagnosis.</p>
        </div>
      </div>
    </footer>
  );
}
