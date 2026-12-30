import { lazy, Suspense, useEffect, useRef } from "react";
import { Routes, Route, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useStore } from "react-redux";
import { AppDispatch, RootState } from "./store/store";
import { SESSION_EXPIRED } from "./lib/api";
import { bootSession, logout } from "./store/authSlice";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import ErrorBoundary from "./components/ErrorBoundary";
import ProtectedRoute from "./components/ProtectedRoute";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import NotFound from "./pages/NotFound";

// Landing/auth/404 stay in the main bundle (first paint); everything else loads on demand.
const Catalog = lazy(() => import("./pages/Catalog"));
const CourseDetails = lazy(() => import("./pages/CourseDetails"));
const InstructorProfile = lazy(() => import("./pages/InstructorProfile"));
const Player = lazy(() => import("./pages/Player"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const Certificate = lazy(() => import("./pages/Certificate"));
const MyLearning = lazy(() => import("./pages/MyLearning"));
const QuestionInbox = lazy(() => import("./pages/QuestionInbox"));
const Questions = lazy(() => import("./pages/Questions"));
const Updates = lazy(() => import("./pages/Updates"));
const Notes = lazy(() => import("./pages/Notes"));
const AllNotes = lazy(() => import("./pages/AllNotes"));
const Account = lazy(() => import("./pages/Account"));
const Analytics = lazy(() => import("./pages/Analytics"));
const Roster = lazy(() => import("./pages/Roster"));
const ReviewInbox = lazy(() => import("./pages/ReviewInbox"));
const Categories = lazy(() => import("./pages/Categories"));
const CourseForm = lazy(() => import("./pages/CourseForm"));

export default function App() {
  const dispatch = useDispatch<AppDispatch>();
  const store = useStore<RootState>();
  const nav = useNavigate();
  useEffect(() => { dispatch(bootSession()); }, [dispatch]);

  // Move focus to the page container on navigation so screen readers announce the new
  // page and keyboard users start at its top. Skipped on first load (don't steal focus).
  const { pathname } = useLocation();
  const pageRef = useRef<HTMLDivElement>(null);
  const firstPath = useRef(pathname);
  useEffect(() => {
    if (pathname === firstPath.current) return;
    firstPath.current = "";
    pageRef.current?.focus();
  }, [pathname]);

  // Only signed-in users get bounced — a stale token at boot just means anonymous.
  useEffect(() => {
    const onExpired = () => {
      if (!store.getState().auth.user) return;
      dispatch(logout());
      nav("/login", { replace: true, state: { expired: true } });
    };
    window.addEventListener(SESSION_EXPIRED, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED, onExpired);
  }, [dispatch, store, nav]);

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#content" onClick={(e) => { e.preventDefault(); pageRef.current?.focus(); }}
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-xl focus:bg-amber focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-ink">
        Skip to content
      </a>
      <Navbar />
      <div ref={pageRef} id="content" tabIndex={-1} className="flex-1 outline-none">
        <ErrorBoundary key={pathname}>
        <Suspense fallback={<div className="p-10 text-center">Loading…</div>}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/courses" element={<Catalog />} />
          <Route path="/courses/:id" element={<CourseDetails />} />
          <Route path="/instructors/:id" element={<InstructorProfile />} />
<Route path="/courses/:id/learn" element={<ProtectedRoute><Player /></ProtectedRoute>} />
          <Route path="/courses/:id/learn/:lessonId" element={<ProtectedRoute><Player /></ProtectedRoute>} />
          <Route path="/learning" element={<ProtectedRoute><MyLearning /></ProtectedRoute>} />
          <Route path="/updates" element={<ProtectedRoute><Updates /></ProtectedRoute>} />
          <Route path="/courses/:id/questions" element={<ProtectedRoute><Questions /></ProtectedRoute>} />
          <Route path="/notes" element={<ProtectedRoute><AllNotes /></ProtectedRoute>} />
          <Route path="/courses/:id/notes" element={<ProtectedRoute><Notes /></ProtectedRoute>} />
          <Route path="/courses/:id/certificate" element={<ProtectedRoute><Certificate /></ProtectedRoute>} />
          <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/account" element={<ProtectedRoute><Account /></ProtectedRoute>} />
          <Route path="/instructor/courses/new" element={<ProtectedRoute role="instructor"><CourseForm /></ProtectedRoute>} />
          <Route path="/instructor/courses/:id/edit" element={<ProtectedRoute role="instructor"><CourseForm /></ProtectedRoute>} />
          <Route path="/instructor/courses/:id/analytics" element={<ProtectedRoute role="instructor"><Analytics /></ProtectedRoute>} />
          <Route path="/instructor/courses/:id/roster" element={<ProtectedRoute role="instructor"><Roster /></ProtectedRoute>} />
          <Route path="/instructor/reviews" element={<ProtectedRoute role="instructor"><ReviewInbox /></ProtectedRoute>} />
          <Route path="/instructor/questions" element={<ProtectedRoute role="instructor"><QuestionInbox /></ProtectedRoute>} />
          <Route path="/instructor/categories" element={<ProtectedRoute role="instructor"><Categories /></ProtectedRoute>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
        </ErrorBoundary>
      </div>
      <Footer />
    </div>
  );
}
