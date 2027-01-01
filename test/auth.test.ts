import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import { addUser, call, login, PASSWORD, start, stop } from "./helpers";
import { getJwtSecret } from "../src/config/env";
import { User } from "../src/models/User";

before(async () => {
  await start();
  await addUser(1, "admin");
  await addUser(2, "worker");
  await addUser(3, "supervisor");
  await addUser(4, "worker");
  await addUser(5, "worker");
});
after(stop);

test("login answers with the token, the user and an httpOnly cookie", async () => {
  const res = await call("POST", "/api/auth/login", {
    body: { email: "user2@example.test", password: PASSWORD },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.deepEqual(res.body.user, {
    userId: 2,
    email: "user2@example.test",
    fullname: "User 2",
    userRole: "worker",
    companyId: 1,
    isDemo: false,
  });
  assert.match(res.headers.get("set-cookie")!, /^token=.*HttpOnly/);

  const verify = await call("GET", "/api/auth/verify", { token: res.body.token });
  assert.deepEqual(verify.body, { success: true, user: res.body.user });
});

test("a request without a token gets a 401", async () => {
  for (const path of ["/api/auth/verify", "/api/users", "/api/tasks"]) {
    assert.equal((await call("GET", path)).status, 401);
  }
});

test("bad tokens are refused without error details", async () => {
  const claims = { userId: 1, userRole: "admin", tokenVersion: 0 };
  const subject = String((await User.findOne({ userId: 1 }))!._id);
  const tokens = [
    "not-a-token",
    jwt.sign(claims, "another-secret", { subject }),
    jwt.sign(claims, getJwtSecret(), { subject, algorithm: "HS512" }),
    jwt.sign(claims, getJwtSecret(), { subject, expiresIn: -10 }),
    jwt.sign(claims, getJwtSecret()), // no subject, as issued before
  ];
  for (const token of tokens) {
    const res = await call("GET", "/api/users", { token });
    assert.equal(res.status, 403);
    assert.deepEqual(res.body, { message: "Invalid or expired token" });
  }
});

test("a role change, a new password and a deletion take effect at once", async () => {
  const admin = await login(1);

  const supervisor = await login(3);
  assert.equal((await call("GET", "/api/tasks", { token: supervisor })).status, 200);
  await call("PUT", "/api/users/3", { token: admin, body: { userRole: "worker" } });
  assert.equal((await call("GET", "/api/tasks", { token: supervisor })).status, 403);

  const worker = await login(4);
  const change = await call("PUT", "/api/users/4", {
    token: admin,
    body: { password: "another-password" },
  });
  assert.equal(change.status, 200);
  assert.equal((await call("GET", "/api/auth/verify", { token: worker })).status, 403);

  const renewed = await login(4, "another-password");
  assert.equal((await call("GET", "/api/auth/verify", { token: renewed })).status, 200);
  await call("DELETE", "/api/users/4", { token: admin });
  assert.equal((await call("GET", "/api/auth/verify", { token: renewed })).status, 403);
});

test("login accepts only strings", async () => {
  const email = "user2@example.test";
  for (const body of [
    undefined,
    { email: { $ne: null }, password: PASSWORD },
    { email: [email], password: PASSWORD },
    { email, password: { $ne: null } },
    { email, password: 12345678 },
  ]) {
    assert.equal((await call("POST", "/api/auth/login", { body })).status, 400);
  }
});

test("malformed JSON gets a plain 400 and responses carry security headers", async () => {
  const res = await call("POST", "/api/auth/login", { rawBody: "{" });
  assert.equal(res.status, 400);
  assert.deepEqual(res.body, { message: "Invalid request" });
  assert.equal(res.headers.get("x-content-type-options"), "nosniff");
  assert.equal(res.headers.get("x-powered-by"), null);
});

test("the cookie alone is enough and API answers are not cached", async () => {
  const token = await login(2);
  const res = await call("GET", "/api/auth/verify", {
    headers: { Cookie: `token=${token}` },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.userRole, "worker");
  assert.equal(res.headers.get("cache-control"), "no-store");
});

const tryLogin = (email: string, password: string, address: string) =>
  call("POST", "/api/auth/login", {
    body: { email, password },
    headers: { "X-Forwarded-For": address },
  });

test("repeated failed logins from one address block only that account", async () => {
  for (const email of ["user5@example.test", "nobody@example.test"]) {
    for (let i = 0; i < 10; i++) {
      const res = await tryLogin(email, "wrong-password", "192.0.2.1");
      assert.equal(res.status, 400);
      assert.deepEqual(res.body, { message: "Invalid email or password" });
    }
    assert.equal((await tryLogin(email, "wrong-password", "192.0.2.1")).status, 429);
  }
  const blocked = await tryLogin("USER5@example.test", PASSWORD, "192.0.2.1");
  assert.equal(blocked.status, 429);

  // Another account at the same address, and the owner at another address
  assert.equal((await tryLogin("user2@example.test", PASSWORD, "192.0.2.1")).status, 200);
  assert.equal((await tryLogin("user5@example.test", PASSWORD, "192.0.2.2")).status, 200);
});

test("changing addresses does not allow endless guesses", async () => {
  const email = "target@example.test";
  for (let i = 1; i <= 50; i++) {
    assert.equal((await tryLogin(email, "wrong-password", `198.51.100.${i}`)).status, 400);
  }
  assert.equal((await tryLogin(email, "wrong-password", "198.51.100.51")).status, 429);
});
