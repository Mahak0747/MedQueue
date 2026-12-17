import jwt from "jsonwebtoken";

const DEV_FALLBACK_SECRET = "dev_fallback_secret_change_me";
const PLACEHOLDER = "replace_with_a_strong_random_secret_key";

const getSecret = () => process.env.JWT_SECRET || DEV_FALLBACK_SECRET;

// Called once at startup. In production a weak/placeholder secret is refused; in development it only warns.
export const assertJwtSecretConfigured = () => {
  const secret = process.env.JWT_SECRET;
  const weak = !secret || secret === PLACEHOLDER || secret.length < 16;
  if (!weak) return;
  if (process.env.NODE_ENV === "production") {
    throw new Error("JWT_SECRET must be set to a strong random value (16+ characters) in production.");
  }
  if (process.env.NODE_ENV !== "test") {
    console.warn("WARNING: JWT_SECRET is missing or still the placeholder from .env.example. Set a long random value in backend/.env.");
  }
};

export const signToken = (payload) =>
  jwt.sign(payload, getSecret(), { expiresIn: process.env.JWT_EXPIRES_IN || "7d" });

export const verifyToken = (token) => jwt.verify(token, getSecret());
