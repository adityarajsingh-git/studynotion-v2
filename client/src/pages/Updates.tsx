import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, AnnouncementFeed } from "../lib/api";
import { useDocumentTitle } from "../lib/useDocumentTitle";

/** Announcements from every course the learner is enrolled in, newest first. Reading here does not clear badges. */
export default function Updates() {
  useDocumentTitle("Updates");
  const [data, setData] = useState<AnnouncementFeed | null>(null);
  const [err, setErr] = useState("");
  const [moreErr, setMoreErr] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    setData(null); setErr("");
    api.announcementFeed()
      .then((d) => { if (!stale) setData(d); })
      .catch((e) => { if (!stale) setErr(e.message); });
    return () => { stale = true; };
  }, [attempt]);

  async function showMore() {
    if (!data) return;
    setMoreErr(""); setLoadingMore(true);
    try {
      const d = await api.announcementFeed(data.page + 1);
      setData((prev) => prev && {
        ...d, announcements: [...prev.announcements, ...d.announcements.filter((a) => !prev.announcements.some((p) => p._id === a._id))],
      });
    } catch {
      setMoreErr("Couldn't load more announcements.");
    } finally {
      setLoadingMore(false);
    }
  }

  const btn = "rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark";
  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="text-3xl font-bold text-cream">Updates</h1>
      <p className="mt-1 text-sm text-muted">Announcements from the courses you're enrolled in.</p>

      {err ? (
        <div role="alert" className="mt-6 rounded-xl border border-edge bg-panel p-6">
          <p className="text-amber">Couldn't load updates. {err}</p>
          <button onClick={() => setAttempt((n) => n + 1)} className={`mt-4 ${btn}`}>Retry</button>
        </div>
      ) : !data ? (
        <p className="mt-6">Loading updates…</p>
      ) : data.announcements.length === 0 ? (
        <div className="mt-6 rounded-xl border border-edge bg-panel p-6">
          <p className="text-cream">No announcements yet.</p>
          <p className="mt-1 text-sm text-muted">
            When an instructor posts to a course you're enrolled in, it shows up here.{" "}
            <Link to="/courses" className="text-amber hover:underline">Browse the catalog</Link>
          </p>
        </div>
      ) : (
        <>
          <ul className="mt-6 space-y-3">
            {data.announcements.map((a) => (
              <li key={a._id} className="rounded-xl border border-edge bg-panel px-4 py-3 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-semibold text-cream">
                    {a.title}
                    {a.unread && <span className="ml-2 rounded-full bg-amber px-2 py-0.5 text-xs font-semibold text-ink">New</span>}
                  </span>
                  <time dateTime={a.createdAt} className="text-xs">{new Date(a.createdAt).toLocaleDateString()}</time>
                </div>
                <Link to={`/courses/${a.course._id}`} className="mt-1 inline-block text-xs text-amber hover:underline">{a.course.title}</Link>
                <p className="mt-2 whitespace-pre-line">{a.body}</p>
              </li>
            ))}
          </ul>
          {moreErr && <p role="alert" className="mt-3 text-sm text-amber">{moreErr}</p>}
          {data.hasMore && (
            <button onClick={showMore} disabled={loadingMore}
              className="mt-4 rounded-xl border border-edge px-5 py-2 text-sm font-semibold text-cream hover:border-amber disabled:opacity-60">
              {loadingMore ? "Loading…" : "Show older updates"}
            </button>
          )}
        </>
      )}
    </main>
  );
}
