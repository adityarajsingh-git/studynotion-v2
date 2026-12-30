import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Link, Navigate, useParams } from "react-router-dom";
import { useSelector } from "react-redux";
import { api, ApiCourse, ApiLesson, Progress } from "../lib/api";
import { formatDuration } from "../lib/format";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import LessonNote from "../components/LessonNote";
import { RootState } from "../store/store";

/**
 * Course player: lesson list on the side, one lesson's text body in the main
 * column, previous/next links and a done toggle. `/learn` with no lesson id
 * redirects to the first unfinished lesson (or the first one).
 */
export default function Player() {
  const { id, lessonId } = useParams();
  const user = useSelector((s: RootState) => s.auth.user);
  const [course, setCourse] = useState<ApiCourse | null>(null);
  // undefined = still loading, null = unavailable (owner, or the call failed).
  const [progress, setProgress] = useState<Progress | null | undefined>(undefined);
  const [lesson, setLesson] = useState<ApiLesson | null>(null);
  const [courseErr, setCourseErr] = useState("");
  const [lessonErr, setLessonErr] = useState("");
  const [toggleErr, setToggleErr] = useState("");
  const [toggling, setToggling] = useState(false);
  // True only right after the learner marks THIS lesson done; drives the "Up next" prompt.
  const [justDone, setJustDone] = useState(false);
  const upNextRef = useRef<HTMLAnchorElement>(null);
  const [attempt, setAttempt] = useState(0);
  const navigate = useNavigate();
  useDocumentTitle(lesson?.title ?? course?.title ?? "Course");

  const isOwner = !!course && !!user && course.instructor?._id === user.id;

  useEffect(() => {
    if (!id) return;
    let stale = false;
    setCourse(null); setProgress(undefined); setCourseErr("");
    api.course(id)
      .then(async (d) => {
        if (stale) return;
        setCourse(d.course);
        // Owners aren't enrolled, so the progress endpoint would 403 for them.
        const own = d.course.instructor?._id === user?.id;
        const p = own ? null : await api.progress(id).catch(() => null);
        if (!stale) setProgress(p);
      })
      .catch((e) => { if (!stale) setCourseErr(e.message); });
    return () => { stale = true; };
  }, [id, attempt, user?.id]);

  useEffect(() => {
    setLesson(null); setLessonErr(""); setToggleErr(""); setJustDone(false);
    if (!id || !lessonId) return;
    let stale = false;
    api.lesson(id, lessonId)
      .then((d) => { if (!stale) setLesson(d.lesson); })
      .catch((e) => { if (!stale) setLessonErr(e.message); });
    return () => { stale = true; };
  }, [id, lessonId, attempt]);

  // Remember where the learner stopped, per user and course (localStorage may be unavailable).
  const lastKey = `sn2_last_${user?.id}_${id}`;
  useEffect(() => {
    if (lessonId && course?.lessons.some((l) => l._id === lessonId))
      try { localStorage.setItem(lastKey, lessonId); } catch { /* ignore */ }
  }, [lessonId, course, lastKey]);

  // Move focus to the prompt so keyboard and screen-reader users land on the next step.
  useEffect(() => { if (justDone) upNextRef.current?.focus(); }, [justDone]);

  // ←/→ move between lessons; ignored while typing or with modifier keys.
  const lessonsNow = course?.lessons ?? [];
  const at = lessonsNow.findIndex((l) => l._id === lessonId);
  useEffect(() => {
    if (at < 0) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || t?.closest("input,textarea,select,[contenteditable]")) return;
      const dest = e.key === "ArrowLeft" ? lessonsNow[at - 1] : e.key === "ArrowRight" ? lessonsNow[at + 1] : undefined;
      if (dest) navigate(`/courses/${id}/learn/${dest._id}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [at, lessonsNow, id, navigate]);

  const retry = () => setAttempt((n) => n + 1);

  if (courseErr)
    return (
      <main className="mx-auto max-w-4xl px-5 py-16">
        <div role="alert" className="rounded-xl border border-edge bg-panel p-6">
          <p className="text-amber">{courseErr}</p>
          <div className="mt-4 flex items-center gap-4">
            <button onClick={retry} className="rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark">Retry</button>
            <Link to={`/courses/${id}`} className="text-sm text-cream hover:text-amber">← Back to course</Link>
          </div>
        </div>
      </main>
    );
  if (!course || progress === undefined) return <main className="mx-auto max-w-4xl px-5 py-16">Loading…</main>;

  const lessons = course.lessons;
  if (lessons.length === 0)
    return (
      <main className="mx-auto max-w-4xl px-5 py-16">
        <p>This course has no lessons yet.</p>
        <Link to={`/courses/${course._id}`} className="mt-4 inline-block text-sm text-cream hover:text-amber">← Back to course</Link>
      </main>
    );

  if (!lessonId) {
    let saved: string | null = null;
    try { saved = localStorage.getItem(lastKey); } catch { /* ignore */ }
    const next = lessons.find((l) => l._id === saved)
      ?? lessons.find((l) => !progress?.completedLessonIds.includes(l._id)) ?? lessons[0];
    return <Navigate to={`/courses/${course._id}/learn/${next._id}`} replace />;
  }

  const index = lessons.findIndex((l) => l._id === lessonId);
  const prev = index > 0 ? lessons[index - 1] : null;
  const next = index >= 0 && index < lessons.length - 1 ? lessons[index + 1] : null;
  const done = !!progress?.completedLessonIds.includes(lessonId);
  const to = (l: ApiLesson) => `/courses/${course._id}/learn/${l._id}`;

  async function onToggle() {
    setToggling(true); setToggleErr("");
    try {
      setProgress(await api.setLessonDone(course!._id, lessonId!, !done));
      setJustDone(!done);
    }
    catch (e) { setToggleErr((e as Error).message); }
    finally { setToggling(false); }
  }

  return (
    <main className="mx-auto grid max-w-5xl gap-8 px-5 py-10 md:grid-cols-[16rem_1fr]">
      <aside>
        <Link to={`/courses/${course._id}`} className="text-sm text-cream hover:text-amber">← {course.title}</Link>
        {progress && (
          <p className="mt-3 text-sm">{progress.completed} of {progress.total} done · {progress.percent}%</p>
        )}
        {progress && <Link to={`/courses/${course._id}/notes`} className="mt-1 inline-block text-sm text-cream hover:text-amber">My notes</Link>}
        {progress && <Link to={`/courses/${course._id}/questions${lessonId ? `?lesson=${lessonId}` : ""}`} className="mt-1 block text-sm text-cream hover:text-amber">Ask about this lesson</Link>}
        <nav aria-label="Lessons" className="mt-3">
          <ol className="space-y-1">
            {lessons.map((l, i) => (
              <li key={l._id}>
                <Link to={to(l)} aria-current={l._id === lessonId ? "page" : undefined}
                  className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                    l._id === lessonId ? "border-amber bg-panel text-cream" : "border-edge hover:text-cream"}`}>
                  <span className="flex-1">{i + 1}. {l.title}</span>
                  {progress?.completedLessonIds.includes(l._id) && <span aria-label="Completed" className="text-amber">✓</span>}
                </Link>
              </li>
            ))}
          </ol>
        </nav>
      </aside>

      <section>
        {index === -1 ? (
          <div role="alert" className="rounded-xl border border-edge bg-panel p-6">
            <p className="text-amber">Lesson not found.</p>
            <Link to={`/courses/${course._id}/learn`} className="mt-3 inline-block text-sm text-cream hover:text-amber">Go to the first lesson</Link>
          </div>
        ) : lessonErr ? (
          <div role="alert" className="rounded-xl border border-edge bg-panel p-6">
            <p className="text-amber">{lessonErr}</p>
            <button onClick={retry} className="mt-4 rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark">Retry</button>
          </div>
        ) : !lesson ? (
          <p>Loading lesson…</p>
        ) : (
          <>
            <h1 className="text-2xl font-bold text-cream">{lesson.title}</h1>
            <p className="mt-1 text-sm">Lesson {index + 1} of {lessons.length} · {formatDuration(lesson.durationMin)}</p>
            <p className="mt-1 text-xs">Tip: use the ← and → keys to switch lessons.</p>
            {lesson.content
              ? <div className="mt-6 whitespace-pre-wrap leading-relaxed">{lesson.content}</div>
              : <p className="mt-6 text-sm">No written content for this lesson yet.</p>}
            {progress && (
              <button onClick={onToggle} disabled={toggling} aria-pressed={done}
                className="mt-8 rounded-xl border border-edge px-5 py-2 font-semibold text-cream hover:border-amber disabled:opacity-60">
                {done ? "✓ Completed — undo" : "Mark as done"}
              </button>
            )}
            {justDone && done && (
              <div role="status" className="mt-4 rounded-xl border border-amber bg-panel p-4 text-sm">
                {next ? (
                  <>
                    <p className="text-cream">Lesson done — nice work.</p>
                    <Link ref={upNextRef} to={to(next)} className="mt-2 inline-block font-semibold text-amber hover:underline">Up next: {next.title} →</Link>
                  </>
                ) : progress && progress.percent === 100 ? (
                  <>
                    <p className="font-semibold text-cream">🎉 Course complete — nice work!</p>
                    <Link ref={upNextRef} to={`/courses/${course._id}/certificate`} className="mt-2 inline-block font-semibold text-amber hover:underline">View your certificate</Link>
                  </>
                ) : (
                  <p className="text-cream">Last lesson done. Finish the lessons you skipped to complete the course.</p>
                )}
              </div>
            )}
            {progress && <LessonNote key={lessonId} courseId={course._id} lessonId={lessonId} />}
            {isOwner && <p className="mt-6 text-sm">Previewing as the instructor — progress isn't tracked.</p>}
            {toggleErr && <p role="alert" className="mt-2 text-sm text-amber">{toggleErr}</p>}
          </>
        )}
        <div className="mt-8 flex justify-between border-t border-edge pt-4 text-sm">
          {prev ? <Link to={to(prev)} className="text-cream hover:text-amber">← Previous: {prev.title}</Link> : <span />}
          {next ? <Link to={to(next)} className="text-cream hover:text-amber">Next: {next.title} →</Link> : <span />}
        </div>
      </section>
    </main>
  );
}
