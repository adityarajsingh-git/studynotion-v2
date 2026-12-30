# StudyNotion v2 — Roadmap

Rebuilding in public, one commit at a time. `(owner)` marks items that need a
secret, a paid service or an owner decision.

## Shipped
- Monorepo: Vite + React + TS client, Express + TS server
- Auth: signup/login/me, bcrypt, JWT, role guards, rate limiting, helmet
- Catalog with search + category filter, course details, enroll, dashboard
- Instructor course builder: create/edit form, draft/publish, delete guard,
  lesson CRUD + reorder, role-aware dashboard with student counts
- Seed script, env examples, central error handling, deploy docs
- Server + client test suites, separate server typecheck gate

## Learner experience
- [x] Course page shows an "enrolled" state (link to dashboard) instead of an Enroll button when the user already owns the course
- [x] Catalog search waits for a short pause in typing instead of querying on every keystroke
- [x] Catalog loading state does not flash the empty message (already shipped), and the error panel has a Retry button
- [x] Course page error state has a "Back to catalog" link and a Retry button
- [x] Lesson completion API: enrolled user can mark/unmark lessons done and read progress % per course (`PUT/DELETE /courses/:id/lessons/:lessonId/complete`, `GET /courses/:id/progress`)
- [x] Lesson completion UI: checkbox per lesson and a progress bar on the course page, using the progress API
- [x] Dashboard cards show a progress bar, fed by one batch endpoint (`GET /courses/progress/mine`)
- [x] When a search or category filter matches nothing, the catalog says so and offers a "Clear filters" button (instead of the seed-data hint)
- [x] Catalog search box and category select have accessible names (not placeholder-only)
- [x] Landing page copy matches reality (the course builder has shipped; it still says "lands in Week 2")
- [x] Student dashboard shows a Retry when the progress fetch fails, instead of silently dropping the bars
- [x] Course player page (`/courses/:id/learn/:lessonId`) with previous/next navigation, text lesson content (owner-edited, enrolled-only), done toggle; Continue links go to the first unfinished lesson
- [x] Ratings & reviews: model, endpoints (`GET/PUT/DELETE /courses/:id/reviews`), course-page UI with average, list and an enrolled-only form
- [x] Instructor dashboard error state has a Retry button, like the catalog and course page
- [x] Dashboard "Your courses" shows an enrolled-course count and a "Continue" link for unfinished courses

## Next up (refreshed 2026-12-24)
- [x] Course owner sees "Edit course" instead of Enroll on their own course page (a draft shows a "Draft" note)
- [x] Instructor dashboard cards link the title to the public course page (published courses only)
- [x] Free courses (price 0) show "Free" instead of "₹0" on cards, course page and dashboard
- [x] Catalog shows a result count ("12 courses") announced politely to screen readers
- [x] Course page resets to "Loading…" when navigating between courses instead of showing the previous one
- [x] Course page shows a "Course complete" success state at 100% progress
- [x] Signup shows the password rule ("at least 6 characters") as visible help text, not only the placeholder
- [x] Server rejects an instructor enrolling in their own course (409) so the rule holds beyond the UI
- [x] Catalog pagination (server `page`/`limit` + "Load more")
- [x] Catalog page number survives a reload / back navigation (filters + loaded pages in the URL query)
- [x] Logout confirms nothing but clears course-form drafts / in-flight state (audit for stale user data after logout; done with the item under "Account and reliability")

- [x] Catalog cards show the average rating (batch summary on the list endpoint)
- [x] Review list pagination / "Show more" (server `page`/`limit`, default 10)
- [x] Course player remembers the last-viewed lesson (per user + course, localStorage) and offers ←/→ shortcuts
- [ ] Lesson content supports Markdown (needs a sanitizing renderer — a dependency, ask first)
- [x] Catalog can sort by rating or newest (`sort` query param, kept in the URL)

## Next slices (refreshed 2026-12-24, late)
Learner experience
- [x] Learner can search across all their notes: `GET /notes?q=` and a `/notes` page (debounced query box, results with course + lesson links and highlighted matches, empty / no-match / loading / error states), linked from the navbar
- [x] Notes search page filters by course and sorts by recently / oldest edited or course + lesson order (`GET /notes?course=&sort=`; response lists enrolled courses for the filter)

Instructor tools
- [x] Instructor student roster per course: name, enrolment date, progress and completion date, paged, no emails (`GET /courses/:id/roster`, `/instructor/courses/:id/roster`), linked from dashboard cards
- [x] Roster filters by name and sorts by name / progress / newest enrolment
- [x] Instructor can duplicate a course as a draft (`POST /courses/:id/duplicate`; lessons + content copied, no students or reviews; "Duplicate" on dashboard cards opens the copy in the editor; failures show an alert)

Account and reliability
- [x] After logout (and account deletion) no per-user client state lingers: wishlist/progress caches, last-viewed lesson keys, in-flight requests are cleared or ignored (audit, with tests)
- [ ] Learner can reset a forgotten password via a one-time token flow (owner — needs an email provider) (owner)

Docs and quality
- [x] README feature list and API table (see "Next slices, night")

## Next slices (refreshed 2026-12-24, night)
Instructor tools
- [x] Instructor review inbox: `/instructor/reviews` lists reviews across all their courses (newest first, paged), filter "Needs reply", reply / edit / remove inline, empty / error + Retry states; backed by `GET /courses/reviews/inbox`; linked from the dashboard
- [x] Roster can be exported as CSV (client-side, all pages of the current search + sort; formula-injection-safe cells, UTF-8 BOM for Excel)
- [x] Analytics can be exported as CSV (reuses `lib/csv.ts`; one sheet with summary, lesson, daily and rating sections)
- [x] Dashboard overview strip for instructors: distinct students, average rating, unreplied reviews, published vs draft (`GET /courses/overview/mine`; own Retry, hidden with no courses)
- [x] Bulk publish / unpublish from the instructor dashboard (select cards, one action, per-course result summary; `PATCH /courses/bulk/status`, max 50 ids)

Learner experience
- [x] Continue-learning strip on the landing page for signed-in learners (up to 3 unfinished enrolled courses with progress; hidden when loading, failed or empty)
- [x] Course page lists "More from this instructor" (published courses only; `GET /courses?instructor=&exclude=`)

Reliability
- [x] Error boundary around the routes: a render crash shows a "Something went wrong" page with Reload / Go home, and clears on navigation
- [x] Backfill script so legacy enrolments and completions get dates (`npm run backfill [-- --dry-run]`; earliest plausible date, idempotent, tested)
- [ ] Server test suite is flaky (random 20s timeouts, ~1 in 3 runs, also on clean main): find the cause in `tests/setup.ts` / vitest pool config

Docs and quality
- [x] README API table, maintenance scripts and project structure cover every route group (feature list already covered them)

## Next slices (refreshed 2026-12-27)
Learner experience
- [x] Public instructor profile: `/instructors/:id` shows name, member-since, aggregate stats (published courses, learners, average rating) and their published courses with Load more; linked from the course page byline (`GET /instructors/:id`)
- [x] Catalog price filter gains a minimum price (`minPrice` on `GET /courses`, kept in the URL, warning when min exceeds max)
- [ ] Hearts on cards stay in sync with the course page and dashboard without a reload
- [x] Lesson player shows an "Up next" prompt after marking a lesson done, with keyboard focus on it; on the last lesson it links the certificate once the course is 100% done
- [x] Learner "My learning" page (`/learning`, navbar link): enrolled courses grouped In progress / Completed with certificate links, empty / loading / Retry states

Instructor tools
- [x] Course analytics shows enrolment trend for a chosen range (`?days=7|30|90`, kept in the URL, compared with the previous period)
- [x] Roster shows each learner's last activity date, sorts quietest first and filters "stalled" learners (`User.activity` per-course stamp; `sort=activity`, `inactive=N`)
- [x] Owner panel on the course page: draft shows a publish-readiness checklist (lessons, lesson content, description length) with a Publish button; published shows Copy share link and Unpublish (client-only, uses `PATCH /courses/:id`; the preview itself already shipped as "Preview lessons")

Reliability and accessibility
- [ ] Server test suite is flaky (see above; 2026-12-27: two more transient failures in full runs — one a 404 in the lessons reorder test — all green on rerun): find the cause in `tests/setup.ts` / vitest pool config
- [x] Skip-to-content link and a global keyboard focus ring for links and buttons (inputs already highlight their border)
- [x] Notes search results paged (`page`/`limit`, exact `total`, "Show more notes") instead of capped at 100

## Next slices (refreshed 2026-12-30)
Learner experience
- [x] Course Q&A: enrolled learners ask (optionally about a lesson), owner answers / edits / removes answers and can moderate; `/courses/:id/questions` page with unanswered filter + paging, linked from the course page and instructor dashboard (`GET/POST /courses/:id/questions`, `DELETE .../:questionId`, `PUT/DELETE .../:questionId/answer`)
- [x] Learner sees "answered" badges on dashboard cards when the instructor answered one of their questions since they last opened the Q&A (`User.questionsSeen`, `GET /courses/questions/answered`, `PUT /courses/:id/questions/seen`)
- [x] Instructor questions inbox at `/instructor/questions` across own courses (defaults to unanswered, inline answer / edit / remove, paged; `GET /courses/questions/inbox`), linked from the dashboard
- [x] Unanswered-questions count per course on instructor dashboard cards, linking to the Q&A (`GET /courses/questions/open`)
- [x] Q&A page: learners can narrow to "My questions" (`?mine=1`); the instructor dashboard's Questions link shows the total unanswered count
- [x] "Ask about this lesson" link in the player pre-selects the lesson on the questions page (`?lesson=`)

## Backlog (refreshed 2026-12-24)
Learner experience (notes)
- [x] Learner keeps private notes per lesson: note box under the lesson in the player (save / delete, unsaved-changes warning, load and save errors with Retry) and a `/courses/:id/notes` page listing all notes in lesson order (`GET /courses/:id/notes`, `GET/PUT/DELETE /courses/:id/lessons/:lessonId/note`; enrolled learners only; removed with the lesson or the account)
- [x] Learner can unenroll from a course (`DELETE /courses/:id/enroll`; inline confirm on the course page; keeps notes/progress for re-enrolment; roster and analytics update)
- [x] Notes can be downloaded as a Markdown file from the notes page (client-side, no endpoint)
- [x] Learner can search across all their notes (see "Next slices")

Account and profile
- [x] Account settings page (`/account`): user can edit their display name and change their password (current password required); server `PATCH /auth/me` + `PUT /auth/password`, success and error states, link in the navbar
- [x] User can delete their account (`DELETE /auth/me`, password confirmation on `/account`); instructors whose courses have students get 409; learners are removed from rosters and their reviews deleted
- [ ] Forgot-password email flow (owner — needs an email provider)

Learner experience
- [x] Player sidebar lists all lessons with done ticks and the current one highlighted, stacking on narrow screens (already shipped with the player)
- [x] Learner can save courses to a wishlist from the course page; dashboard shows a "Saved for later" section (`PUT/DELETE /courses/:id/wishlist`, `GET /courses/wishlist/mine`; enrolling removes the course)
- [x] Save/unsave heart directly on catalog cards (hidden when signed out, enrolled, or the owner; failures show an alert and leave the heart unchanged)
- [x] Printable certificate page (`/courses/:id/certificate`) for a 100%-complete course: name, course, instructor, date; Print button, nav/footer hidden in print; unfinished/error states; linked from the course page
- [x] Certificate shows the real completion date (`User.completions` stamped when progress first hits 100%, returned as `completedAt`; pre-existing completions fall back to the viewing date)
- [x] Catalog can filter by price (free / paid / max price), kept in the URL (`price=free|paid`, `maxPrice=N` on `GET /courses`)

Instructor tools
- [x] Instructor analytics page per course (`GET /courses/:id/analytics`, `/instructor/courses/:id/analytics`): enrolments, completion rate per lesson, rating distribution; linked from dashboard cards
- [x] Analytics time series: zero-filled 30-day enrolments chart from `User.enrollments`; older undated enrolments are reported separately
- [x] Backfill script so legacy enrolments and completions get dates (see "Next slices, night")
- [x] Instructor can reply once to a review; reply shows under the review (`PUT/DELETE /courses/:id/reviews/:reviewId/reply`, owner-only, Reply / Edit / Remove on the course page)
- [x] Instructor can manage their own categories: `/instructor/categories` page to add, rename and delete (`GET /categories/mine`, `PATCH/DELETE /categories/:id`); only the creator can change one, delete is blocked (409) while courses use it; seeded categories stay read-only

Performance and reliability
- [x] Route-level code splitting: pages other than landing/login/signup/404 are lazy chunks behind a Loading fallback (main bundle 253 kB, was larger)
- [x] Mongo compound index `{status, category, createdAt:-1}` for the catalog query, with a test asserting it exists (title search stays an unanchored regex, so a text index would not help; see follow-up)
- [ ] Faster title search (needs an anchored prefix search or Atlas Search — behaviour change, owner decision) (owner)

Instructor communication (added 2026-12-30)
- [x] Course announcements: owner posts/deletes titled messages, owner + enrolled learners read them newest first on the course page (`GET/POST /courses/:id/announcements`, `DELETE .../:announcementId`; paged, 403/404 for non-members, cascade on course and account delete)
- [x] Learners get an unread-announcements badge on dashboard cards (`User.announcementsSeen`, `GET /courses/announcements/unread`, `PUT /courses/:id/announcements/seen`)
- [x] Learner announcements feed at `/updates` (navbar "Updates"): all enrolled published courses merged newest first, New markers, paged (`GET /courses/announcements/feed`); read-only w.r.t. the seen stamp

## Reliability and accessibility
- [x] Document title updates per page (catalog, course title, dashboard)
- [x] Form errors are announced (`role="alert"`) and inputs have associated labels on login/signup
- [x] Catalog ignores out-of-order responses: a slow older search can no longer overwrite newer results
- [x] Expired token mid-session sends the user to login with a "session expired" message
- [x] Signup role toggle buttons expose their selected state to screen readers (`aria-pressed`)
- [x] Login/signup show the field names visibly, not only as placeholders
- [x] Route changes move focus to the page container so screen readers announce navigation
- [x] Course form warns before closing or reloading the tab with unsaved changes
- [x] Course form also warns before in-app navigation with unsaved changes (data router + `useBlocker`)
- [x] Navbar wraps cleanly on narrow viewports (wrapping, not a hamburger menu)

## Docs and quality
- [x] README test counts and project structure match the current code
- [ ] CI workflow running both packages' build + tests (owner)
- [ ] ESLint + Prettier config (owner)

## Payments and media (owner)
- [ ] Razorpay test-mode checkout for enrollment (owner)
- [ ] Payment emails via Nodemailer (owner)
- [ ] Cloudinary thumbnail upload (owner)
- [ ] Deploy to Netlify/Render/Atlas, README screenshots and live demo link (owner)
