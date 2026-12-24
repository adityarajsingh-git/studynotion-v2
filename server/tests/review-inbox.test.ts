import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();
const INBOX = "/api/v2/courses/reviews/inbox";

async function review(courseId: unknown, rating = 4, comment = "ok") {
  const s = await makeUser(app);
  await request(app).post(`/api/v2/courses/${courseId}/enroll`).set(auth(s.token));
  await request(app).put(`/api/v2/courses/${courseId}/reviews`).set(auth(s.token)).send({ rating, comment });
  return s;
}

describe("instructor review inbox", () => {
  it("lists reviews across own published courses only, with course titles", async () => {
    const owner = await makeUser(app, { role: "instructor" });
    const other = await makeUser(app, { role: "instructor" });
    const cat = await makeCategory(`Cat ${Math.random()}`);
    const a = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id), title: "Alpha" });
    const b = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id), title: "Beta" });
    const theirs = await makeCourse({ instructorId: other.user.id, categoryId: String(cat._id) });
    await review(a._id); await review(b._id); await review(theirs._id);
    const res = await request(app).get(INBOX).set(auth(owner.token));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 2, needsReply: 2, hasMore: false });
    expect(res.body.reviews.map((r: any) => r.course.title).sort()).toEqual(["Alpha", "Beta"]);
  });

  it("filters to unreplied reviews and drops one once replied", async () => {
    const owner = await makeUser(app, { role: "instructor" });
    const cat = await makeCategory(`Cat ${Math.random()}`);
    const c = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id) });
    await review(c._id); await review(c._id);
    const all = await request(app).get(INBOX).set(auth(owner.token));
    const id = all.body.reviews[0]._id;
    await request(app).put(`/api/v2/courses/${c._id}/reviews/${id}/reply`).set(auth(owner.token)).send({ text: "Thanks" });
    const res = await request(app).get(`${INBOX}?filter=needs-reply`).set(auth(owner.token));
    expect(res.body).toMatchObject({ total: 1, needsReply: 1 });
    expect(res.body.reviews[0]._id).not.toBe(id);
    const everything = await request(app).get(INBOX).set(auth(owner.token));
    expect(everything.body).toMatchObject({ total: 2, needsReply: 1 });
  });

  it("pages results, ignores drafts, and is empty with no courses", async () => {
    const owner = await makeUser(app, { role: "instructor" });
    const cat = await makeCategory(`Cat ${Math.random()}`);
    const c = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id) });
    const d = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id), status: "draft" });
    for (let i = 0; i < 3; i++) await review(c._id);
    const p1 = await request(app).get(`${INBOX}?limit=2`).set(auth(owner.token));
    expect(p1.body).toMatchObject({ total: 3, hasMore: true });
    expect(p1.body.reviews).toHaveLength(2);
    const p2 = await request(app).get(`${INBOX}?limit=2&page=2`).set(auth(owner.token));
    expect(p2.body.reviews).toHaveLength(1);
    expect(p2.body.hasMore).toBe(false);
    expect(d.status).toBe("draft");
    const fresh = await makeUser(app, { role: "instructor" });
    const none = await request(app).get(INBOX).set(auth(fresh.token));
    expect(none.body).toMatchObject({ total: 0, needsReply: 0, reviews: [] });
  });

  it("rejects bad params, students and anonymous callers", async () => {
    const owner = await makeUser(app, { role: "instructor" });
    const student = await makeUser(app);
    expect((await request(app).get(`${INBOX}?filter=bogus`).set(auth(owner.token))).status).toBe(400);
    expect((await request(app).get(`${INBOX}?page=0`).set(auth(owner.token))).status).toBe(400);
    expect((await request(app).get(INBOX).set(auth(student.token))).status).toBe(403);
    expect((await request(app).get(INBOX)).status).toBe(401);
  });
});
