import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { addUser, call, login, start, stop } from "./helpers";
import { Task } from "../src/models/Task";
import { User } from "../src/models/User";

// Company 1: admin 1, supervisor 2, workers 3 and 4. Company 2: admin 11,
// supervisor 12, worker 13.
const tokens: Record<number, string> = {};

const addTask = (taskId: number, assigneeId: number, assignorId: number) =>
  Task.create({
    taskId,
    title: `Task ${taskId}`,
    description: "Made-up task",
    dueDate: new Date("2030-01-01"),
    assigneeId,
    assignorId,
  });

before(async () => {
  await start();
  await addUser(1, "admin");
  await addUser(2, "supervisor");
  await addUser(3, "worker");
  await addUser(4, "worker");
  await addUser(11, "admin", 2);
  await addUser(12, "supervisor", 2);
  await addUser(13, "worker", 2);
  await addTask(100, 3, 2);
  await addTask(101, 999, 2); // The worker was deleted
  await addTask(200, 13, 12);
  for (const id of [1, 2, 3, 4, 11, 12, 13]) tokens[id] = await login(id);
});
after(stop);

const newUser = (userId: number) => ({
  userId,
  email: `user${userId}@example.test`,
  fullname: `User ${userId}`,
  password: "test-password-1",
  userRole: "worker",
});

test("each route admits only its roles", async () => {
  const adminOnly = [
    ["GET", "/api/users"],
    ["GET", "/api/users/last/10"],
    ["GET", "/api/users/3"],
    ["POST", "/api/users/register"],
    ["PUT", "/api/users/3"],
    ["DELETE", "/api/users/3"],
  ];
  const staffOnly = [
    ["GET", "/api/users/search"],
    ["GET", "/api/users/employees/stats"],
    ["GET", "/api/tasks"],
    ["GET", "/api/tasks/100"],
    ["POST", "/api/tasks/create"],
    ["PUT", "/api/tasks/100"],
    ["DELETE", "/api/tasks/100"],
  ];
  for (const [method, path] of adminOnly) {
    for (const id of [2, 3]) {
      const res = await call(method, path, { token: tokens[id] });
      assert.equal(res.status, 403, `${method} ${path} as ${id}`);
    }
  }
  for (const [method, path] of staffOnly) {
    const res = await call(method, path, { token: tokens[3] });
    assert.equal(res.status, 403, `${method} ${path} as worker`);
  }
});

test("lists contain only the caller's company", async () => {
  const ids = async (path: string, id: number, field = "userId") => {
    const res = await call("GET", path, { token: tokens[id] });
    assert.equal(res.status, 200);
    return res.body.map((item: any) => item[field]).sort((a: number, b: number) => a - b);
  };
  assert.deepEqual(await ids("/api/users", 1), [1, 2, 3, 4]);
  assert.deepEqual(await ids("/api/users/last/10", 11), [11, 12, 13]);
  assert.deepEqual(await ids("/api/users/search?q=user&role=worker", 2), [3, 4]);
  assert.deepEqual(await ids("/api/users/employees/stats", 12), [13]);
  assert.deepEqual(await ids("/api/tasks", 2, "taskId"), [100, 101]);
  assert.deepEqual(await ids("/api/tasks", 12, "taskId"), [200]);
  assert.deepEqual(await ids("/api/tasks/my-tasks", 13, "taskId"), [200]);
});

test("users and tasks of another company cannot be read or changed", async () => {
  const requests: [string, string, number, unknown?][] = [
    ["GET", "/api/users/13", 1],
    ["PUT", "/api/users/13", 1, { password: "another-password" }],
    ["DELETE", "/api/users/13", 1],
    ["GET", "/api/tasks/200", 2],
    ["PUT", "/api/tasks/200", 2, { title: "Changed" }],
    ["DELETE", "/api/tasks/200", 2],
  ];
  for (const [method, path, id, body] of requests) {
    const res = await call(method, path, { token: tokens[id], body });
    assert.equal(res.status, 404, `${method} ${path}`);
  }
  assert.equal((await Task.findOne({ taskId: 200 }))?.title, "Task 200");
  assert.ok(await User.exists({ userId: 13 }));

  const create = await call("POST", "/api/tasks/create", {
    token: tokens[2],
    body: { workerId: 13, date: "2030-01-01", title: "T", description: "D" },
  });
  assert.equal(create.status, 400);
});

test("companyId in the body is ignored", async () => {
  const created = await call("POST", "/api/users/register", {
    token: tokens[11],
    body: { ...newUser(20), companyId: 1 },
  });
  assert.equal(created.status, 201);
  const updated = await call("PUT", "/api/users/20", {
    token: tokens[11],
    body: { fullname: "New Name", companyId: 1 },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.user.companyId, 2);
  assert.equal((await User.findOne({ userId: 20 }))?.fullname, "New Name");
});

test("staff can manage tasks and workers only update their own", async () => {
  const created = await call("POST", "/api/tasks/create", {
    token: tokens[2],
    body: { workerId: 3, date: "2030-01-01", title: "T", description: "D" },
  });
  assert.equal(created.status, 201);
  const path = `/api/tasks/${created.body.task.taskId}`;

  const status = (id: number, value: unknown) =>
    call("PATCH", `${path}/status`, { token: tokens[id], body: { status: value } });
  assert.equal((await status(4, "done")).status, 404);
  assert.equal((await status(3, "other")).status, 400);
  assert.equal((await status(3, "done")).status, 200);

  const edit = await call("PUT", path, { token: tokens[2], body: { title: "T2", description: "" } });
  assert.equal(edit.body.task.title, "T2");
  assert.equal(edit.body.task.description, "D");
  assert.equal((await call("DELETE", path, { token: tokens[2] })).status, 200);
});

test("invalid values get a 400 and never reach a query", async () => {
  const user = newUser(30);
  const requests: [string, string, unknown?][] = [
    ["POST", "/api/users/register", { ...user, email: { $ne: null } }],
    ["POST", "/api/users/register", { ...user, userId: { $gt: 0 } }],
    ["POST", "/api/users/register", { ...user, password: "short" }],
    ["POST", "/api/users/register", { ...user, password: "x".repeat(73) }],
    ["POST", "/api/users/register", { ...user, userRole: "owner" }],
    ["POST", "/api/users/register", { ...user, userId: 3 }],
    ["PUT", "/api/users/3", { email: { $ne: null } }],
    ["PUT", "/api/users/3", { fullname: ["a"] }],
    ["GET", "/api/users/3abc"],
    ["GET", "/api/users/search?q=a&q=b"],
    ["GET", "/api/users/search?role=owner"],
    ["GET", "/api/tasks/abc"],
    ["PUT", "/api/tasks/100", { title: { a: 1 } }],
    ["PUT", "/api/tasks/100", { dueDate: "not a date" }],
    ["POST", "/api/tasks/create", { workerId: { $gt: 0 }, date: "2030-01-01", title: "T", description: "D" }],
  ];
  for (const [method, path, body] of requests) {
    const res = await call(method, path, { token: tokens[1], body });
    assert.equal(res.status, 400, `${method} ${path} ${JSON.stringify(body)}`);
    assert.deepEqual(Object.keys(res.body), ["message"]);
  }
});

test("search text is matched literally and no password data is returned", async () => {
  const literal = await call("GET", "/api/users/search?q=.*", { token: tokens[2] });
  assert.deepEqual(literal.body, []);
  const found = await call("GET", "/api/users/search?q=user%203", { token: tokens[2] });
  assert.equal(found.body.length, 1);
  assert.equal("hashedPassword" in found.body[0], false);
  assert.equal("tokenVersion" in found.body[0], false);
});

test("a new user cannot take over the tasks of another company's deleted user", async () => {
  const body = newUser(999); // Task 101 of company 1 still refers to this id
  const other = await call("POST", "/api/users/register", { token: tokens[11], body });
  assert.equal(other.status, 400);
  assert.equal(await User.exists({ userId: 999 }), null);

  // The company that the tasks belong to can use the id again.
  const own = await call("POST", "/api/users/register", { token: tokens[1], body });
  assert.equal(own.status, 201);
});
