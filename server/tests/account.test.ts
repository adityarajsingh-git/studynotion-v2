import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { auth, makeUser } from "./helpers";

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
