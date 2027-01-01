import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { isValidObjectId } from "mongoose";
import { getJwtSecret } from "../config/env";
import { User } from "../models/User";

export interface AuthRequest extends Request {
  user?: {
    userId: number;
    email: string;
    userRole: string;
    companyId: number;
    fullname: string;
  };
}

export const authenticateToken = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const fromCookie = req.cookies?.token;
  const fromHeader = req.headers.authorization;

  const token = fromCookie || fromHeader?.split(" ")[1];

  if (!token) {
    res.status(401).json({ message: "Authentication required" });
    return;
  }

  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, getJwtSecret(), {
      algorithms: ["HS256"],
    }) as jwt.JwtPayload;
  } catch {
    res.status(403).json({ message: "Invalid or expired token" });
    return;
  }

  // Read the user on every request, so that a deleted account, a new role or
  // a new password takes effect at once. A database error goes to the error
  // handler in app.ts.
  const user =
    typeof payload.sub === "string" && isValidObjectId(payload.sub)
      ? await User.findById(payload.sub).select("+tokenVersion")
      : null;

  if (!user || user.tokenVersion !== payload.tokenVersion) {
    res.status(403).json({ message: "Invalid or expired token" });
    return;
  }

  (req as AuthRequest).user = {
    userId: user.userId,
    email: user.email,
    userRole: user.userRole,
    companyId: user.companyId,
    fullname: user.fullname,
  };

  next();
};

export const isAdmin = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const authReq = req as AuthRequest;

  if (authReq.user?.userRole !== "admin") {
    res.status(403).json({ message: "Access denied. Admin only." });
    return;
  }
  next();
};

export const isAdminOrSupervisor = (
  req: Request,
  res: Response,
  next: NextFunction,
): void => {
  const authReq = req as AuthRequest;

  if (
    authReq.user?.userRole !== "admin" &&
    authReq.user?.userRole !== "supervisor"
  ) {
    res
      .status(403)
      .json({ message: "Access denied. Admin or Supervisor only." });
    return;
  }
  next();
};
