import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { Course } from "../src/models/Course";
import { User } from "../src/models/User";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();
const enrollUrl = (c: unknown) => `/api/v2/courses/${c}/enroll`;

async function seed() {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({
    instructorId: owner.user.id, categoryId: String(cat._id),
    lessons: [{ title: "A", durationMin: 5 }, { title: "B", durationMin: 5 }],
  });
  return { owner, course };
}

describe("unenroll", () => {
  it("removes the learner from roster and dashboard but keeps progress and notes", async () => {
    const { owner, course } = await seed();
    const s = await makeUser(app);
    const l0 = String(course.lessons[0]._id);
    await request(app).post(enrollUrl(course._id)).set(auth(s.token));
    await request(app).put(`/api/v2/courses/${course._id}/lessons/${l0}/complete`).set(auth(s.token));
    await request(app).put(`/api/v2/courses/${course._id}/lessons/${l0}/note`).set(auth(s.token)).send({ text: "keep me" });

    const res = await request(app).delete(enrollUrl(course._id)).set(auth(s.token));
    expect(res.status).toBe(200);
    expect((await Course.findById(course._id))!.students).toHaveLength(0);
    const u = await User.findById(s.user.id);
    expect(u!.enrolledCourses).toHaveLength(0);
    expect(u!.enrollments).toHaveLength(0);
    expect(u!.completedLessons).toHaveLength(1);

    // Learner-only endpoints close again...
    expect((await request(app).get(`/api/v2/courses/${course._id}/notes`).set(auth(s.token))).status).toBe(403);
    // ...analytics drop the learner...
    const a = await request(app).get(`/api/v2/courses/${course._id}/analytics`).set(auth(owner.token));
    expect(a.body.analytics.enrolled).toBe(0);

    // ...and re-enrolling restores everything with a single enrolment entry.
    await request(app).post(enrollUrl(course._id)).set(auth(s.token));
    const notes = await request(app).get(`/api/v2/courses/${course._id}/notes`).set(auth(s.token));
    expect(notes.body.notes[0].text).toBe("keep me");
    const prog = await request(app).get(`/api/v2/courses/${course._id}/progress`).set(auth(s.token));
    expect(prog.body.completed).toBe(1);
    expect((await User.findById(s.user.id))!.enrollments).toHaveLength(1);
  });

  it("409s when not enrolled, 404s for unknown/malformed ids, 401s anonymously", async () => {
    const { course } = await seed();
    const s = await makeUser(app);
    expect((await request(app).delete(enrollUrl(course._id)).set(auth(s.token))).status).toBe(409);
    expect((await request(app).delete(enrollUrl("507f1f77bcf86cd799439011")).set(auth(s.token))).status).toBe(404);
    expect((await request(app).delete(enrollUrl("nope")).set(auth(s.token))).status).toBe(404);
    expect((await request(app).delete(enrollUrl(course._id))).status).toBe(401);
  });

  it("lets a learner leave a course that was unpublished since, and a second call 409s", async () => {
    const { course } = await seed();
    const s = await makeUser(app);
    await request(app).post(enrollUrl(course._id)).set(auth(s.token));
    await Course.updateOne({ _id: course._id }, { status: "draft" });
    expect((await request(app).delete(enrollUrl(course._id)).set(auth(s.token))).status).toBe(200);
    expect((await request(app).delete(enrollUrl(course._id)).set(auth(s.token))).status).toBe(409);
  });
});
