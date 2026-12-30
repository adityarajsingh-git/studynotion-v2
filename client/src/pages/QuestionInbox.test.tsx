import { afterEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { api, InboxQuestion, QuestionInbox as Inbox } from "../lib/api";
import QuestionInbox from "./QuestionInbox";
import { aUser, makeStore, renderWithProviders } from "../test/utils";

afterEach(() => vi.restoreAllMocks());
const render = () => renderWithProviders(<QuestionInbox />, { store: makeStore({ user: aUser({ role: "instructor" }), booted: true }) });
const q = (id: string, o: Partial<InboxQuestion> = {}): InboxQuestion => ({
  _id: id, body: `Question ${id}`, createdAt: "2026-12-20T00:00:00.000Z", author: { name: "Amy" }, mine: false,
  lesson: null, answer: null, course: { _id: "c1", title: "React from Zero" }, ...o,
});
const inbox = (rows: InboxQuestion[], o: Partial<Inbox> = {}): Inbox =>
  ({ questions: rows, unanswered: rows.filter((r) => !r.answer).length, page: 1, total: rows.length, hasMore: false, ...o });

describe("Question inbox", () => {
  it("lists unanswered questions with course links, defaulting to the unanswered filter", async () => {
    const spy = vi.spyOn(api, "questionInbox").mockResolvedValue(inbox([q("a")]));
    render();
    expect(screen.getByText("Loading questions…")).toBeInTheDocument();
    expect(await screen.findByText("Question a")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "React from Zero" })).toHaveAttribute("href", "/courses/c1");
    expect(spy).toHaveBeenCalledWith({ unanswered: true });
    expect(screen.getByRole("status")).toHaveTextContent("1 unanswered");
  });

  it("shows the caught-up state, and a different empty state when unfiltered", async () => {
    vi.spyOn(api, "questionInbox").mockResolvedValue(inbox([]));
    render();
    expect(await screen.findByText(/all caught up/)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText("Unanswered only"));
    expect(await screen.findByText(/No questions yet/)).toBeInTheDocument();
  });

  it("shows an error and recovers on Retry", async () => {
    vi.spyOn(api, "questionInbox").mockRejectedValueOnce(new Error("down")).mockResolvedValue(inbox([q("a")]));
    render();
    expect(await screen.findByRole("alert")).toHaveTextContent("down");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Question a")).toBeInTheDocument();
  });

  it("answering removes the row from the unanswered view and lowers the count", async () => {
    vi.spyOn(api, "questionInbox").mockResolvedValue(inbox([q("a"), q("b")]));
    const answer = vi.spyOn(api, "answerQuestion").mockResolvedValue({ question: q("a", { answer: { text: "Yes", at: "2026-12-21T00:00:00Z" } }) });
    render();
    await screen.findByText("Question a");
    await userEvent.click(screen.getAllByRole("button", { name: "Answer" })[0]);
    await userEvent.type(screen.getByLabelText("Your answer"), "Yes");
    await userEvent.click(screen.getByRole("button", { name: "Save answer" }));
    expect(answer).toHaveBeenCalledWith("c1", "a", "Yes");
    expect(screen.queryByText("Question a")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("1 unanswered");
  });

  it("pages older questions, keeping the list when paging fails", async () => {
    const spy = vi.spyOn(api, "questionInbox")
      .mockResolvedValueOnce(inbox([q("a")], { hasMore: true, total: 2, unanswered: 2 }))
      .mockRejectedValueOnce(new Error("x"))
      .mockResolvedValueOnce(inbox([q("b")], { page: 2, total: 2, unanswered: 2 }));
    render();
    await screen.findByText("Question a");
    await userEvent.click(screen.getByRole("button", { name: "Show older questions" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load more questions.");
    await userEvent.click(screen.getByRole("button", { name: "Show older questions" }));
    expect(await screen.findByText("Question b")).toBeInTheDocument();
    expect(spy).toHaveBeenLastCalledWith({ unanswered: true, page: 2 });
  });
});
