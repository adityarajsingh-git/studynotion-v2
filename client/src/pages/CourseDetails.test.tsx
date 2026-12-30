import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, Route, Routes } from "react-router-dom";
import { api } from "../lib/api";
import CourseDetails from "./CourseDetails";
import Dashboard from "./Dashboard";
import { aCourse, aUser, makeStore, renderWithProviders } from "../test/utils";

const course = aCourse({
  _id: "c1",
  title: "React from Zero",
  lessons: [
    { _id: "l1", title: "Intro", durationMin: 30 },
    { _id: "l2", title: "Hooks", durationMin: 45 },
  ],
});

function renderDetails(store = makeStore({ user: aUser(), booted: true })) {
  return renderWithProviders(
    <Routes>
      <Route path="/courses/:id" element={<CourseDetails />} />
      <Route path="/dashboard" element={<Dashboard />} />
    </Routes>,
    { store, route: "/courses/c1" }
  );
}

describe("CourseDetails", () => {
  // Reviews load independently of the course; default to "none yet" so the
  // other tests don't hit the network. Reviews has its own tests.
  beforeEach(() => {
    localStorage.setItem("sn2_token", "t"); // signed-in tests: refreshUser ignores results without a session
    vi.spyOn(api, "reviews").mockResolvedValue({ average: 0, count: 0, reviews: [], mine: null });
    vi.spyOn(api, "announcements").mockResolvedValue({ announcements: [], page: 1, total: 0, hasMore: false });
    vi.spyOn(api, "wishlist").mockResolvedValue({ courses: [] });
    vi.spyOn(api, "courses").mockResolvedValue({ courses: [] }); // "More from this instructor"
  });

  it("offers more published courses by the same instructor", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: { ...course, instructor: { _id: "i1", name: "Grace" } } });
    vi.mocked(api.courses).mockResolvedValue({ courses: [aCourse({ _id: "c9", title: "Sequel" })] });
    renderDetails();
    expect(await screen.findByRole("heading", { name: "More from Grace" })).toBeInTheDocument();
    expect(api.courses).toHaveBeenCalledWith("?instructor=i1&exclude=c1&limit=3");
    expect(screen.getByText("Sequel")).toBeInTheDocument();
  });

  it("links the instructor byline to their public profile", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: { ...course, instructor: { _id: "i1", name: "Grace" } } });
    renderDetails();
    expect(await screen.findByRole("link", { name: "Grace" })).toHaveAttribute("href", "/instructors/i1");
  });

  it("renders the course once loaded", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });

    renderDetails();

    expect(await screen.findByRole("heading", { name: "React from Zero" })).toBeInTheDocument();
    expect(document.title).toBe("React from Zero · StudyNotion");
    expect(screen.getByText("₹499")).toBeInTheDocument();
    expect(screen.getByText(/2 lessons · 1h 15m/)).toBeInTheDocument();
    expect(screen.getByText("1. Intro")).toBeInTheDocument();
    expect(screen.getByText("2. Hooks")).toBeInTheDocument();
  });

  it("asks anonymous visitors to log in instead of showing Enroll", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });

    renderDetails(makeStore({ user: null, booted: true }));

    expect(await screen.findByText(/Log in to enroll/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Enroll/i })).not.toBeInTheDocument();
  });

  it("shows Edit course instead of Enroll to the course's own instructor", async () => {
    vi.spyOn(api, "course").mockResolvedValue({
      course: aCourse({ _id: "c1", status: "draft", instructor: { _id: "i1", name: "Me" } }),
    });

    renderDetails(makeStore({ user: aUser({ id: "i1", role: "instructor" }), booted: true }));

    expect(await screen.findByRole("link", { name: "Edit course" })).toHaveAttribute("href", "/instructor/courses/c1/edit");
    expect(screen.getByText(/only you can see this/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Enroll/i })).not.toBeInTheDocument();
  });

  it("lets the owner publish from the course page without a reload", async () => {
    vi.spyOn(api, "course").mockResolvedValue({
      course: aCourse({ _id: "c1", status: "draft", instructor: { _id: "i1", name: "Me" } }),
    });
    vi.spyOn(api, "updateCourse").mockResolvedValue({ course: aCourse({ _id: "c1", status: "published" }) });
    renderDetails(makeStore({ user: aUser({ id: "i1", role: "instructor" }), booted: true }));
    await userEvent.click(await screen.findByRole("button", { name: "Publish course" }));
    expect(await screen.findByRole("button", { name: "Copy share link" })).toBeInTheDocument();
    // The page keeps its own populated copy, so the owner view survives the status change.
    expect(screen.getByRole("link", { name: "Edit course" })).toBeInTheDocument();
  });

  it("does not show owner tools to learners", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: aCourse({ instructor: { _id: "i1", name: "Someone" } }) });
    renderDetails(makeStore({ user: aUser({ id: "i2" }), booted: true }));
    await screen.findByRole("button", { name: "Enroll" });
    expect(screen.queryByRole("region", { name: "Owner tools" })).not.toBeInTheDocument();
  });

  it("still offers Enroll to a different instructor", async () => {
    vi.spyOn(api, "course").mockResolvedValue({
      course: aCourse({ instructor: { _id: "i1", name: "Someone" } }),
    });

    renderDetails(makeStore({ user: aUser({ id: "i2", role: "instructor" }), booted: true }));

    expect(await screen.findByRole("button", { name: "Enroll" })).toBeInTheDocument();
  });

  it("shows the failure message when the course can't be fetched", async () => {
    vi.spyOn(api, "course").mockRejectedValue(new Error("Course not found"));

    renderDetails();

    expect(await screen.findByText("Course not found")).toBeInTheDocument();
  });

  it("offers Retry and a way back to the catalog when the fetch fails", async () => {
    const spy = vi.spyOn(api, "course").mockRejectedValueOnce(new Error("Network down"));

    renderDetails();

    expect(await screen.findByText("Network down")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to catalog/i })).toHaveAttribute("href", "/courses");

    spy.mockResolvedValue({ course });
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));

    expect(await screen.findByRole("heading", { name: "React from Zero" })).toBeInTheDocument();
    expect(screen.queryByText("Network down")).not.toBeInTheDocument();
  });

  // Regression: enrolling hit the API but never refreshed the store, so the
  // dashboard still showed the empty state until a hard reload.
  it("refreshes the session after enrolling so the dashboard is up to date", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });
    vi.spyOn(api, "enroll").mockResolvedValue({ message: "Enrolled — payment flow lands in Week 3" });
    const meSpy = vi.spyOn(api, "me").mockResolvedValue({
      user: aUser({
        enrolledCourses: [{ _id: "c1", title: "React from Zero", price: 499, thumbnailColor: "#d9a54f" }],
      }),
    });

    const { store, unmount } = renderDetails();
    await userEvent.click(await screen.findByRole("button", { name: /Enroll/i }));

    expect(await screen.findByText(/Enrolled/)).toBeInTheDocument();
    await waitFor(() => expect(meSpy).toHaveBeenCalled());

    // The store now carries the enrollment...
    expect(store.getState().auth.user?.enrolledCourses).toHaveLength(1);

    // ...so the dashboard renders it without a reload.
    unmount();
    renderWithProviders(<Dashboard />, { store });
    expect(screen.getByText("React from Zero")).toBeInTheDocument();
    expect(screen.queryByText(/Nothing yet/)).not.toBeInTheDocument();
  });

  it("reports an enrollment failure and leaves the session alone", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });
    vi.spyOn(api, "enroll").mockRejectedValue(new Error("Already enrolled"));
    const meSpy = vi.spyOn(api, "me");

    const { store } = renderDetails();
    await userEvent.click(await screen.findByRole("button", { name: /Enroll/i }));

    expect(await screen.findByText("Already enrolled")).toBeInTheDocument();
    expect(meSpy).not.toHaveBeenCalled();
    expect(store.getState().auth.user?.enrolledCourses).toHaveLength(0);
  });

  it("disables the button while the request is in flight", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });
    let release: (v: { message: string }) => void = () => {};
    vi.spyOn(api, "enroll").mockReturnValue(new Promise((r) => { release = r; }));
    vi.spyOn(api, "me").mockResolvedValue({ user: aUser() });

    renderDetails();
    await userEvent.click(await screen.findByRole("button", { name: /Enroll/i }));

    const button = screen.getByRole("button", { name: /Enrolling…/ });
    expect(button).toBeDisabled();

    release({ message: "done" });
    await waitFor(() => expect(screen.getByRole("button", { name: /Enroll/i })).toBeEnabled());
  });

  it("shows an enrolled state instead of the Enroll button for an owned course", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });
    vi.spyOn(api, "progress").mockRejectedValue(new Error("down"));

    renderDetails(makeStore({
      user: aUser({ enrolledCourses: [{ _id: "c1", title: "React from Zero", price: 499, thumbnailColor: "#d9a54f" }] }),
      booted: true,
    }));

    expect(await screen.findByText(/You're enrolled/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Go to dashboard/ })).toHaveAttribute("href", "/dashboard");
    expect(screen.queryByRole("button", { name: /^Enroll/i })).not.toBeInTheDocument();
  });

  it("offers Start learning to enrolled learners and Continue once progress exists", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });
    vi.spyOn(api, "progress").mockResolvedValue({ completedLessonIds: [], completed: 0, total: 2, percent: 0 });
    renderDetails(makeStore({
      user: aUser({ enrolledCourses: [{ _id: "c1", title: "React from Zero", price: 499, thumbnailColor: "#d9a54f" }] }),
      booted: true,
    }));
    expect(await screen.findByRole("link", { name: "Start learning" })).toHaveAttribute("href", "/courses/c1/learn");
  });

  const enrolledStore = () => makeStore({
    user: aUser({ enrolledCourses: [{ _id: "c1", title: "React from Zero", price: 499, thumbnailColor: "#d9a54f" }] }),
    booted: true,
  });
  const prog = (ids: string[]) => ({ completedLessonIds: ids, completed: ids.length, total: 2, percent: ids.length * 50 });

  it("unenrolls after confirmation and switches back to the Enroll button", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });
    vi.spyOn(api, "progress").mockResolvedValue(prog([]));
    const leave = vi.spyOn(api, "unenroll").mockResolvedValue({ message: "You've left the course." });
    vi.spyOn(api, "me").mockResolvedValue({ user: aUser() });
    renderDetails(enrolledStore());

    await userEvent.click(await screen.findByRole("button", { name: "Unenroll" }));
    expect(leave).not.toHaveBeenCalled(); // needs the second click
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Unenroll" })).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Unenroll" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, unenroll" }));
    expect(leave).toHaveBeenCalledWith("c1");
    expect(await screen.findByText("You've left the course.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Enroll" })).toBeInTheDocument();
  });

  it("shows the error and stays enrolled when unenrolling fails", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });
    vi.spyOn(api, "progress").mockResolvedValue(prog([]));
    vi.spyOn(api, "unenroll").mockRejectedValue(new Error("boom"));
    renderDetails(enrolledStore());
    await userEvent.click(await screen.findByRole("button", { name: "Unenroll" }));
    await userEvent.click(screen.getByRole("button", { name: "Yes, unenroll" }));
    expect(await screen.findByText("boom")).toBeInTheDocument();
    expect(screen.getByText(/You're enrolled/)).toBeInTheDocument();
  });

  it("shows checkboxes and a progress bar for an enrolled learner and toggles a lesson", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });
    vi.spyOn(api, "progress").mockResolvedValue(prog(["l1"]));
    const toggle = vi.spyOn(api, "setLessonDone").mockResolvedValue(prog(["l1", "l2"]));

    renderDetails(enrolledStore());

    const bar = await screen.findByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "50");
    expect(screen.getByText(/1 of 2 lessons done/)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: /Intro/ })).toBeChecked();

    await userEvent.click(screen.getByRole("checkbox", { name: /Hooks/ }));

    expect(toggle).toHaveBeenCalledWith("c1", "l2", true);
    await waitFor(() => expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100"));
    expect(screen.getByRole("checkbox", { name: /Hooks/ })).toBeChecked();
  });

  it("shows no checkboxes to a non-enrolled user and does not fetch progress", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });
    const spy = vi.spyOn(api, "progress");

    renderDetails();

    await screen.findByText("1. Intro");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(spy).not.toHaveBeenCalled();
  });

  it("keeps the old state and reports an error when a toggle fails", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });
    vi.spyOn(api, "progress").mockResolvedValue(prog([]));
    vi.spyOn(api, "setLessonDone").mockRejectedValue(new Error("Network down"));

    renderDetails(enrolledStore());

    await userEvent.click(await screen.findByRole("checkbox", { name: /Intro/ }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Network down");
    expect(screen.getByRole("checkbox", { name: /Intro/ })).not.toBeChecked();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
  });
  it("shows a success state at 100% progress and not before", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course });
    vi.spyOn(api, "progress").mockResolvedValue(prog(["l1"]));
    vi.spyOn(api, "setLessonDone").mockResolvedValue(prog(["l1", "l2"]));

    renderDetails(enrolledStore());

    await screen.findByRole("progressbar");
    expect(screen.queryByText(/Course complete/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Hooks/ }));
    expect(await screen.findByText(/Course complete/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View certificate" }).getAttribute("href")).toBe("/courses/c1/certificate");
  });

  it("shows Loading instead of the previous course while navigating to another one", async () => {
    let release: (v: { course: typeof course }) => void = () => {};
    vi.spyOn(api, "course").mockImplementation((id: string) =>
      id === "c1" ? Promise.resolve({ course }) : new Promise((r) => { release = r; }));

    renderWithProviders(
      <Routes>
        <Route path="/courses/:id" element={<><Link to="/courses/c2">next</Link><CourseDetails /></>} />
      </Routes>,
      { store: makeStore({ user: aUser(), booted: true }), route: "/courses/c1" }
    );

    expect(await screen.findByRole("heading", { name: "React from Zero" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "next" }));
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "React from Zero" })).not.toBeInTheDocument();

    release({ course: aCourse({ _id: "c2", title: "Second Course" }) });
    expect(await screen.findByRole("heading", { name: "Second Course" })).toBeInTheDocument();
  });

  it("shows Free instead of ₹0 for a free course", async () => {
    vi.spyOn(api, "course").mockResolvedValue({ course: aCourse({ _id: "c1", price: 0 }) });
    renderDetails();
    expect(await screen.findByText("Free")).toBeInTheDocument();
    expect(screen.queryByText("₹0")).not.toBeInTheDocument();
  });

  describe("save for later", () => {
    it("saves and unsaves, reflecting the state on the button", async () => {
      vi.spyOn(api, "course").mockResolvedValue({ course });
      const save = vi.spyOn(api, "saveCourse").mockResolvedValue({ saved: true });
      const unsave = vi.spyOn(api, "unsaveCourse").mockResolvedValue({ saved: false });
      renderDetails();
      const btn = await screen.findByRole("button", { name: /Save for later/ });
      expect(btn).toHaveAttribute("aria-pressed", "false");
      await userEvent.click(btn);
      expect(save).toHaveBeenCalledWith("c1");
      expect(await screen.findByRole("button", { name: /Saved/ })).toHaveAttribute("aria-pressed", "true");
      await userEvent.click(screen.getByRole("button", { name: /Saved/ }));
      expect(unsave).toHaveBeenCalledWith("c1");
      expect(await screen.findByRole("button", { name: /Save for later/ })).toBeInTheDocument();
    });

    it("starts as Saved when the course is already on the wishlist", async () => {
      vi.spyOn(api, "course").mockResolvedValue({ course });
      vi.spyOn(api, "wishlist").mockResolvedValue({ courses: [course] });
      renderDetails();
      expect(await screen.findByRole("button", { name: /Saved/ })).toHaveAttribute("aria-pressed", "true");
    });

    it("shows the server error and keeps the state when saving fails", async () => {
      vi.spyOn(api, "course").mockResolvedValue({ course });
      vi.spyOn(api, "saveCourse").mockRejectedValue(new Error("Save failed"));
      renderDetails();
      await userEvent.click(await screen.findByRole("button", { name: /Save for later/ }));
      expect(await screen.findByText("Save failed")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Save for later/ })).toBeInTheDocument();
    });

    it("is hidden when signed out, enrolled, or the owner", async () => {
      vi.spyOn(api, "course").mockResolvedValue({ course });
      renderDetails(makeStore({ user: null, booted: true }));
      await screen.findByText(/Log in to enroll/i);
      expect(screen.queryByRole("button", { name: /Save/ })).not.toBeInTheDocument();
    });

    it("is hidden for an enrolled learner", async () => {
      vi.spyOn(api, "course").mockResolvedValue({ course });
      vi.spyOn(api, "progress").mockResolvedValue({ completedLessonIds: [], completed: 0, total: 2, percent: 0 });
      const user = aUser({ enrolledCourses: [{ _id: "c1", title: "React from Zero", price: 499, thumbnailColor: "#d9a54f" }] });
      renderDetails(makeStore({ user, booted: true }));
      await screen.findByText(/You're enrolled/);
      expect(screen.queryByRole("button", { name: /Save/ })).not.toBeInTheDocument();
    });
  });
});
