import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();
const get = (id: string) => request(app).get(`/api/v2/instructors/${id}`);

describe("GET /instructors/:id", () => {
  it("returns public aggregates over published courses only, with no email", async () => {
    const ins = await makeUser(app, { role: "instructor", name: "Ada Teacher" });
    const s1 = await makeUser(app);
    const s2 = await makeUser(app);
    const cat = String((await makeCategory(`Cat ${Math.random()}`))._id);
    const pub = await makeCourse({ instructorId: ins.user.id, categoryId: cat });
    const draft = await makeCourse({ instructorId: ins.user.id, categoryId: cat, status: "draft" });
    await request(app).post(`/api/v2/courses/${pub._id}/enroll`).set(auth(s1.token));
    await request(app).post(`/api/v2/courses/${pub._id}/enroll`).set(auth(s2.token));
    await request(app).put(`/api/v2/courses/${pub._id}/reviews`).set(auth(s1.token)).send({ rating: 5, comment: "great" });
    await request(app).put(`/api/v2/courses/${pub._id}/reviews`).set(auth(s2.token)).send({ rating: 4, comment: "good" });
    expect(draft.status).toBe("draft");

    const res = await get(ins.user.id);
    expect(res.status).toBe(200);
    expect(res.body.instructor).toMatchObject({
      name: "Ada Teacher", courses: 1, students: 2, reviews: 2, averageRating: 4.5,
    });
    expect(res.body.instructor.joinedAt).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toContain("@example.com");
  });

  it("reports null rating and zero counts for an instructor with nothing published", async () => {
    const ins = await makeUser(app, { role: "instructor" });
    const res = await get(ins.user.id);
    expect(res.body.instructor).toMatchObject({ courses: 0, students: 0, reviews: 0, averageRating: null });
  });

  it("404s for malformed ids, unknown ids and learners", async () => {
    const learner = await makeUser(app);
    expect((await get("nope")).status).toBe(404);
    expect((await get("64b64b64b64b64b64b64b64b")).status).toBe(404);
    expect((await get(learner.user.id)).status).toBe(404);
  });
});
