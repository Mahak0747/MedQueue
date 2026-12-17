import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "./context/AuthContext";
import { SocketProvider } from "./context/SocketContext";
import ProtectedRoute from "./routes/ProtectedRoute";

import LandingPage from "./pages/LandingPage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import ClinicExplorerPage from "./pages/ClinicExplorerPage";
import ClinicDetailPage from "./pages/ClinicDetailPage";
import ReceptionDisplayPage from "./pages/ReceptionDisplayPage";
import PatientDashboard from "./dashboards/PatientDashboard";
import DoctorDashboard from "./dashboards/DoctorDashboard";
import AdminReceptionDashboard from "./dashboards/AdminReceptionDashboard";

export default function App() {
  return (
    <AuthProvider>
      <SocketProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/clinics" element={<ClinicExplorerPage />} />
            <Route path="/clinics/:clinicId" element={<ClinicDetailPage />} />
            <Route path="/display/:clinicId" element={<ReceptionDisplayPage />} />

            <Route
              path="/patient/dashboard"
              element={
                <ProtectedRoute allowedRoles={["PATIENT"]}>
                  <PatientDashboard />
                </ProtectedRoute>
              }
            />

            <Route
              path="/doctor/dashboard"
              element={
                <ProtectedRoute allowedRoles={["DOCTOR"]}>
                  <DoctorDashboard />
                </ProtectedRoute>
              }
            />

            <Route
              path="/clinic/dashboard"
              element={
                <ProtectedRoute allowedRoles={["CLINIC_ADMIN", "RECEPTIONIST"]}>
                  <AdminReceptionDashboard />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </SocketProvider>
    </AuthProvider>
  );
}
