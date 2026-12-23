import { useEffect, useState } from "react";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { api, ApiCourse } from "../lib/api";
import CourseCard from "../components/CourseCard";

export default function Catalog() {
  useDocumentTitle("Catalog");
  const [courses, setCourses] = useState<ApiCourse[]>([]);
  const [cats, setCats] = useState<{ _id: string; name: string }[]>([]);
  const [cat, setCat] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { api.categories().then((d) => setCats(d.categories)).catch(() => {}); }, []);

  // Only the settled term hits the API; the input stays responsive on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    // Cleanup flags a superseded request so a slow, older response can't overwrite a newer one.
    let stale = false;
    setState("loading");
    const q = new URLSearchParams();
    if (cat) q.set("category", cat);
    if (query) q.set("search", query);
    api.courses(q.toString() ? `?${q}` : "")
      .then((d) => { if (!stale) { setCourses(d.courses); setState("ok"); } })
      .catch((e) => { if (!stale) { setErr(e.message); setState("error"); } });
    return () => { stale = true; };
  }, [cat, query, attempt]);

  return (
    <main className="mx-auto max-w-6xl px-5 py-12">
      <h1 className="text-3xl font-bold text-cream">Catalog</h1>
      <div className="mt-6 flex flex-wrap gap-3">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search courses…" aria-label="Search courses"
          className="w-64 rounded-xl border border-edge bg-panel px-4 py-2.5 text-cream outline-none focus:border-amber" />
        <select aria-label="Category" value={cat} onChange={(e) => setCat(e.target.value)}
          className="rounded-xl border border-edge bg-panel px-4 py-2.5 text-cream outline-none focus:border-amber">
          <option value="">All categories</option>
          {cats.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
        </select>
      </div>

      {state === "loading" && <p className="mt-10">Loading courses…</p>}
      {state === "error" && (
        <div className="mt-10 rounded-xl border border-edge bg-panel p-6 text-sm">
          <p className="text-red-400">Couldn't load courses: {err}</p>
          <p className="mt-2">Is the API running and seeded? <code className="text-amber">cd server && npm run dev</code> then <code className="text-amber">npm run seed</code>.</p>
          <button onClick={() => setAttempt((n) => n + 1)}
            className="mt-4 rounded-xl bg-amber px-4 py-2 text-sm font-semibold text-ink hover:bg-amber-dark">
            Retry
          </button>
        </div>
      )}
      {state === "ok" && (
        courses.length === 0
          ? (cat || query)
            ? <div className="mt-10">
                <p>No courses match your filters.</p>
                <button onClick={() => { setSearch(""); setQuery(""); setCat(""); }}
                  className="mt-4 rounded-xl border border-edge px-4 py-2 text-sm font-semibold text-cream hover:border-amber">
                  Clear filters
                </button>
              </div>
            : <p className="mt-10">No courses match. Run <code className="text-amber">npm run seed</code> in <code>server/</code> for demo data.</p>
          : <>
              <p role="status" className="mt-6 text-sm">{courses.length} {courses.length === 1 ? "course" : "courses"}</p>
              <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {courses.map((c) => <CourseCard key={c._id} course={c} />)}
              </div>
            </>
      )}
    </main>
  );
}
