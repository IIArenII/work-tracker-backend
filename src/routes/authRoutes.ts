import { randomBytes } from "crypto";
import express, { NextFunction, Request, Response } from "express";
import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { User } from "../models/User";
import { authenticateToken } from "../middleware/auth";
import {
  createAccountLoginLimiter,
  createClientLoginLimiter,
} from "../middleware/loginLimit";
import { getJwtSecret } from "../config/env";
import { effectiveRole, isDemoEmail } from "../utils/demoAccounts";
import { isNonEmptyString, isValidEmail } from "../utils/validation";

const router = express.Router();

// Compared against when the email is unknown, so that both failures take the
// same time.
const DUMMY_HASH = bcrypt.hashSync(randomBytes(32).toString("hex"), 10);

const checkLoginBody = (req: Request, res: Response, next: NextFunction) => {
  const { email, password } = req.body;

  if (!isNonEmptyString(email) || !isNonEmptyString(password)) {
    return res.status(400).json({ message: "All fields are required" });
  }
  if (!isValidEmail(email)) {
    return res.status(400).json({ message: "Invalid email format" });
  }
  next();
};

const loginGuards = [
  checkLoginBody,
  createClientLoginLimiter(),
  createAccountLoginLimiter(),
];

router.post("/login", loginGuards, async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email }).select("+tokenVersion");
    const isMatch = await bcrypt.compare(
      password,
      user?.hashedPassword ?? DUMMY_HASH,
    );
    if (!user || !isMatch) {
      return res.status(400).json({ message: "Invalid email or password" });
    }

    const token = jwt.sign(
      {
        userId: user.userId,
        email: user.email,
        userRole: effectiveRole(user),
        companyId: user.companyId,
        fullname: user.fullname,
        tokenVersion: user.tokenVersion,
      },
      getJwtSecret(),
      { algorithm: "HS256", expiresIn: "1d", subject: String(user._id) },
    );

    res.cookie("token", token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 10 * 60 * 60 * 1000,
      path: "/",
    });

    res.json({
      success: true,
      token, // ✅ added
      user: {
        userId: user.userId,
        email: user.email,
        fullname: user.fullname,
        userRole: effectiveRole(user),
        companyId: user.companyId,
        isDemo: isDemoEmail(user.email),
      },
    });
  } catch (error) {
    console.error("Login error:", error);
    res.status(500).json({ message: "Login error" });
  }
});

router.get("/verify", authenticateToken as any, (req: any, res: any) => {
  res.json({
    success: true,
    user: req.user,
  });
});

router.post("/logout", (req: Request, res: Response) => {
  res.clearCookie("token", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
  });

  res.json({ success: true, message: "Logged out successfully" });
});

export default router;
