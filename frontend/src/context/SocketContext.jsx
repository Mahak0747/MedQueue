import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { io } from "socket.io-client";
import { useAuth } from "./AuthContext";

const SocketContext = createContext(null);

const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || "http://localhost:5000";

export const SocketProvider = ({ children }) => {
  const { token, user } = useAuth();
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);

  // Which private rooms this user may join. Only changes when the user's memberships change,
  // so ordinary profile refreshes do not tear down the connection.
  const roomPlan = useMemo(() => {
    const staffClinics = (user?.clinics || [])
      .filter((c) => ["CLINIC_ADMIN", "RECEPTIONIST"].includes(c.staffRole))
      .map((c) => String(c.clinicId));
    const doctorQueues = (user?.doctorProfiles || []).map((p) => ({
      clinicId: String(p.clinicId?._id || p.clinicId),
      doctorId: String(p._id),
    }));
    return JSON.stringify({ staffClinics, doctorQueues });
  }, [user]);

  useEffect(() => {
    const plan = JSON.parse(roomPlan);
    const s = io(SOCKET_URL, {
      auth: token ? { token } : { displayMode: true },
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
    });

    s.on("connect", () => {
      setConnected(true);
      // Re-joined after every reconnect, so live updates survive network drops
      plan.staffClinics.forEach((clinicId) => s.emit("join:clinicStaff", { clinicId }));
      plan.doctorQueues.forEach((q) => s.emit("join:doctorQueue", q));
    });
    s.on("disconnect", () => setConnected(false));

    setSocket(s);
    return () => {
      s.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [token, roomPlan]);

  return <SocketContext.Provider value={{ socket, connected }}>{children}</SocketContext.Provider>;
};

export const useSocket = () => useContext(SocketContext);
