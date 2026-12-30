import { FormEvent, useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api, ApiQuestion, QuestionList } from "../lib/api";
import { useDocumentTitle } from "../lib/useDocumentTitle";

const btn = "rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark disabled:opacity-60";
const field = "mt-1 w-full rounded-xl border border-edge bg-cream/5 px-3 py-2 text-cream";

/** One question with its answer. The owner can answer/edit/remove; the asker or owner can delete the question. */
export function QuestionItem({ q, isOwner, onChange, onDelete, courseId, course }: {
  q: ApiQuestion; course?: { _id: string; title: string }; isOwner: boolean; courseId: string; onChange: (q: ApiQuestion) => void; onDelete: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(q.answer?.text ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  async function run(fn: () => Promise<void>) {
    setErr(""); setBusy(true);
    try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return setErr("Write an answer first.");
    run(async () => { onChange((await api.answerQuestion(courseId, q._id, text)).question); setEditing(false); });
  };

  return (
    <li className="rounded-xl border border-edge bg-panel px-4 py-3 text-sm">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs">
          {course && <Link to={`/courses/${course._id}`} className="mr-2 font-semibold text-amber hover:underline">{course.title}</Link>}
          {q.author.name}{q.lesson && <> · on <span className="text-cream">{q.lesson.title}</span></>}
        </span>
        <time dateTime={q.createdAt} className="text-xs">{new Date(q.createdAt).toLocaleDateString()}</time>
      </div>
      <p className="mt-2 whitespace-pre-line text-cream">{q.body}</p>

      {q.answer && !editing && (
        <div className="mt-3 rounded-lg border-l-2 border-amber bg-cream/5 px-3 py-2">
          <p className="text-xs font-semibold text-amber">Instructor answer</p>
          <p className="mt-1 whitespace-pre-line">{q.answer.text}</p>
        </div>
      )}
      {!q.answer && !editing && <p className="mt-2 text-xs">Waiting for an answer.</p>}

      {editing && (
        <form onSubmit={save} className="mt-3 space-y-2">
          <label className="block">
            <span className="text-cream">Your answer</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} rows={3} className={field} />
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className={btn}>{busy ? "Saving…" : "Save answer"}</button>
            <button type="button" onClick={() => { setEditing(false); setErr(""); }} className="rounded-xl border border-edge px-4 py-2 text-sm text-cream hover:border-amber">Cancel</button>
          </div>
        </form>
      )}

      <div className="mt-2 flex gap-3 text-xs">
        {isOwner && !editing && (
          <button onClick={() => { setText(q.answer?.text ?? ""); setEditing(true); }} className="hover:text-amber">
            {q.answer ? "Edit answer" : "Answer"}
          </button>
        )}
        {isOwner && q.answer && !editing && (
          <button disabled={busy} onClick={() => run(async () => onChange((await api.deleteAnswer(courseId, q._id)).question))} className="hover:text-amber">Remove answer</button>
        )}
        {(isOwner || q.mine) && !editing && (
          <button disabled={busy} aria-label={`Delete question "${q.body.slice(0, 40)}"`}
            onClick={() => run(async () => { await api.deleteQuestion(courseId, q._id); onDelete(q._id); })} className="hover:text-amber">Delete</button>
        )}
      </div>
      {err && <p role="alert" className="mt-2 text-xs text-amber">{err}</p>}
    </li>
  );
}

/** Course Q&A: enrolled learners ask (optionally about one lesson), the instructor answers. */
export default function Questions() {
  useDocumentTitle("Questions");
  const { id = "" } = useParams();
  const [data, setData] = useState<QuestionList | null>(null);
  const [err, setErr] = useState("");
  const [moreErr, setMoreErr] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [body, setBody] = useState("");
  // "?lesson=" comes from the player so the ask form starts on the lesson being watched.
  const [params, setParams] = useSearchParams();
  // "My questions" lives in the URL (?mine=1) so a reload or shared link keeps the filter.
  const onlyMine = params.get("mine") === "1";
  const setOnlyMine = (on: boolean) => setParams((p) => { const n = new URLSearchParams(p); if (on) n.set("mine", "1"); else n.delete("mine"); return n; }, { replace: true });
  const [lessonId, setLessonId] = useState(params.get("lesson") ?? "");
  const [asking, setAsking] = useState(false);
  const [formErr, setFormErr] = useState("");

  useEffect(() => {
    let stale = false;
    setData(null); setErr("");
    api.questions(id, { unanswered: onlyOpen, mine: onlyMine })
      .then((d) => { if (!stale) setData(d); })
      .catch((e) => { if (!stale) setErr(e.message); });
    return () => { stale = true; };
  }, [id, onlyOpen, onlyMine, attempt]);

  // Opening the page counts as reading the answers; clears the dashboard badge. Best effort.
  useEffect(() => { api.markQuestionsSeen(id).catch(() => {}); }, [id]);

  async function onAsk(e: FormEvent) {
    e.preventDefault();
    setFormErr("");
    if (!body.trim()) return setFormErr("Write your question first.");
    setAsking(true);
    try {
      const { question } = await api.askQuestion(id, { body, lessonId: lessonId || undefined });
      setData((d) => d && { ...d, questions: [question, ...d.questions], total: d.total + 1, unanswered: d.unanswered + 1 });
      setBody(""); setLessonId("");
    } catch (e2) {
      setFormErr((e2 as Error).message);
    } finally {
      setAsking(false);
    }
  }

  async function showMore() {
    if (!data) return;
    setMoreErr(""); setLoadingMore(true);
    try {
      const d = await api.questions(id, { page: data.page + 1, unanswered: onlyOpen, mine: onlyMine });
      setData((prev) => prev && { ...d, questions: [...prev.questions, ...d.questions.filter((q) => !prev.questions.some((p) => p._id === q._id))] });
    } catch {
      setMoreErr("Couldn't load more questions.");
    } finally {
      setLoadingMore(false);
    }
  }

  // Keep the open-count right when an answer is added or removed, and drop answered rows from the "open only" view.
  function replace(q: ApiQuestion) {
    setData((d) => {
      if (!d) return d;
      const before = d.questions.find((x) => x._id === q._id);
      const delta = before && !before.answer && q.answer ? -1 : before?.answer && !q.answer ? 1 : 0;
      const questions = onlyOpen && q.answer ? d.questions.filter((x) => x._id !== q._id) : d.questions.map((x) => (x._id === q._id ? q : x));
      return { ...d, questions, unanswered: d.unanswered + delta, total: questions.length < d.questions.length ? d.total - 1 : d.total };
    });
  }
  function remove(qid: string) {
    setData((d) => {
      if (!d) return d;
      const gone = d.questions.find((x) => x._id === qid);
      return { ...d, questions: d.questions.filter((x) => x._id !== qid), total: d.total - 1, unanswered: d.unanswered - (gone && !gone.answer ? 1 : 0) };
    });
  }

  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <Link to={`/courses/${id}`} className="text-sm text-amber hover:underline">← Back to course</Link>
      <h1 className="mt-3 text-3xl font-bold text-cream">Questions</h1>
      <p className="mt-1 text-sm text-muted">Ask the instructor about the course or a specific lesson.</p>

      {err ? (
        <div role="alert" className="mt-6 rounded-xl border border-edge bg-panel p-6">
          <p className="text-amber">Couldn't load questions. {err}</p>
          <button onClick={() => setAttempt((n) => n + 1)} className={`mt-4 ${btn}`}>Retry</button>
        </div>
      ) : !data ? (
        <p className="mt-6">Loading questions…</p>
      ) : (
        <>
          {!data.isOwner && (
            <form onSubmit={onAsk} className="mt-6 space-y-3 rounded-xl border border-edge bg-panel p-4">
              <label className="block text-sm">
                <span className="text-cream">Your question</span>
                <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} rows={3} className={field} />
              </label>
              <label className="block text-sm">
                <span className="text-cream">About lesson (optional)</span>
                <select value={lessonId} onChange={(e) => setLessonId(e.target.value)} className={field}>
                  <option value="">Whole course</option>
                  {data.lessons.map((l) => <option key={l._id} value={l._id}>{l.title}</option>)}
                </select>
              </label>
              <button type="submit" disabled={asking} className={btn}>{asking ? "Posting…" : "Ask question"}</button>
              {formErr && <p role="alert" className="text-sm text-amber">{formErr}</p>}
            </form>
          )}

          <div className="mt-6 flex items-center justify-between gap-3 text-sm">
            <span role="status">{data.unanswered} unanswered</span>
            {!data.isOwner && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} className="h-4 w-4 accent-amber" />
                My questions
              </label>
            )}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} className="h-4 w-4 accent-amber" />
              Unanswered only
            </label>
          </div>

          {data.questions.length === 0 ? (
            <p className="mt-4 text-sm">
              {onlyMine ? "You haven't asked anything here yet." : onlyOpen ? "Nothing waiting for an answer." : data.isOwner ? "No questions yet — learners' questions will show up here." : "No questions yet — be the first to ask."}
            </p>
          ) : (
            <ul className="mt-4 space-y-3">
              {data.questions.map((q) => (
                <QuestionItem key={q._id} q={q} courseId={id} isOwner={data.isOwner} onChange={replace} onDelete={remove} />
              ))}
            </ul>
          )}
          {moreErr && <p role="alert" className="mt-3 text-sm text-amber">{moreErr}</p>}
          {data.hasMore && (
            <button onClick={showMore} disabled={loadingMore}
              className="mt-4 rounded-xl border border-edge px-5 py-2 text-sm font-semibold text-cream hover:border-amber disabled:opacity-60">
              {loadingMore ? "Loading…" : "Show older questions"}
            </button>
          )}
        </>
      )}
    </main>
  );
}
