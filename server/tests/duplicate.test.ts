import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { Course } from "../src/models/Course";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();
const url = (id: unknown) => `/api/v2/courses/${id}/duplicate`;

async function seed(status: "draft" | "published" = "published") {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({
    instructorId: owner.user.id, categoryId: String(cat._id), status, price: 999,
    lessons: [{ title: "A", durationMin: 5 }, { title: "B", durationMin: 7 }],
  });
  course.lessons[0].content = "body A";
  await course.save();
  return { owner, course };
}

describe("duplicate course", () => {
  it("creates a draft copy with lessons and content but no students", async () => {
    const { owner, course } = await seed();
    const s = await makeUser(app);
    await request(app).post(`/api/v2/courses/${course._id}/enroll`).set(auth(s.token));

    const res = await request(app).post(url(course._id)).set(auth(owner.token));
    expect(res.status).toBe(201);
    expect(res.body.course.title).toBe("A Test Course (copy)");
    expect(res.body.course.status).toBe("draft");
    expect(res.body.course.studentCount).toBe(0);
    expect(res.body.course.lessons.map((l: { title: string }) => l.title)).toEqual(["A", "B"]);

    const copy = await Course.findById(res.body.course._id);
    expect(copy!.price).toBe(999);
    expect(copy!.lessons[0].content).toBe("body A");
    expect(String(copy!.lessons[0]._id)).not.toBe(String(course.lessons[0]._id));
    expect(String(copy!.instructor)).toBe(owner.user.id);
    expect((await Course.findById(course._id))!.students).toHaveLength(1);
  });

  it("keeps long titles within the 120-char cap", async () => {
    const { owner, course } = await seed();
    await Course.updateOne({ _id: course._id }, { title: "x".repeat(120) });
    const res = await request(app).post(url(course._id)).set(auth(owner.token));
    expect(res.status).toBe(201);
    expect(res.body.course.title).toHaveLength(120);
    expect(res.body.course.title.endsWith(" (copy)")).toBe(true);
  });

  it("403s another instructor on a published course, 404s on a draft", async () => {
    const other = await makeUser(app, { role: "instructor" });
    const pub = await seed("published");
    const draft = await seed("draft");
    expect((await request(app).post(url(pub.course._id)).set(auth(other.token))).status).toBe(403);
    expect((await request(app).post(url(draft.course._id)).set(auth(other.token))).status).toBe(404);
  });

  it("rejects students, anonymous callers and bad ids", async () => {
    const { course } = await seed();
    const s = await makeUser(app);
    expect((await request(app).post(url(course._id)).set(auth(s.token))).status).toBe(403);
    expect((await request(app).post(url(course._id))).status).toBe(401);
    const o = await makeUser(app, { role: "instructor" });
    expect((await request(app).post(url("nope")).set(auth(o.token))).status).toBe(404);
  });
});
