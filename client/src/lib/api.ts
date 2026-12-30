// Split deploys (client on Netlify, API on Render) point this at the API's
// public URL via VITE_API_URL — baked in at build time by Vite. Unset OR
// empty falls back to the same-origin path the dev proxy serves. `||` rather
// than `??` on purpose: copying client/.env.example leaves the var defined
// but empty, and a "" base would send requests to fetch("/courses").
const BASE = import.meta.env.VITE_API_URL || "/api/v2";

export interface EnrolledCourse { _id: string; title: string; price: number; thumbnailColor: string }

export interface ApiUser {
  id: string; name: string; email: string; role: "student" | "instructor";
  /** Always present — signup, login and /me all return the same user shape. */
  enrolledCourses: EnrolledCourse[];
}
/** _id lets the client target a lesson for edit/delete/reorder. */
export interface ApiLesson {
  _id: string; title: string; durationMin: number;
  /** Lesson body. Only the owner's course payload and GET lesson include it. */
  content?: string;
}

/** Owner-only stats for one course (currently enrolled learners only). */
export interface CourseAnalytics {
  enrolled: number; completed: number; completionRate: number;
  lessons: { _id: string; title: string; completed: number; percent: number }[];
  reviews: { average: number; count: number; histogram: { rating: number; count: number }[] };
  /** Length of the `enrolments` series: 7, 30 or 90. */
  days: number;
  /** Last `days` UTC days, oldest first, zero-filled. */
  enrolments: { date: string; count: number }[];
  /** Enrolments in the same-length window just before the series. */
  previousTotal: number;
  /** Enrolments from before timestamps existed — not placed on any day. */
  undated: number;
}

/** One enrolled learner as the instructor sees them — never includes an email. */
export interface InstructorOverview {
  courses: { total: number; published: number; draft: number };
  students: number;
  reviews: number;
  averageRating: number | null;
  needsReply: number;
}

/** Public instructor profile — aggregates over published courses, never an email. */
export interface InstructorProfile {
  _id: string; name: string; joinedAt: string;
  courses: number; students: number; reviews: number; averageRating: number | null;
}

export interface RosterRow {
  name: string; enrolledAt: string | null; completed: number; total: number; percent: number; completedAt: string | null; lastActiveAt: string | null;
}
export type RosterSort = "name" | "progress" | "enrolled" | "activity";
export interface RosterPage { roster: RosterRow[]; page: number; total: number; enrolled: number; hasMore: boolean }

export interface ApiCourse {
  _id: string; title: string; description: string; price: number; thumbnailColor: string;
  instructor?: { _id?: string; name: string };
  /** populate() always includes _id — the edit form needs it to preselect the dropdown. */
  category?: { _id: string; name: string };
  lessons: ApiLesson[];
  /** Enrolled-user count. The server never sends the raw student ObjectIds. */
  studentCount: number;
  /** Present on the catalog list only; count 0 means "no reviews yet". */
  rating?: { average: number; count: number };
  /** The server has sent this since the draft/publish flow landed — the
   * instructor dashboard needs it for the draft/published badge. */
  status: "draft" | "published";
}

/** Learner progress for one course; the server recomputes it on every call. */
export interface ApiNote { lessonId: string; text: string; updatedAt: string }
export type NotesSort = "newest" | "oldest" | "course";
export interface SearchedNote extends ApiNote { courseId: string; courseTitle: string; lessonTitle: string }

export interface NotesPage {
  notes: SearchedNote[]; page: number; total: number; hasMore: boolean; courses: { _id: string; title: string }[];
}

export interface Progress {
  completedLessonIds: string[]; completed: number; total: number; percent: number;
  /** ISO time the learner first reached 100%; null if unfinished or finished before this was tracked. */
  completedAt?: string | null;
}

export interface ApiReview {
  _id: string; rating: number; comment: string; createdAt: string; user: { _id: string; name: string };
  reply?: { text: string; at: string } | null;
}
export interface InboxReview extends ApiReview { course: { _id: string; title: string } }
export interface ReviewInbox { reviews: InboxReview[]; page: number; total: number; needsReply: number; hasMore: boolean }
/** Rating summary comes with every reviews response; `mine` is the caller's own review. */
export interface ReviewSummary { average: number; count: number }
export interface ReviewList extends ReviewSummary { reviews: ApiReview[]; mine: ApiReview | null; page?: number; hasMore?: boolean }

export interface ApiAnnouncement { _id: string; title: string; body: string; createdAt: string }
export interface FeedAnnouncement extends ApiAnnouncement { course: { _id: string; title: string }; unread: boolean }
export interface AnnouncementFeed { announcements: FeedAnnouncement[]; page: number; total: number; hasMore: boolean }
export interface ApiQuestion {
  _id: string; body: string; createdAt: string; author: { name: string }; mine: boolean;
  lesson: { _id: string; title: string } | null; answer: { text: string; at: string } | null;
}
export interface QuestionList {
  questions: ApiQuestion[]; lessons: { _id: string; title: string }[]; isOwner: boolean;
  unanswered: number; page: number; total: number; hasMore: boolean;
}
export interface InboxQuestion extends ApiQuestion { course: { _id: string; title: string } }
export interface QuestionInbox { questions: InboxQuestion[]; unanswered: number; page: number; total: number; hasMore: boolean }
export interface AnnouncementList { announcements: ApiAnnouncement[]; page: number; total: number; hasMore: boolean }

/** Body for POST /courses — the server's required create fields. */
export interface CoursePayload {
  title: string;
  description: string;
  /** Category ObjectId — must reference an existing category (server 400s otherwise). */
  category: string;
  price: number;
  thumbnailColor?: string;
}

/** PATCH /courses/:id accepts any subset, plus the publish switch. */
export type CourseUpdate = Partial<CoursePayload & { status: "draft" | "published" }>;

/** Body for lesson create/edit. durationMin is optional — the server defaults it to 0. */
export interface LessonPayload {
  title: string;
  durationMin?: number;
  content?: string;
}

/** Fired by request() when the server rejects the stored token. */
export const SESSION_EXPIRED = "sn2:session-expired";

export function getToken() { return localStorage.getItem("sn2_token"); }
export function setToken(t: string | null) {
  if (t) localStorage.setItem("sn2_token", t); else localStorage.removeItem("sn2_token");
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  // A 401 on a token-bearing call means the token expired or was revoked
  // (optionalAuth never 401s). Login/signup 401s are wrong credentials, not this.
  if (res.status === 401 && token && !path.startsWith("/auth/login") && !path.startsWith("/auth/signup")) {
    setToken(null);
    window.dispatchEvent(new Event(SESSION_EXPIRED));
  }
  const data = await res.json().catch(() => ({ success: false, message: "Bad response" }));
  if (!res.ok || data.success === false) throw new Error(data.message || `Request failed (${res.status})`);
  return data as T;
}

/** An instructor-owned category; `courseCount` is only present on the /mine list. */
export interface MyCategory { _id: string; name: string; description: string; courseCount?: number }

export const api = {
  signup: (body: { name: string; email: string; password: string; role: string }) =>
    request<{ token: string; user: ApiUser }>("/auth/signup", { method: "POST", body: JSON.stringify(body) }),
  login: (body: { email: string; password: string }) =>
    request<{ token: string; user: ApiUser }>("/auth/login", { method: "POST", body: JSON.stringify(body) }),
  me: () => request<{ user: ApiUser }>("/auth/me"),
  updateProfile: (body: { name: string }) =>
    request<{ user: ApiUser }>("/auth/me", { method: "PATCH", body: JSON.stringify(body) }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    request<{ message: string }>("/auth/password", { method: "PUT", body: JSON.stringify(body) }),
  deleteAccount: (body: { password: string }) =>
    request<{ message: string }>("/auth/me", { method: "DELETE", body: JSON.stringify(body) }),
  courses: (q = "") =>
    request<{ courses: ApiCourse[]; page?: number; total?: number; hasMore?: boolean }>(`/courses${q}`),
  course: (id: string) => request<{ course: ApiCourse }>(`/courses/${id}`),
  instructor: (id: string) => request<{ instructor: InstructorProfile }>(`/instructors/${id}`),
  categories: () => request<{ categories: { _id: string; name: string }[] }>("/categories"),
  myCategories: () => request<{ categories: MyCategory[] }>("/categories/mine"),
  createCategory: (body: { name: string; description?: string }) =>
    request<{ category: MyCategory }>("/categories", { method: "POST", body: JSON.stringify(body) }),
  updateCategory: (id: string, body: { name?: string; description?: string }) =>
    request<{ category: MyCategory }>(`/categories/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteCategory: (id: string) => request<{ message: string }>(`/categories/${id}`, { method: "DELETE" }),
  enroll: (id: string) => request<{ message: string }>(`/courses/${id}/enroll`, { method: "POST" }),
  unenroll: (id: string) => request<{ message: string }>(`/courses/${id}/enroll`, { method: "DELETE" }),
  lesson: (courseId: string, lessonId: string) =>
    request<{ lesson: ApiLesson }>(`/courses/${courseId}/lessons/${lessonId}`),
  progress: (id: string) => request<Progress>(`/courses/${id}/progress`),
  myProgress: () =>
    request<{ progress: Record<string, Pick<Progress, "completed" | "total" | "percent">> }>("/courses/progress/mine"),
  setLessonDone: (courseId: string, lessonId: string, done: boolean) =>
    request<Progress>(`/courses/${courseId}/lessons/${lessonId}/complete`, { method: done ? "PUT" : "DELETE" }),
  notes: (courseId: string) =>
    request<{ notes: (ApiNote & { lessonTitle: string })[] }>(`/courses/${courseId}/notes`),
  searchNotes: (q: string, course = "", sort: NotesSort = "newest", page = 1) =>
    request<NotesPage>(`/notes?${new URLSearchParams({ q, course, sort, ...(page > 1 && { page: String(page) }) })}`),
  note: (courseId: string, lessonId: string) =>
    request<{ note: ApiNote | null }>(`/courses/${courseId}/lessons/${lessonId}/note`),
  saveNote: (courseId: string, lessonId: string, text: string) =>
    request<{ note: ApiNote }>(`/courses/${courseId}/lessons/${lessonId}/note`, { method: "PUT", body: JSON.stringify({ text }) }),
  deleteNote: (courseId: string, lessonId: string) =>
    request<{ success: true }>(`/courses/${courseId}/lessons/${lessonId}/note`, { method: "DELETE" }),
  wishlist: () => request<{ courses: ApiCourse[] }>("/courses/wishlist/mine"),
  saveCourse: (id: string) => request<{ saved: boolean }>(`/courses/${id}/wishlist`, { method: "PUT" }),
  unsaveCourse: (id: string) => request<{ saved: boolean }>(`/courses/${id}/wishlist`, { method: "DELETE" }),
  reviews: (id: string, page = 1) => request<ReviewList>(`/courses/${id}/reviews${page > 1 ? `?page=${page}` : ""}`),
  saveReview: (id: string, body: { rating: number; comment: string }) =>
    request<ReviewSummary & { review: ApiReview }>(`/courses/${id}/reviews`, { method: "PUT", body: JSON.stringify(body) }),
  reviewInbox: (o: { needsReply?: boolean; page?: number } = {}) => {
    const qs = new URLSearchParams();
    if (o.needsReply) qs.set("filter", "needs-reply");
    if (o.page && o.page > 1) qs.set("page", String(o.page));
    return request<ReviewInbox>(`/courses/reviews/inbox${qs.size ? `?${qs}` : ""}`);
  },
  replyToReview: (id: string, reviewId: string, text: string) =>
    request<{ review: ApiReview }>(`/courses/${id}/reviews/${reviewId}/reply`, { method: "PUT", body: JSON.stringify({ text }) }),
  deleteReply: (id: string, reviewId: string) =>
    request<{ review: ApiReview }>(`/courses/${id}/reviews/${reviewId}/reply`, { method: "DELETE" }),
  deleteReview: (id: string) => request<ReviewSummary>(`/courses/${id}/reviews`, { method: "DELETE" }),

  openQuestions: () => request<{ open: Record<string, number> }>("/courses/questions/open"),
  answeredQuestions: () => request<{ answered: Record<string, number> }>("/courses/questions/answered"),
  markQuestionsSeen: (id: string) => request<{ success: true }>(`/courses/${id}/questions/seen`, { method: "PUT" }),
  announcements: (id: string, page = 1) =>
    request<AnnouncementList>(`/courses/${id}/announcements${page > 1 ? `?page=${page}` : ""}`),
  markAnnouncementsSeen: (id: string) => request<{ success: true }>(`/courses/${id}/announcements/seen`, { method: "PUT" }),
  unreadAnnouncements: () => request<{ unread: Record<string, number> }>("/courses/announcements/unread"),
  announcementFeed: (page = 1) =>
    request<AnnouncementFeed>(`/courses/announcements/feed${page > 1 ? `?page=${page}` : ""}`),
  postAnnouncement: (id: string, body: { title: string; body: string }) =>
    request<{ announcement: ApiAnnouncement }>(`/courses/${id}/announcements`, { method: "POST", body: JSON.stringify(body) }),
  deleteAnnouncement: (id: string, announcementId: string) =>
    request<{ success: true }>(`/courses/${id}/announcements/${announcementId}`, { method: "DELETE" }),

  questions: (id: string, o: { page?: number; unanswered?: boolean; mine?: boolean } = {}) => {
    const p = new URLSearchParams();
    if (o.page && o.page > 1) p.set("page", String(o.page));
    if (o.unanswered) p.set("unanswered", "1");
    if (o.mine) p.set("mine", "1");
    const qs = p.toString();
    return request<QuestionList>(`/courses/${id}/questions${qs ? `?${qs}` : ""}`);
  },
  questionInbox: (o: { unanswered?: boolean; page?: number } = {}) => {
    const p = new URLSearchParams();
    if (o.page && o.page > 1) p.set("page", String(o.page));
    if (o.unanswered) p.set("unanswered", "1");
    const qs = p.toString();
    return request<QuestionInbox>(`/courses/questions/inbox${qs ? `?${qs}` : ""}`);
  },
  askQuestion: (id: string, body: { body: string; lessonId?: string }) =>
    request<{ question: ApiQuestion }>(`/courses/${id}/questions`, { method: "POST", body: JSON.stringify(body) }),
  deleteQuestion: (id: string, qid: string) => request<{ success: true }>(`/courses/${id}/questions/${qid}`, { method: "DELETE" }),
  answerQuestion: (id: string, qid: string, text: string) =>
    request<{ question: ApiQuestion }>(`/courses/${id}/questions/${qid}/answer`, { method: "PUT", body: JSON.stringify({ text }) }),
  deleteAnswer: (id: string, qid: string) => request<{ question: ApiQuestion }>(`/courses/${id}/questions/${qid}/answer`, { method: "DELETE" }),

  roster: (id: string, o: { q?: string; sort?: RosterSort; inactive?: number; page?: number; limit?: number } = {}) => {
    const p = new URLSearchParams();
    if (o.q) p.set("q", o.q);
    if (o.sort && o.sort !== "name") p.set("sort", o.sort);
    if (o.inactive) p.set("inactive", String(o.inactive));
    if (o.page && o.page > 1) p.set("page", String(o.page));
    if (o.limit) p.set("limit", String(o.limit));
    const qs = p.toString();
    return request<RosterPage>(`/courses/${id}/roster${qs ? `?${qs}` : ""}`);
  },
  analytics: (id: string, days = 30) => request<{ analytics: CourseAnalytics }>(`/courses/${id}/analytics?days=${days}`),

  // ——— Instructor course builder ———
  // All authenticated: request() already attaches the Bearer token, so these
  // stay plain one-liners like everything above.
  instructorOverview: () => request<{ overview: InstructorOverview }>("/courses/overview/mine"),
  myCourses: () => request<{ courses: ApiCourse[] }>("/courses/mine"),
  createCourse: (data: CoursePayload) =>
    request<{ course: ApiCourse }>("/courses", { method: "POST", body: JSON.stringify(data) }),
  updateCourse: (id: string, patch: CourseUpdate) =>
    request<{ course: ApiCourse }>(`/courses/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  duplicateCourse: (id: string) =>
    request<{ course: ApiCourse }>(`/courses/${id}/duplicate`, { method: "POST" }),
  bulkSetStatus: (ids: string[], status: "draft" | "published") =>
    request<{ results: { id: string; ok: boolean; status?: string; message?: string }[] }>(
      "/courses/bulk/status", { method: "PATCH", body: JSON.stringify({ ids, status }) }),
  deleteCourse: (id: string) =>
    request<{ message: string }>(`/courses/${id}`, { method: "DELETE" }),
  addLesson: (courseId: string, data: LessonPayload) =>
    request<{ lesson: ApiLesson }>(`/courses/${courseId}/lessons`, { method: "POST", body: JSON.stringify(data) }),
  updateLesson: (courseId: string, lessonId: string, data: Partial<LessonPayload>) =>
    request<{ lesson: ApiLesson }>(`/courses/${courseId}/lessons/${lessonId}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteLesson: (courseId: string, lessonId: string) =>
    request<{ lessons: ApiLesson[] }>(`/courses/${courseId}/lessons/${lessonId}`, { method: "DELETE" }),
  reorderLessons: (courseId: string, order: string[]) =>
    request<{ lessons: ApiLesson[] }>(`/courses/${courseId}/lessons/reorder`, { method: "PATCH", body: JSON.stringify({ order }) }),
};
