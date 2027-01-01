import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import bcrypt from "bcrypt";
import { addUser, call, login, PASSWORD, start, stop } from "./helpers";
import { Task } from "../src/models/Task";
import { User, UserRole } from "../src/models/User";

const WORKER = "DemoWorker@Company.com"; // Mixed case on purpose
const SUPERVISOR = "demosupervisor@company.com";
const tokens: Record<string, string> = {};

const addDemo = async (userId: number, email: string, userRole: UserRole) =>
  User.create({
    userId,
    email,
    fullname: `Demo ${userId}`,
    hashedPassword: await bcrypt.hash(PASSWORD, 4),
    userRole,
    companyId: 1,
  });

const demoLogin = (email: string) =>
  call("POST", "/api/auth/login", { body: { email, password: PASSWORD } });

before(async () => {
  await start();
  await addUser(1, "admin");
  await addUser(2, "supervisor");
  await addUser(3, "worker");
  await addDemo(50, WORKER, "worker");
  await addDemo(51, SUPERVISOR, "supervisor");
  for (const [taskId, assigneeId] of [[100, 50], [101, 3]]) {
    await Task.create({
      taskId,
      title: `Task ${taskId}`,
      description: "Made-up task",
      dueDate: new Date("2030-01-01"),
      assigneeId,
      assignorId: 51,
    });
  }
  tokens.worker = (await demoLogin(WORKER)).body.token;
  tokens.supervisor = (await demoLogin(SUPERVISOR)).body.token;
});
after(stop);

test("login and verify mark demo accounts, and logout works", async () => {
  for (const email of [WORKER, SUPERVISOR]) {
    const res = await demoLogin(email);
    assert.equal(res.status, 200);
    assert.equal(res.body.user.isDemo, true);
    const token = res.body.token;
    const verify = await call("GET", "/api/auth/verify", { token });
    assert.deepEqual(verify.body.user, res.body.user);
    assert.equal((await call("POST", "/api/auth/logout", { token })).status, 200);
  }
  const normal = await call("GET", "/api/auth/verify", { token: await login(2) });
  assert.equal(normal.body.user.isDemo, false);
});

test("demo accounts can read", async () => {
  const own = await call("GET", "/api/tasks/my-tasks", { token: tokens.worker });
  assert.deepEqual(own.body.map((task: any) => task.taskId), [100]);
  for (const path of ["/api/tasks", "/api/tasks/101", "/api/users/search", "/api/users/employees/stats"]) {
    assert.equal((await call("GET", path, { token: tokens.supervisor })).status, 200, path);
  }
});

test("every write by a demo account is refused and changes nothing", async () => {
  const snapshot = async () =>
    JSON.stringify([await User.find().sort("userId"), await Task.find().sort("taskId")]);
  const before = await snapshot();
  const writes: [string, string, unknown?][] = [
    ["POST", "/api/tasks/create", { workerId: 3, date: "2030-01-01", title: "T", description: "D" }],
    ["PUT", "/api/tasks/100", { title: "Changed" }],
    ["PATCH", "/api/tasks/100/status", { status: "done" }],
    ["DELETE", "/api/tasks/100"],
    ["POST", "/api/users/register", { userId: 60, email: "new@example.test", fullname: "New", password: PASSWORD, userRole: "worker" }],
    ["PUT", "/api/users/50", { password: "another-password" }],
    ["DELETE", "/api/users/3"],
    ["POST", "/api/tasks/a-future-route"],
    ["POST", "/api/users/a-future-route"],
  ];
  for (const token of [tokens.worker, tokens.supervisor]) {
    for (const [method, path, body] of writes) {
      const res = await call(method, path, { token, body });
      assert.equal(res.status, 403, `${method} ${path}`);
      assert.deepEqual(res.body, {
        message: "Demo accounts are view-only",
        code: "DEMO_READ_ONLY",
      });
    }
  }
  assert.equal(await snapshot(), before);
});

test("demo accounts do not see the email addresses of other users", async () => {
  for (const path of ["/api/users/search?role=worker", "/api/users/employees/stats"]) {
    const emails = async (token: string) => {
      const res = await call("GET", path, { token });
      return Object.fromEntries(res.body.map((user: any) => [user.userId, user.email]));
    };
    assert.deepEqual(await emails(tokens.supervisor), { 3: "", 50: WORKER }, path);
    assert.deepEqual(await emails(await login(2)), { 3: "user3@example.test", 50: WORKER }, path);
  }
  assert.equal((await User.findOne({ userId: 3 }))?.email, "user3@example.test");
});

test("normal accounts can still write", async () => {
  const token = await login(3);
  const res = await call("PATCH", "/api/tasks/101/status", { token, body: { status: "done" } });
  assert.equal(res.status, 200);
});

test("a demo account stored as admin does not act as admin", async () => {
  await User.updateOne({ userId: 51 }, { userRole: "admin" });
  const res = await demoLogin(SUPERVISOR);
  assert.equal(res.body.user.userRole, "worker");
  for (const token of [res.body.token, tokens.supervisor]) {
    for (const path of ["/api/users", "/api/users/last/10", "/api/users/3"]) {
      assert.equal((await call("GET", path, { token })).status, 403, path);
    }
  }
});
