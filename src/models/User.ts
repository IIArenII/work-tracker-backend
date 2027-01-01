import { Schema, model, Document } from "mongoose";

export const USER_ROLES = ["admin", "supervisor", "worker"] as const;
export type UserRole = (typeof USER_ROLES)[number];

export interface IUser extends Document {
  userId: number;
  email: string;
  fullname: string;
  hashedPassword: string;
  userRole: UserRole;
  companyId: number;
  tokenVersion: number; // Raised on password change to end older sessions
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    userId: { type: Number, required: true, unique: true },
    email: { type: String, required: true, unique: true },
    fullname: { type: String, required: true },
    hashedPassword: { type: String, required: true },
    userRole: {
      type: String,
      enum: USER_ROLES,
      required: true,
    },
    companyId: { type: Number, required: true },
    tokenVersion: { type: Number, default: 0, select: false },
  },
  {
    timestamps: true,
    collection: "User",
  },
);

export const User = model<IUser>("User", UserSchema);
