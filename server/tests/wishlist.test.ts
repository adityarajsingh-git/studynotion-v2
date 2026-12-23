import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();

async function seed(status: "draft" | "published" = "published") {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id), status });
  return { owner, course, cat };
}
const save = (id: unknown, t: string) => request(app).put(`/api/v2/courses/${id}/wishlist`).set(auth(t));
const list = (t: string) => request(app).get("/api/v2/courses/wishlist/mine").set(auth(t));

describe("wishlist", () => {
  it("requires auth", async () => {
    expect((await request(app).get("/api/v2/courses/wishlist/mine")).status).toBe(401);
    expect((await request(app).put("/api/v2/courses/abc/wishlist")).status).toBe(401);
  });

  it("saves idempotently, lists newest first, and removes", async () => {
    const a = await seed();
    const b = await seed();
    const s = await makeUser(app);
    expect((await list(s.token)).body.courses).toEqual([]);
    expect((await save(a.course._id, s.token)).body).toMatchObject({ success: true, saved: true });
    await save(a.course._id, s.token);
    await save(b.course._id, s.token);
    let res = await list(s.token);
    expect(res.body.courses.map((c: { _id: string }) => c._id)).toEqual([String(b.course._id), String(a.course._id)]);
    expect(res.body.courses[0]).toMatchObject({ studentCount: 0, category: { name: expect.any(String) } });
    expect(res.body.courses[0].students).toBeUndefined();

    const del = await request(app).delete(`/api/v2/courses/${a.course._id}/wishlist`).set(auth(s.token));
    expect(del.body).toMatchObject({ success: true, saved: false });
    res = await list(s.token);
    expect(res.body.courses).toHaveLength(1);
  });

  it("404s for drafts and unknown ids, 409s for owner and enrolled", async () => {
    const draft = await seed("draft");
    const pub = await seed();
    const s = await makeUser(app);
    expect((await save(draft.course._id, s.token)).status).toBe(404);
    expect((await save("nope", s.token)).status).toBe(404);
    expect((await save(pub.course._id, pub.owner.token)).status).toBe(409);
    await request(app).post(`/api/v2/courses/${pub.course._id}/enroll`).set(auth(s.token));
    expect((await save(pub.course._id, s.token)).status).toBe(409);
  });

  it("hides saved courses that were unpublished later", async () => {
    const { owner, course } = await seed();
    const s = await makeUser(app);
    await save(course._id, s.token);
    await request(app).patch(`/api/v2/courses/${course._id}`).set(auth(owner.token)).send({ status: "draft" });
    expect((await list(s.token)).body.courses).toEqual([]);
  });

  it("drops a course from the wishlist once the user enrolls", async () => {
    const { course } = await seed();
    const s = await makeUser(app);
    await save(course._id, s.token);
    await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(s.token));
    expect((await list(s.token)).body.courses).toEqual([]);
  });

  it("keeps wishlists per user", async () => {
    const { course } = await seed();
    const s1 = await makeUser(app);
    const s2 = await makeUser(app);
    await save(course._id, s1.token);
    expect((await list(s2.token)).body.courses).toEqual([]);
  });
});
