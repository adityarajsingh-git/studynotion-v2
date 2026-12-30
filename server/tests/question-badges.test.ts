import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { auth, makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();
const base = "/api/v2/courses";

async function seed() {
  const owner = await makeUser(app, { role: "instructor" });
  const cat = await makeCategory(`Cat ${Math.random()}`);
  const course = await makeCourse({ instructorId: owner.user.id, categoryId: String(cat._id) });
  const learner = await makeUser(app);
  await request(app).post(`${base}/${course._id}/enroll`).set(auth(learner.token));
  return { owner, course, learner, url: `${base}/${course._id}/questions` };
}

async function enrolledIn(url: string) {
  const u = await makeUser(app);
  await request(app).post(url.replace("/questions", "/enroll")).set(auth(u.token));
  return u;
}

describe("question badges", () => {
  it("instructor sees unanswered counts per own course, zeros omitted, instructors only", async () => {
    const { owner, course, learner, url } = await seed();
    expect((await request(app).get(`${base}/questions/open`).set(auth(owner.token))).body.open).toEqual({});
    const q1 = await request(app).post(url).set(auth(learner.token)).send({ body: "One?" });
    await request(app).post(url).set(auth(learner.token)).send({ body: "Two?" });
    let res = await request(app).get(`${base}/questions/open`).set(auth(owner.token));
    expect(res.body.open).toEqual({ [String(course._id)]: 2 });
    await request(app).put(`${url}/${q1.body.question._id}/answer`).set(auth(owner.token)).send({ text: "Yes" });
    res = await request(app).get(`${base}/questions/open`).set(auth(owner.token));
    expect(res.body.open).toEqual({ [String(course._id)]: 1 });
    expect((await request(app).get(`${base}/questions/open`).set(auth(learner.token))).status).toBe(403);
    expect((await request(app).get(`${base}/questions/open`)).status).toBe(401);
  });

  it("learner sees answered counts until they open the course Q&A", async () => {
    const { owner, course, learner, url } = await seed();
    const other = await seed();
    const q = await request(app).post(url).set(auth(learner.token)).send({ body: "Why?" });
    await request(app).post(url).set(auth(learner.token)).send({ body: "Unanswered" });
    const get = () => request(app).get(`${base}/questions/answered`).set(auth(learner.token));
    expect((await get()).body.answered).toEqual({});
    await request(app).put(`${url}/${q.body.question._id}/answer`).set(auth(owner.token)).send({ text: "Because" });
    expect((await get()).body.answered).toEqual({ [String(course._id)]: 1 });
    // Someone else's question being answered does not count for this learner.
    const oq = await request(app).post(other.url).set(auth(other.learner.token)).send({ body: "Mine" });
    await request(app).put(`${other.url}/${oq.body.question._id}/answer`).set(auth(other.owner.token)).send({ text: "ok" });
    expect((await get()).body.answered).toEqual({ [String(course._id)]: 1 });
    expect((await request(app).put(`${url}/seen`).set(auth(learner.token))).status).toBe(200);
    expect((await get()).body.answered).toEqual({});
    // A later answer re-raises the badge; editing counts too.
    const q2 = await request(app).post(url).set(auth(learner.token)).send({ body: "Again" });
    await request(app).put(`${url}/${q2.body.question._id}/answer`).set(auth(owner.token)).send({ text: "Sure" });
    expect((await get()).body.answered).toEqual({ [String(course._id)]: 1 });
  });

  it("only course members can mark seen", async () => {
    const { url } = await seed();
    const stranger = await makeUser(app);
    expect((await request(app).put(`${url}/seen`).set(auth(stranger.token))).status).toBe(403);
    expect((await request(app).put(`${url}/seen`)).status).toBe(401);
  });

  it("mine=1 lists only the caller's own questions", async () => {
    const { learner, url } = await seed();
    const other = await enrolledIn(url);
    await request(app).post(url).set(auth(learner.token)).send({ body: "Mine" });
    await request(app).post(url).set(auth(other.token)).send({ body: "Theirs" });
    const res = await request(app).get(`${url}?mine=1`).set(auth(learner.token));
    expect(res.body.questions.map((q: any) => q.body)).toEqual(["Mine"]);
    expect(res.body.total).toBe(1);
  });
});
