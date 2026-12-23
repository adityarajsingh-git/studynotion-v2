import { useEffect, useRef } from "react";
import { Routes, Route, useLocation, useNavigate } from "react-router-dom";
import { useDispatch, useStore } from "react-redux";
import { AppDispatch, RootState } from "./store/store";
import { SESSION_EXPIRED } from "./lib/api";
import { bootSession, logout } from "./store/authSlice";
import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import ProtectedRoute from "./components/ProtectedRoute";
import Landing from "./pages/Landing";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import Catalog from "./pages/Catalog";
import CourseDetails from "./pages/CourseDetails";
import Player from "./pages/Player";
import Dashboard from "./pages/Dashboard";
import Certificate from "./pages/Certificate";
import Account from "./pages/Account";
import Analytics from "./pages/Analytics";
import Categories from "./pages/Categories";
import CourseForm from "./pages/CourseForm";
import NotFound from "./pages/NotFound";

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
      <Navbar />
      <div ref={pageRef} tabIndex={-1} className="flex-1 outline-none">
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/courses" element={<Catalog />} />
          <Route path="/courses/:id" element={<CourseDetails />} />
          <Route path="/courses/:id/learn" element={<ProtectedRoute><Player /></ProtectedRoute>} />
          <Route path="/courses/:id/learn/:lessonId" element={<ProtectedRoute><Player /></ProtectedRoute>} />
          <Route path="/courses/:id/certificate" element={<ProtectedRoute><Certificate /></ProtectedRoute>} />
          <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/account" element={<ProtectedRoute><Account /></ProtectedRoute>} />
          <Route path="/instructor/courses/new" element={<ProtectedRoute role="instructor"><CourseForm /></ProtectedRoute>} />
          <Route path="/instructor/courses/:id/edit" element={<ProtectedRoute role="instructor"><CourseForm /></ProtectedRoute>} />
          <Route path="/instructor/courses/:id/analytics" element={<ProtectedRoute role="instructor"><Analytics /></ProtectedRoute>} />
          <Route path="/instructor/categories" element={<ProtectedRoute role="instructor"><Categories /></ProtectedRoute>} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </div>
      <Footer />
    </div>
  );
}
