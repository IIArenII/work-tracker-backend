import { UserRole, USER_ROLES } from "../models/User";

// Request data can be any JSON type. These checks make sure that only plain
// strings and numbers reach database queries, never objects with operators.

export const isNonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0;

/** Accepts a positive integer or its decimal string; otherwise null. */
export const parseId = (value: unknown): number | null => {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !/^\d+$/.test(value)) return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
};

/** The length limit comes first: it bounds the work the regex can do. */
export const isValidEmail = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 254 &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const isUserRole = (value: unknown): value is UserRole =>
  USER_ROLES.includes(value as UserRole);

/** Returns a message if the new password is not acceptable. */
export const passwordProblem = (value: unknown): string | null => {
  if (typeof value !== "string" || value.length < 8) {
    return "Password must be at least 8 characters long";
  }
  // bcrypt silently ignores everything after 72 bytes.
  if (Buffer.byteLength(value) > 72) return "Password is too long";
  return null;
};

export const parseDate = (value: unknown): Date | null => {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export const escapeRegex = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const isDuplicateKeyError = (error: unknown): boolean =>
  (error as { code?: number } | null)?.code === 11000;
