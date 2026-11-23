import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Travel after which a press counts as a scrub rather than a click. */
const DRAG_SLOP_PX = 3;

/** Horizontal travel that amounts to one step, when a caller names none. */
const DEFAULT_PX_PER_STEP = 4;

/**
 * Quiet period before a stepped value is written. A wheel flick or a held arrow
 * key is one gesture, so it should cost one round-trip, one file write and one
 * log line — the same rule a scrub already follows.
 */
const STEP_COMMIT_MS = 300;

export interface ScrubReadoutProps {
  /** Committed value, owned by the store. */
  value: number;
  min: number;
  max: number;
  /** Amount one step changes, and the grid values snap to. */
  step: number;
  /** Horizontal travel, in CSS pixels, that amounts to one step. */
  pxPerStep?: number;
  /** Render one value as text; gets the committed or previewed number. */
  format: (value: number) => string;
  /** Unit shown after the number, smaller and muted. */
  unit: string;
  /** Accessible name of the field. */
  label: string;
  /** Tooltip: how the number is edited. Omitted where the reading is the
   *  whole story — a hint that repeats the pointer's own behaviour is noise. */
  hint?: string;
  /** Whether the value is at its neutral state, which reads muted. */
  neutral: boolean;
  /** Dim the control (e.g. the feature behind it is off). */
  dim?: boolean;
  /**
   * Rendered before the number, given the value currently shown — a scrub or
   * step preview included — so a companion glyph can track the gesture rather
   * than only the committed value.
   */
  lead?: (shown: number) => ReactNode;
  onCommit: (value: number) => void;
}

/**
 * One scrubbable number: the value *is* the control.
 *
 * There are no −/+ buttons to give it company, so it takes no more room than
 * the number itself:
 *
 * - drag sideways to scrub, one step per few pixels;
 * - wheel, or arrow keys, to step (Shift for ten steps at a time);
 * - click to type an exact figure.
 *
 * A scrub reports its value locally and commits once, when the pointer is
 * released: a gesture should leave one entry in the log, not one per pixel.
 * A run of steps commits the same way — as soon as the wheel or the arrow keys
 * go quiet — while typing commits on Enter or blur, because the figure is only
 * meaningful once it is finished.
 */
export function ScrubReadout({
  value,
  min,
  max,
  step,
  pxPerStep = DEFAULT_PX_PER_STEP,
  format,
  unit,
  label,
  hint,
  neutral,
  dim = false,
  lead,
  onCommit,
}: ScrubReadoutProps) {
  const [editing, setEditing] = useState(false);
  /** Text being typed; `null` while the field mirrors the committed value. */
  const [draft, setDraftState] = useState<string | null>(null);
  /**
   * The same text, readable inside the tick a commit is made.
   *
   * ⚠️ `commit` must not read the state: both `Enter` and `Escape` write, close
   * the editor and then hand the focus to the host, and that `focus()` fires the
   * input's blur *synchronously* — so `commit` runs a second time from the same
   * render's closure, where `draft` still holds the text React has already
   * discarded. Reading state alone made `Enter` cost two identical writes and
   * made `Escape` write back the very number it was meant to abandon. The ref is
   * cleared with the state, so the second call has nothing left to do.
   */
  const text = useRef<string | null>(null);
  /** Value shown mid-scrub; `null` when the field mirrors the store. */
  const [scrub, setScrub] = useState<number | null>(null);
  /** Stepped value waiting for the quiet period; `null` once written. */
  const [stepped, setStepped] = useState<number | null>(null);
  const hostRef = useRef<HTMLSpanElement>(null);
  const drag = useRef<{ x: number; from: number; moved: boolean } | null>(null);
  /** Set by Escape so the blur it triggers reverts instead of committing. */
  const reverting = useRef(false);
  /** `stepped` as the timer and the unmount cleanup see it. */
  const steppedRef = useRef<number | null>(null);
  const stepTimer = useRef<number | null>(null);

  // A non-positive step would divide by zero below and hand `onCommit` a NaN;
  // every caller passes a clamped positive one, this just makes sure of it.
  const safeStep = step > 0 ? step : 1;
  // Same for the travel: `dx / 0` is infinity, and one pixel of a scrub would
  // then slam the value onto whichever bound the drag was heading for.
  const safePxPerStep = pxPerStep > 0 ? pxPerStep : DEFAULT_PX_PER_STEP;

  const clamp = (raw: number) => Math.max(min, Math.min(max, Math.round(raw)));
  const shown = scrub ?? stepped ?? value;

  /** Set the typed text where both the next render and this tick can see it. */
  const setDraft = (next: string | null) => {
    text.current = next;
    setDraftState(next);
  };

  const rememberStep = (next: number | null) => {
    steppedRef.current = next;
    setStepped(next);
  };

  /**
   * Write a stepped value now. Called when the quiet period ends, when the
   * pointer takes over the number, and when the control goes away — a pending
   * step must never be dropped on the floor.
   */
  const flushSteps = () => {
    if (stepTimer.current !== null) {
      window.clearTimeout(stepTimer.current);
      stepTimer.current = null;
    }
    const next = steppedRef.current;
    if (next === null) return;
    rememberStep(null);
    onCommit(next);
  };

  const commit = () => {
    const raw = text.current;
    setDraft(null);
    if (reverting.current) {
      reverting.current = false;
      return;
    }
    if (raw === null) return;
    const parsed = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(parsed)) return;
    onCommit(clamp(parsed));
  };

  const stepBy = (direction: 1 | -1, times = 1) => {
    const raw = text.current;
    const typed = raw !== null && raw.trim() !== '' ? Number(raw) : Number.NaN;
    // Step from the pending figure rather than from the store: a burst of wheel
    // notches all arrive before React re-renders, so `value` would still be the
    // old one for every single of them.
    const base = Number.isFinite(typed) ? typed : (steppedRef.current ?? value);
    setDraft(null);
    // Snap first, so a value left behind by a coarser step lands on the grid.
    const snapped = Math.round(base / safeStep) * safeStep;
    rememberStep(clamp(snapped + direction * safeStep * times));
    if (stepTimer.current !== null) window.clearTimeout(stepTimer.current);
    stepTimer.current = window.setTimeout(() => {
      stepTimer.current = null;
      latest.current.flushSteps();
    }, STEP_COMMIT_MS);
  };

  // React registers `wheel` passively, where `preventDefault` is ignored — the
  // listener has to be attached by hand to keep a scroll over the stage from
  // also scrolling whatever is behind it. The handler reads the latest closure
  // through a ref, so re-subscribing per render is not needed.
  const latest = useRef({ stepBy, editing, flushSteps, commit });
  useEffect(() => {
    latest.current = { stepBy, editing, flushSteps, commit };
  });
  useEffect(
    () => () => {
      // The control can disappear with a step still pending or a figure half-typed
      // — a device unplugged mid-scroll, or the view switching away. Write both
      // rather than lose them, exactly as a blur would; Escape still abandons.
      latest.current.flushSteps();
      latest.current.commit();
    },
    [],
  );
  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    const onWheel = (e: WheelEvent) => {
      if (latest.current.editing) return;
      e.preventDefault();
      latest.current.stepBy(e.deltaY < 0 ? 1 : -1, e.shiftKey ? 10 : 1);
    };
    host.addEventListener('wheel', onWheel, { passive: false });
    return () => host.removeEventListener('wheel', onWheel);
  }, []);

  const endDrag = (finish: boolean) => {
    const state = drag.current;
    if (state === null) return;
    drag.current = null;
    const next = scrub;
    setScrub(null);
    if (!state.moved) {
      setEditing(true);
      return;
    }
    if (finish && next !== null && next !== value) onCommit(next);
  };

  return (
    <span
      ref={hostRef}
      role={editing ? undefined : 'slider'}
      tabIndex={editing ? -1 : 0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={shown}
      aria-valuetext={`${format(shown)}${unit}`}
      title={hint}
      onPointerDown={(e) => {
        if (editing || e.button !== 0) return;
        // Settle a pending step first: the scrub continues from the number on
        // screen, and its own release is the next write.
        flushSteps();
        drag.current = { x: e.clientX, from: shown, moved: false };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const state = drag.current;
        if (state === null) return;
        const dx = e.clientX - state.x;
        if (!state.moved && Math.abs(dx) < DRAG_SLOP_PX) return;
        state.moved = true;
        setScrub(clamp(state.from + Math.trunc(dx / safePxPerStep) * safeStep));
      }}
      onPointerUp={() => endDrag(true)}
      onPointerCancel={() => endDrag(false)}
      onKeyDown={(e) => {
        if (editing) return;
        if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          stepBy(1, e.shiftKey ? 10 : 1);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          stepBy(-1, e.shiftKey ? 10 : 1);
        } else if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          flushSteps();
          setEditing(true);
        }
      }}
      className={`group/scrub hit relative flex h-4 cursor-ew-resize touch-none select-none items-center justify-center gap-0 rounded-ctl px-1 outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-accent/60 ${
        dim ? 'opacity-50' : ''
      }`}
    >
      {lead?.(shown)}
      {editing ? (
        <input
          autoFocus
          type="text"
          inputMode="numeric"
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => {
            commit();
            setEditing(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit();
              setEditing(false);
              // The span carrying `tabIndex` is rebuilt, not kept: without
              // reaching for it the focus dies with the input and the next Tab
              // starts over at the top of the window. A blur is left alone —
              // that press elsewhere is where the focus is going.
              hostRef.current?.focus();
            }
            if (e.key === 'Escape') {
              // `commit` is what clears the draft; the flag only stops it from
              // writing, and it also defuses the blur the unmount may fire.
              reverting.current = true;
              commit();
              setEditing(false);
              hostRef.current?.focus();
            }
          }}
          aria-label={label}
          className="w-[40px] flex-none bg-transparent text-center font-mono text-xs tabular-nums text-accent outline-none"
        />
      ) : (
        <span
          className={`font-mono text-xs tabular-nums transition-[color,transform] duration-100 ${
            neutral
              ? 'text-text-muted group-focus-within/scrub:text-accent group-hover/scrub:text-accent'
              : 'text-accent'
          } ${scrub === null ? '' : 'scale-110'}`}
        >
          {format(shown)}
        </span>
      )}
      {/* A fixed slot for the unit, left-aligned. Without it the unit is the
          last thing in the cell and the whole column aligns on it, which puts
          the figures at a different x in every row: "0 ms" and "+180 ms" need
          their digits to line up, not their unit letters. */}
      <span className="min-w-[15px] flex-none text-left font-mono text-xs leading-none text-text-muted">
        {unit}
      </span>
      {/* Dotted underline: the standing hint that the number is editable. It
          used to appear only under the pointer, but a cue that exists only on
          hover is invisible to every other hand; dots read as "a value you can
          set" where a solid rule reads as a link, and at a fraction of the
          muted ink it costs no width and never shouts. */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 border-b border-dotted border-text-muted/40 transition-colors group-hover/scrub:border-accent/50 group-focus-visible/scrub:border-accent/50"
      />
    </span>
  );
}
