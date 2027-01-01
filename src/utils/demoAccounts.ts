import { UserRole } from "../models/User";

// Shared logins for visitors. They can look around but not change anything.
const DEMO_EMAILS = ["demoworker@company.com", "demosupervisor@company.com"];

export const isDemoEmail = (email: string): boolean =>
  DEMO_EMAILS.includes(email.toLowerCase());

/** The role a user acts with. A demo account never acts as admin. */
export const effectiveRole = (user: {
  email: string;
  userRole: UserRole;
}): UserRole =>
  user.userRole === "admin" && isDemoEmail(user.email)
    ? "worker"
    : user.userRole;

/** The email to show. Demo viewers only see the addresses of demo accounts. */
export const visibleEmail = (email: string, viewerIsDemo: boolean): string =>
  viewerIsDemo && !isDemoEmail(email) ? "" : email;
