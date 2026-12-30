import { useEffect, useState } from "react";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { Link, useParams } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { api, ApiCourse, Progress } from "../lib/api";
import { formatDuration, formatPrice, totalMinutes } from "../lib/format";
import { AppDispatch, RootState } from "../store/store";
import { refreshUser } from "../store/authSlice";
import Announcements from "../components/Announcements";
import Reviews from "../components/Reviews";
import OwnerPanel from "../components/OwnerPanel";
import MoreFromInstructor from "../components/MoreFromInstructor";

export default function CourseDetails() {
  const { id } = useParams();
  const user = useSelector((s: RootState) => s.auth.user);
  const dispatch = useDispatch<AppDispatch>();
  const [course, setCourse] = useState<ApiCourse | null>(null);
  const [msg, setMsg] = useState("");
  const [enrolling, setEnrolling] = useState(false);
  const [leaving, setLeaving] = useState<"idle" | "confirm" | "busy">("idle");
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [toggling, setToggling] = useState(false);
  const [progressErr, setProgressErr] = useState("");
  // null = unknown (loading or failed) — the Save button stays hidden until it is known.
  const [saved, setSaved] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  useDocumentTitle(course?.title ?? "Course");
  const enrolled = !!user?.enrolledCourses.some((c) => c._id === id);

  useEffect(() => {
    if (!id) return;
    // Drop the previous course so navigating between courses shows "Loading…"
    // instead of the old page; the stale flag ignores a superseded response.
    let stale = false;
    setCourse(null);
    setMsg("");
    api.course(id)
      .then((d) => { if (!stale) setCourse(d.course); })
      .catch((e) => { if (!stale) setMsg(e.message); });
    return () => { stale = true; };
  }, [id, attempt]);

  // Progress is secondary to the course content: a failed load just leaves
  // plain lessons (no checkboxes) instead of an error panel.
  useEffect(() => {
    setProgress(null);
    if (!id || !enrolled) return;
    let stale = false;
    api.progress(id).then((p) => { if (!stale) setProgress(p); }).catch(() => {});
    return () => { stale = true; };
  }, [id, enrolled]);

  // Saved state comes from the wishlist list; only learners who could save this course ask.
  const courseId = course?._id;
  const ownerId = course?.instructor?._id;
  useEffect(() => {
    setSaved(null);
    if (!courseId || !user || enrolled || ownerId === user.id) return;
    let stale = false;
    api.wishlist()
      .then((d) => { if (!stale) setSaved(d.courses.some((c) => c._id === courseId)); })
      .catch(() => {});
    return () => { stale = true; };
  }, [courseId, ownerId, user?.id, enrolled]);

  if (!course) {
    if (!msg) return <main className="mx-auto max-w-4xl px-5 py-16">Loading…</main>;
    return (
      <main className="mx-auto max-w-4xl px-5 py-16">
        <div role="alert" className="rounded-xl border border-edge bg-panel p-6">
          <p className="text-amber">{msg}</p>
          <div className="mt-4 flex items-center gap-4">
            <button onClick={() => { setMsg(""); setAttempt((n) => n + 1); }}
              className="rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark">
              Retry
            </button>
            <Link to="/courses" className="text-sm text-cream hover:text-amber">← Back to catalog</Link>
          </div>
        </div>
      </main>
    );
  }

  async function onEnroll() {
    setEnrolling(true);
    try {
      const r = await api.enroll(course!._id);
      setMsg(r.message);
      // Pull the session again so the dashboard sees the new enrollment
      // without needing a page reload.
      await dispatch(refreshUser());
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setEnrolling(false);
    }
  }

  async function onUnenroll() {
    setLeaving("busy");
    try {
      const r = await api.unenroll(course!._id);
      setMsg(r.message);
      await dispatch(refreshUser());
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setLeaving("idle");
    }
  }

  async function onSave() {
    setSaving(true);
    try {
      const r = await (saved ? api.unsaveCourse(course!._id) : api.saveCourse(course!._id));
      setSaved(r.saved);
      setMsg("");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function onToggle(lessonId: string, done: boolean) {
    setToggling(true);
    setProgressErr("");
    try {
      // The server's answer is the new state — no optimistic update.
      setProgress(await api.setLessonDone(course!._id, lessonId, done));
    } catch (e) {
      setProgressErr((e as Error).message);
    } finally {
      setToggling(false);
    }
  }

  const mins = totalMinutes(course.lessons);
  // Owners manage the course instead of enrolling in it (the server populates instructor with its _id).
  const isOwner = !!user && course.instructor?._id === user.id;

  return (
    <main className="mx-auto max-w-4xl px-5 py-12">
      <span className="rounded-md px-2 py-1 text-xs font-semibold text-ink" style={{ background: course.thumbnailColor }}>
        {course.category?.name}
      </span>
      <h1 className="mt-4 text-3xl font-bold text-cream">{course.title}</h1>
      <p className="mt-1 text-sm">by {course.instructor?._id ? <Link to={`/instructors/${course.instructor._id}`} className="text-cream hover:text-amber">{course.instructor.name}</Link> : course.instructor?.name} · {course.lessons.length} lessons · {formatDuration(mins)} · {course.studentCount} enrolled</p>
      <p className="mt-6 max-w-2xl">{course.description}</p>

      <div className="mt-8 flex items-center gap-5">
        <span className="text-2xl font-bold text-cream">{formatPrice(course.price)}</span>
        {isOwner
          ? <>
              {course.status === "draft" && <span className="text-sm">Draft — only you can see this.</span>}
              {course.lessons.length > 0 && (
                <Link to={`/courses/${course._id}/learn`} className="rounded-xl border border-edge px-6 py-2.5 font-semibold text-cream hover:border-amber">
                  Preview lessons
                </Link>
              )}
              <Link to={`/instructor/courses/${course._id}/edit`} className="rounded-xl border border-edge px-6 py-2.5 font-semibold text-cream hover:border-amber">
                Edit course
              </Link>
            </>
          : enrolled
          ? <>
              <span className="font-semibold text-amber">✓ You're enrolled</span>
              {course.lessons.length > 0 && (
                <Link to={`/courses/${course._id}/learn`} className="rounded-xl bg-amber px-6 py-2.5 font-semibold text-ink hover:bg-amber-dark">
                  {progress && progress.completed > 0 && progress.percent < 100 ? "Continue learning" : "Start learning"}
                </Link>
              )}
              <Link to={`/courses/${course._id}/notes`} className="rounded-xl border border-edge px-6 py-2.5 font-semibold text-cream hover:border-amber">
                My notes
              </Link>
              <Link to={`/courses/${course._id}/questions`} className="rounded-xl border border-edge px-6 py-2.5 font-semibold text-cream hover:border-amber">
                Questions
              </Link>
              <Link to="/dashboard" className="rounded-xl border border-edge px-6 py-2.5 font-semibold text-cream hover:border-amber">
                Go to dashboard
              </Link>
              {leaving === "idle" ? (
                <button onClick={() => setLeaving("confirm")} className="text-sm text-cream underline hover:text-amber">Unenroll</button>
              ) : (
                <span role="group" aria-label="Confirm unenroll" className="flex items-center gap-3 text-sm">
                  <span>Leave this course? Your progress and notes are kept.</span>
                  <button onClick={onUnenroll} disabled={leaving === "busy"}
                    className="rounded-xl bg-amber px-4 py-2 font-semibold text-ink hover:bg-amber-dark disabled:opacity-60">
                    {leaving === "busy" ? "Leaving…" : "Yes, unenroll"}
                  </button>
                  <button onClick={() => setLeaving("idle")} disabled={leaving === "busy"} className="text-cream hover:text-amber">Cancel</button>
                </span>
              )}
            </>
          : user
          ? <>
              <button onClick={onEnroll} disabled={enrolling}
                className="rounded-xl bg-amber px-6 py-2.5 font-semibold text-ink hover:bg-amber-dark disabled:opacity-60">
                {enrolling ? "Enrolling…" : "Enroll"}
              </button>
              {saved !== null && (
                <button onClick={onSave} disabled={saving} aria-pressed={saved}
                  className="rounded-xl border border-edge px-6 py-2.5 font-semibold text-cream hover:border-amber disabled:opacity-60">
                  {saved ? "♥ Saved" : "♡ Save for later"}
                </button>
              )}
            </>
          : <span className="text-sm">Log in to enroll.</span>}
      </div>
      {isOwner && <OwnerPanel course={course} onStatus={(status) => setCourse((c) => c && { ...c, status })} />}
      {msg && <p className="mt-4 text-sm text-amber">{msg}</p>}

      <h2 className="mt-12 text-xl font-bold text-cream">What's inside</h2>
      {progress && (
        <div className="mt-4">
          <div role="progressbar" aria-label="Course progress" aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={progress.percent} className="h-2 overflow-hidden rounded-full bg-panel">
            <div className="h-full bg-amber" style={{ width: `${progress.percent}%` }} />
          </div>
          <p className="mt-2 text-sm">{progress.completed} of {progress.total} lessons done · {progress.percent}%</p>
        </div>
      )}
      {progress && progress.total > 0 && progress.percent === 100 && (
        <p role="status" className="mt-2 text-sm font-semibold text-amber">
          🎉 Course complete — nice work!{" "}
          <Link to={`/courses/${course._id}/certificate`} className="underline hover:text-cream">View certificate</Link>
        </p>
      )}
      {progressErr && <p role="alert" className="mt-2 text-sm text-amber">{progressErr}</p>}
      <ul className="mt-4 space-y-2">
        {course.lessons.map((l, i) => (
          <li key={l._id} className="flex items-center justify-between gap-3 rounded-xl border border-edge bg-panel px-4 py-3 text-sm">
            {progress && (
              <input type="checkbox" aria-label={`Mark "${l.title}" as done`} disabled={toggling}
                checked={progress.completedLessonIds.includes(l._id)}
                onChange={(e) => onToggle(l._id, e.target.checked)}
                className="h-4 w-4 accent-amber" />
            )}
            <span className="flex-1 text-cream">{i + 1}. {l.title}</span>
            <span>{l.durationMin} min</span>
          </li>
        ))}
      </ul>

      {(isOwner || enrolled) && <Announcements courseId={course._id} isOwner={isOwner} />}

      <Reviews courseId={course._id} canReview={!!user && enrolled && !isOwner} signedIn={!!user} isOwner={isOwner} />

      {course.status === "published" && course.instructor?._id && (
        <MoreFromInstructor instructorId={course.instructor._id} instructorName={course.instructor.name} excludeId={course._id} />
      )}
    </main>
  );
}
