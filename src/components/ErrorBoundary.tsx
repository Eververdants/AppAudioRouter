import { Component, type ErrorInfo, type ReactNode } from 'react';

import { revealMainWindow } from '@/lib/window';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches a crash while rendering, and answers with a readable plane instead
 * of an empty one.
 *
 * A render exception unmounts the whole tree — the user is left with the bare
 * window background, indistinguishable from "the app never started", which is
 * exactly what a white-screen report looks like from outside. The boundary
 * keeps the failure on the screen instead: what broke, and one reload button
 * that boots the page again.
 *
 * A class component on purpose: React still has no function-component way to
 * implement an error boundary, so this is the one file exempt from the
 * project's functional-component rule.
 *
 * The fallback deliberately depends on nothing — no i18next, no store, no
 * Motion — because any of those is a plausible *source* of the crash it is
 * answering. Its words are hardcoded and bilingual, and it paints with theme
 * tokens only. Static markup: no animation, no liveness gate, no asking the
 * backend for anything; the crashed tree may have taken those with it.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // The full detail goes to the console (visible when launched from a
    // terminal; the log file's startup trace covers the Rust side). The
    // screen keeps the message alone — a stack dump is not what a person
    // standing in front of a broken window needs first.
    console.error('[boot] the interface crashed while rendering', error, info.componentStack);
    // The crash may have happened before `App`'s own reveal ran, leaving the
    // window hidden until Rust's five-second watchdog fires. The fallback is
    // the thing to show now — reveal it directly rather than make the user
    // wait for the backstop. An already-visible window makes this a no-op.
    void revealMainWindow();
  }

  render(): ReactNode {
    const { error } = this.state;
    if (error === null) return this.props.children;
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-5 bg-bg-primary px-8 text-center text-text-primary">
        <div className="font-mono text-micro uppercase tracking-[0.14em] text-text-muted">
          App Audio Router
        </div>
        <h1 className="text-lg font-semibold">界面启动失败 · The interface failed to start</h1>
        <p className="max-w-[560px] text-sm leading-relaxed text-text-secondary">
          程序本身还在运行，点下面的按钮重新加载界面。 The app itself is still running — reload the
          interface below.
        </p>
        <pre
          tabIndex={0}
          className="well max-h-40 max-w-[640px] overflow-auto rounded-ctl p-3 text-left font-mono text-xs leading-relaxed text-text-muted outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/40"
        >
          {error.message || String(error)}
        </pre>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="pressable plate h-8 rounded-seg px-3.5 text-sm text-text-secondary outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          重新加载 · Reload
        </button>
        <p className="max-w-[560px] text-xs leading-relaxed text-text-muted">
          反复出现时，把这份日志发给我们： %APPDATA%\com.eververdants.app-audio-router\logs
          <br />
          If it keeps happening, attach the log under
          %APPDATA%\com.eververdants.app-audio-router\logs.
        </p>
      </div>
    );
  }
}
