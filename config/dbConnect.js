import mongoose from "mongoose";

export const connectDB = async () => {
  const uri = process.env.DB_URI || process.env.DB_LOCAL_URI;

  if (!uri) {
    throw new Error(
      "Missing MongoDB URI: set DB_URI or DB_LOCAL_URI in your environment.",
    );
  }

  try {
    const conn = await mongoose.connect(uri);
    console.log(`MongoDB connected: ${conn.connection.host}`);
  } catch (error) {
    console.error("MongoDB connection error:", error.message);
    process.exit(1);
  }
};
