<h1 align="center">StudyNotion v2 🎓</h1>
<p align="center"><b>Learn. Build. Ship.</b> — an ed-tech platform rebuilt from an empty folder.</p>

---

## The story

I originally built StudyNotion while learning full-stack development through the CodeHelp (Love Babbar) MERN course, together with a team of four. **v2 is my ground-up rebuild**: new repo, new architecture, new stack — every file written from scratch, no code carried over.

**v1 → v2:**

| | v1 (course project) | v2 (this repo) |
|---|---|---|
| Frontend | CRA + JavaScript | **Vite + React 18 + TypeScript** |
| State | Redux | **Redux Toolkit** (typed slices/thunks) |
| Backend | Express + JS | **Express + TypeScript**, layered (routes → controllers → models) |
| Auth | JWT | JWT + role guards (student / instructor), typed middleware |
| API | mixed conventions | consistent `/api/v2/*`, central error handling, async wrappers |

## Stack

React 18 · TypeScript · Vite · Tailwind CSS · Redux Toolkit · React Router · Express · MongoDB (Mongoose) · JWT

## Features (today)

- 🔐 Auth — signup/login with hashed passwords, JWT sessions, role-based access (student/instructor)
- 📚 Catalog — courses with category filter, price filter (free/paid/min/max price), search, a save heart on each card and "Load more" pagination, powered by query params
- 📄 Course pages — lessons, duration, instructor, enrollment, per-lesson completion with a progress bar (also on dashboard cards)
- 🧑‍🎓 Dashboard — profile + enrolled courses (instructors: their courses with student counts)
- ▶️ Course player — enrolled learners (and the owner, as a preview) read lessons one by one with previous/next navigation and a done toggle
- 📝 Lesson notes — private per-lesson notes in the player, plus a "My notes" page per course and a `/notes` search across all courses (filter by course, sort by edit time or course order)
- 🚪 Unenroll — leave a course; progress and notes are kept if you re-enroll. Notes download as Markdown
- ♡ Wishlist — save courses for later from the course page; the dashboard lists them with a Remove button
- ⚙️ Account settings — edit your name and change your password (current password required)
- 🏷️ Category management — instructors add, rename and delete the categories they created (delete blocked while courses use one)
- 🧑‍🏫 Course builder — instructors create/edit courses, manage and reorder lessons, publish or unpublish
- 💬 Review replies — the course owner can answer each review once; the reply shows publicly under it
- 📑 Duplicate course — instructors copy a course (lessons included) into a new draft from the dashboard
- 📬 Review inbox — instructors see reviews across all their published courses, filter the ones without a reply and answer inline
- 🧮 Instructor overview — dashboard strip with distinct students, average rating, reviews awaiting a reply and published/draft counts
- 📤 Roster CSV export — download the (filtered) student list; cells are formula-injection-safe
- ☑️ Bulk publish / unpublish — select dashboard cards, one action, per-course result summary (`PATCH /courses/bulk/status`); analytics page exports a CSV
- 🪪 Instructor profile — public `/instructors/:id` page with member-since, published-course stats, average rating and the instructor's courses; linked from the course byline
- 📊 Instructor analytics — per course: enrolled, finishers, completion per lesson, rating histogram, enrolment trend over 7 / 30 / 90 days with a previous-period comparison
- 👥 Student roster — per course: name, enrolment date, progress, last activity and completion date (no emails), with name search, sorting (incl. quietest first), a "stalled 14+ days" filter and paging
- ❓ Course Q&A — enrolled learners ask questions (optionally about one lesson); the instructor answers, edits or removes answers, and filters to unanswered; a cross-course questions inbox for instructors and an "Ask about this lesson" link in the player
- 📣 Unread announcements — enrolled learners see a "N new announcements" badge on dashboard cards until they open the course's announcements; an Updates page merges announcements from all enrolled courses
- 🌱 Seed script — demo instructor + student, categories and courses in one command

See [ROADMAP.md](./ROADMAP.md) for what's landing next — this repo is in active development.

## Run it locally

**Prereqs:** Node 18+, a free [MongoDB Atlas](https://www.mongodb.com/atlas) cluster.

```bash
# 1. API
cd server
cp .env.example .env        # fill MONGODB_URL and JWT_SECRET
npm install
npm run seed                # demo data — see "Demo credentials" below
npm run dev                 # http://localhost:4000

# 2. Web app (new terminal)
cd client
npm install
npm run dev                 # http://localhost:5173 (proxies /api to :4000)
```

## Demo credentials

`npm run seed` wipes existing data and creates two demo accounts:

| Role | Email | Password |
|---|---|---|
| Instructor | `instructor@demo.test` | `demo1234` |
| Student | `student@demo.test` | `demo1234` |

## Migration note

Upgrading from a pre-`status` deploy: courses created before the draft/published field have no `status` and won't appear in the catalog. Re-run `npm run seed`.

## Deployment

The client and API deploy separately — any static host + any Node host works.
The setup below is Netlify + Render, but nothing in the code depends on either.

**API — e.g. a [Render](https://render.com) web service:**

| Setting | Value |
|---|---|
| Root directory | `server/` |
| Build command | `npm install && npm run build` |
| Start command | `npm start` |
| Env vars | `MONGODB_URL` (Atlas string) · `JWT_SECRET` (`openssl rand -hex 32`) · `CORS_ORIGIN` (your client URL) · `NODE_ENV=production` |

The server **refuses to boot** outside dev/test if `MONGODB_URL` or `JWT_SECRET`
is missing — a failed deploy beats a silently broken one. `PORT` is read from
the environment, so hosts that inject it need no extra config.

**Client — e.g. [Netlify](https://www.netlify.com):**

| Setting | Value |
|---|---|
| Base directory | `client/` |
| Build command | `npm run build` |
| Publish directory | `client/dist` |
| Env vars | `VITE_API_URL` — the API's public URL incl. prefix, e.g. `https://<your-api>.onrender.com/api/v2` |

`VITE_API_URL` is baked in at **build time** (Vite static replacement), so
changing it means rebuilding, not just redeploying. Left unset, the client
calls the same-origin `/api/v2` — which is exactly what local dev's proxy
expects, so no `.env` is needed for development.

Multiple allowed origins (say, production + a preview URL) are supported —
comma-separated, no spaces around commas:
`CORS_ORIGIN=https://site.netlify.app,https://preview.example.com`

## API

All routes live under `/api/v2`. Every response is `{ success, ... }` or
`{ success: false, message }`. 🔒 = needs a `Bearer` token; 🧑‍🏫 = instructor role.
`/courses/:id` is the course id; static paths such as `/courses/mine` are matched first.

| Area | Endpoints |
| --- | --- |
| Health | `GET /health` |
| Auth & account | `POST /auth/signup` · `POST /auth/login` · 🔒 `GET/PATCH/DELETE /auth/me` · 🔒 `PUT /auth/password` |
| Categories | `GET /categories` · 🔒🧑‍🏫 `GET /categories/mine` · `POST /categories` · `PATCH/DELETE /categories/:id` |
| Catalog | `GET /courses` (`search`, `category`, `price`, `maxPrice`, `sort`, `instructor`, `exclude`, `page`, `limit`) · `GET /courses/:id` |
| Learner lists | 🔒 `GET /courses/progress/mine` · `GET /courses/wishlist/mine` |
| Enrolment | 🔒 `POST/DELETE /courses/:id/enroll` |
| Progress | 🔒 `GET /courses/:id/progress` · `PUT/DELETE /courses/:id/lessons/:lessonId/complete` · `GET /courses/:id/lessons/:lessonId` (player content) |
| Wishlist | 🔒 `PUT/DELETE /courses/:id/wishlist` |
| Notes | 🔒 `GET /notes` (`q`, `course`, `sort`) · `GET /courses/:id/notes` · `GET/PUT/DELETE /courses/:id/lessons/:lessonId/note` |
| Reviews | `GET /courses/:id/reviews` · 🔒 `PUT/DELETE /courses/:id/reviews` · 🔒🧑‍🏫 `PUT/DELETE /courses/:id/reviews/:reviewId/reply` · 🔒🧑‍🏫 `GET /courses/reviews/inbox` |
| Course builder | 🔒🧑‍🏫 `GET /courses/mine` · `POST /courses` · `PATCH/DELETE /courses/:id` · `POST /courses/:id/duplicate` · `PATCH /courses/bulk/status` |
| Lessons | 🔒🧑‍🏫 `POST /courses/:id/lessons` · `PATCH /courses/:id/lessons/reorder` · `PATCH/DELETE /courses/:id/lessons/:lessonId` |
| Instructor profile | `GET /instructors/:id` (public; name, join date, aggregates over published courses) |
| Q&A | 🔒 `GET/POST /courses/:id/questions` (ask: enrolled learners; `?unanswered=1`, `?mine=1`, paged) · `DELETE /courses/:id/questions/:questionId` (asker or owner) · `PUT/DELETE /courses/:id/questions/:questionId/answer` (🧑‍🏫 owner) · `GET /courses/questions/inbox` (🧑‍🏫 own courses, `?unanswered=1`) · `GET /courses/questions/open` (🧑‍🏫 unanswered count per course) · `GET /courses/questions/answered` + `PUT /courses/:id/questions/seen` (learner "answered" badges) |
| Announcements | 🔒 `GET/POST /courses/:id/announcements` (post: 🧑‍🏫 owner) · `DELETE /courses/:id/announcements/:announcementId` · `PUT /courses/:id/announcements/seen` · `GET /courses/announcements/unread` · `GET /courses/announcements/feed` |
| Instructor insight | 🔒🧑‍🏫 `GET /courses/overview/mine` · `GET /courses/:id/roster` · `GET /courses/:id/analytics` |

Certificates are rendered client-side from the progress and completion data
(`/courses/:id/certificate`); there is no certificate endpoint.

### Maintenance scripts

```bash
cd server
npm run seed                      # wipe + load demo data
npm run backfill -- --dry-run     # preview dating legacy enrolments/completions
npm run backfill                  # write the dates (idempotent; existing dates are never changed)
```

`backfill` gives rows that predate `User.enrollments` / `User.completions` the
earliest plausible date (never a later guess), so certificates and analytics stop
reporting them as undated.

## Tests

```bash
cd server && npm test     # 246 API tests — real routes against an in-memory MongoDB
cd client && npm test     # 333 tests — store, components, pages (Vitest + Testing Library)
```

The server suite boots a throwaway `mongodb-memory-server` per run and drives the
real Express app through `supertest`, so no `.env` or Atlas cluster is needed.
`npm run typecheck` in `server/` type-checks the tests alongside `src/`.

## Project structure

```
server/src
├── config/        env + db connection
├── models/        User · Category · Course · Review · Note
├── middleware/    auth (JWT + roles) · error handling
├── controllers/   auth · categories · courses (incl. lessons) · instructor profile
├── routes/        /api/v2/*
├── utils/         asyncHandler · jwt · backfill
├── app.ts         express app (exported for tests)
├── seed.ts        demo data
└── backfill.ts    date legacy enrolments/completions
server/tests       API integration tests

client/src
├── lib/           api (typed fetch layer) · format · csv · notesExport · useDocumentTitle
├── store/         Redux Toolkit (auth slice, session boot)
├── components/    Navbar · CourseCard · LessonEditor · LessonNote · Reviews · ErrorBoundary · ContinueLearning · ProtectedRoute · Footer
└── pages/         Landing · Login · Signup · Catalog · CourseDetails · Player · Notes · AllNotes · InstructorProfile · Account · Certificate · CourseForm · Dashboard · Analytics · Roster · ReviewInbox · Categories · NotFound
```

## Credits

Rebuild by [Adityaraj Singh](https://github.com/adityarajsingh-git). The original StudyNotion concept comes from the CodeHelp (Love Babbar) MERN course — v1 was built following that course with a team of four. v2 shares the idea, none of the code.

## License

[MIT](./LICENSE)
