import mongoose from "mongoose";
import dotenv from "dotenv";
import path from "path";
import { fileURLToPath } from "url";
import User from "../models/User.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, "..", "config", "config.env") });

const seedInitialAdmin = async () => {
  const dbUri = process.env.DB_URI || process.env.DB_LOCAL_URI;
  const adminEmail = (process.env.SEED_ADMIN_EMAIL || "joseph@barterSystem.com")
    .trim()
    .toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "solsVik16!";

  if (!dbUri) {
    console.error(
      "Seeding Lifecycle Failure Error: DB_URI or DB_LOCAL_URI must be set.",
    );
    process.exit(1);
  }

  try {
    console.log("Initializing isolated database pipeline connection...");
    await mongoose.connect(dbUri);
    console.log("Connected to MongoDB cluster for admin account seeding.");

    const adminExists = await User.findOne({ email: adminEmail });

    if (adminExists) {
      console.log(
        `Seeding operation skipped: Account '${adminEmail}' already exists.`,
      );
      await mongoose.disconnect();
      process.exit(0);
    }

    const superAdmin = await User.create({
      name: "Joseph Patanao",
      email: adminEmail,
      password: adminPassword,
      role: "admin",
      isEmailVerified: true,
      coinBalance: 0,
      heldCoins: 0,
    });

    console.log("====================================================");
    console.log("SUCCESS: Master Administrative Credentials Injected!");
    console.log(`Name:     ${superAdmin.name}`);
    console.log(`Email:    ${superAdmin.email}`);
    console.log(`Role:     ${superAdmin.role}`);
    console.log("====================================================");

    await mongoose.disconnect();
    process.exit(0);
  } catch (error) {
    console.error(`Seeding Lifecycle Failure Error: ${error.message}`);
    await mongoose.disconnect().catch(() => {});
    process.exit(1);
  }
};

seedInitialAdmin();
