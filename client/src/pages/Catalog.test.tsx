import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api } from "../lib/api";
import Catalog from "./Catalog";
import { aCourse, aUser, makeStore, renderWithProviders } from "../test/utils";

const CATEGORIES = [
  { _id: "cat1", name: "Web Development" },
  { _id: "cat2", name: "Data & Databases" },
];

describe("Catalog", () => {
  it("renders the fetched courses", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: CATEGORIES });
    vi.spyOn(api, "courses").mockResolvedValue({
      courses: [aCourse({ _id: "c1", title: "React from Zero" }), aCourse({ _id: "c2", title: "MongoDB Modelling" })],
    });

    renderWithProviders(<Catalog />);

    expect(await screen.findByText("React from Zero")).toBeInTheDocument();
    expect(screen.getByText("MongoDB Modelling")).toBeInTheDocument();
  });

  it("shows an empty state when nothing matches", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    vi.spyOn(api, "courses").mockResolvedValue({ courses: [] });

    renderWithProviders(<Catalog />);

    expect(await screen.findByText(/No courses match/)).toBeInTheDocument();
  });

  it("offers Clear filters when a search matches nothing", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    const courses = vi.spyOn(api, "courses").mockResolvedValue({ courses: [] });

    renderWithProviders(<Catalog />);
    await userEvent.type(screen.getByPlaceholderText("Search courses…"), "zzz");

    await userEvent.click(await screen.findByRole("button", { name: "Clear filters" }));

    expect(screen.getByPlaceholderText("Search courses…")).toHaveValue("");
    await waitFor(() => expect(courses).toHaveBeenLastCalledWith(""));
    expect(await screen.findByText(/npm run seed/)).toBeInTheDocument();
  });

  it("shows a recoverable error when the API is down", async () => {
    vi.spyOn(api, "categories").mockRejectedValue(new Error("offline"));
    vi.spyOn(api, "courses").mockRejectedValue(new Error("Failed to fetch"));

    renderWithProviders(<Catalog />);

    expect(await screen.findByText(/Couldn't load courses/)).toBeInTheDocument();
    expect(screen.getByText(/Failed to fetch/)).toBeInTheDocument();
  });

  it("retries the fetch when Retry is clicked", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    const spy = vi.spyOn(api, "courses")
      .mockRejectedValueOnce(new Error("Failed to fetch"))
      .mockResolvedValue({ courses: [aCourse({ _id: "c1", title: "React from Zero" })] });

    renderWithProviders(<Catalog />);
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));

    expect(await screen.findByText("React from Zero")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Couldn't load courses/)).not.toBeInTheDocument();
  });

  it("ignores a slow response that was superseded by a newer filter", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: CATEGORIES });
    let resolveOld!: (v: { courses: ReturnType<typeof aCourse>[] }) => void;
    vi.spyOn(api, "courses")
      .mockReturnValueOnce(new Promise((r) => { resolveOld = r; }))
      .mockResolvedValue({ courses: [aCourse({ _id: "c2", title: "Newer Result" })] });

    renderWithProviders(<Catalog />);
    await screen.findByRole("option", { name: "Web Development" });
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Category" }), "cat1");
    expect(await screen.findByText("Newer Result")).toBeInTheDocument();

    resolveOld({ courses: [aCourse({ _id: "c1", title: "Older Result" })] });
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByText("Older Result")).not.toBeInTheDocument();
    expect(screen.getByText("Newer Result")).toBeInTheDocument();
  });

  it("passes the category filter through as a query param", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: CATEGORIES });
    const spy = vi.spyOn(api, "courses").mockResolvedValue({ courses: [] });

    renderWithProviders(<Catalog />);
    await screen.findByRole("option", { name: "Web Development" });

    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Category" }), "cat1");

    await waitFor(() => expect(spy).toHaveBeenLastCalledWith("?category=cat1"));
  });

  it("gives the search box and category select accessible names", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: CATEGORIES });
    vi.spyOn(api, "courses").mockResolvedValue({ courses: [] });

    renderWithProviders(<Catalog />);

    expect(screen.getByRole("textbox", { name: "Search courses" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Category" })).toBeInTheDocument();
  });

  it("passes the search term through as a query param", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: CATEGORIES });
    const spy = vi.spyOn(api, "courses").mockResolvedValue({ courses: [] });

    renderWithProviders(<Catalog />);
    await userEvent.type(screen.getByPlaceholderText(/Search courses/), "react");

    await waitFor(() => expect(spy).toHaveBeenLastCalledWith("?search=react"));
  });

  it("requests the unfiltered list on first load", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    const spy = vi.spyOn(api, "courses").mockResolvedValue({ courses: [] });

    renderWithProviders(<Catalog />);

    await waitFor(() => expect(spy).toHaveBeenCalledWith(""));
  });

  it("waits for a pause in typing before searching", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    const spy = vi.spyOn(api, "courses").mockResolvedValue({ courses: [] });

    renderWithProviders(<Catalog />);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    await userEvent.type(screen.getByPlaceholderText(/Search courses/), "react");

    expect(spy).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy).toHaveBeenLastCalledWith("?search=react");
  });

  it("announces the result count politely", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    vi.spyOn(api, "courses").mockResolvedValue({
      courses: [aCourse({ _id: "c1" }), aCourse({ _id: "c2", title: "Other" })],
    });

    renderWithProviders(<Catalog />);

    expect(await screen.findByRole("status")).toHaveTextContent("2 courses");
  });

  describe("pagination", () => {
    const page1 = { courses: [aCourse({ _id: "c1", title: "First" })], page: 1, total: 2, hasMore: true };
    const page2 = { courses: [aCourse({ _id: "c2", title: "Second" })], page: 2, total: 2, hasMore: false };

    it("shows a partial count and appends the next page on Load more", async () => {
      vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
      const spy = vi.spyOn(api, "courses").mockResolvedValueOnce(page1).mockResolvedValueOnce(page2);

      renderWithProviders(<Catalog />);
      expect(await screen.findByText("Showing 1 of 2 courses")).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Load more" }));

      expect(await screen.findByText("Second")).toBeInTheDocument();
      expect(screen.getByText("First")).toBeInTheDocument();
      expect(spy).toHaveBeenLastCalledWith("?page=2");
      expect(screen.getByText("2 courses")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
    });

    it("keeps the loaded courses and offers Try again when a page fails", async () => {
      vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
      vi.spyOn(api, "courses")
        .mockResolvedValueOnce(page1)
        .mockRejectedValueOnce(new Error("boom"))
        .mockResolvedValueOnce(page2);

      renderWithProviders(<Catalog />);
      await userEvent.click(await screen.findByRole("button", { name: "Load more" }));

      expect(await screen.findByText("Couldn't load more courses.")).toBeInTheDocument();
      expect(screen.getByText("First")).toBeInTheDocument();

      await userEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText("Second")).toBeInTheDocument();
      expect(screen.queryByText("Couldn't load more courses.")).not.toBeInTheDocument();
    });

    it("carries the active filter into later pages and drops a stale Load more", async () => {
      vi.spyOn(api, "categories").mockResolvedValue({ categories: CATEGORIES });
      let resolveMore!: (v: typeof page2) => void;
      const spy = vi.spyOn(api, "courses")
        .mockResolvedValueOnce(page1)
        .mockReturnValueOnce(new Promise((r) => { resolveMore = r; }))
        .mockResolvedValue({ courses: [aCourse({ _id: "c9", title: "Filtered" })], page: 1, total: 1, hasMore: false });

      renderWithProviders(<Catalog />);
      await userEvent.click(await screen.findByRole("button", { name: "Load more" }));
      await userEvent.selectOptions(screen.getByRole("combobox", { name: "Category" }), "cat1");
      expect(await screen.findByText("Filtered")).toBeInTheDocument();

      resolveMore(page2);
      await new Promise((r) => setTimeout(r, 0));
      expect(screen.queryByText("Second")).not.toBeInTheDocument();
      expect(spy).toHaveBeenLastCalledWith("?category=cat1");
    });
  });

  describe("URL state", () => {
    it("restores filters and loaded pages from the query string in one request", async () => {
      vi.spyOn(api, "categories").mockResolvedValue({ categories: CATEGORIES });
      const spy = vi.spyOn(api, "courses").mockResolvedValue({
        courses: [aCourse({ title: "Restored" })], page: 1, total: 40, hasMore: true,
      });

      renderWithProviders(<Catalog />, { route: "/courses?category=cat1&search=react&page=3" });

      expect(await screen.findByText("Restored")).toBeInTheDocument();
      expect(spy).toHaveBeenCalledWith("?category=cat1&search=react&limit=36");
      expect(screen.getByLabelText("Search courses")).toHaveValue("react");
      expect(screen.getByLabelText("Category")).toHaveValue("cat1");
      // The next "Load more" continues after the restored pages.
      spy.mockResolvedValueOnce({ courses: [aCourse({ _id: "c9", title: "Next" })], page: 4, total: 40, hasMore: false });
      await userEvent.click(screen.getByRole("button", { name: "Load more" }));
      expect(spy).toHaveBeenLastCalledWith("?category=cat1&search=react&page=4");
    });

    it("ignores a junk page param and writes filters back to the URL", async () => {
      vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
      const spy = vi.spyOn(api, "courses").mockResolvedValue({ courses: [aCourse()] });

      const { router } = renderWithProviders(<Catalog />, { route: "/courses?page=abc" });
      await screen.findByText("React from Zero");
      expect(spy).toHaveBeenCalledWith("");

      await userEvent.type(screen.getByLabelText("Search courses"), "go");
      await waitFor(() => expect(router.state.location.search).toBe("?search=go"));
    });
  });

  it("Sort by Top rated refetches with sort=rating and keeps it in the URL", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    const courses = vi.spyOn(api, "courses").mockResolvedValue({ courses: [aCourse({ _id: "c1", title: "React from Zero" })] });

    const { router } = renderWithProviders(<Catalog />);
    await screen.findByText("React from Zero");
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Sort by" }), "rating");

    await waitFor(() => expect(courses).toHaveBeenLastCalledWith("?sort=rating"));
    await waitFor(() => expect(router.state.location.search).toBe("?sort=rating"));
  });

  it("filters by price mode and max price, keeps them in the URL, and Clear filters resets them", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    const spy = vi.spyOn(api, "courses").mockResolvedValue({ courses: [] });

    const { router } = renderWithProviders(<Catalog />);
    await userEvent.selectOptions(await screen.findByRole("combobox", { name: "Price" }), "paid");
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith("?price=paid"));
    await userEvent.type(screen.getByRole("spinbutton", { name: "Max price" }), "400");
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith("?price=paid&maxPrice=400"));
    await waitFor(() => expect(router.state.location.search).toBe("?price=paid&maxPrice=400"));

    expect(await screen.findByText("No courses match your filters.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(""));
    expect(screen.getByRole("combobox", { name: "Price" })).toHaveValue("");
    expect(screen.getByRole("spinbutton", { name: "Max price" })).toHaveValue(null);
  });

  it("filters by min price, keeps it in the URL, warns when min exceeds max and clears with the rest", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    const spy = vi.spyOn(api, "courses").mockResolvedValue({ courses: [] });

    const { router } = renderWithProviders(<Catalog />, { route: "/?minPrice=abc" });
    await waitFor(() => expect(spy).toHaveBeenCalledWith(""));
    await userEvent.type(await screen.findByRole("spinbutton", { name: "Min price" }), "500");
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith("?minPrice=500"));
    await userEvent.type(screen.getByRole("spinbutton", { name: "Max price" }), "100");
    await waitFor(() => expect(router.state.location.search).toBe("?minPrice=500&maxPrice=100"));
    expect(screen.getByRole("alert")).toHaveTextContent("Min price is higher than max price");

    await userEvent.click(await screen.findByRole("button", { name: "Clear filters" }));
    await waitFor(() => expect(spy).toHaveBeenLastCalledWith(""));
    expect(screen.getByRole("spinbutton", { name: "Min price" })).toHaveValue(null);
  });

  it("restores price filters from the URL", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    const spy = vi.spyOn(api, "courses").mockResolvedValue({ courses: [] });

    renderWithProviders(<Catalog />, { route: "/?price=free&maxPrice=abc" });

    await waitFor(() => expect(spy).toHaveBeenCalledWith("?price=free"));
    expect(screen.getByRole("combobox", { name: "Price" })).toHaveValue("free");
  });

  it("shows no heart when signed out", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    vi.spyOn(api, "courses").mockResolvedValue({ courses: [aCourse({ title: "React from Zero" })] });
    renderWithProviders(<Catalog />);
    await screen.findByText("React from Zero");
    expect(screen.queryByRole("button", { name: /for later/ })).not.toBeInTheDocument();
  });

  it("saves and unsaves from a card heart, skipping enrolled and own courses", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    vi.spyOn(api, "courses").mockResolvedValue({
      courses: [
        aCourse({ _id: "c1", title: "Open One" }),
        aCourse({ _id: "c2", title: "Already Saved" }),
        aCourse({ _id: "c3", title: "Enrolled One" }),
        aCourse({ _id: "c4", title: "My Own", instructor: { _id: "u1", name: "Me" } }),
      ],
    });
    vi.spyOn(api, "wishlist").mockResolvedValue({ courses: [aCourse({ _id: "c2" })] });
    const save = vi.spyOn(api, "saveCourse").mockResolvedValue({ saved: true });
    const unsave = vi.spyOn(api, "unsaveCourse").mockResolvedValue({ saved: false });
    const user = aUser({ enrolledCourses: [{ _id: "c3", title: "Enrolled One", price: 1, thumbnailColor: "#fff" }] });

    renderWithProviders(<Catalog />, { store: makeStore({ user }) });

    const heart = await screen.findByRole("button", { name: "Save Open One for later" });
    expect(screen.getAllByRole("button", { name: /saved|for later/i })).toHaveLength(2);
    await userEvent.click(heart);
    expect(save).toHaveBeenCalledWith("c1");
    expect(await screen.findByRole("button", { name: "Remove Open One from saved" })).toHaveAttribute("aria-pressed", "true");

    await userEvent.click(screen.getByRole("button", { name: "Remove Already Saved from saved" }));
    expect(unsave).toHaveBeenCalledWith("c2");
    expect(await screen.findByRole("button", { name: "Save Already Saved for later" })).toBeInTheDocument();
  });

  it("keeps the heart unchanged and shows an error when saving fails", async () => {
    vi.spyOn(api, "categories").mockResolvedValue({ categories: [] });
    vi.spyOn(api, "courses").mockResolvedValue({ courses: [aCourse({ _id: "c1", title: "Open One" })] });
    vi.spyOn(api, "wishlist").mockResolvedValue({ courses: [] });
    vi.spyOn(api, "saveCourse").mockRejectedValue(new Error("boom"));

    renderWithProviders(<Catalog />, { store: makeStore({ user: aUser() }) });
    await userEvent.click(await screen.findByRole("button", { name: "Save Open One for later" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    expect(screen.getByRole("button", { name: "Save Open One for later" })).toHaveAttribute("aria-pressed", "false");
  });
});
