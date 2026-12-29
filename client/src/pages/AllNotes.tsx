import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, NotesPage, NotesSort } from "../lib/api";
import { useDocumentTitle } from "../lib/useDocumentTitle";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Wraps case-insensitive matches of `q` in <mark>; split with a capture group puts matches at odd indexes. */
function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  return (
    <>
      {text.split(new RegExp(`(${escapeRe(q)})`, "i")).map((part, i) =>
        i % 2 ? <mark key={i} className="rounded bg-amber/30 px-0.5 text-cream">{part}</mark> : part
      )}
    </>
  );
}

/** Search every note the learner wrote, across all their enrolled courses. */
export default function AllNotes() {
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [course, setCourse] = useState("");
  const [sort, setSort] = useState<NotesSort>("newest");
  // Kept apart from `data` so the course filter doesn't vanish while a refetch is loading.
  const [courses, setCourses] = useState<{ _id: string; title: string }[]>([]);
  const [data, setData] = useState<NotesPage | null>(null);
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  useDocumentTitle("Search notes");

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let stale = false;
    setData(null); setErr(""); setMore("idle");
    api.searchNotes(q, course, sort)
      .then((r) => { if (!stale) { setData(r); setCourses(r.courses); } })
      .catch((e) => { if (!stale) setErr(e.message); });
    return () => { stale = true; };
  }, [q, course, sort, attempt]);

  async function showMore() {
    if (!data) return;
    setMore("loading");
    try {
      const r = await api.searchNotes(q, course, sort, data.page + 1);
      // De-dupe by lesson: an edit meanwhile can shift a note across the page boundary.
      setData({ ...r, notes: [...data.notes, ...r.notes.filter((n) => !data.notes.some((p) => p.lessonId === n.lessonId))] });
      setMore("idle");
    } catch {
      setMore("error");
    }
  }

  return (
    <main className="mx-auto max-w-3xl px-5 py-10">
      <h1 className="text-2xl font-bold text-cream">My notes</h1>
      <p className="mt-1 text-sm">Search everything you've written across your courses.</p>
      <input
        type="search" value={search} onChange={(e) => setSearch(e.target.value)}
        aria-label="Search notes" placeholder="Search your notes…" maxLength={100}
        className="mt-5 w-full rounded-xl border border-edge bg-panel px-4 py-2.5 text-cream placeholder:text-cream/40 focus:border-amber focus:outline-none"
      />
      <div className="mt-3 flex flex-wrap gap-3 text-sm">
        <label className="flex items-center gap-2">
          Course
          <select value={course} onChange={(e) => setCourse(e.target.value)}
            className="rounded-xl border border-edge bg-panel px-3 py-2 text-cream focus:border-amber focus:outline-none">
            <option value="">All courses</option>
            {courses.map((c) => <option key={c._id} value={c._id}>{c.title}</option>)}
          </select>
        </label>
        <label className="flex items-center gap-2">
          Sort by
          <select value={sort} onChange={(e) => setSort(e.target.value as NotesSort)}
            className="rounded-xl border border-edge bg-panel px-3 py-2 text-cream focus:border-amber focus:outline-none">
            <option value="newest">Recently edited</option>
            <option value="oldest">Oldest edited</option>
            <option value="course">Course and lesson</option>
          </select>
        </label>
      </div>
      {err ? (
        <div role="alert" className="mt-6 rounded-xl border border-edge bg-panel p-6">
          <p className="text-amber">{err}</p>
          <button onClick={() => setAttempt((n) => n + 1)} className="mt-4 rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark">Retry</button>
        </div>
      ) : !data ? (
        <p className="mt-6">Loading notes…</p>
      ) : data.notes.length === 0 ? (
        <div className="mt-6 rounded-xl border border-edge bg-panel p-6">
          {q || course ? (
            <>
              <p className="text-cream">{q ? `No notes match "${q}"` : "You have no notes"}{course && " in this course"}.</p>
              <button onClick={() => { setSearch(""); setQ(""); setCourse(""); }} className="mt-3 text-sm text-amber hover:underline">
                {course ? "Clear filters" : "Clear search"}
              </button>
            </>
          ) : (
            <>
              <p className="text-cream">You haven't written any notes yet.</p>
              <Link to="/dashboard" className="mt-3 inline-block text-sm text-amber hover:underline">Go to your courses</Link>
            </>
          )}
        </div>
      ) : (
        <>
          <p role="status" className="mt-4 text-sm">
            {data.total} {data.total === 1 ? "note" : "notes"}
            {data.hasMore && ` (showing ${data.notes.length})`}
          </p>
          <ul className="mt-3 space-y-4">
            {data.notes.map((n) => (
              <li key={n.lessonId} className="rounded-xl border border-edge bg-panel p-4">
                <p className="text-xs">{n.courseTitle}</p>
                <Link to={`/courses/${n.courseId}/learn/${n.lessonId}`} className="font-semibold text-cream hover:text-amber">{n.lessonTitle}</Link>
                <p className="mt-2 whitespace-pre-wrap text-sm"><Highlight text={n.text} q={q} /></p>
                <p className="mt-2 text-xs">Updated {new Date(n.updatedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p>
              </li>
            ))}
          </ul>
          {more === "error" && <p role="alert" className="mt-3 text-sm text-amber">Couldn't load more notes.</p>}
          {data.hasMore && (
            <button onClick={showMore} disabled={more === "loading"}
              className="mt-4 rounded-xl border border-edge px-5 py-2 text-sm font-semibold text-cream hover:border-amber disabled:opacity-60">
              {more === "loading" ? "Loading…" : more === "error" ? "Try again" : "Show more notes"}
            </button>
          )}
        </>
      )}
    </main>
  );
}
