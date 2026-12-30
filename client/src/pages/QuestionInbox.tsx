import { useEffect, useRef, useState } from "react";
import { api, ApiQuestion, InboxQuestion, QuestionInbox as Inbox } from "../lib/api";
import { QuestionItem } from "./Questions";
import { useDocumentTitle } from "../lib/useDocumentTitle";

const btn = "rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark";

/** Instructor inbox: learner questions across all own courses, with inline answer controls. */
export default function QuestionInbox() {
  useDocumentTitle("Questions inbox");
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [rows, setRows] = useState<InboxQuestion[]>([]);
  const [meta, setMeta] = useState<Omit<Inbox, "questions"> | null>(null);
  const [err, setErr] = useState("");
  const [moreErr, setMoreErr] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Bumped per fresh query so a slow "Show older" from an older filter is dropped.
  const generation = useRef(0);

  useEffect(() => {
    const gen = ++generation.current;
    setMeta(null); setErr(""); setMoreErr(""); setRows([]);
    api.questionInbox({ unanswered: onlyOpen })
      .then((r) => { if (gen === generation.current) { setRows(r.questions); setMeta(r); } })
      .catch((e) => { if (gen === generation.current) setErr(e.message); });
    return () => { generation.current++; };
  }, [onlyOpen, attempt]);

  async function loadMore() {
    if (!meta) return;
    const gen = generation.current;
    setLoadingMore(true); setMoreErr("");
    try {
      const r = await api.questionInbox({ unanswered: onlyOpen, page: meta.page + 1 });
      if (gen !== generation.current) return;
      setRows((cur) => [...cur, ...r.questions.filter((q) => !cur.some((c) => c._id === q._id))]);
      setMeta(r);
    } catch {
      if (gen === generation.current) setMoreErr("Couldn't load more questions.");
    } finally {
      setLoadingMore(false);
    }
  }

  // Answering moves the unanswered total; in the "unanswered" view an answered row leaves the list.
  function replace(q: ApiQuestion) {
    const before = rows.find((r) => r._id === q._id);
    const delta = before && !before.answer && q.answer ? -1 : before?.answer && !q.answer ? 1 : 0;
    setRows((cur) => (onlyOpen && q.answer ? cur.filter((r) => r._id !== q._id) : cur.map((r) => (r._id === q._id ? { ...r, ...q } : r))));
    setMeta((m) => m && { ...m, unanswered: m.unanswered + delta });
  }
  function remove(qid: string) {
    const gone = rows.find((r) => r._id === qid);
    setRows((cur) => cur.filter((r) => r._id !== qid));
    setMeta((m) => m && { ...m, unanswered: m.unanswered - (gone && !gone.answer ? 1 : 0) });
  }

  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="text-3xl font-bold text-cream">Questions inbox</h1>
      <p className="mt-1 text-sm text-muted">Questions from learners across your courses.</p>

      {err ? (
        <div role="alert" className="mt-6 rounded-xl border border-edge bg-panel p-6">
          <p className="text-amber">Couldn't load questions. {err}</p>
          <button onClick={() => setAttempt((n) => n + 1)} className={`mt-4 ${btn}`}>Retry</button>
        </div>
      ) : !meta ? (
        <p className="mt-6">Loading questions…</p>
      ) : (
        <>
          <div className="mt-6 flex items-center justify-between gap-3 text-sm">
            <span role="status">{meta.unanswered} unanswered</span>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} className="h-4 w-4 accent-amber" />
              Unanswered only
            </label>
          </div>
          {rows.length === 0 ? (
            <p className="mt-4 text-sm">{onlyOpen ? "You're all caught up — nothing waiting for an answer." : "No questions yet — they'll show up here when learners ask."}</p>
          ) : (
            <ul className="mt-4 space-y-3">
              {rows.map((q) => (
                <QuestionItem key={q._id} q={q} course={q.course} courseId={q.course._id} isOwner onChange={replace} onDelete={remove} />
              ))}
            </ul>
          )}
          {moreErr && <p role="alert" className="mt-3 text-sm text-amber">{moreErr}</p>}
          {meta.hasMore && (
            <button onClick={loadMore} disabled={loadingMore}
              className="mt-4 rounded-xl border border-edge px-5 py-2 text-sm font-semibold text-cream hover:border-amber disabled:opacity-60">
              {loadingMore ? "Loading…" : "Show older questions"}
            </button>
          )}
        </>
      )}
    </main>
  );
}
