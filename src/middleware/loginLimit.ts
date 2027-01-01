import { Request } from "express";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";

// Only failed logins count. Counters live in memory, so they are per process.
// There is no limit on the address alone: the front end forwards its API calls,
// so many visitors can share one address and would lock each other out.
// Both limits need a valid email in the body.
const common = {
  windowMs: 15 * 60 * 1000,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many login attempts. Please try again later." },
};

const accountKey = (req: Request): string => req.body.email.toLowerCase();

/** Limits guesses against one account from one address. */
export const createClientLoginLimiter = () =>
  rateLimit({
    ...common,
    limit: 10,
    keyGenerator: (req) => `${ipKeyGenerator(req.ip ?? "")} ${accountKey(req)}`,
  });

/** Limits guesses against one account from all addresses together. */
export const createAccountLoginLimiter = () =>
  rateLimit({ ...common, limit: 50, keyGenerator: accountKey });
