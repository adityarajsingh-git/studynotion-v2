import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiCourse, InstructorProfile as Profile } from "../lib/api";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import CourseCard from "../components/CourseCard";

const PAGE_SIZE = 9;

/** Public page for one instructor: who they are, how their courses are rated, and the courses themselves. */
export default function InstructorProfile() {
  const { id } = useParams();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [courses, setCourses] = useState<ApiCourse[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [coursesErr, setCoursesErr] = useState("");
  const [loadingCourses, setLoadingCourses] = useState(true);
  useDocumentTitle(profile?.name ?? "Instructor");

  // Profile and first course page load together; the stale flag drops a superseded id.
  useEffect(() => {
    if (!id) return;
    let stale = false;
    setProfile(null); setNotFound(false); setErr(""); setCourses([]); setPage(1);
    setHasMore(false); setCoursesErr(""); setLoadingCourses(true);
    api.instructor(id)
      .then((d) => { if (!stale) setProfile(d.instructor); })
      .catch((e: Error) => { if (!stale) { if (/not found/i.test(e.message)) setNotFound(true); else setErr(e.message); } });
    api.courses(`?instructor=${id}&limit=${PAGE_SIZE}`)
      .then((d) => { if (!stale) { setCourses(d.courses); setHasMore(!!d.hasMore); } })
      .catch((e: Error) => { if (!stale) setCoursesErr(e.message); })
      .finally(() => { if (!stale) setLoadingCourses(false); });
    return () => { stale = true; };
  }, [id, attempt]);

  async function loadMore() {
    setLoadingCourses(true); setCoursesErr("");
    try {
      const d = await api.courses(`?instructor=${id}&limit=${PAGE_SIZE}&page=${page + 1}`);
      setCourses((c) => [...c, ...d.courses]); setPage(page + 1); setHasMore(!!d.hasMore);
    } catch (e) {
      setCoursesErr((e as Error).message);
    } finally {
      setLoadingCourses(false);
    }
  }

  if (notFound) return (
    <main className="mx-auto max-w-4xl px-5 py-12">
      <h1 className="text-2xl font-bold text-cream">Instructor not found</h1>
      <Link to="/courses" className="mt-4 inline-block text-sm text-cream hover:text-amber">← Back to catalog</Link>
    </main>
  );
  if (err) return (
    <main className="mx-auto max-w-4xl px-5 py-12">
      <p role="alert" className="text-red-400">{err}</p>
      <button onClick={() => setAttempt((a) => a + 1)} className="mt-4 rounded-xl border border-edge px-4 py-2 text-sm font-semibold text-cream hover:border-amber">Retry</button>
    </main>
  );
  if (!profile) return <main className="mx-auto max-w-4xl px-5 py-12">Loading…</main>;

  const since = new Date(profile.joinedAt).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
  const stats: [string, string][] = [
    ["Courses", String(profile.courses)],
    ["Learners", String(profile.students)],
    ["Rating", profile.averageRating === null ? "—" : `★ ${profile.averageRating} (${profile.reviews})`],
  ];

  return (
    <main className="mx-auto max-w-4xl px-5 py-12">
      <h1 className="text-3xl font-bold text-cream">{profile.name}</h1>
      <p className="mt-1 text-sm">Instructor · Member since {since}</p>
      <dl className="mt-6 grid grid-cols-3 gap-3">
        {stats.map(([label, value]) => (
          <div key={label} className="rounded-xl border border-edge bg-panel px-4 py-3">
            <dt className="text-xs uppercase tracking-wide">{label}</dt>
            <dd className="mt-1 text-lg font-bold text-cream">{value}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-10 text-xl font-bold text-cream">Courses</h2>
      {courses.length === 0 && loadingCourses && <p className="mt-4">Loading courses…</p>}
      {courses.length === 0 && !loadingCourses && !coursesErr && <p className="mt-4">No published courses yet.</p>}
      <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {courses.map((c) => <CourseCard key={c._id} course={c} />)}
      </div>
      {coursesErr && (
        <p role="alert" className="mt-4 text-red-400">
          {coursesErr}{" "}
          <button onClick={courses.length ? loadMore : () => setAttempt((a) => a + 1)} className="font-semibold underline">Try again</button>
        </p>
      )}
      {hasMore && !coursesErr && (
        <button onClick={loadMore} disabled={loadingCourses}
          className="mt-6 rounded-xl border border-edge px-5 py-2.5 text-sm font-semibold text-cream hover:border-amber disabled:opacity-60">
          {loadingCourses ? "Loading…" : "Load more"}
        </button>
      )}
    </main>
  );
}
