import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/app";
import { makeCategory, makeCourse, makeUser } from "./helpers";

const app = createApp();
const list = (q: string) => request(app).get(`/api/v2/courses?${q}`);

describe("catalog instructor / exclude filters", () => {
  it("lists only one instructor's published courses and can exclude one", async () => {
    const a = await makeUser(app, { role: "instructor" });
    const b = await makeUser(app, { role: "instructor" });
    const cat = await makeCategory(`Cat ${Math.random()}`);
    const c = String(cat._id);
    const one = await makeCourse({ instructorId: a.user.id, categoryId: c, title: "A one" });
    await makeCourse({ instructorId: a.user.id, categoryId: c, title: "A two" });
    await makeCourse({ instructorId: a.user.id, categoryId: c, title: "A draft", status: "draft" });
    await makeCourse({ instructorId: b.user.id, categoryId: c, title: "B one" });

    const titles = (r: request.Response) => r.body.courses.map((x: { title: string }) => x.title).sort();
    expect(titles(await list(`instructor=${a.user.id}`))).toEqual(["A one", "A two"]);
    expect(titles(await list(`instructor=${a.user.id}&exclude=${one._id}`))).toEqual(["A two"]);
  });

  it("rejects malformed ids", async () => {
    expect((await list("instructor=nope")).status).toBe(400);
    expect((await list("exclude=nope")).status).toBe(400);
  });
});
