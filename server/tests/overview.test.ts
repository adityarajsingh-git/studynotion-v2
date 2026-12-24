import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();
const URL = "/api/v2/courses/overview/mine";

describe("instructor overview", () => {
  it("is empty (null rating) for a new instructor", async () => {
    const t = await makeUser(app, { role: "instructor" });
    const res = await request(app).get(URL).set(auth(t.token));
    expect(res.status).toBe(200);
    expect(res.body.overview).toEqual({
      courses: { total: 0, published: 0, draft: 0 }, students: 0, reviews: 0, averageRating: null, needsReply: 0,
    });
  });

  it("counts courses, distinct learners, rating and unreplied reviews", async () => {
    const owner = await makeUser(app, { role: "instructor" });
    const other = await makeUser(app, { role: "instructor" });
    const cat = await makeCategory(`Cat ${Math.random()}`);
    const a = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id) });
    const b = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id) });
    await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id), status: "draft" });
    const theirs = await makeCourse({ instructorId: other.user.id, categoryId: String(cat._id) });
    const s1 = await makeUser(app);
    const s2 = await makeUser(app);
    for (const [s, c, rating] of [[s1, a, 5], [s1, b, 4], [s2, a, 3], [s2, theirs, 1]] as const) {
      await request(app).post(`/api/v2/courses/${c._id}/enroll`).set(auth(s.token));
      await request(app).put(`/api/v2/courses/${c._id}/reviews`).set(auth(s.token)).send({ rating, comment: "x" });
    }
    const reviews = await request(app).get(`/api/v2/courses/${a._id}/reviews`);
    const first = reviews.body.reviews[0]._id;
    await request(app).put(`/api/v2/courses/${a._id}/reviews/${first}/reply`).set(auth(owner.token)).send({ text: "Thanks" });

    const res = await request(app).get(URL).set(auth(owner.token));
    expect(res.body.overview).toEqual({
      courses: { total: 3, published: 2, draft: 1 }, students: 2, reviews: 3, averageRating: 4, needsReply: 2,
    });
  });

  it("rejects students and anonymous callers", async () => {
    const s = await makeUser(app);
    expect((await request(app).get(URL).set(auth(s.token))).status).toBe(403);
    expect((await request(app).get(URL)).status).toBe(401);
  });
});
