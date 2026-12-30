import { useEffect, useState } from "react";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { useSelector } from "react-redux";
import { Link, useNavigate } from "react-router-dom";
import { RootState } from "../store/store";
import { api, ApiCourse, InstructorOverview } from "../lib/api";
import { formatPrice } from "../lib/format";

/** A11y: the meaning lives in the label text ("Draft"/"Published") — colour
 * (muted vs amber) is only reinforcement. */
function StatusBadge({ status }: { status: ApiCourse["status"] }) {
  return status === "published" ? (
    <span className="rounded-md bg-amber px-2 py-0.5 text-xs font-semibold text-ink">Published</span>
  ) : (
    <span className="rounded-md border border-edge px-2 py-0.5 text-xs font-semibold text-muted">Draft</span>
  );
}

/** At-a-glance numbers above the course grid. Secondary to the grid: if the
 * call fails the grid still renders and this shows a small Retry. */
function OverviewStrip({ refresh }: { refresh: number }) {
  const [data, setData] = useState<InstructorOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    api
      .instructorOverview()
      .then((r) => { if (!stale) setData(r.overview); })
      .catch(() => { if (!stale) setFailed(true); });
    return () => { stale = true; };
  }, [attempt, refresh]);

  if (failed)
    return (
      <p role="alert" className="mt-5 text-sm text-red-400">
        Couldn't load your overview.{" "}
        <button onClick={() => { setFailed(false); setAttempt((n) => n + 1); }} className="text-amber hover:underline">
          Retry
        </button>
      </p>
    );
  if (!data) return <p className="mt-5 text-sm text-muted">Loading overview…</p>;
  if (data.courses.total === 0) return null;

  const tile = "rounded-2xl border border-edge bg-panel p-4";
  const label = "text-xs uppercase tracking-wide text-muted";
  return (
    <dl aria-label="Overview" className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
      <div className={tile}>
        <dt className={label}>Students</dt>
        <dd className="mt-1 text-2xl font-semibold text-cream">{data.students}</dd>
      </div>
      <div className={tile}>
        <dt className={label}>Courses</dt>
        <dd className="mt-1 text-2xl font-semibold text-cream">{data.courses.published} published</dd>
        <dd className="text-sm text-muted">{data.courses.draft} draft</dd>
      </div>
      <div className={tile}>
        <dt className={label}>Average rating</dt>
        <dd className="mt-1 text-2xl font-semibold text-cream">
          {data.averageRating === null ? "—" : `${data.averageRating.toFixed(1)} ★`}
        </dd>
        <dd className="text-sm text-muted">
          {data.reviews === 0 ? "No reviews yet" : `${data.reviews} ${data.reviews === 1 ? "review" : "reviews"}`}
        </dd>
      </div>
      <div className={tile}>
        <dt className={label}>Needs reply</dt>
        <dd className="mt-1 text-2xl font-semibold text-cream">{data.needsReply}</dd>
        <dd className="text-sm">
          <Link to="/instructor/reviews" className="text-amber hover:underline">
            {data.needsReply > 0 ? "Reply now" : "Open inbox"}
          </Link>
        </dd>
      </div>
    </dl>
  );
}

/** Instructor-only. The myCourses request fires on mount, so rendering this
 * component only for instructors is what keeps students from ever making
 * the call. */
function InstructorCourses() {
  const [courses, setCourses] = useState<ApiCourse[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openQs, setOpenQs] = useState<Record<string, number>>({});
  const [attempt, setAttempt] = useState(0);
  const [duplicating, setDuplicating] = useState<string | null>(null);
  const [dupError, setDupError] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkMsg, setBulkMsg] = useState<{ ok: string; failed: string[] } | null>(null);
  const [bulkErr, setBulkErr] = useState("");
  const [overviewKey, setOverviewKey] = useState(0);
  const navigate = useNavigate();

  /** The copy is a private draft, so land the instructor straight in its editor. */
  async function duplicate(c: ApiCourse) {
    setDupError("");
    setDuplicating(c._id);
    try {
      const { course } = await api.duplicateCourse(c._id);
      navigate(`/instructor/courses/${course._id}/edit`);
    } catch (e) {
      setDupError(`Couldn't duplicate "${c.title}": ${(e as Error).message}`);
      setDuplicating(null);
    }
  }

  function toggle(id: string) {
    setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  }

  /** Applies the server's per-course results to the list; failed ones stay selected so the
   * instructor can see which to retry. A request-level failure changes nothing. */
  async function bulk(status: "draft" | "published") {
    if (!courses) return;
    setBulkBusy(true); setBulkErr(""); setBulkMsg(null);
    try {
      const { results } = await api.bulkSetStatus([...selected], status);
      const done = new Set(results.filter((r) => r.ok).map((r) => r.id));
      setCourses((cs) => cs && cs.map((c) => (done.has(c._id) ? { ...c, status } : c)));
      const title = (id: string) => courses.find((c) => c._id === id)?.title ?? id;
      setBulkMsg({
        ok: done.size ? `${status === "published" ? "Published" : "Unpublished"} ${done.size} ${done.size === 1 ? "course" : "courses"}.` : "",
        failed: results.filter((r) => !r.ok).map((r) => `${title(r.id)}: ${r.message}`),
      });
      setSelected(new Set(results.filter((r) => !r.ok).map((r) => r.id)));
      setOverviewKey((n) => n + 1);
    } catch (e) {
      setBulkErr(`Couldn't update the selected courses: ${(e as Error).message}`);
    } finally {
      setBulkBusy(false);
    }
  }

  // Decoration only: a failure just means no "unanswered" badges.
  useEffect(() => {
    let stale = false;
    api.openQuestions().then((d) => { if (!stale) setOpenQs(d.open); }).catch(() => {});
    return () => { stale = true; };
  }, [attempt]);

  useEffect(() => {
    let stale = false;
    api
      .myCourses()
      .then((data) => { if (!stale) setCourses(data.courses); })
      .catch((err: Error) => { if (!stale) setError(err.message); });
    return () => { stale = true; };
  }, [attempt]);

  const totalOpen = Object.values(openQs).reduce((a, b) => a + b, 0);

  return (
    <>
      <div className="mt-10 flex items-center justify-between">
        <h2 className="text-xl font-bold text-cream">Your courses</h2>
        <div className="flex items-center gap-4">
          <Link to="/instructor/reviews" className="text-sm text-amber hover:underline">
            Reviews
          </Link>
          <Link to="/instructor/questions" className="text-sm text-amber hover:underline">
            Questions{totalOpen > 0 && ` (${totalOpen})`}
          </Link>
          <Link to="/instructor/categories" className="text-sm text-amber hover:underline">
            Manage categories
          </Link>
          <Link
            to="/instructor/courses/new"
            className="rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber/90"
          >
            New course
          </Link>
        </div>
      </div>

      <OverviewStrip refresh={overviewKey} />

      {error ? (
        <div className="mt-3">
          <p role="alert" className="text-red-400">Couldn't load your courses: {error}</p>
          <button
            onClick={() => { setError(null); setAttempt((n) => n + 1); }}
            className="mt-3 rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber/90"
          >
            Retry
          </button>
        </div>
      ) : courses === null ? (
        <p className="mt-3">Loading your courses…</p>
      ) : courses.length === 0 ? (
        <p className="mt-3">
          No courses yet —{" "}
          <Link to="/instructor/courses/new" className="text-amber hover:underline">
            create your first one
          </Link>
          .
        </p>
      ) : (
        <>
        {dupError && <p role="alert" className="mt-3 text-sm text-red-400">{dupError}</p>}
        {bulkErr && <p role="alert" className="mt-3 text-sm text-red-400">{bulkErr}</p>}
        {bulkMsg && (
          <div role="status" className="mt-3 text-sm">
            {bulkMsg.ok && <p className="text-cream">{bulkMsg.ok}</p>}
            {bulkMsg.failed.length > 0 && (
              <ul className="text-red-400">{bulkMsg.failed.map((f) => <li key={f}>{f}</li>)}</ul>
            )}
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2 text-cream">
            <input type="checkbox" checked={selected.size === courses.length}
              onChange={(e) => setSelected(e.target.checked ? new Set(courses.map((c) => c._id)) : new Set())} />
            Select all
          </label>
          <span aria-live="polite" className="text-muted">{selected.size} selected</span>
          <button onClick={() => bulk("published")} disabled={selected.size === 0 || bulkBusy}
            className="rounded-xl bg-amber px-3 py-1.5 font-semibold text-ink hover:bg-amber/90 disabled:opacity-50">
            Publish
          </button>
          <button onClick={() => bulk("draft")} disabled={selected.size === 0 || bulkBusy}
            className="rounded-xl border border-edge px-3 py-1.5 font-semibold text-cream hover:border-amber disabled:opacity-50">
            Unpublish
          </button>
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {courses.map((c) => (
            <div key={c._id} className="rounded-2xl border border-edge bg-panel p-5">
              <div className="mb-3 h-2 rounded-full" style={{ background: c.thumbnailColor }} />
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <input type="checkbox" checked={selected.has(c._id)} onChange={() => toggle(c._id)}
                  aria-label={`Select ${c.title}`} className="mt-1" />
                  {/* Drafts have no public page (404 for non-owners), so only published titles link. */}
                  {c.status === "published" ? (
                    <Link to={`/courses/${c._id}`} className="font-semibold text-cream hover:text-amber hover:underline">
                      {c.title}
                    </Link>
                  ) : (
                    <div className="font-semibold text-cream">{c.title}</div>
                  )}
                </div>
                <StatusBadge status={c.status} />
              </div>
              {openQs[c._id] > 0 && (
                <Link to={`/courses/${c._id}/questions`}
                  className="mt-2 inline-block rounded-full bg-amber px-2 py-0.5 text-xs font-semibold text-ink hover:bg-amber/90">
                  {openQs[c._id]} unanswered {openQs[c._id] === 1 ? "question" : "questions"}
                </Link>
              )}
              <div className="mt-2 flex items-center justify-between text-sm">
                <span className="text-muted">
                  {c.studentCount} {c.studentCount === 1 ? "student" : "students"} · {formatPrice(c.price)}
                </span>
                <span className="flex gap-3">
                  <Link to={`/instructor/courses/${c._id}/roster`} className="text-amber hover:underline">
                    Students
                  </Link>
                  <Link to={`/courses/${c._id}/questions`} className="text-amber hover:underline">
                    Questions
                  </Link>
                  <Link to={`/instructor/courses/${c._id}/analytics`} className="text-amber hover:underline">
                    Analytics
                  </Link>
                  <Link to={`/instructor/courses/${c._id}/edit`} className="text-amber hover:underline">
                    Edit
                  </Link>
                  <button
                    onClick={() => duplicate(c)}
                    disabled={duplicating !== null}
                    aria-label={`Duplicate ${c.title}`}
                    className="text-amber hover:underline disabled:opacity-50"
                  >
                    {duplicating === c._id ? "Duplicating…" : "Duplicate"}
                  </button>
                </span>
              </div>
            </div>
          ))}
        </div>
        </>
      )}
    </>
  );
}

/** Student dashboard. Progress is secondary: if the batch call fails the
 * cards still render (without bars) and a small notice offers a Retry. */
function EnrolledCourses({ enrolled }: { enrolled: { _id: string; title: string; price: number; thumbnailColor: string }[] }) {
  const [progress, setProgress] = useState<Record<string, { percent: number }>>({});
  const [progressFailed, setProgressFailed] = useState(false);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [answered, setAnswered] = useState<Record<string, number>>({});
  const [attempt, setAttempt] = useState(0);

  // Decoration only: a failure just means no badges.
  useEffect(() => {
    if (enrolled.length === 0) return;
    let stale = false;
    api.answeredQuestions().then((d) => { if (!stale) setAnswered(d.answered); }).catch(() => {});
    api.unreadAnnouncements().then((d) => { if (!stale) setUnread(d.unread); }).catch(() => {});
    return () => { stale = true; };
  }, [enrolled.length]);

  useEffect(() => {
    if (enrolled.length === 0) return;
    let stale = false;
    api
      .myProgress()
      .then((d) => { if (!stale) setProgress(d.progress); })
      .catch(() => { if (!stale) setProgressFailed(true); });
    return () => { stale = true; };
  }, [enrolled.length, attempt]);

  return (
    <>
      <h2 className="mt-10 text-xl font-bold text-cream">
        Your courses{enrolled.length > 0 && ` (${enrolled.length})`}
      </h2>
      {progressFailed && (
        <p role="alert" className="mt-3 text-sm text-red-400">
          Couldn't load your progress.{" "}
          <button
            onClick={() => { setProgressFailed(false); setAttempt((n) => n + 1); }}
            className="text-amber hover:underline"
          >
            Retry
          </button>
        </p>
      )}
      {enrolled.length === 0 ? (
        <p className="mt-3">Nothing yet — <Link to="/courses" className="text-amber hover:underline">browse the catalog</Link> and enroll.</p>
      ) : (
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {enrolled.map((c) => (
            // Stretched-link card: the title link's ::after covers the card, and the
            // Continue link sits above it (z-10) so links are never nested.
            <div key={c._id} className="relative rounded-2xl border border-edge bg-panel p-5 hover:border-amber">
              <div className="mb-3 h-2 rounded-full" style={{ background: c.thumbnailColor }} />
              <Link to={`/courses/${c._id}`} className="font-semibold text-cream after:absolute after:inset-0 after:rounded-2xl">
                {c.title}
              </Link>
              <div className="mt-1 text-sm">{formatPrice(c.price)}</div>
              {unread[c._id] > 0 && (
                <span className="mt-2 inline-block rounded-full bg-amber px-2 py-0.5 text-xs font-semibold text-ink">
                  {unread[c._id]} new {unread[c._id] === 1 ? "announcement" : "announcements"}
                </span>
              )}
              {answered[c._id] > 0 && (
                <Link to={`/courses/${c._id}/questions`}
                  className="relative z-10 mt-2 ml-2 inline-block rounded-full bg-amber px-2 py-0.5 text-xs font-semibold text-ink hover:bg-amber/90">
                  {answered[c._id]} {answered[c._id] === 1 ? "answer" : "answers"} to your questions
                </Link>
              )}
              {progress[c._id] && (
                <div className="mt-3">
                  <div role="progressbar" aria-label={`Progress in ${c.title}`} aria-valuemin={0} aria-valuemax={100}
                    aria-valuenow={progress[c._id].percent} className="h-2 overflow-hidden rounded-full bg-ink">
                    <div className="h-full bg-amber" style={{ width: `${progress[c._id].percent}%` }} />
                  </div>
                  <p className="mt-1 text-xs">{progress[c._id].percent}% complete</p>
                  {progress[c._id].percent < 100 && (
                    <Link
                      to={`/courses/${c._id}/learn`}
                      aria-label={`Continue ${c.title}`}
                      className="relative z-10 mt-2 inline-block text-sm text-amber hover:underline"
                    >
                      Continue
                    </Link>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

/** Student-only. Remove updates the list from the server's answer, not optimistically. */
function SavedCourses() {
  const [courses, setCourses] = useState<ApiCourse[] | null>(null);
  const [error, setError] = useState("");
  const [removeErr, setRemoveErr] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let stale = false;
    api.wishlist()
      .then((d) => { if (!stale) setCourses(d.courses); })
      .catch((e: Error) => { if (!stale) setError(e.message); });
    return () => { stale = true; };
  }, [attempt]);

  async function remove(id: string) {
    setRemoveErr("");
    try {
      await api.unsaveCourse(id);
      setCourses((cs) => cs && cs.filter((c) => c._id !== id));
    } catch (e) { setRemoveErr((e as Error).message); }
  }

  return (
    <>
      <h2 className="mt-12 text-xl font-bold text-cream">
        Saved for later{courses && courses.length > 0 && ` (${courses.length})`}
      </h2>
      {error ? (
        <div className="mt-3">
          <p role="alert" className="text-red-400">Couldn't load your saved courses: {error}</p>
          <button onClick={() => { setError(""); setAttempt((n) => n + 1); }}
            className="mt-3 rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber/90">Retry</button>
        </div>
      ) : courses === null ? (
        <p className="mt-3">Loading saved courses…</p>
      ) : courses.length === 0 ? (
        <p className="mt-3">Nothing saved yet — use "Save for later" on a course page.</p>
      ) : (
        <>
          {removeErr && <p role="alert" className="mt-3 text-sm text-red-400">{removeErr}</p>}
          <ul className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {courses.map((c) => (
              <li key={c._id} className="rounded-2xl border border-edge bg-panel p-5">
                <div className="mb-3 h-2 rounded-full" style={{ background: c.thumbnailColor }} />
                <Link to={`/courses/${c._id}`} className="font-semibold text-cream hover:text-amber hover:underline">{c.title}</Link>
                <div className="mt-1 text-sm">{formatPrice(c.price)}</div>
                <button onClick={() => remove(c._id)} aria-label={`Remove ${c.title} from saved`}
                  className="mt-2 text-sm text-amber hover:underline">Remove</button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

export default function Dashboard() {
  useDocumentTitle("Dashboard");
  const user = useSelector((s: RootState) => s.auth.user)!;

  return (
    <main className="mx-auto max-w-6xl px-5 py-12">
      <h1 className="text-3xl font-bold text-cream">Hi, {user.name.split(" ")[0]} 👋</h1>
      <p className="mt-1 text-sm">Signed in as {user.email} · role: <span className="capitalize text-amber">{user.role}</span></p>

      {user.role === "instructor" ? (
        <InstructorCourses />
      ) : (
        <>
          <EnrolledCourses enrolled={user.enrolledCourses} />
          <SavedCourses />
        </>
      )}
    </main>
  );
}
