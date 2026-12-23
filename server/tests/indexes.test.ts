import { describe, it, expect } from "vitest";
import { Course } from "../src/models/Course";

describe("Course indexes", () => {
  it("has a compound index for the catalog filter + sort", async () => {
    const keys = (await Course.collection.indexes()).map((i) => JSON.stringify(i.key));
    expect(keys).toContain(JSON.stringify({ status: 1, category: 1, createdAt: -1 }));
  });
});
