import mongoose from "mongoose";
import bcrypt from "bcrypt";
import dotenv from "dotenv";
import { User } from "../src/models/User";
import { Company } from "../src/models/Company";

dotenv.config();

const seedAdmin = async () => {
  try {
    const email = process.env.SEED_ADMIN_EMAIL || "admin@company.com";
    const password = process.env.SEED_ADMIN_PASSWORD;
    if (!password || password.length < 12 || Buffer.byteLength(password) > 72) {
      throw new Error("SEED_ADMIN_PASSWORD must be set (12 to 72 characters)");
    }

    await mongoose.connect(process.env.MONGODB_URI as string);
    console.log("Connected to MongoDB");

    const adminExists = await User.findOne({ email });
    if (adminExists) {
      console.log("❌ Admin already exists!");
      process.exit(0);
    }

    // Create company first
    const company = await Company.create({
      companyId: 1, // ← First company, ID = 1
      name: "Main Company",
      registrationNumber: "REG-00001",
    });
    console.log("✅ Company created");

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create admin with companyId = 1
    const admin = await User.create({
      userId: 1,
      email,
      fullname: "System Admin",
      hashedPassword: hashedPassword,
      userRole: "admin",
      companyId: 1, // ← References the company we just created
    });

    console.log("✅ Admin created!");
    console.log("Email:", admin.email);
    console.log("Company ID:", admin.companyId);

    process.exit(0);
  } catch (error) {
    console.error("❌ Error:", error);
    process.exit(1);
  }
};

seedAdmin();
