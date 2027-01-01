const MIN_SECRET_LENGTH = 32;

/** Returns the JWT signing key, or throws if it is missing or too short. */
export const getJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `JWT_SECRET must be set to at least ${MIN_SECRET_LENGTH} random characters`,
    );
  }
  return secret;
};

/**
 * Number of reverse proxies in front of the app, used to find the client IP.
 * Defaults to 1 in production (typical hosting platforms) and 0 locally.
 */
export const getTrustProxyHops = (): number => {
  const value = process.env.TRUST_PROXY_HOPS;
  if (!value) return process.env.NODE_ENV === "production" ? 1 : 0;
  if (!/^\d+$/.test(value)) {
    throw new Error("TRUST_PROXY_HOPS must be a non-negative integer");
  }
  return Number(value);
};
