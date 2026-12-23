import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();

describe("GET /api/v2/categories", () => {
  it("lists categories sorted by name", async () => {
    await makeCategory("Web Development");
    await makeCategory("Data & Databases");
    await makeCategory("Mobile Development");

    const res = await request(app).get("/api/v2/categories");
    expect(res.status).toBe(200);
    expect(res.body.categories.map((c: { name: string }) => c.name)).toEqual([
      "Data & Databases",
      "Mobile Development",
      "Web Development",
    ]);
  });

  it("is public", async () => {
    const res = await request(app).get("/api/v2/categories");
    expect(res.status).toBe(200);
  });
});

describe("POST /api/v2/categories", () => {
  it("lets an instructor create one", async () => {
    const instructor = await makeUser(app, { role: "instructor" });
    const res = await request(app).post("/api/v2/categories")
      .set(auth(instructor.token))
      .send({ name: "DevOps", description: "Ship it" });

    expect(res.status).toBe(201);
    expect(res.body.category.name).toBe("DevOps");
  });

  it("blocks students with 403", async () => {
    const student = await makeUser(app);
    const res = await request(app).post("/api/v2/categories")
      .set(auth(student.token)).send({ name: "DevOps" });
    expect(res.status).toBe(403);
  });

  it("requires a name", async () => {
    const instructor = await makeUser(app, { role: "instructor" });
    const res = await request(app).post("/api/v2/categories")
      .set(auth(instructor.token)).send({ description: "no name" });
    expect(res.status).toBe(400);
  });

  // Regression: the unique-index violation used to surface as a 500.
  it("returns 409 for a duplicate name", async () => {
    const instructor = await makeUser(app, { role: "instructor" });
    await makeCategory("DevOps");

    const res = await request(app).post("/api/v2/categories")
      .set(auth(instructor.token)).send({ name: "DevOps" });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already taken/i);
  });
});

describe("managing own categories", () => {
  const mk = async (token: string, name: string) =>
    (await request(app).post("/api/v2/categories").set(auth(token)).send({ name })).body.category;

  it("GET /mine lists only my categories with course counts", async () => {
    const me = await makeUser(app, { role: "instructor" });
    const other = await makeUser(app, { role: "instructor" });
    const mine = await mk(me.token, "Mine");
    await mk(other.token, "Theirs");
    await makeCategory("Seeded");
    await makeCourse({ instructorId: me.user.id, categoryId: mine._id, status: "draft" });

    const res = await request(app).get("/api/v2/categories/mine").set(auth(me.token));
    expect(res.status).toBe(200);
    expect(res.body.categories.map((c: { name: string; courseCount: number }) => [c.name, c.courseCount]))
      .toEqual([["Mine", 1]]);
  });

  it("GET /mine is instructor-only", async () => {
    const student = await makeUser(app);
    expect((await request(app).get("/api/v2/categories/mine").set(auth(student.token))).status).toBe(403);
    expect((await request(app).get("/api/v2/categories/mine")).status).toBe(401);
  });

  it("renames and re-describes my category", async () => {
    const me = await makeUser(app, { role: "instructor" });
    const c = await mk(me.token, "Old");
    const res = await request(app).patch(`/api/v2/categories/${c._id}`).set(auth(me.token))
      .send({ name: "New", description: "d" });
    expect(res.status).toBe(200);
    expect(res.body.category).toMatchObject({ name: "New", description: "d" });
  });

  it("rejects an empty name, a duplicate name, and ignores createdBy", async () => {
    const me = await makeUser(app, { role: "instructor" });
    const other = await makeUser(app, { role: "instructor" });
    const c = await mk(me.token, "A");
    await mk(me.token, "B");
    const patch = (body: object) => request(app).patch(`/api/v2/categories/${c._id}`).set(auth(me.token)).send(body);
    expect((await patch({ name: "  " })).status).toBe(400);
    expect((await patch({ name: "B" })).status).toBe(409);
    await patch({ createdBy: other.user.id });
    const mineAfter = await request(app).get("/api/v2/categories/mine").set(auth(me.token));
    expect(mineAfter.body.categories.map((x: { name: string }) => x.name)).toContain("A");
  });

  it("403s on someone else's or a seeded category, 404s on an unknown id", async () => {
    const me = await makeUser(app, { role: "instructor" });
    const other = await makeUser(app, { role: "instructor" });
    const theirs = await mk(other.token, "Theirs");
    const seeded = await makeCategory("Seeded");
    for (const id of [theirs._id, String(seeded._id)]) {
      expect((await request(app).patch(`/api/v2/categories/${id}`).set(auth(me.token)).send({ name: "x" })).status).toBe(403);
      expect((await request(app).delete(`/api/v2/categories/${id}`).set(auth(me.token))).status).toBe(403);
    }
    const missing = "64b000000000000000000000";
    expect((await request(app).delete(`/api/v2/categories/${missing}`).set(auth(me.token))).status).toBe(404);
  });

  it("deletes an unused category but 409s when courses use it", async () => {
    const me = await makeUser(app, { role: "instructor" });
    const used = await mk(me.token, "Used");
    const free = await mk(me.token, "Free");
    await makeCourse({ instructorId: me.user.id, categoryId: used._id });

    const blocked = await request(app).delete(`/api/v2/categories/${used._id}`).set(auth(me.token));
    expect(blocked.status).toBe(409);
    expect(blocked.body.message).toMatch(/1 course uses/);
    expect((await request(app).delete(`/api/v2/categories/${free._id}`).set(auth(me.token))).status).toBe(200);
    const list = await request(app).get("/api/v2/categories");
    expect(list.body.categories.map((c: { name: string }) => c.name)).toEqual(["Used"]);
  });
});
