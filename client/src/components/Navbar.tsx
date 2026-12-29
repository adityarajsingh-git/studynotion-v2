import { Link, NavLink, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "../store/store";
import { logout } from "../store/authSlice";

export default function Navbar() {
  const user = useSelector((s: RootState) => s.auth.user);
  const dispatch = useDispatch();
  const nav = useNavigate();

  return (
    <nav className="print:hidden sticky top-0 z-20 border-b border-edge bg-ink/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-5 sm:py-4">
        <Link to="/" className="text-lg font-bold text-cream">
          StudyNotion <span className="text-amber">v2</span>
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm sm:gap-x-5">
          <NavLink to="/courses" className={({ isActive }) => isActive ? "text-amber" : "hover:text-cream"}>
            Catalog
          </NavLink>
          {user ? (
            <>
              <NavLink to="/dashboard" className={({ isActive }) => isActive ? "text-amber" : "hover:text-cream"}>
                Dashboard
              </NavLink>
              <NavLink to="/learning" className={({ isActive }) => isActive ? "text-amber" : "hover:text-cream"}>
                My learning
              </NavLink>
              <NavLink to="/updates" className={({ isActive }) => isActive ? "text-amber" : "hover:text-cream"}>
                Updates
              </NavLink>
              <NavLink to="/notes" className={({ isActive }) => isActive ? "text-amber" : "hover:text-cream"}>
                Notes
              </NavLink>
              <NavLink to="/account" className={({ isActive }) => isActive ? "text-amber" : "hover:text-cream"}>
                Account
              </NavLink>
              <button
                onClick={() => { dispatch(logout()); nav("/"); }}
                className="rounded-lg border border-edge px-4 py-1.5 hover:border-amber hover:text-cream"
              >
                Log out
              </button>
            </>
          ) : (
            <>
              <NavLink to="/login" className="hover:text-cream">Log in</NavLink>
              <NavLink to="/signup" className="rounded-lg bg-amber px-4 py-1.5 font-semibold text-ink hover:bg-amber-dark">
                Sign up
              </NavLink>
            </>
          )}
        </div>
      </div>
    </nav>
  );
}
