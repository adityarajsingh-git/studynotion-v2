import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiReview, InboxReview, ReviewInbox as Inbox } from "../lib/api";
import { ReplyBox } from "../components/Reviews";
import { useDocumentTitle } from "../lib/useDocumentTitle";

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

/** Instructor inbox: reviews across all published courses, with inline reply controls. */
export default function ReviewInbox() {
  const [needsReply, setNeedsReply] = useState(false);
  const [rows, setRows] = useState<InboxReview[]>([]);
  const [meta, setMeta] = useState<Omit<Inbox, "reviews"> | null>(null);
  const [err, setErr] = useState("");
  const [moreErr, setMoreErr] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // Bumped per fresh query so a slow "Load more" from an older filter is dropped.
  const generation = useRef(0);
  useDocumentTitle("Reviews");

  useEffect(() => {
    const gen = ++generation.current;
    setMeta(null); setErr(""); setMoreErr(""); setRows([]);
    api.reviewInbox({ needsReply })
      .then((r) => { if (gen === generation.current) { setRows(r.reviews); setMeta(r); } })
      .catch((e) => { if (gen === generation.current) setErr(e.message); });
    return () => { generation.current++; };
  }, [needsReply, attempt]);

  async function loadMore() {
    if (!meta) return;
    const gen = generation.current;
    setLoadingMore(true); setMoreErr("");
    try {
      const r = await api.reviewInbox({ needsReply, page: meta.page + 1 });
      if (gen !== generation.current) return;
      setRows((cur) => [...cur, ...r.reviews]);
      setMeta(r);
    } catch (e) {
      if (gen === generation.current) setMoreErr((e as Error).message);
    } finally {
      if (gen === generation.current) setLoadingMore(false);
    }
  }

  // A reply changes the unreplied count; the row stays in place until the next reload.
  function changed(next: ApiReview, prev: InboxReview) {
    setRows((cur) => cur.map((x) => (x._id === next._id ? { ...x, ...next, course: x.course } : x)));
    const delta = (next.reply ? 0 : 1) - (prev.reply ? 0 : 1);
    if (delta) setMeta((m) => m && { ...m, needsReply: m.needsReply + delta });
  }

  const back = <Link to="/dashboard" className="text-sm text-cream hover:text-amber">← Back to dashboard</Link>;
  const btn = "rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark";
  const tab = (on: boolean) =>
    `rounded-xl border px-4 py-2 text-sm font-semibold ${on ? "border-amber bg-amber text-ink" : "border-edge text-cream hover:border-amber"}`;

  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      {back}
      <h1 className="mt-3 text-3xl font-semibold text-cream">Reviews</h1>
      <p className="mt-1 text-sm text-muted">What learners say about your published courses, newest first.</p>

      <div className="mt-6 flex flex-wrap gap-3">
        <button aria-pressed={!needsReply} onClick={() => setNeedsReply(false)} className={tab(!needsReply)}>All</button>
        <button aria-pressed={needsReply} onClick={() => setNeedsReply(true)} className={tab(needsReply)}>
          Needs reply{meta ? ` (${meta.needsReply})` : ""}
        </button>
      </div>

      {err ? (
        <div role="alert" className="mt-6 rounded-xl border border-edge bg-panel p-6">
          <p className="text-amber">{err}</p>
          <div className="mt-4 flex items-center gap-4">
            <button onClick={() => setAttempt((n) => n + 1)} className={btn}>Retry</button>
            {back}
          </div>
        </div>
      ) : !meta ? (
        <p className="mt-6">Loading reviews…</p>
      ) : meta.total === 0 ? (
        <div className="mt-6 rounded-xl border border-edge bg-panel p-6">
          <p className="text-cream">{needsReply ? "You're all caught up." : "No reviews yet."}</p>
          <p className="mt-1 text-sm text-muted">
            {needsReply ? "Every review has a reply." : "Reviews appear here once learners rate your published courses."}
          </p>
        </div>
      ) : (
        <>
          <ul className="mt-6 space-y-3">
            {rows.map((r) => (
              <li key={r._id} className="rounded-xl border border-edge bg-panel px-4 py-3 text-sm">
                <Link to={`/courses/${r.course._id}`} className="text-xs text-amber hover:underline">{r.course.title}</Link>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <span className="font-semibold text-cream">{r.user.name}</span>
                  <span className="text-amber" role="img" aria-label={`${r.rating} out of 5 stars`}>{stars(r.rating)}</span>
                </div>
                {r.comment && <p className="mt-2 whitespace-pre-line">{r.comment}</p>}
                {r.reply && (
                  <div className="mt-3 border-l-2 border-amber pl-3">
                    <p className="text-xs font-semibold text-cream">Your reply</p>
                    <p className="mt-1 whitespace-pre-line">{r.reply.text}</p>
                  </div>
                )}
                <ReplyBox courseId={r.course._id} review={r} onChange={(next) => changed(next, r)} />
              </li>
            ))}
          </ul>
          {moreErr && <p role="alert" className="mt-3 text-sm text-amber">{moreErr}</p>}
          {meta.hasMore && (
            <button onClick={loadMore} disabled={loadingMore} className={`mt-4 ${btn} disabled:opacity-60`}>
              {loadingMore ? "Loading…" : moreErr ? "Try again" : "Load more"}
            </button>
          )}
        </>
      )}
    </main>
  );
}
