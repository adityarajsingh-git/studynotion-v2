import { beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { Course } from "../src/models/Course";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();
const patch = (token: string, body: unknown) =>
  request(app).patch("/api/v2/courses/bulk/status").set(auth(token)).send(body as object);

describe("PATCH /courses/bulk/status", () => {
  let owner: Awaited<ReturnType<typeof makeUser>>;
  let rival: Awaited<ReturnType<typeof makeUser>>;
  let cat: Awaited<ReturnType<typeof makeCategory>>;

  beforeEach(async () => {
    owner = await makeUser(app, { role: "instructor" });
    rival = await makeUser(app, { role: "instructor" });
    cat = await makeCategory();
  });

  it("publishes and unpublishes several courses with per-course results", async () => {
    const a = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id), status: "draft" });
    const b = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id), status: "draft" });
    const res = await patch(owner.token, { ids: [String(a._id), String(b._id)], status: "published" });
    expect(res.status).toBe(200);
    expect(res.body.results.map((r: { ok: boolean }) => r.ok)).toEqual([true, true]);
    expect((await Course.findById(a._id))!.status).toBe("published");

    await patch(owner.token, { ids: [String(a._id)], status: "draft" });
    expect((await Course.findById(a._id))!.status).toBe("draft");
    expect((await Course.findById(b._id))!.status).toBe("published");
  });

  it("is per-course: other people's and missing courses fail, own ones still change", async () => {
    const mine = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id), status: "draft" });
    const theirDraft = await makeCourse({ instructorId: rival.user.id, categoryId: String(cat._id), status: "draft" });
    const theirPub = await makeCourse({ instructorId: rival.user.id, categoryId: String(cat._id), status: "published" });
    const res = await patch(owner.token, {
      ids: [String(mine._id), String(theirDraft._id), String(theirPub._id), "nope", String(mine._id)],
      status: "published",
    });
    expect(res.status).toBe(200);
    expect(res.body.results).toHaveLength(4); // duplicate id collapsed
    const by = Object.fromEntries(res.body.results.map((r: { id: string }) => [r.id, r]));
    expect(by[String(mine._id)].ok).toBe(true);
    expect(by[String(theirDraft._id)].message).toBe("Course not found");
    expect(by[String(theirPub._id)].message).toBe("You do not own this course");
    expect(by.nope.ok).toBe(false);
    expect((await Course.findById(theirDraft._id))!.status).toBe("draft");
    expect((await Course.findById(theirPub._id))!.status).toBe("published");
  });

  it("validates the body and the role", async () => {
    expect((await patch(owner.token, { ids: [], status: "published" })).status).toBe(400);
    expect((await patch(owner.token, { ids: "x", status: "published" })).status).toBe(400);
    expect((await patch(owner.token, { ids: [1], status: "published" })).status).toBe(400);
    expect((await patch(owner.token, { ids: ["a"], status: "archived" })).status).toBe(400);
    const many = Array.from({ length: 51 }, (_, i) => String(i));
    expect((await patch(owner.token, { ids: many, status: "draft" })).status).toBe(400);
    const student = await makeUser(app);
    expect((await patch(student.token, { ids: ["a"], status: "draft" })).status).toBe(403);
    expect((await request(app).patch("/api/v2/courses/bulk/status").send({})).status).toBe(401);
  });
});
