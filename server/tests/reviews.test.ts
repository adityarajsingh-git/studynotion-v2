import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { Review } from "../src/models/Review";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();

async function seed(status: "draft" | "published" = "published") {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id), status });
  return { owner, course };
}
const url = (c: unknown) => `/api/v2/courses/${c}/reviews`;
async function enrolled(courseId: unknown) {
  const s = await makeUser(app);
  await request(app).post(`/api/v2/courses/${courseId}/enroll`).set(auth(s.token));
  return s;
}

describe("course reviews", () => {
  it("lists empty reviews publicly", async () => {
    const { course } = await seed();
    const res = await request(app).get(url(course._id));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ average: 0, count: 0, reviews: [], mine: null });
  });

  it("paginates reviews and still returns the caller's own review from a later page", async () => {
    const { course } = await seed();
    const first = await enrolled(course._id);
    await request(app).put(url(course._id)).set(auth(first.token)).send({ rating: 1, comment: "oldest" });
    for (let i = 0; i < 2; i++) {
      const s = await enrolled(course._id);
      await request(app).put(url(course._id)).set(auth(s.token)).send({ rating: 5 });
    }
    let res = await request(app).get(`${url(course._id)}?limit=2`).set(auth(first.token));
    expect(res.body).toMatchObject({ count: 3, page: 1, limit: 2, hasMore: true });
    expect(res.body.reviews).toHaveLength(2);
    expect(res.body.mine).toMatchObject({ comment: "oldest" }); // oldest => on page 2
    res = await request(app).get(`${url(course._id)}?limit=2&page=2`);
    expect(res.body.reviews).toHaveLength(1);
    expect(res.body.hasMore).toBe(false);
    for (const q of ["page=0", "limit=abc", "page=-1"])
      expect((await request(app).get(`${url(course._id)}?${q}`)).status).toBe(400);
  });

  it("enrolled learner posts, updates (no duplicate) and the average follows", async () => {
    const { course } = await seed();
    const a = await enrolled(course._id);
    const b = await enrolled(course._id);
    await request(app).put(url(course._id)).set(auth(a.token)).send({ rating: 5, comment: " Great " });
    let res = await request(app).put(url(course._id)).set(auth(b.token)).send({ rating: 2 });
    expect(res.body).toMatchObject({ average: 3.5, count: 2 });
    res = await request(app).put(url(course._id)).set(auth(b.token)).send({ rating: 4, comment: "Better now" });
    expect(res.body).toMatchObject({ average: 4.5, count: 2, review: { rating: 4 } });
    expect(await Review.countDocuments({ course: course._id })).toBe(2);

    res = await request(app).get(url(course._id)).set(auth(a.token));
    expect(res.body.mine).toMatchObject({ rating: 5, comment: "Great", user: { name: "Test User" } });
    expect(JSON.stringify(res.body)).not.toContain("email");
  });

  it("rejects bad ratings and long comments", async () => {
    const { course } = await seed();
    const s = await enrolled(course._id);
    for (const rating of [0, 6, 3.5, "5", null, undefined]) {
      const res = await request(app).put(url(course._id)).set(auth(s.token)).send({ rating });
      expect(res.status).toBe(400);
    }
    const res = await request(app).put(url(course._id)).set(auth(s.token)).send({ rating: 5, comment: "x".repeat(1001) });
    expect(res.status).toBe(400);
  });

  it("requires auth and enrollment to write; owner cannot review", async () => {
    const { owner, course } = await seed();
    expect((await request(app).put(url(course._id)).send({ rating: 5 })).status).toBe(401);
    const stranger = await makeUser(app);
    expect((await request(app).put(url(course._id)).set(auth(stranger.token)).send({ rating: 5 })).status).toBe(403);
    expect((await request(app).put(url(course._id)).set(auth(owner.token)).send({ rating: 5 })).status).toBe(403);
  });

  it("hides drafts and bad ids behind 404", async () => {
    const { course } = await seed("draft");
    const s = await makeUser(app);
    expect((await request(app).get(url(course._id))).status).toBe(404);
    expect((await request(app).put(url(course._id)).set(auth(s.token)).send({ rating: 5 })).status).toBe(404);
    expect((await request(app).get(url("nope"))).status).toBe(404);
  });

  it("deletes only the caller's review; deleting the course removes its reviews", async () => {
    const { owner, course } = await seed();
    const a = await enrolled(course._id);
    const b = await enrolled(course._id);
    await request(app).put(url(course._id)).set(auth(a.token)).send({ rating: 5 });
    await request(app).put(url(course._id)).set(auth(b.token)).send({ rating: 1 });
    const res = await request(app).delete(url(course._id)).set(auth(a.token));
    expect(res.body).toMatchObject({ average: 1, count: 1 });
    expect((await request(app).delete(url(course._id)).set(auth(a.token))).status).toBe(200); // idempotent
    // unenrolled-by-delete isn't possible (409), so drop the students directly
    await (await import("../src/models/Course")).Course.updateOne({ _id: course._id }, { students: [] });
    await request(app).delete(`/api/v2/courses/${course._id}`).set(auth(owner.token));
    expect(await Review.countDocuments({ course: course._id })).toBe(0);
  });
});

describe("instructor replies", () => {
  async function withReview() {
    const { owner, course } = await seed();
    const s = await enrolled(course._id);
    await request(app).put(url(course._id)).set(auth(s.token)).send({ rating: 4, comment: "Good" });
    const list = await request(app).get(url(course._id));
    const reviewId = list.body.reviews[0]._id as string;
    return { owner, course, s, reviewId, reply: `${url(course._id)}/${reviewId}/reply` };
  }

  it("owner sets, replaces and removes a single reply; it shows in the public list", async () => {
    const { owner, course, reply } = await withReview();
    let res = await request(app).put(reply).set(auth(owner.token)).send({ text: "  Thanks!  " });
    expect(res.status).toBe(200);
    expect(res.body.review.reply.text).toBe("Thanks!");
    await request(app).put(reply).set(auth(owner.token)).send({ text: "Updated" });
    res = await request(app).get(url(course._id));
    expect(res.body.reviews[0].reply.text).toBe("Updated");
    res = await request(app).delete(reply).set(auth(owner.token));
    expect(res.body.review.reply).toBeNull();
    expect((await request(app).get(url(course._id))).body.reviews[0].reply).toBeNull();
  });

  it("rejects non-owners, anonymous callers, bad text and unknown reviews", async () => {
    const { owner, s, course, reply } = await withReview();
    expect((await request(app).put(reply).set(auth(s.token)).send({ text: "hi" })).status).toBe(403);
    expect((await request(app).delete(reply).set(auth(s.token))).status).toBe(403);
    expect((await request(app).put(reply).send({ text: "hi" })).status).toBe(401);
    for (const text of ["", "   ", 5, "x".repeat(1001)])
      expect((await request(app).put(reply).set(auth(owner.token)).send({ text })).status).toBe(400);
    const missing = `${url(course._id)}/507f1f77bcf86cd799439011/reply`;
    expect((await request(app).put(missing).set(auth(owner.token)).send({ text: "hi" })).status).toBe(404);
    expect((await request(app).put(`${url(course._id)}/nope/reply`).set(auth(owner.token)).send({ text: "hi" })).status).toBe(404);
  });

  it("a reply cannot be attached through another course's URL; drafts are 404", async () => {
    const { reviewId } = await withReview();
    const other = await seed();
    const res = await request(app).put(`${url(other.course._id)}/${reviewId}/reply`).set(auth(other.owner.token)).send({ text: "hi" });
    expect(res.status).toBe(404);
    const d = await seed("draft");
    expect((await request(app).put(`${url(d.course._id)}/${reviewId}/reply`).set(auth(d.owner.token)).send({ text: "hi" })).status).toBe(404);
  });

  it("editing the review keeps the reply", async () => {
    const { owner, course, s, reply } = await withReview();
    await request(app).put(reply).set(auth(owner.token)).send({ text: "Thanks" });
    await request(app).put(url(course._id)).set(auth(s.token)).send({ rating: 5, comment: "Better" });
    expect((await request(app).get(url(course._id))).body.reviews[0].reply.text).toBe("Thanks");
  });
});
