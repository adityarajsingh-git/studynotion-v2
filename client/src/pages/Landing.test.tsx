import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import Landing from "./Landing";
import { renderWithProviders } from "../test/utils";

describe("Landing", () => {
  it("describes the shipped course builder, not a future one", () => {
    renderWithProviders(<Landing />);
    expect(screen.getByText(/draft, publish and reorder lessons/i)).toBeInTheDocument();
    expect(screen.queryByText(/Week 2/)).toBeNull();
  });
});
