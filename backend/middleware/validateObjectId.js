import mongoose from "mongoose";

// Use with router.param(...) so malformed ids return a clean 400 instead of a CastError / 500.
export const objectIdParam = (req, res, next, value, name) => {
  if (!mongoose.Types.ObjectId.isValid(value) || String(new mongoose.Types.ObjectId(value)) !== String(value).toLowerCase()) {
    return res.status(400).json({ message: `Invalid ${name} format` });
  }
  next();
};

export const registerObjectIdParams = (router, ...names) => {
  names.forEach((n) => router.param(n, objectIdParam));
};
