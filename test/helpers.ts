import { randomBytes } from "crypto";
import { AddressInfo } from "net";
import { Server } from "http";
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server-core";

// The tests always use their own throwaway MongoDB, never MONGODB_URI.
process.env.JWT_SECRET = randomBytes(32).toString("hex");

process.env.TRUST_PROXY_HOPS = "1"; // Lets tests choose the client address

import app from "../src/app";
import { User, UserRole } from "../src/models/User";

export const PASSWORD = "test-password-1";

let mongo: MongoMemoryServer;
let server: Server;
let baseUrl: string;

export const start = async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await User.init();
  server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};

export const stop = async () => {
  server?.closeAllConnections();
  server?.close();
  await mongoose.disconnect();
  await mongo?.stop();
};

export const addUser = async (
  userId: number,
  userRole: UserRole,
  companyId = 1,
) =>
  User.create({
    userId,
    email: `user${userId}@example.test`,
    fullname: `User ${userId}`,
    hashedPassword: await bcrypt.hash(PASSWORD, 4),
    userRole,
    companyId,
  });

export const call = async (
  method: string,
  path: string,
  options: { token?: string; headers?: Record<string, string>; body?: unknown; rawBody?: string } = {},
) => {
  const res = await fetch(baseUrl + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(options.token && { Authorization: `Bearer ${options.token}` }),
      ...options.headers,
    },
    body:
      options.rawBody ??
      (options.body === undefined ? undefined : JSON.stringify(options.body)),
    signal: AbortSignal.timeout(5000),
  });
  const text = await res.text();
  let body: any = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON: keep the text
  }
  return { status: res.status, headers: res.headers, body };
};

export const login = async (userId: number, password = PASSWORD) => {
  const res = await call("POST", "/api/auth/login", {
    body: { email: `user${userId}@example.test`, password },
  });
  if (res.status !== 200) throw new Error(`Login failed: ${res.status}`);
  return res.body.token as string;
};
