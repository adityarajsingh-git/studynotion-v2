import { FormEvent, useEffect, useState } from "react";
import { api, AnnouncementList } from "../lib/api";

/** Instructor announcements for one course: read by the owner and enrolled learners, posted/removed by the owner. */
export default function Announcements({ courseId, isOwner }: { courseId: string; isOwner: boolean }) {
  const [data, setData] = useState<AnnouncementList | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [moreErr, setMoreErr] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState("");
  const [actionErr, setActionErr] = useState("");

  useEffect(() => {
    let stale = false;
    setData(null);
    setLoadErr("");
    api.announcements(courseId)
      .then((d) => {
        if (stale) return;
        setData(d);
        // Reading counts as seeing; failing to record it only leaves a badge on, so ignore errors.
        if (!isOwner) api.markAnnouncementsSeen(courseId).catch(() => {});
      })
      .catch((e) => { if (!stale) setLoadErr(e.message); });
    return () => { stale = true; };
  }, [courseId, isOwner, attempt]);

  async function onPost(e: FormEvent) {
    e.preventDefault();
    setFormErr("");
    if (!title.trim() || !body.trim()) return setFormErr("Add a title and a message.");
    setBusy(true);
    try {
      const { announcement } = await api.postAnnouncement(courseId, { title, body });
      setData((d) => d && { ...d, announcements: [announcement, ...d.announcements], total: d.total + 1 });
      setTitle(""); setBody("");
    } catch (err) {
      setFormErr((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(id: string) {
    setActionErr("");
    try {
      await api.deleteAnnouncement(courseId, id);
      setData((d) => d && { ...d, announcements: d.announcements.filter((a) => a._id !== id), total: d.total - 1 });
    } catch (err) {
      setActionErr((err as Error).message);
    }
  }

  async function showMore() {
    if (!data) return;
    setMoreErr("");
    try {
      const d = await api.announcements(courseId, data.page + 1);
      setData((prev) => prev && {
        ...d, announcements: [...prev.announcements, ...d.announcements.filter((a) => !prev.announcements.some((p) => p._id === a._id))],
      });
    } catch {
      setMoreErr("Couldn't load more announcements.");
    }
  }

  return (
    <section aria-labelledby="announcements-h" className="mt-12">
      <h2 id="announcements-h" className="text-xl font-bold text-cream">Announcements</h2>

      {isOwner && (
        <form onSubmit={onPost} className="mt-4 space-y-3 rounded-xl border border-edge bg-panel p-4">
          <label className="block text-sm">
            <span className="text-cream">Title</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={100}
              className="mt-1 w-full rounded-xl border border-edge bg-cream/5 px-3 py-2 text-cream" />
          </label>
          <label className="block text-sm">
            <span className="text-cream">Message to enrolled learners</span>
            <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={2000} rows={3}
              className="mt-1 w-full rounded-xl border border-edge bg-cream/5 px-3 py-2 text-cream" />
          </label>
          <button type="submit" disabled={busy}
            className="rounded-xl bg-amber px-5 py-2 text-sm font-semibold text-ink hover:bg-amber-dark disabled:opacity-60">
            {busy ? "Posting…" : "Post announcement"}
          </button>
          {formErr && <p role="alert" className="text-sm text-amber">{formErr}</p>}
        </form>
      )}

      {loadErr && (
        <div role="alert" className="mt-4 rounded-xl border border-edge bg-panel p-4 text-sm">
          <p className="text-amber">Couldn't load announcements. {loadErr}</p>
          <button onClick={() => setAttempt((n) => n + 1)} className="mt-3 rounded-xl bg-amber px-4 py-1.5 text-sm font-semibold text-ink hover:bg-amber-dark">Retry</button>
        </div>
      )}
      {!data && !loadErr && <p className="mt-4 text-sm">Loading announcements…</p>}
      {data && data.announcements.length === 0 && (
        <p className="mt-4 text-sm">{isOwner ? "No announcements yet — post one to reach your enrolled learners." : "No announcements yet."}</p>
      )}
      {actionErr && <p role="alert" className="mt-3 text-sm text-amber">{actionErr}</p>}
      {data && data.announcements.length > 0 && (
        <ul className="mt-4 space-y-3">
          {data.announcements.map((a) => (
            <li key={a._id} className="rounded-xl border border-edge bg-panel px-4 py-3 text-sm">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-cream">{a.title}</span>
                <time dateTime={a.createdAt} className="text-xs">{new Date(a.createdAt).toLocaleDateString()}</time>
              </div>
              <p className="mt-2 whitespace-pre-line">{a.body}</p>
              {isOwner && (
                <button onClick={() => onDelete(a._id)} aria-label={`Delete announcement "${a.title}"`} className="mt-2 text-xs hover:text-amber">
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {moreErr && <p role="alert" className="mt-3 text-sm text-amber">{moreErr}</p>}
      {data?.hasMore && (
        <button onClick={showMore} className="mt-4 rounded-xl border border-edge px-5 py-2 text-sm font-semibold text-cream hover:border-amber">
          Show older announcements
        </button>
      )}
    </section>
  );
}
