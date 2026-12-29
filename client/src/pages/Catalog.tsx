import { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { useSearchParams } from "react-router-dom";
import { useDocumentTitle } from "../lib/useDocumentTitle";
import { api, ApiCourse } from "../lib/api";
import CourseCard from "../components/CourseCard";
import type { RootState } from "../store/store";

const PAGE_SIZE = 12; // matches the server default

export default function Catalog() {
  useDocumentTitle("Catalog");
  const [courses, setCourses] = useState<ApiCourse[]>([]);
  const [cats, setCats] = useState<{ _id: string; name: string }[]>([]);
  // Filters and the number of loaded pages live in the URL, so reload and Back restore the view.
  const [sp, setSp] = useSearchParams();
  const [cat, setCat] = useState(sp.get("category") ?? "");
  const [search, setSearch] = useState(sp.get("search") ?? "");
  const [query, setQuery] = useState((sp.get("search") ?? "").trim());
  const [sort, setSort] = useState(sp.get("sort") === "rating" ? "rating" : "newest");
  const [price, setPrice] = useState(["free", "paid"].includes(sp.get("price") ?? "") ? sp.get("price")! : "");
  // Max price: raw input vs the settled whole-rupee value that hits the API.
  const initMax = /^\d{1,9}$/.test(sp.get("maxPrice") ?? "") ? sp.get("maxPrice")! : "";
  const initMin = /^\d{1,9}$/.test(sp.get("minPrice") ?? "") ? sp.get("minPrice")! : "";
  const [minRaw, setMinRaw] = useState(initMin);
  const [minPrice, setMinPrice] = useState(initMin);
  const [maxRaw, setMaxRaw] = useState(initMax);
  const [maxPrice, setMaxPrice] = useState(initMax);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [err, setErr] = useState("");
  const [attempt, setAttempt] = useState(0);
  // Pagination: the main effect loads page 1; "Load more" appends further pages.
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState<number | undefined>();
  const [hasMore, setHasMore] = useState(false);
  const [more, setMore] = useState<"idle" | "loading" | "error">("idle");
  // Bumped whenever page 1 is refetched, so a slow "Load more" for old filters is dropped.
  const generation = useRef(0);
  // Pages to restore on the first load (from ?page=N), fetched as one bigger page 1.
  // Capped at 4 x PAGE_SIZE so it stays under the server's limit cap of 50.
  const restore = useRef(Math.min(Math.max(parseInt(sp.get("page") ?? "1", 10) || 1, 1), 4));

  const params = (p: number) => {
    const q = new URLSearchParams();
    if (cat) q.set("category", cat);
    if (query) q.set("search", query);
    if (sort !== "newest") q.set("sort", sort);
    if (price) q.set("price", price);
    if (minPrice) q.set("minPrice", minPrice);
    if (maxPrice) q.set("maxPrice", maxPrice);
    if (p > 1) q.set("page", String(p));
    if (p === 1 && restore.current > 1) q.set("limit", String(restore.current * PAGE_SIZE));
    return q.toString() ? `?${q}` : "";
  };

  useEffect(() => { api.categories().then((d) => setCats(d.categories)).catch(() => {}); }, []);

  // Only the settled term hits the API; the input stays responsive on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);
  useEffect(() => {
    const t = setTimeout(() => setMinPrice(/^\d{1,9}$/.test(minRaw.trim()) ? String(Number(minRaw.trim())) : ""), 300);
    return () => clearTimeout(t);
  }, [minRaw]);
  useEffect(() => {
    const t = setTimeout(() => setMaxPrice(/^\d{1,9}$/.test(maxRaw.trim()) ? String(Number(maxRaw.trim())) : ""), 300);
    return () => clearTimeout(t);
  }, [maxRaw]);

  useEffect(() => {
    // Cleanup flags a superseded request so a slow, older response can't overwrite a newer one.
    let stale = false;
    generation.current++;
    setState("loading");
    setMore("idle");
    api.courses(params(1))
      .then((d) => {
        if (stale) return;
        setCourses(d.courses); setPage(restore.current); restore.current = 1; setTotal(d.total); setHasMore(!!d.hasMore); setState("ok");
      })
      .catch((e) => { if (!stale) { setErr(e.message); setState("error"); } });
    return () => { stale = true; };
  }, [cat, query, sort, price, minPrice, maxPrice, attempt]);

  // Mirror the settled view into the URL (replace: no history entry per keystroke or page).
  useEffect(() => {
    if (state !== "ok") return;
    const q = new URLSearchParams();
    if (cat) q.set("category", cat);
    if (query) q.set("search", query);
    if (sort !== "newest") q.set("sort", sort);
    if (price) q.set("price", price);
    if (minPrice) q.set("minPrice", minPrice);
    if (maxPrice) q.set("maxPrice", maxPrice);
    if (page > 1) q.set("page", String(page));
    if (q.toString() !== sp.toString()) setSp(q, { replace: true });
  }, [state, cat, query, sort, price, minPrice, maxPrice, page]);

  // Heart state: signed-in users who can still save a course (not enrolled, not the owner).
  const user = useSelector((s: RootState) => s.auth.user);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [saveErr, setSaveErr] = useState("");
  const [pending, setPending] = useState<Set<string>>(new Set());
  useEffect(() => {
    setSaved(new Set());
    if (!user) return;
    let stale = false;
    api.wishlist().then((d) => { if (!stale) setSaved(new Set(d.courses.map((c) => c._id))); }).catch(() => {});
    return () => { stale = true; };
  }, [user?.id]);
  const canSave = (c: ApiCourse) =>
    !!user && c.instructor?._id !== user.id && !user.enrolledCourses.some((e) => (typeof e === "string" ? e : e._id) === c._id);
  const toggleSave = async (id: string) => {
    if (pending.has(id)) return;
    const was = saved.has(id);
    setPending((p) => new Set(p).add(id));
    setSaveErr("");
    try {
      await (was ? api.unsaveCourse(id) : api.saveCourse(id));
      setSaved((s) => { const n = new Set(s); was ? n.delete(id) : n.add(id); return n; });
    } catch (e) {
      setSaveErr((e as Error).message);
    } finally {
      setPending((p) => { const n = new Set(p); n.delete(id); return n; });
    }
  };

  const loadMore = () => {
    const gen = generation.current;
    setMore("loading");
    api.courses(params(page + 1))
      .then((d) => {
        if (gen !== generation.current) return;
        // De-dupe by id: a course published meanwhile shifts later pages by one.
        setCourses((prev) => {
          const seen = new Set(prev.map((c) => c._id));
          return [...prev, ...d.courses.filter((c) => !seen.has(c._id))];
        });
        setPage(page + 1); setTotal(d.total); setHasMore(!!d.hasMore); setMore("idle");
      })
      .catch(() => { if (gen === generation.current) setMore("error"); });
  };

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
        <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}
          className="rounded-xl border border-edge bg-panel px-4 py-2.5 text-cream outline-none focus:border-amber">
          <option value="newest">Newest</option>
          <option value="rating">Top rated</option>
        </select>
        <select aria-label="Price" value={price} onChange={(e) => setPrice(e.target.value)}
          className="rounded-xl border border-edge bg-panel px-4 py-2.5 text-cream outline-none focus:border-amber">
          <option value="">Any price</option>
          <option value="free">Free</option>
          <option value="paid">Paid</option>
        </select>
        <input type="number" min={0} step={1} inputMode="numeric" value={minRaw} onChange={(e) => setMinRaw(e.target.value)}
          placeholder="Min price (₹)" aria-label="Min price"
          className="w-40 rounded-xl border border-edge bg-panel px-4 py-2.5 text-cream outline-none focus:border-amber" />
        <input type="number" min={0} step={1} inputMode="numeric" value={maxRaw} onChange={(e) => setMaxRaw(e.target.value)}
          placeholder="Max price (₹)" aria-label="Max price"
          className="w-40 rounded-xl border border-edge bg-panel px-4 py-2.5 text-cream outline-none focus:border-amber" />
      </div>

      {minPrice && maxPrice && Number(minPrice) > Number(maxPrice) && (
        <p role="alert" className="mt-3 text-sm text-amber">Min price is higher than max price, so nothing can match.</p>
      )}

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
          ? (cat || query || price || minPrice || maxPrice)
            ? <div className="mt-10">
                <p>No courses match your filters.</p>
                <button onClick={() => { setSearch(""); setQuery(""); setCat(""); setPrice(""); setMinRaw(""); setMinPrice(""); setMaxRaw(""); setMaxPrice(""); }}
                  className="mt-4 rounded-xl border border-edge px-4 py-2 text-sm font-semibold text-cream hover:border-amber">
                  Clear filters
                </button>
              </div>
            : <p className="mt-10">No courses match. Run <code className="text-amber">npm run seed</code> in <code>server/</code> for demo data.</p>
          : <>
              <p role="status" className="mt-6 text-sm">
                {hasMore && total
                  ? `Showing ${courses.length} of ${total} courses`
                  : `${total ?? courses.length} ${(total ?? courses.length) === 1 ? "course" : "courses"}`}
              </p>
              {saveErr && <p role="alert" className="mt-3 text-sm text-red-400">Couldn't update your saved courses: {saveErr}</p>}
              <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {courses.map((c) => <CourseCard key={c._id} course={c}
                  saved={canSave(c) ? saved.has(c._id) : undefined}
                  onToggleSave={canSave(c) ? () => toggleSave(c._id) : undefined} />)}
              </div>
              {more === "error" && (
                <p role="alert" className="mt-6 text-sm text-red-400">Couldn't load more courses.</p>
              )}
              {hasMore && (
                <button onClick={loadMore} disabled={more === "loading"}
                  className="mt-6 rounded-xl border border-edge px-5 py-2.5 text-sm font-semibold text-cream hover:border-amber disabled:opacity-60">
                  {more === "loading" ? "Loading…" : more === "error" ? "Try again" : "Load more"}
                </button>
              )}
            </>
      )}
    </main>
  );
}
