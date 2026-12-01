import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/components/ui/Icon';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Switch } from '@/components/ui/Switch';
import type { AudioDevice, RouteRule } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * One routing rule, as one row of the settings page: the on/off switch, the
 * pattern it matches, whether that pattern is text or a regex, the devices it
 * routes to, and the ✕ that deletes it.
 *
 * Every control saves at once — the rule file is written on each change, the
 * way the carrier pair and the switches on this page are. The pattern field is
 * the one exception to click-saves: it follows the delay field's contract (the
 * settings page's own text convention), committing on Enter or on leaving the
 * field, with Escape dropping the draft and handing the focus to the row's
 * host so the page's own Escape does not fire on the same press.
 *
 * A device chip reads its order on the rule (first = the primary output) and
 * toggles the device off on a second press; a device that has left the machine
 * keeps its chip and says so, the way a remembered route's chip does.
 */
export function RouteRuleRow({ rule, devices }: { rule: RouteRule; devices: AudioDevice[] }) {
  const { t } = useTranslation();
  const saveRouteRule = useRouterStore((s) => s.saveRouteRule);
  const deleteRouteRule = useRouterStore((s) => s.deleteRouteRule);
  const hostRef = useRef<HTMLDivElement | null>(null);
  /** Set by Escape so the blur it triggers drops the draft instead of saving
   *  it — the delay field's `reverting` flag, in this field's own words. */
  const canceling = useRef(false);

  // The pattern is a draft until Enter or blur commits it. The prop is the
  // truth: a save that landed elsewhere (a second window, a failed save's
  // rollback) resets the draft instead of fighting it.
  const [draft, setDraft] = useState(rule.pattern);
  useEffect(() => {
    setDraft(rule.pattern);
  }, [rule.pattern]);

  const save = (patch: Partial<RouteRule>): void => {
    void saveRouteRule({ ...rule, ...patch });
  };

  const commitPattern = (): void => {
    // Escape already dropped this edit; the blur it caused must not write it.
    if (canceling.current) {
      canceling.current = false;
      return;
    }
    if (draft === rule.pattern) return;
    save({ pattern: draft });
  };

  const onPatternKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter') {
      // Write and stay put: blurring would hand the focus to the page, and the
      // next Tab would start again at the top of the window (the delay field's
      // own reason, in its own words).
      commitPattern();
      return;
    }
    if (e.key === 'Escape') {
      // The first press belongs to the field, the next one to the page: drop
      // the draft and move the focus to the row's host, which the field's blur
      // then finds already out of the way. The flag is raised before either
      // move, because the blur fires commitPattern on its way out and must not
      // save what this press abandoned.
      canceling.current = true;
      setDraft(rule.pattern);
      hostRef.current?.focus();
      e.currentTarget.blur();
    }
  };

  const toggleDevice = (deviceId: string): void => {
    save({
      device_ids: rule.device_ids.includes(deviceId)
        ? rule.device_ids.filter((id) => id !== deviceId)
        : [...rule.device_ids, deviceId],
    });
  };

  const deleteLabel = t('settings.ruleDeleteAria');

  return (
    <div
      ref={hostRef}
      tabIndex={-1}
      data-rule-row={rule.id}
      className="flex flex-col gap-2 outline-none"
    >
      <div className="flex items-center gap-2">
        <Switch
          checked={rule.enabled}
          onChange={() => save({ enabled: !rule.enabled })}
          label={t('settings.ruleEnableAria')}
        />
        <input
          type="text"
          data-rule-pattern
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitPattern}
          onKeyDown={onPatternKeyDown}
          autoComplete="off"
          spellCheck={false}
          placeholder={t('settings.rulePatternPlaceholder')}
          aria-label={
            rule.is_regex ? t('settings.rulePatternRegexAria') : t('settings.rulePatternAria')
          }
          className="h-7 min-w-0 flex-1 border-b border-dotted border-text-muted/40 bg-transparent px-2 font-mono text-xs text-text-primary outline-none transition-colors placeholder:text-text-muted/60 hover:border-accent/50 focus:border-solid focus:border-accent/60"
        />
        <SegmentedControl
          layoutId={`rule-mode-${rule.id}`}
          ariaLabel={
            rule.is_regex ? t('settings.rulePatternRegexAria') : t('settings.rulePatternAria')
          }
          value={rule.is_regex ? 'regex' : 'literal'}
          options={[
            { value: 'literal', label: t('settings.ruleMatchLiteral') },
            { value: 'regex', label: t('settings.ruleMatchRegex') },
          ]}
          onChange={(mode) => save({ is_regex: mode === 'regex' })}
        />
        <button
          type="button"
          data-rule-delete
          onClick={() => void deleteRouteRule(rule.id)}
          aria-label={deleteLabel}
          className="hit pressable flex h-6 w-6 flex-none items-center justify-center rounded-ctl text-text-muted outline-none hover:bg-error/10 hover:text-error focus-visible:ring-2 focus-visible:ring-error/50"
        >
          <Icon name="close" size={10} strokeWidth={2} />
        </button>
      </div>
      {/* The rule's targets, in route order: the chip carries its position, so
          "first is the primary" is readable rather than implied. A device that
          has left keeps its chip and says so — its id still rides the rule,
          and the pass skips what is not plugged in. */}
      {rule.device_ids.length === 0 && (
        <span className="text-xs text-text-muted">{t('settings.ruleNoDevices')}</span>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {rule.device_ids.map((deviceId, index) => {
          const name = devices.find((device) => device.id === deviceId)?.name;
          return (
            <button
              key={deviceId}
              type="button"
              data-rule-device={deviceId}
              aria-pressed={true}
              onClick={() => toggleDevice(deviceId)}
              className="cc plate flex h-7 items-center gap-2 rounded-ctl pl-2 pr-1 text-xs text-text-primary outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              <span className="font-mono tabular-nums text-text-muted">{index + 1}</span>
              <span className="max-w-[22ch] truncate">{name ?? t('settings.deviceGone')}</span>
              <Icon name="close" size={8} strokeWidth={1.75} />
            </button>
          );
        })}
        {devices
          .filter((device) => !rule.device_ids.includes(device.id))
          .map((device) => (
            <button
              key={device.id}
              type="button"
              data-rule-device={device.id}
              aria-pressed={false}
              onClick={() => toggleDevice(device.id)}
              className="well flex h-7 items-center rounded-ctl px-3 text-xs text-text-secondary outline-none hover:text-text-primary focus-visible:ring-2 focus-visible:ring-accent/60"
            >
              {device.name}
            </button>
          ))}
      </div>
    </div>
  );
}
