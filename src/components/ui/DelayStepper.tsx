import { useRef, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { StepButton } from '@/components/ui/StepButton';
import { DELAY_MAX_MS, formatDelaySigned } from '@/lib/delay';
import { useDelayValue } from '@/hooks/useDelayValue';

/**
 * Delay compensation for one device, in the one shape both surfaces use: a
 * step-down button, the value as a field you can type in, a step-up button.
 *
 * The delay belongs to the device, so the routing page's copy row and the
 * settings page's device row mount this same control and write the same store
 * value — a number set in either place is what the other shows, and what every
 * route using that device plays at.
 *
 * Two densities, one behaviour. `row` sits in the stage's table: quiet 24px
 * buttons (with `hit`'s 32px target), no unit because the column header carries
 * it, and a dotted underline that says the figure is editable. `page` is the
 * settings form's fit: the plate buttons and the unit inside the field.
 *
 * The value is shown signed (`+140`, `−30`) because the sign is the meaning —
 * positive holds this device back, negative lets the others wait for it. Typing
 * accepts either the typographic minus this control prints or an ASCII hyphen;
 * the hook normalises both before parsing.
 *
 * ⚠️ The field never swaps to a different string on focus. It used to be a
 * scrub readout with a hidden drag; the visible −/+ and the always-editable
 * field are the point — an affordance that only exists while focused is an
 * affordance only its author knows about.
 */
export function DelayStepper({
  deviceId,
  name,
  variant = 'page',
  dim = false,
}: {
  deviceId: string;
  /** What the accessible name says this number belongs to. */
  name: string;
  variant?: 'row' | 'page';
  /** Dim the control (a gone programme's figures are readings, not controls). */
  dim?: boolean;
}) {
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const { committed, draft, setDraft, commit, nudge, cancel, stepLabel, atMin, atMax } =
    useDelayValue(deviceId);
  const row = variant === 'row';
  const shown = draft ?? formatDelaySigned(committed);

  /** The field's keys are the same in both densities; only its clothes differ. */
  const onFieldKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      // Write and stay put: blurring would hand the focus to the page, and the
      // next Tab would start again at the top of the window.
      commit();
      return;
    }
    if (e.key === 'Escape') {
      // Abandon the draft, then leave the field — the first press belongs to
      // the control, the next one to the page. The blur the focus move fires
      // must not write the number Escape just dropped (`cancel` is the flag
      // `commit` reads).
      cancel();
      hostRef.current?.focus();
      return;
    }
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      nudge(e.key === 'ArrowUp' ? 1 : -1, e.shiftKey ? 10 : 1);
    }
  };

  const field = (
    <input
      type="text"
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      // A bounded number with two step buttons is a spinbutton, even though the
      // value is typed rather than only stepped: the role tells a screen reader
      // the range and that the arrow keys move it. The bounds are the engine's,
      // the same literals the store clamps to.
      role="spinbutton"
      aria-valuemin={-DELAY_MAX_MS}
      aria-valuemax={DELAY_MAX_MS}
      aria-valuenow={committed}
      aria-valuetext={`${formatDelaySigned(committed)} ms`}
      value={shown}
      onChange={(e) => setDraft(e.target.value)}
      // Select-all on entry: the figure is short, and the first click into a
      // number usually means "replace it". Deferred a frame because the click's
      // own mouseup would otherwise collapse the selection again; a second
      // click (already focused) is still free to place the caret.
      onFocus={(e) => {
        const field = e.currentTarget;
        requestAnimationFrame(() => {
          if (field.isConnected) field.select();
        });
      }}
      onBlur={() => commit()}
      onKeyDown={onFieldKeyDown}
      aria-label={t('deviceDelay.valueLabel', { device: name })}
      title={t('deviceDelay.hint', { step: stepLabel })}
      className={
        row
          ? 'h-6 w-12 border-b border-dotted border-text-muted/40 bg-transparent text-center font-mono text-xs tabular-nums text-text-primary outline-none transition-colors hover:border-accent/50 focus:border-solid focus:border-accent/60'
          : 'h-full w-[54px] bg-transparent text-right font-mono text-xs tabular-nums text-text-primary outline-none'
      }
    />
  );

  /** One step button, two densities: a quiet glyph in the row, a plate in the
   *  settings form. Both stay 24px-of-target through `hit` or their own size. */
  const step = (direction: 1 | -1) => {
    const down = direction === -1;
    const label = t(down ? 'deviceDelay.stepDown' : 'deviceDelay.stepUp', { step: stepLabel });
    if (!row) {
      return (
        <StepButton
          label={label}
          disabled={down ? atMin : atMax}
          onClick={() => nudge(direction)}
          icon={down ? 'minus' : 'plus'}
        />
      );
    }
    return (
      <button
        type="button"
        data-delay-step={down ? 'down' : 'up'}
        disabled={down ? atMin : atMax}
        // Step on the press, not on the click. A 24px target beside a 48px
        // field is easy to clip by a few pixels before release, and a click
        // that starts on the button but ends on the field activates nothing —
        // the press is the intent, and it is what the user sees answered.
        onPointerDown={(e) => {
          if (e.button === 0) nudge(direction);
        }}
        // Keyboard and assistive tech activate a button with a click whose
        // detail is 0; a pointer click is ignored because the press already
        // stepped. Without the distinction the pointer would step twice.
        onClick={(e) => {
          if (e.detail === 0) nudge(direction);
        }}
        title={label}
        aria-label={label}
        className="pressable hit grid h-6 w-6 place-items-center rounded-ctl text-text-secondary outline-none hover:bg-surface-hover hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/60 disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent disabled:hover:text-text-secondary"
      >
        <Icon name={down ? 'minus' : 'plus'} size={10} strokeWidth={1.75} />
      </button>
    );
  };

  return (
    <div
      ref={hostRef}
      // Not a tab stop, only a place to hand the focus to: the row's own
      // −/field/+ controls stay in order, and `Escape` from the field leaves
      // the caret here rather than at the top of the document.
      tabIndex={-1}
      data-delay-ms={committed}
      className={`flex flex-none items-center gap-1 outline-none ${dim ? 'opacity-50' : ''}`}
    >
      {step(-1)}
      {row ? (
        field
      ) : (
        <div className="flex h-6 items-center border-b border-line pr-1 transition-colors focus-within:border-accent/60">
          {field}
          <span aria-hidden="true" className="ml-1 font-mono text-xs leading-none text-text-muted">
            ms
          </span>
        </div>
      )}
      {step(1)}
    </div>
  );
}
