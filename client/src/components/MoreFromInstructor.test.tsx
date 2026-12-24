import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { api } from "../lib/api";
import MoreFromInstructor from "./MoreFromInstructor";
import { aCourse, renderWithProviders } from "../test/utils";

const props = { instructorId: "i1", instructorName: "Grace", excludeId: "c1" };

describe("MoreFromInstructor", () => {
  beforeEach(() => vi.restoreAllMocks());

  it("asks for the instructor's other courses and renders them", async () => {
    const spy = vi.spyOn(api, "courses").mockResolvedValue({ courses: [aCourse({ _id: "c2", title: "Second" })] });
    renderWithProviders(<MoreFromInstructor {...props} />);
    expect(await screen.findByRole("heading", { name: "More from Grace" })).toBeInTheDocument();
    expect(screen.getByText("Second")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledWith("?instructor=i1&exclude=c1&limit=3");
  });

  it("renders nothing when there are no other courses", async () => {
    const spy = vi.spyOn(api, "courses").mockResolvedValue({ courses: [] });
    const { container } = renderWithProviders(<MoreFromInstructor {...props} />);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing when the request fails", async () => {
    const spy = vi.spyOn(api, "courses").mockRejectedValue(new Error("down"));
    const { container } = renderWithProviders(<MoreFromInstructor {...props} />);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
