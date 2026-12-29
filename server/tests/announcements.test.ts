import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { Announcement } from "../src/models/Announcement";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();

async function seed(status: "draft" | "published" = "published") {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id), status });
  return { owner, course, url: `/api/v2/courses/${course._id}/announcements` };
}
async function enrolled(courseId: unknown) {
  const s = await makeUser(app);
  await request(app).post(`/api/v2/courses/${courseId}/enroll`).set(auth(s.token));
  return s;
}
const post = (url: string, token: string, body: object) => request(app).post(url).set(auth(token)).send(body);

describe("course announcements", () => {
  it("owner posts; owner and enrolled learner read newest first", async () => {
    const { owner, course, url } = await seed();
    const learner = await enrolled(course._id);
    expect((await post(url, owner.token, { title: "Welcome", body: "Hello all" })).status).toBe(201);
    await post(url, owner.token, { title: "Week 2", body: "New lessons" });
    for (const t of [owner.token, learner.token]) {
      const res = await request(app).get(url).set(auth(t));
      expect(res.status).toBe(200);
      expect(res.body.announcements.map((a: any) => a.title)).toEqual(["Week 2", "Welcome"]);
      expect(res.body).toMatchObject({ total: 2, hasMore: false });
    }
  });

  it("paginates", async () => {
    const { owner, course, url } = await seed();
    for (let i = 0; i < 3; i++) await Announcement.create({ course: course._id, title: `t${i}`, body: "b" });
    const res = await request(app).get(`${url}?limit=2`).set(auth(owner.token));
    expect(res.body).toMatchObject({ total: 3, hasMore: true });
    expect(res.body.announcements).toHaveLength(2);
    expect((await request(app).get(`${url}?page=0`).set(auth(owner.token))).status).toBe(400);
  });

  it("requires sign-in; non-members get 403 (published) or 404 (draft)", async () => {
    const pub = await seed();
    const draft = await seed("draft");
    const stranger = await makeUser(app);
    expect((await request(app).get(pub.url)).status).toBe(401);
    expect((await request(app).get(pub.url).set(auth(stranger.token))).status).toBe(403);
    expect((await request(app).get(draft.url).set(auth(stranger.token))).status).toBe(404);
    expect((await request(app).get("/api/v2/courses/nope/announcements").set(auth(stranger.token))).status).toBe(404);
  });

  it("only the owner can post or delete — not learners, not other instructors", async () => {
    const { owner, course, url } = await seed();
    const learner = await enrolled(course._id);
    const other = await makeUser(app, { role: "instructor" });
    expect((await post(url, learner.token, { title: "x", body: "y" })).status).toBe(403);
    expect((await post(url, other.token, { title: "x", body: "y" })).status).toBe(403);
    const a = (await post(url, owner.token, { title: "x", body: "y" })).body.announcement;
    expect((await request(app).delete(`${url}/${a._id}`).set(auth(other.token))).status).toBe(403);
    expect((await request(app).delete(`${url}/${a._id}`).set(auth(learner.token))).status).toBe(403);
    expect(await Announcement.countDocuments()).toBe(1);
  });

  it("validates input", async () => {
    const { owner, url } = await seed();
    expect((await post(url, owner.token, { title: " ", body: "y" })).status).toBe(400);
    expect((await post(url, owner.token, { title: "x", body: "" })).status).toBe(400);
    expect((await post(url, owner.token, { title: 5, body: "y" })).status).toBe(400);
    expect((await post(url, owner.token, { title: "x".repeat(101), body: "y" })).status).toBe(400);
    expect((await post(url, owner.token, { title: "x", body: "y".repeat(2001) })).status).toBe(400);
  });

  it("owner can delete; unknown id is 404; deleting the course removes its announcements", async () => {
    const { owner, course, url } = await seed();
    const a = (await post(url, owner.token, { title: "x", body: "y" })).body.announcement;
    expect((await request(app).delete(`${url}/bad`).set(auth(owner.token))).status).toBe(404);
    expect((await request(app).delete(`${url}/${a._id}`).set(auth(owner.token))).status).toBe(200);
    expect((await request(app).delete(`${url}/${a._id}`).set(auth(owner.token))).status).toBe(404);
    await post(url, owner.token, { title: "again", body: "y" });
    await request(app).delete(`/api/v2/courses/${course._id}`).set(auth(owner.token));
    expect(await Announcement.countDocuments({ course: course._id })).toBe(0);
  });
});
