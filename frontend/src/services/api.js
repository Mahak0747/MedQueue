import axios from "axios";

const API_BASE_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 15000,
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem("medqueue_token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    // Expired / invalid session: drop the token and let AuthContext send the user to the login page
    const hadToken = Boolean(localStorage.getItem("medqueue_token"));
    const isAuthCall = /\/auth\/(login|register)$/.test(err.config?.url || "");
    if (err.response?.status === 401 && hadToken && !isAuthCall) {
      localStorage.removeItem("medqueue_token");
      window.dispatchEvent(new Event("medqueue:unauthorized"));
    }
    let message = err.response?.data?.message;
    if (!message) {
      message = err.code === "ECONNABORTED"
        ? "The server took too long to respond."
        : err.request
          ? `Cannot reach the MedQueue server at ${API_BASE_URL}. Is the backend running?`
          : err.message || "Something went wrong";
    }
    const error = new Error(message);
    error.status = err.response?.status;
    error.data = err.response?.data;
    return Promise.reject(error);
  }
);

export default api;
