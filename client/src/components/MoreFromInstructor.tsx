import { useEffect, useState } from "react";
import { api, ApiCourse } from "../lib/api";
import CourseCard from "./CourseCard";

/**
 * Other published courses by the same instructor. Secondary content: while
 * loading, on failure, or with nothing to show, it renders nothing at all.
 */
export default function MoreFromInstructor({ instructorId, instructorName, excludeId }: {
  instructorId: string; instructorName?: string; excludeId: string;
}) {
  const [courses, setCourses] = useState<ApiCourse[]>([]);

  useEffect(() => {
    setCourses([]);
    let stale = false;
    api.courses(`?instructor=${instructorId}&exclude=${excludeId}&limit=3`)
      .then((d) => { if (!stale) setCourses(d.courses); })
      .catch(() => {});
    return () => { stale = true; };
  }, [instructorId, excludeId]);

  if (courses.length === 0) return null;
  return (
    <section aria-labelledby="more-from" className="mt-14">
      <h2 id="more-from" className="text-xl font-bold text-cream">More from {instructorName ?? "this instructor"}</h2>
      <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {courses.map((c) => <CourseCard key={c._id} course={c} />)}
      </div>
    </section>
  );
}
