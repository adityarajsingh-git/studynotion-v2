import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";
import { Course } from "../src/models/Course";
import { Review } from "../src/models/Review";

const app = createApp();

describe("PATCH /api/v2/auth/me", () => {
  it("updates the name and returns the shared user shape", async () => {
    const u = await makeUser(app, { name: "Old Name" });
    const res = await request(app).patch("/api/v2/auth/me").set(auth(u.token)).send({ name: "  New Name " });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ name: "New Name", email: u.user.email, role: "student", enrolledCourses: [] });
    const me = await request(app).get("/api/v2/auth/me").set(auth(u.token));
    expect(me.body.user.name).toBe("New Name");
  });

  it("ignores email and role in the body", async () => {
    const u = await makeUser(app);
    const res = await request(app).patch("/api/v2/auth/me").set(auth(u.token))
      .send({ name: "Same", email: "evil@example.com", role: "instructor" });
    expect(res.body.user).toMatchObject({ email: u.user.email, role: "student" });
  });

  it.each([["empty", ""], ["blank", "   "], ["too long", "x".repeat(81)], ["not a string", 5]])(
    "rejects a %s name with 400", async (_l, name) => {
      const u = await makeUser(app);
      const res = await request(app).patch("/api/v2/auth/me").set(auth(u.token)).send({ name });
      expect(res.status).toBe(400);
    });

  it("requires auth", async () => {
    expect((await request(app).patch("/api/v2/auth/me").send({ name: "X" })).status).toBe(401);
  });
});

describe("PUT /api/v2/auth/password", () => {
  it("changes the password: old one stops working, new one logs in", async () => {
    const u = await makeUser(app, { password: "oldsecret" });
    const res = await request(app).put("/api/v2/auth/password").set(auth(u.token))
      .send({ currentPassword: "oldsecret", newPassword: "newsecret" });
    expect(res.status).toBe(200);
    const bad = await request(app).post("/api/v2/auth/login").send({ email: u.user.email, password: "oldsecret" });
    expect(bad.status).toBe(401);
    const good = await request(app).post("/api/v2/auth/login").send({ email: u.user.email, password: "newsecret" });
    expect(good.status).toBe(200);
  });

  it("answers a wrong current password with 400, not 401", async () => {
    const u = await makeUser(app, { password: "oldsecret" });
    const res = await request(app).put("/api/v2/auth/password").set(auth(u.token))
      .send({ currentPassword: "nope", newPassword: "newsecret" });
    expect(res.status).toBe(400);
    expect(res.body.message).toContain("incorrect");
  });

  it.each([
    ["missing fields", {}],
    ["short new password", { currentPassword: "secret123", newPassword: "123" }],
    ["same password", { currentPassword: "secret123", newPassword: "secret123" }],
    ["non-string", { currentPassword: { $ne: "" }, newPassword: "newsecret" }],
  ])("rejects %s with 400", async (_l, body) => {
    const u = await makeUser(app);
    const res = await request(app).put("/api/v2/auth/password").set(auth(u.token)).send(body);
    expect(res.status).toBe(400);
  });

  it("requires auth", async () => {
    const res = await request(app).put("/api/v2/auth/password").send({ currentPassword: "a", newPassword: "bbbbbb" });
    expect(res.status).toBe(401);
  });
});

describe("DELETE /api/v2/auth/me", () => {
  const del = (token: string, password: unknown = "secret123") =>
    request(app).delete("/api/v2/auth/me").set(auth(token)).send({ password });

  it("deletes the account: login fails and the old token is dead", async () => {
    const u = await makeUser(app);
    expect((await del(u.token)).status).toBe(200);
    const login = await request(app).post("/api/v2/auth/login").send({ email: u.user.email, password: "secret123" });
    expect(login.status).toBe(401);
    expect((await request(app).get("/api/v2/auth/me").set(auth(u.token))).status).toBe(404);
  });

  it("rejects a wrong or missing password with 400 and keeps the account", async () => {
    const u = await makeUser(app);
    expect((await del(u.token, "nope")).status).toBe(400);
    expect((await del(u.token, "")).status).toBe(400);
    expect((await del(u.token, { $ne: "" })).status).toBe(400);
    expect((await request(app).get("/api/v2/auth/me").set(auth(u.token))).status).toBe(200);
  });

  it("requires auth", async () => {
    expect((await request(app).delete("/api/v2/auth/me").send({ password: "x" })).status).toBe(401);
  });

  it("removes a learner from rosters and deletes their reviews", async () => {
    const inst = await makeUser(app, { role: "instructor" });
    const learner = await makeUser(app);
    const cat = await makeCategory();
    const course = await makeCourse({ instructorId: inst.user.id, categoryId: String(cat._id) });
    await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(learner.token));
    await request(app).put(`/api/v2/courses/${course._id}/reviews`).set(auth(learner.token)).send({ rating: 5, comment: "great" });
    expect((await del(learner.token)).status).toBe(200);
    expect((await Course.findById(course._id))!.students).toHaveLength(0);
    expect(await Review.countDocuments({ course: course._id })).toBe(0);
  });

  it("blocks an instructor whose course has students with 409", async () => {
    const inst = await makeUser(app, { role: "instructor" });
    const learner = await makeUser(app);
    const cat = await makeCategory();
    const course = await makeCourse({ instructorId: inst.user.id, categoryId: String(cat._id) });
    await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(learner.token));
    const res = await del(inst.token);
    expect(res.status).toBe(409);
    expect(await Course.exists({ _id: course._id })).toBeTruthy();
  });

  it("deletes an instructor's student-less courses with the account", async () => {
    const inst = await makeUser(app, { role: "instructor" });
    const cat = await makeCategory();
    const course = await makeCourse({ instructorId: inst.user.id, categoryId: String(cat._id) });
    expect((await del(inst.token)).status).toBe(200);
    expect(await Course.exists({ _id: course._id })).toBeNull();
  });
});
