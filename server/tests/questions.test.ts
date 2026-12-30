import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { Question } from "../src/models/Question";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();

async function seed(status: "draft" | "published" = "published") {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id), status });
  return { owner, course, url: `/api/v2/courses/${course._id}/questions` };
}
async function enrolled(courseId: unknown) {
  const s = await makeUser(app);
  await request(app).post(`/api/v2/courses/${courseId}/enroll`).set(auth(s.token));
  return s;
}
const ask = (url: string, token: string, body: object) => request(app).post(url).set(auth(token)).send(body);

describe("course Q&A", () => {
  it("enrolled learner asks; owner and learner read it newest first with lessons and counts", async () => {
    const { owner, course, url } = await seed();
    const learner = await enrolled(course._id);
    const lessonId = String(course.lessons[0]._id);
    const first = await ask(url, learner.token, { body: "How do I start?", lessonId });
    expect(first.status).toBe(201);
    expect(first.body.question).toMatchObject({ body: "How do I start?", mine: true, answer: null, lesson: { title: "Lesson 1" } });
    await ask(url, learner.token, { body: "Second one" });
    for (const t of [owner.token, learner.token]) {
      const res = await request(app).get(url).set(auth(t));
      expect(res.status).toBe(200);
      expect(res.body.questions.map((q: any) => q.body)).toEqual(["Second one", "How do I start?"]);
      expect(res.body).toMatchObject({ total: 2, unanswered: 2, hasMore: false, isOwner: t === owner.token });
      expect(res.body.lessons).toHaveLength(1);
    }
  });

  it("validates the question and the lesson id", async () => {
    const { course, url } = await seed();
    const learner = await enrolled(course._id);
    expect((await ask(url, learner.token, { body: "  " })).status).toBe(400);
    expect((await ask(url, learner.token, { body: "x".repeat(1001) })).status).toBe(400);
    expect((await ask(url, learner.token, { body: "ok", lessonId: "507f1f77bcf86cd799439011" })).status).toBe(400);
  });

  it("only enrolled learners ask; the owner cannot; non-members get 403 (published) or 404 (draft)", async () => {
    const pub = await seed();
    const draft = await seed("draft");
    const stranger = await makeUser(app);
    expect((await request(app).get(pub.url)).status).toBe(401);
    expect((await request(app).get(pub.url).set(auth(stranger.token))).status).toBe(403);
    expect((await ask(pub.url, stranger.token, { body: "hi" })).status).toBe(403);
    expect((await ask(pub.url, pub.owner.token, { body: "hi" })).status).toBe(403);
    expect((await request(app).get(draft.url).set(auth(stranger.token))).status).toBe(404);
    expect((await request(app).get(draft.url).set(auth(draft.owner.token))).status).toBe(200);
  });

  it("owner answers, edits and removes an answer; unanswered filter and count follow", async () => {
    const { owner, course, url } = await seed();
    const learner = await enrolled(course._id);
    const q = (await ask(url, learner.token, { body: "Why?" })).body.question;
    await ask(url, learner.token, { body: "Other" });
    const put = (token: string, text: string) => request(app).put(`${url}/${q._id}/answer`).set(auth(token)).send({ text });
    expect((await put(learner.token, "nope")).status).toBe(403); // not an instructor
    const other = await makeUser(app, { role: "instructor" });
    expect((await put(other.token, "nope")).status).toBe(403); // instructor of another course
    expect((await put(owner.token, " ")).status).toBe(400);
    expect((await put(owner.token, "Because.")).body.question.answer.text).toBe("Because.");
    expect((await put(owner.token, "Edited.")).body.question.answer.text).toBe("Edited.");
    const open = await request(app).get(`${url}?unanswered=1`).set(auth(owner.token));
    expect(open.body.questions.map((x: any) => x.body)).toEqual(["Other"]);
    expect(open.body).toMatchObject({ total: 1, unanswered: 1 });
    const gone = await request(app).delete(`${url}/${q._id}/answer`).set(auth(owner.token));
    expect(gone.body.question.answer).toBeNull();
    expect((await request(app).get(url).set(auth(owner.token))).body.unanswered).toBe(2);
  });

  it("asker or owner can delete a question; another learner cannot", async () => {
    const { owner, course, url } = await seed();
    const a = await enrolled(course._id);
    const b = await enrolled(course._id);
    const q1 = (await ask(url, a.token, { body: "one" })).body.question._id;
    const q2 = (await ask(url, a.token, { body: "two" })).body.question._id;
    expect((await request(app).delete(`${url}/${q1}`).set(auth(b.token))).status).toBe(403);
    expect((await request(app).delete(`${url}/${q1}`).set(auth(a.token))).status).toBe(200);
    expect((await request(app).delete(`${url}/${q2}`).set(auth(owner.token))).status).toBe(200);
    expect((await request(app).delete(`${url}/${q2}`).set(auth(owner.token))).status).toBe(404);
    expect((await request(app).get(url).set(auth(b.token))).body.total).toBe(0);
  });

  it("paginates and rejects bad paging", async () => {
    const { owner, course, url } = await seed();
    const learner = await enrolled(course._id);
    for (let i = 0; i < 3; i++) await Question.create({ course: course._id, author: learner.user.id, body: `q${i}` });
    const res = await request(app).get(`${url}?limit=2`).set(auth(owner.token));
    expect(res.body).toMatchObject({ total: 3, hasMore: true });
    expect(res.body.questions).toHaveLength(2);
    expect((await request(app).get(`${url}?page=0`).set(auth(owner.token))).status).toBe(400);
  });

  it("is removed with the course", async () => {
    const { owner, course, url } = await seed();
    const learner = await enrolled(course._id);
    await ask(url, learner.token, { body: "bye" });
    await request(app).delete(`/api/v2/courses/${course._id}/enroll`).set(auth(learner.token));
    expect((await request(app).delete(`/api/v2/courses/${course._id}`).set(auth(owner.token))).status).toBe(200);
    expect(await Question.countDocuments({ course: course._id })).toBe(0);
  });
});

describe("instructor question inbox", () => {
  const inbox = "/api/v2/courses/questions/inbox";

  it("lists questions across the caller's courses only, with course titles and an unanswered total", async () => {
    const a = await seed();
    const b = await seed();
    const la = await enrolled(a.course._id);
    const lb = await enrolled(b.course._id);
    const q = (await ask(a.url, la.token, { body: "for A", lessonId: String(a.course.lessons[0]._id) })).body.question;
    await ask(a.url, la.token, { body: "second for A" });
    await ask(b.url, lb.token, { body: "for B" });
    await request(app).put(`${a.url}/${q._id}/answer`).set(auth(a.owner.token)).send({ text: "done" });
    const all = await request(app).get(inbox).set(auth(a.owner.token));
    expect(all.body.questions.map((x: any) => x.body)).toEqual(["second for A", "for A"]);
    expect(all.body.questions[0].course).toMatchObject({ title: "A Test Course" });
    expect(all.body.questions[1].lesson.title).toBe("Lesson 1");
    expect(all.body).toMatchObject({ total: 2, unanswered: 1 });
    const open = await request(app).get(`${inbox}?unanswered=1`).set(auth(a.owner.token));
    expect(open.body.questions.map((x: any) => x.body)).toEqual(["second for A"]);
    expect(open.body.total).toBe(1);
  });

  it("is instructor-only, empty for a new instructor, and validates paging", async () => {
    const learner = await makeUser(app);
    const fresh = await makeUser(app, { role: "instructor" });
    expect((await request(app).get(inbox)).status).toBe(401);
    expect((await request(app).get(inbox).set(auth(learner.token))).status).toBe(403);
    const res = await request(app).get(inbox).set(auth(fresh.token));
    expect(res.body).toMatchObject({ questions: [], total: 0, unanswered: 0, hasMore: false });
    expect((await request(app).get(`${inbox}?limit=x`).set(auth(fresh.token))).status).toBe(400);
  });
});
