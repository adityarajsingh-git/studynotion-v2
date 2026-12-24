import { Component, ReactNode } from "react";

/**
 * Catches render crashes below it so the user sees a recovery page instead of a
 * blank screen. Does not catch async/event-handler errors (React limitation) —
 * those are already surfaced inline by each page's own error state.
 * App keys it on the pathname, so navigating away clears the error.
 */
export default class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error: Error) { console.error("Render crash:", error); }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="mx-auto max-w-xl px-5 py-20 text-center">
        <div role="alert" className="rounded-2xl border border-edge bg-panel p-8">
          <h1 className="text-2xl font-bold text-cream">Something went wrong</h1>
          <p className="mt-3 text-sm">This page hit an unexpected error. Reloading usually fixes it.</p>
          <div className="mt-6 flex flex-wrap justify-center gap-4">
            <button onClick={() => window.location.reload()}
              className="rounded-xl bg-amber px-6 py-2.5 font-semibold text-ink hover:bg-amber-dark">
              Reload
            </button>
            <a href="/" className="rounded-xl border border-edge px-6 py-2.5 font-semibold text-cream hover:border-amber">
              Go home
            </a>
          </div>
        </div>
      </main>
    );
  }
}
