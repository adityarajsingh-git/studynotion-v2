import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();

async function seed(status: "draft" | "published" = "published") {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({
    instructorId: owner.user.id, categoryId: String(cat._id), status,
    lessons: [{ title: "A", durationMin: 5 }],
  });
  return { owner, course, base: `/api/v2/courses/${course._id}` };
}

describe("lesson content", () => {
  it("owner saves content; public course payload hides it, owner's keeps it", async () => {
    const { owner, base } = await seed();
    const created = await request(app).post(`${base}/lessons`).set(auth(owner.token))
      .send({ title: "Intro", content: "Secret body" });
    expect(created.status).toBe(201);
    expect(created.body.lesson.content).toBe("Secret body");
    const lid = created.body.lesson._id;
    const upd = await request(app).patch(`${base}/lessons/${lid}`).set(auth(owner.token)).send({ content: "New body" });
    expect(upd.body.lesson.content).toBe("New body");

    const pub = await request(app).get(base);
    expect(JSON.stringify(pub.body)).not.toContain("New body");
    const mine = await request(app).get(base).set(auth(owner.token));
    expect(mine.body.course.lessons.find((l: { _id: string }) => l._id === lid).content).toBe("New body");
    const list = await request(app).get("/api/v2/courses");
    expect(JSON.stringify(list.body)).not.toContain("New body");
  });

  it("rejects non-string or oversized content", async () => {
    const { owner, base } = await seed();
    const bad = await request(app).post(`${base}/lessons`).set(auth(owner.token)).send({ title: "x", content: 5 });
    expect(bad.status).toBe(400);
    const big = await request(app).post(`${base}/lessons`).set(auth(owner.token))
      .send({ title: "x", content: "a".repeat(10001) });
    expect(big.status).toBe(400);
  });

  it("GET lesson: enrolled + owner read it; anon 401, non-enrolled 403, draft 404, unknown lesson 404", async () => {
    const { owner, course, base } = await seed();
    const lid = String(course.lessons[0]._id);
    await request(app).patch(`${base}/lessons/${lid}`).set(auth(owner.token)).send({ content: "Body" });

    expect((await request(app).get(`${base}/lessons/${lid}`)).status).toBe(401);
    const stranger = await makeUser(app);
    expect((await request(app).get(`${base}/lessons/${lid}`).set(auth(stranger.token))).status).toBe(403);

    await request(app).post(`${base}/enroll`).set(auth(stranger.token));
    const ok = await request(app).get(`${base}/lessons/${lid}`).set(auth(stranger.token));
    expect(ok.status).toBe(200);
    expect(ok.body.lesson.content).toBe("Body");
    expect((await request(app).get(`${base}/lessons/${lid}`).set(auth(owner.token))).status).toBe(200);
    expect((await request(app).get(`${base}/lessons/nope`).set(auth(stranger.token))).status).toBe(404);

    const d = await seed("draft");
    const dl = String(d.course.lessons[0]._id);
    expect((await request(app).get(`${d.base}/lessons/${dl}`).set(auth(stranger.token))).status).toBe(404);
    expect((await request(app).get(`${d.base}/lessons/${dl}`).set(auth(d.owner.token))).status).toBe(200);
  });
});
