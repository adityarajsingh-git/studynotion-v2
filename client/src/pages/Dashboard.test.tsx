import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import Dashboard from "./Dashboard";
import { api } from "../lib/api";
import { aCourse, aUser, makeStore, renderWithProviders } from "../test/utils";

const withCourses = aUser({
  name: "Ada Lovelace",
  enrolledCourses: [
    { _id: "c1", title: "React from Zero", price: 499, thumbnailColor: "#d9a54f" },
    { _id: "c2", title: "MongoDB Modelling", price: 349, thumbnailColor: "#8d5dc9" },
  ],
});

const instructor = aUser({ role: "instructor" });

/** One published, one draft — the dashboard must show both, badges intact. */
const MINE = [
  aCourse({ _id: "c1", title: "React from Zero", status: "published", studentCount: 12, price: 499 }),
  aCourse({ _id: "c2", title: "MongoDB Modelling", status: "draft", studentCount: 0, price: 349 }),
];

function renderAs(user: ReturnType<typeof aUser>) {
  return renderWithProviders(<Dashboard />, { store: makeStore({ user }) });
}

describe("Dashboard", () => {
  beforeEach(() => {
    vi.spyOn(api, "wishlist").mockResolvedValue({ courses: [] });
  });

  it("greets the user by first name", () => {
    renderAs(aUser());
    expect(screen.getByRole("heading", { name: /Hi, Ada/ })).toBeInTheDocument();
  });

  it("shows the email and role", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: [] });
    renderAs(instructor);
    expect(screen.getByText(/ada@example.com/)).toBeInTheDocument();
    expect(screen.getByText("instructor")).toBeInTheDocument();
  });

  it("prompts an empty user towards the catalog", () => {
    renderAs(aUser());

    expect(screen.getByText(/Nothing yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /browse the catalog/i })).toHaveAttribute("href", "/courses");
  });

  // Regression: this is what the login-response bug broke — a user with
  // enrollments saw the empty state until they hard-reloaded.
  it("renders enrolled courses when the session carries them", () => {
    vi.spyOn(api, "myProgress").mockResolvedValue({ progress: {} });
    renderAs(withCourses);

    expect(screen.queryByText(/Nothing yet/)).not.toBeInTheDocument();
    expect(screen.getByText("React from Zero")).toBeInTheDocument();
    expect(screen.getByText("MongoDB Modelling")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /React from Zero/ })).toHaveAttribute("href", "/courses/c1");
  });

  it("badges courses with unread announcements and stays quiet when the call fails", async () => {
    vi.spyOn(api, "myProgress").mockResolvedValue({ progress: {} });
    const unread = vi.spyOn(api, "unreadAnnouncements").mockResolvedValue({ unread: { c1: 2 } });
    renderAs(withCourses);
    expect(await screen.findByText("2 new announcements")).toBeInTheDocument();
    expect(screen.getAllByText(/new announcement/)).toHaveLength(1);
    unread.mockRejectedValue(new Error("down"));
    renderAs(withCourses);
    expect(await screen.findAllByText("React from Zero")).not.toHaveLength(0);
  });

  it("badges courses with newly answered questions, linking to the Q&A page", async () => {
    vi.spyOn(api, "myProgress").mockResolvedValue({ progress: {} });
    vi.spyOn(api, "answeredQuestions").mockResolvedValue({ answered: { c1: 1, c2: 3 } });
    renderAs(withCourses);
    expect(await screen.findByRole("link", { name: "1 answer to your questions" })).toHaveAttribute("href", "/courses/c1/questions");
    expect(screen.getByRole("link", { name: "3 answers to your questions" })).toBeInTheDocument();
  });

  it("shows unanswered question counts on instructor cards and survives a failed call", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    const open = vi.spyOn(api, "openQuestions").mockResolvedValue({ open: { c1: 2, c2: 1 } });
    renderAs(instructor);
    expect(await screen.findByRole("link", { name: "2 unanswered questions" })).toHaveAttribute("href", "/courses/c1/questions");
    expect(screen.getByRole("link", { name: "1 unanswered question" })).toBeInTheDocument();
    // The header link carries the total across courses.
    expect(screen.getByRole("link", { name: "Questions (3)" })).toHaveAttribute("href", "/instructor/questions");
    open.mockRejectedValue(new Error("down"));
    cleanup();
    renderAs(instructor);
    expect(await screen.findByText("React from Zero")).toBeInTheDocument();
    expect(screen.queryByText(/unanswered question/)).not.toBeInTheDocument();
  });

  it("shows a progress bar per course from one batch call", async () => {
    const spy = vi.spyOn(api, "myProgress").mockResolvedValue({
      progress: { c1: { completed: 1, total: 4, percent: 25 } },
    });
    renderAs(withCourses);

    const bar = await screen.findByRole("progressbar", { name: /Progress in React from Zero/ });
    expect(bar).toHaveAttribute("aria-valuenow", "25");
    expect(screen.getByText("25% complete")).toBeInTheDocument();
    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("shows the enrolled count and Continue only for unfinished courses", async () => {
    vi.spyOn(api, "myProgress").mockResolvedValue({
      progress: {
        c1: { completed: 1, total: 4, percent: 25 },
        c2: { completed: 3, total: 3, percent: 100 },
      },
    });
    renderAs(withCourses);

    expect(screen.getByRole("heading", { name: "Your courses (2)" })).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Continue React from Zero" })).toHaveAttribute("href", "/courses/c1/learn");
    expect(screen.queryByRole("link", { name: "Continue MongoDB Modelling" })).not.toBeInTheDocument();
  });

  it("still lists courses when the progress call fails", async () => {
    vi.spyOn(api, "myProgress").mockRejectedValue(new Error("down"));
    renderAs(withCourses);

    expect(screen.getByText("React from Zero")).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load your progress.");
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("Retry refetches progress and shows the bars", async () => {
    const spy = vi
      .spyOn(api, "myProgress")
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce({ progress: { c1: { completed: 1, total: 4, percent: 25 } } });
    renderAs(withCourses);

    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("progressbar", { name: /Progress in React from Zero/ })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe("Dashboard — instructor view", () => {
  beforeEach(() => {
    vi.spyOn(api, "instructorOverview").mockResolvedValue({
      overview: { courses: { total: 2, published: 1, draft: 1 }, students: 12, reviews: 3, averageRating: 4.3, needsReply: 2 },
    });
  });

  // The core promise of Commit 11: instructors see their own courses, and the
  // status of each one is spelled out in text, not just colour.
  it("lists the instructor's courses with Draft/Published badges", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    renderAs(instructor);

    expect(await screen.findByText("React from Zero")).toBeInTheDocument();
    expect(screen.getByText("Published")).toBeInTheDocument();
    expect(screen.getByText("Draft")).toBeInTheDocument();
  });

  // Drafts are invisible in the public catalog — the dashboard must NOT
  // inherit that filter, or instructors could never reach their drafts.
  it("shows draft and published courses side by side", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    renderAs(instructor);

    expect(await screen.findByText("React from Zero")).toBeInTheDocument();
    expect(screen.getByText("MongoDB Modelling")).toBeInTheDocument();
  });

  // studentCount is the instructor's only enrollment signal — the server
  // never exposes the raw student ids.
  it("shows the student count for each course", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    renderAs(instructor);

    expect(await screen.findByText(/12 students/)).toBeInTheDocument();
    expect(screen.getByText(/0 students/)).toBeInTheDocument();
  });

  // The Edit link is the entry point into the course builder — a wrong URL
  // here strands the instructor on the 404 page.
  it("links Edit to the course's edit route", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    renderAs(instructor);

    await screen.findByText("React from Zero");
    const editLinks = screen.getAllByRole("link", { name: "Edit" });
    expect(editLinks[0]).toHaveAttribute("href", "/instructor/courses/c1/edit");
    expect(editLinks[1]).toHaveAttribute("href", "/instructor/courses/c2/edit");
  });

  it("links Students to the course roster", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    renderAs(instructor);

    await screen.findByText("React from Zero");
    expect(screen.getAllByRole("link", { name: "Students" })[0]).toHaveAttribute("href", "/instructor/courses/c1/roster");
  });

  // Drafts have no public page, so only the published title links to it.
  it("links published titles to the public course page, not drafts", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    renderAs(instructor);

    expect(await screen.findByRole("link", { name: "React from Zero" })).toHaveAttribute("href", "/courses/c1");
    expect(screen.queryByRole("link", { name: "MongoDB Modelling" })).not.toBeInTheDocument();
  });

  it("Duplicate creates a copy and opens its editor", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    const spy = vi.spyOn(api, "duplicateCourse").mockResolvedValue({ course: aCourse({ _id: "c9", title: "React from Zero (copy)" }) });
    const { router } = renderAs(instructor);

    await userEvent.click(await screen.findByRole("button", { name: "Duplicate React from Zero" }));

    expect(spy).toHaveBeenCalledWith("c1");
    await waitFor(() => expect(router.state.location.pathname).toBe("/instructor/courses/c9/edit"));
  });

  it("Duplicate failure shows an alert and stays on the dashboard", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    vi.spyOn(api, "duplicateCourse").mockRejectedValue(new Error("boom"));
    const { router } = renderAs(instructor);

    await userEvent.click(await screen.findByRole("button", { name: "Duplicate MongoDB Modelling" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/Couldn't duplicate "MongoDB Modelling": boom/);
    expect(router.state.location.pathname).toBe("/");
    expect(screen.getByRole("button", { name: "Duplicate MongoDB Modelling" })).toBeEnabled();
  });

  it("bulk publish updates the selected cards and reports per-course failures", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    const spy = vi.spyOn(api, "bulkSetStatus").mockResolvedValue({
      results: [{ id: "c2", ok: true, status: "published" }, { id: "c1", ok: false, message: "Course not found" }],
    });
    renderAs(instructor);

    const publish = await screen.findByRole("button", { name: "Publish" });
    expect(publish).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: "Select all" }));
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    await userEvent.click(publish);

    expect(spy).toHaveBeenCalledWith(["c1", "c2"], "published");
    expect(await screen.findByText("Published 1 course.")).toBeInTheDocument();
    expect(screen.getByText("React from Zero: Course not found")).toBeInTheDocument();
    // the successful draft is now a link; the failed one stays selected
    expect(screen.getByRole("link", { name: "MongoDB Modelling" })).toBeInTheDocument();
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Select React from Zero" })).toBeChecked();
  });

  it("bulk action failure shows an alert and keeps the selection", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    vi.spyOn(api, "bulkSetStatus").mockRejectedValue(new Error("offline"));
    renderAs(instructor);

    await userEvent.click(await screen.findByRole("checkbox", { name: "Select React from Zero" }));
    await userEvent.click(screen.getByRole("button", { name: "Unpublish" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/Couldn't update the selected courses: offline/);
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unpublish" })).toBeEnabled();
  });

  // The create flow must be reachable straight from the dashboard.
  it("always offers a New course button", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    renderAs(instructor);

    expect(await screen.findByRole("link", { name: "New course" })).toHaveAttribute(
      "href",
      "/instructor/courses/new"
    );
  });

  // A brand-new instructor lands on guidance, not a blank grid.
  it("shows the empty state when there are no courses", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: [] });
    renderAs(instructor);

    expect(await screen.findByText(/No courses yet/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create your first one/i })).toHaveAttribute(
      "href",
      "/instructor/courses/new"
    );
  });

  // A failed fetch must surface as an error — rendering the empty state
  // instead would tell an instructor their courses are gone.
  it("shows the error, not the empty state, when myCourses fails", async () => {
    vi.spyOn(api, "myCourses").mockRejectedValue(new Error("Server exploded"));
    renderAs(instructor);

    expect(await screen.findByText(/Server exploded/)).toBeInTheDocument();
    expect(screen.queryByText(/No courses yet/)).not.toBeInTheDocument();
  });

  it("Retry refetches and shows the courses after a failure", async () => {
    const spy = vi
      .spyOn(api, "myCourses")
      .mockRejectedValueOnce(new Error("Server exploded"))
      .mockResolvedValueOnce({ courses: MINE });
    renderAs(instructor);

    await screen.findByText(/Server exploded/);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByText("React from Zero")).toBeInTheDocument();
    expect(screen.queryByText(/Server exploded/)).not.toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  // Role isolation: a student keeps the enrolled view and never sees the
  // instructor chrome.
  it("keeps the enrolled view for students", () => {
    renderAs(withCourses);

    expect(screen.queryByRole("link", { name: "New course" })).not.toBeInTheDocument();
    expect(screen.queryByText("Published")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /React from Zero/ })).toHaveAttribute("href", "/courses/c1");
  });

  // The request itself must not fire for students — the server would 403 it
  // anyway, but the client shouldn't waste the round-trip.
  it("never calls api.myCourses for a student", () => {
    const spy = vi.spyOn(api, "myCourses");
    renderAs(withCourses);

    expect(spy).not.toHaveBeenCalled();
  });

  it("shows the instructor overview strip", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    renderAs(instructor);
    const dl = (await screen.findByText("Average rating")).closest("dl")!;
    expect(dl.textContent).toContain("12");
    expect(dl.textContent).toContain("1 published");
    expect(dl.textContent).toContain("4.3 ★");
    expect(dl.textContent).toContain("3 reviews");
    expect(screen.getByRole("link", { name: "Reply now" })).toHaveAttribute("href", "/instructor/reviews");
  });

  it("offers a Retry when the overview fails but still lists courses", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: MINE });
    const spy = vi.spyOn(api, "instructorOverview").mockRejectedValueOnce(new Error("down"));
    renderAs(instructor);
    expect(await screen.findByText(/Couldn't load your overview/)).toBeInTheDocument();
    expect(await screen.findByText("MongoDB Modelling")).toBeInTheDocument();
    spy.mockResolvedValue({ overview: { courses: { total: 2, published: 1, draft: 1 }, students: 0, reviews: 0, averageRating: null, needsReply: 0 } });
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No reviews yet")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("hides the strip for an instructor with no courses", async () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: [] });
    vi.spyOn(api, "instructorOverview").mockResolvedValue({
      overview: { courses: { total: 0, published: 0, draft: 0 }, students: 0, reviews: 0, averageRating: null, needsReply: 0 },
    });
    renderAs(instructor);
    expect(await screen.findByText(/create your first one/)).toBeInTheDocument();
    expect(screen.queryByText("Average rating")).not.toBeInTheDocument();
  });
});

describe("Dashboard — saved courses", () => {
  const saved = [aCourse({ _id: "s1", title: "Rust Basics", price: 0 }), aCourse({ _id: "s2", title: "Go Concurrency" })];

  it("lists saved courses and removes one", async () => {
    vi.spyOn(api, "wishlist").mockResolvedValue({ courses: saved });
    const unsave = vi.spyOn(api, "unsaveCourse").mockResolvedValue({ saved: false });
    renderAs(aUser());
    expect(await screen.findByRole("link", { name: "Rust Basics" })).toHaveAttribute("href", "/courses/s1");
    expect(screen.getByRole("heading", { name: "Saved for later (2)" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove Rust Basics from saved" }));
    expect(unsave).toHaveBeenCalledWith("s1");
    await waitFor(() => expect(screen.queryByRole("link", { name: "Rust Basics" })).not.toBeInTheDocument());
    expect(screen.getByRole("link", { name: "Go Concurrency" })).toBeInTheDocument();
  });

  it("shows an empty state", async () => {
    vi.spyOn(api, "wishlist").mockResolvedValue({ courses: [] });
    renderAs(aUser());
    expect(await screen.findByText(/Nothing saved yet/)).toBeInTheDocument();
  });

  it("shows an error with Retry, then the courses", async () => {
    const w = vi.spyOn(api, "wishlist").mockRejectedValueOnce(new Error("boom")).mockResolvedValue({ courses: saved });
    renderAs(aUser());
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("link", { name: "Go Concurrency" })).toBeInTheDocument();
    expect(w).toHaveBeenCalledTimes(2);
  });

  it("keeps the course and shows the error when remove fails", async () => {
    vi.spyOn(api, "wishlist").mockResolvedValue({ courses: saved });
    vi.spyOn(api, "unsaveCourse").mockRejectedValue(new Error("nope"));
    renderAs(aUser());
    await userEvent.click(await screen.findByRole("button", { name: "Remove Rust Basics from saved" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("nope");
    expect(screen.getByRole("link", { name: "Rust Basics" })).toBeInTheDocument();
  });

  it("is not shown to instructors", () => {
    vi.spyOn(api, "myCourses").mockResolvedValue({ courses: [] });
    const w = vi.spyOn(api, "wishlist");
    renderAs(instructor);
    expect(w).not.toHaveBeenCalled();
  });
});
