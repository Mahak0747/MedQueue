import mongoose from "mongoose";

// Make sure every model's indexes (including the unique booking/token indexes) exist before serving traffic.
const ensureIndexes = async () => {
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
};

export const connectDB = async () => {
  const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/medqueue";
  try {
    const conn = await mongoose.connect(uri, { serverSelectionTimeoutMS: 8000 });
    console.log(`MongoDB Connected: ${conn.connection.host}/${conn.connection.name}`);
    await ensureIndexes();
  } catch (error) {
    console.error(`MongoDB Connection Error: ${error.message}`);
    console.error("Is MongoDB running? On Windows check the 'MongoDB Server' service (services.msc) or start mongod manually.");
    process.exit(1);
  }
};
