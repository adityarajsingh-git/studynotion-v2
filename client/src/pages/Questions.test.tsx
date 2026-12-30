import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes } from "react-router-dom";
import { api, ApiQuestion, QuestionList } from "../lib/api";
import Questions from "./Questions";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

afterEach(() => vi.restoreAllMocks());
const render = (role: "student" | "instructor" = "student") => renderWithProviders(
  <Routes><Route path="/courses/:id/questions" element={<Questions />} /></Routes>,
  { store: makeStore({ user: aUser({ role }), booted: true }), route: "/courses/c1/questions" },
);
const q = (id: string, o: Partial<ApiQuestion> = {}): ApiQuestion => ({
  _id: id, body: `Question ${id}`, createdAt: "2026-12-20T00:00:00.000Z", author: { name: "Amy" }, mine: false, lesson: null, answer: null, ...o,
});
const list = (rows: ApiQuestion[], o: Partial<QuestionList> = {}): QuestionList => ({
  questions: rows, lessons: [{ _id: "l1", title: "Intro" }], isOwner: false,
  unanswered: rows.filter((r) => !r.answer).length, page: 1, total: rows.length, hasMore: false, ...o,
});

describe("Questions page", () => {
  it("starts on My questions when the URL says so, and the box reflects it", async () => {
    const spy = vi.spyOn(api, "questions").mockResolvedValue(list([q("a", { mine: true })]));
    vi.spyOn(api, "markQuestionsSeen").mockResolvedValue({ success: true });
    renderWithProviders(
      <Routes><Route path="/courses/:id/questions" element={<Questions />} /></Routes>,
      { store: makeStore({ user: aUser(), booted: true }), route: "/courses/c1/questions?mine=1" },
    );
    expect(await screen.findByLabelText("My questions")).toBeChecked();
    expect(spy).toHaveBeenCalledWith("c1", { unanswered: false, mine: true });
  });

  it("lets a learner narrow to their own questions", async () => {
    const spy = vi.spyOn(api, "questions").mockResolvedValue(list([q("a", { mine: true })]));
    vi.spyOn(api, "markQuestionsSeen").mockResolvedValue({ success: true });
    render();
    const box = await screen.findByLabelText("My questions");
    spy.mockResolvedValue(list([]));
    await userEvent.click(box);
    expect(spy).toHaveBeenLastCalledWith("c1", { unanswered: false, mine: true });
    expect(await screen.findByText("You haven't asked anything here yet.")).toBeInTheDocument();
  });

  it("marks the Q&A as seen on open, and a failed mark does not break the page", async () => {
    vi.spyOn(api, "questions").mockResolvedValue(list([q("a")]));
    const seen = vi.spyOn(api, "markQuestionsSeen").mockRejectedValue(new Error("down"));
    render();
    expect(await screen.findByText("Question a")).toBeInTheDocument();
    expect(seen).toHaveBeenCalledWith("c1");
  });

  it("shows questions, answers and the empty state", async () => {
    vi.spyOn(api, "questions").mockResolvedValue(list([q("a", { answer: { text: "Do this", at: "2026-12-21T00:00:00Z" } }), q("b")]));
    render();
    expect(screen.getByText("Loading questions…")).toBeInTheDocument();
    expect(await screen.findByText("Do this")).toBeInTheDocument();
    expect(screen.getByText("Waiting for an answer.")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 unanswered");
  });

  it("empty course tells a learner to ask", async () => {
    vi.spyOn(api, "questions").mockResolvedValue(list([]));
    render();
    expect(await screen.findByText(/be the first to ask/)).toBeInTheDocument();
  });

  it("shows an error and recovers on Retry", async () => {
    const spy = vi.spyOn(api, "questions").mockRejectedValueOnce(new Error("down")).mockResolvedValue(list([q("a")]));
    render();
    expect(await screen.findByRole("alert")).toHaveTextContent("down");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Question a")).toBeInTheDocument();
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("asks a question about a lesson, validating empty input first", async () => {
    vi.spyOn(api, "questions").mockResolvedValue(list([]));
    const ask = vi.spyOn(api, "askQuestion").mockResolvedValue({ question: q("n", { body: "How?", mine: true, lesson: { _id: "l1", title: "Intro" } }) });
    render();
    await userEvent.click(await screen.findByRole("button", { name: "Ask question" }));
    expect(screen.getByRole("alert")).toHaveTextContent("Write your question first.");
    await userEvent.type(screen.getByLabelText("Your question"), "How?");
    await userEvent.selectOptions(screen.getByLabelText("About lesson (optional)"), "l1");
    await userEvent.click(screen.getByRole("button", { name: "Ask question" }));
    expect(ask).toHaveBeenCalledWith("c1", { body: "How?", lessonId: "l1" });
    expect(await screen.findByText("How?")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("1 unanswered");
  });

  it("owner has no ask form; answers a question and the unanswered count drops", async () => {
    vi.spyOn(api, "questions").mockResolvedValue(list([q("a")], { isOwner: true }));
    vi.spyOn(api, "answerQuestion").mockResolvedValue({ question: q("a", { answer: { text: "Because", at: "2026-12-21T00:00:00Z" } }) });
    render("instructor");
    await screen.findByText("Question a");
    expect(screen.queryByRole("button", { name: "Ask question" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Answer" }));
    await userEvent.type(screen.getByLabelText("Your answer"), "Because");
    await userEvent.click(screen.getByRole("button", { name: "Save answer" }));
    expect(await screen.findByText("Instructor answer")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("0 unanswered");
  });

  it("shows an answer error inline and keeps the editor open", async () => {
    vi.spyOn(api, "questions").mockResolvedValue(list([q("a")], { isOwner: true }));
    vi.spyOn(api, "answerQuestion").mockRejectedValue(new Error("Answer is required"));
    render("instructor");
    await userEvent.click(await screen.findByRole("button", { name: "Answer" }));
    await userEvent.type(screen.getByLabelText("Your answer"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Save answer" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Answer is required");
    expect(screen.getByLabelText("Your answer")).toBeInTheDocument();
  });

  it("lets the asker delete their own question but hides Delete on others'", async () => {
    vi.spyOn(api, "questions").mockResolvedValue(list([q("a", { mine: true }), q("b")]));
    const del = vi.spyOn(api, "deleteQuestion").mockResolvedValue({ success: true });
    render();
    await screen.findByText("Question a");
    expect(screen.getAllByRole("button", { name: /Delete question/ })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: /Delete question "Question a"/ }));
    expect(del).toHaveBeenCalledWith("c1", "a");
    expect(screen.queryByText("Question a")).toBeNull();
  });

  it("filters to unanswered and pages older questions, keeping the list when paging fails", async () => {
    const spy = vi.spyOn(api, "questions")
      .mockResolvedValueOnce(list([q("a")], { hasMore: true, total: 2 }))
      .mockRejectedValueOnce(new Error("x"))
      .mockResolvedValueOnce(list([q("b")], { page: 2, total: 2 }))
      .mockResolvedValue(list([q("a")]));
    render();
    await screen.findByText("Question a");
    await userEvent.click(screen.getByRole("button", { name: "Show older questions" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load more questions.");
    expect(screen.getByText("Question a")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show older questions" }));
    expect(await screen.findByText("Question b")).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Unanswered only"));
    expect(spy).toHaveBeenLastCalledWith("c1", { unanswered: true, mine: false });
  });
});

describe("Questions page lesson preselect", () => {
  it("starts the ask form on the lesson from ?lesson=", async () => {
    vi.spyOn(api, "questions").mockResolvedValue(list([]));
    renderWithProviders(
      <Routes><Route path="/courses/:id/questions" element={<Questions />} /></Routes>,
      { store: makeStore({ user: aUser(), booted: true }), route: "/courses/c1/questions?lesson=l1" },
    );
    expect(await screen.findByLabelText("About lesson (optional)")).toHaveValue("l1");
  });
});
