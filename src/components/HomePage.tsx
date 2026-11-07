import { useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useRouterStore } from '@/stores/routerStore';
import type { WorkView } from '@/lib/types';

/** One row of the flow card: the program, then where its sound lands. */
function FlowChip({
  label,
  icon,
  onClick,
}: {
  label: string;
  icon: 'app' | 'device';
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="pressable flex h-[58px] items-center gap-3 rounded-full border border-line bg-surface pl-4 pr-5 text-left outline-none hover:border-line-strong hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      <span className="grid h-[30px] w-[30px] place-items-center rounded-[8px] border border-line bg-surface-sunken text-accent">
        {icon === 'app' ? (
          <svg
            width="15"
            height="15"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
          >
            <rect x="3.2" y="3.2" width="9.6" height="9.6" rx="2.8" />
          </svg>
        ) : (
          <svg
            width="15"
            height="15"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 5.4h2l4-3v11.2l-4-3H3z" />
            <path d="M12 6.2c.9.9.9 2.7 0 3.6" />
          </svg>
        )}
      </span>
      <span className="block truncate text-base leading-tight text-text-primary">{label}</span>
      <svg
        width="9"
        height="9"
        viewBox="0 0 10 10"
        fill="none"
        className="ml-1 text-text-muted"
        aria-hidden="true"
      >
        <path
          d="M2.2 3.6 5 6.4l2.8-2.8"
          stroke="currentColor"
          strokeWidth="1.1"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

/**
 * The window's front door.
 *
 * Not a dashboard: one wordmark, one live wire, and two doors. Everything it
 * says is read from the same store the board reads, so it can never disagree
 * with what the router shows.
 */
export function HomePage({ onNavigate }: { onNavigate: (view: WorkView) => void }) {
  const { t } = useTranslation();
  const devices = useRouterStore((s) => s.devices);
  const defaultDeviceId = useRouterStore((s) => s.defaultDeviceId);
  const sessions = useRouterStore((s) => s.sessions);
  const routedPids = useRouterStore((s) => s.routedPids);
  const soundingExes = useRouterStore((s) => s.soundingExes);
  const logs = useRouterStore((s) => s.logs);
  const applying = useRouterStore((s) => s.applying);
  const stopAllRoutes = useRouterStore((s) => s.stopAllRoutes);
  const selectProcess = useRouterStore((s) => s.selectProcess);

  /* The program the card speaks about. A live route first; without one, the
     program that is sounding right now — because the card's question ("where
     is this going?") has an answer even when the answer is Windows' default,
     and an empty card answers nothing. `viaDefault` marks that state so the
     destination chip says so instead of implying a route exists. */
  const active = useMemo(() => {
    for (const [rawPid, ids] of Object.entries(routedPids)) {
      if (ids.length === 0) continue;
      const pid = Number(rawPid);
      const session = sessions.find((s) => s.pid === pid);
      if (session === undefined) continue;
      return { session, deviceIds: ids, viaDefault: false };
    }
    const sounding = sessions.find((s) => soundingExes[s.exe_name.toLowerCase()] === true);
    const session = sounding ?? sessions[0];
    if (session === undefined) return null;
    return {
      session,
      deviceIds: defaultDeviceId === null ? [] : [defaultDeviceId],
      viaDefault: true,
    };
  }, [routedPids, sessions, soundingExes, defaultDeviceId]);

  const routedCount = useMemo(
    () => Object.values(routedPids).filter((ids) => ids.length > 0).length,
    [routedPids],
  );

  const playingCount = useMemo(() => {
    let count = 0;
    for (const [rawPid, ids] of Object.entries(routedPids)) {
      if (ids.length === 0) continue;
      const session = sessions.find((s) => s.pid === Number(rawPid));
      if (session !== undefined && soundingExes[session.exe_name.toLowerCase()] === true)
        count += 1;
    }
    return count;
  }, [routedPids, sessions, soundingExes]);

  const deviceName = useCallback(
    (id: string) => devices.find((d) => d.id === id)?.name ?? t('shell.home.unknownDevice'),
    [devices, t],
  );

  const openActive = useCallback(() => {
    if (active !== null) selectProcess(active.session.pid);
    onNavigate('router');
  }, [active, onNavigate, selectProcess]);

  const title = active?.session.display_name ?? active?.session.exe_name ?? '';
  const first = active?.deviceIds[0] ?? '';

  return (
    <div className="flex h-full flex-col overflow-hidden px-[clamp(28px,4.1vw,60px)] pb-6 pt-[clamp(36px,6.4vw,76px)]">
      <header className="flex items-start justify-between gap-8">
        <div className="min-w-0">
          {/* The wordmark is the interface's own voice: Inter, heavy and tight —
              the same face every other word in the window is set in, so the
              front door reads as the product, not as a poster. */}
          <h1 className="text-[clamp(52px,7.2vw,96px)] font-bold leading-[0.9] tracking-[-0.035em] text-text-primary">
            AAR
          </h1>
          <p className="ml-1 mt-[clamp(14px,1.6vw,22px)] text-[clamp(15px,1.45vw,20px)] font-light tracking-[0.005em] text-text-secondary">
            {t('shell.tagline')}
          </p>
        </div>

        <div className="flex flex-none items-center gap-2.5 pt-[clamp(16px,2.6vw,40px)]">
          <span className="flex h-[32px] items-center gap-2 rounded-full border border-line bg-surface px-4 text-sm text-text-secondary">
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                routedCount === 0 ? 'bg-text-muted' : 'bg-accent'
              }`}
            />
            {routedCount === 0
              ? t('shell.home.idle')
              : t('shell.home.status', { n: routedCount, m: playingCount })}
          </span>
          <button
            type="button"
            onClick={() => void stopAllRoutes()}
            disabled={routedCount === 0 || applying}
            aria-label={t('shell.home.stopAll')}
            title={t('shell.home.stopAll')}
            className="pressable grid h-[38px] w-[38px] place-items-center rounded-full border border-line bg-surface text-text-secondary outline-none hover:border-line-strong hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent/50 disabled:cursor-default disabled:opacity-35"
          >
            <span aria-hidden="true" className="h-2 w-2 rounded-[1.5px] bg-current opacity-80" />
          </button>
        </div>
      </header>

      <section
        className="aar-glass mt-[clamp(22px,3.4vw,38px)] rounded-card px-6 pb-2 pt-5"
        aria-label={t('shell.home.flow')}
      >
        <div className="flex items-start justify-between gap-6">
          <div>
            <h2 className="text-lg font-medium text-text-primary">{t('shell.home.flow')}</h2>
            <p className="mt-1 text-sm text-text-muted">{t('shell.home.flowSub')}</p>
          </div>
        </div>

        {active === null || active.deviceIds.length === 0 ? (
          // Even the empty answer keeps the card's shape: a dimmed wire with an
          // honest label on the left and, when one exists, the real default
          // device on the right. The card never collapses into a sentence.
          <div className="flex min-h-[128px] flex-col justify-center gap-2">
            <div className="flex items-center opacity-80">
              <span className="flex h-[52px] items-center gap-3 rounded-full border border-dashed border-line px-5 text-sm text-text-muted">
                {t('shell.home.noProgram')}
              </span>

              <span
                aria-hidden="true"
                className="h-px w-[clamp(28px,5vw,86px)] flex-none bg-line"
              />

              <span
                aria-hidden="true"
                className="relative grid h-[56px] w-[56px] flex-none place-items-center rounded-full border border-line bg-surface-sunken"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  className="text-text-muted"
                >
                  <path d="M12 5.6v3M12 15.4v3M7.8 8.2v7.6M16.2 8.2v7.6M4.6 10.4v3.2M19.4 10.4v3.2" />
                </svg>
              </span>

              <span
                aria-hidden="true"
                className="h-px w-[clamp(28px,5vw,86px)] flex-none bg-line"
              />

              {defaultDeviceId === null ? (
                <span className="flex h-[52px] items-center gap-3 rounded-full border border-dashed border-line px-5 text-sm text-text-muted">
                  {t('shell.home.windowsOutput')}
                </span>
              ) : (
                <FlowChip
                  label={deviceName(defaultDeviceId)}
                  icon="device"
                  onClick={() => onNavigate('router')}
                />
              )}

              <span
                aria-hidden="true"
                className="ml-auto hidden items-end gap-[3px] opacity-60 sm:flex"
              >
                {[9, 14, 22, 30, 38, 44, 48, 42, 34, 26, 20, 15, 11, 8].map((h, i) => (
                  <i key={i} style={{ height: h }} className="w-[3px] rounded-[2px] bg-accent/30" />
                ))}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('router')}
              className="w-fit text-sm text-accent underline-offset-4 hover:underline"
            >
              {t('shell.home.emptyAction')}
            </button>
          </div>
        ) : (
          <div className="flex min-h-[128px] items-center">
            <FlowChip label={title} icon="app" onClick={openActive} />

            <span
              aria-hidden="true"
              className="relative h-px w-[clamp(28px,5vw,86px)] flex-none bg-line"
            >
              <i className="absolute -right-[3px] -top-[2px] h-[5px] w-[5px] rounded-full bg-accent" />
            </span>

            <button
              type="button"
              onClick={openActive}
              aria-label={t('shell.home.chain')}
              className="pressable relative grid h-[64px] w-[64px] flex-none place-items-center rounded-full border border-accent/50 bg-accent-muted outline-none hover:border-accent focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <svg
                width="26"
                height="26"
                viewBox="0 0 24 24"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="1.5"
                strokeLinecap="round"
              >
                <path d="M12 5.6v3M12 15.4v3M7.8 8.2v7.6M16.2 8.2v7.6M4.6 10.4v3.2M19.4 10.4v3.2" />
              </svg>
            </button>

            <span
              aria-hidden="true"
              className="relative h-px w-[clamp(28px,5vw,86px)] flex-none bg-line"
            >
              <i className="absolute -right-[3px] -top-[2px] h-[5px] w-[5px] rounded-full bg-accent" />
            </span>

            <FlowChip label={deviceName(first)} icon="device" onClick={openActive} />

            <span className="flex-1" />
            {/* The spectrum is scenery with a source: heights come from the same
                pseudo-random walk every render, so it never twitches, and it
                says "sound lives here" without ever moving on its own. */}
            <span
              aria-hidden="true"
              className="mr-4 hidden h-16 items-end gap-[3px] opacity-95 sm:flex"
            >
              {Array.from({ length: 30 }, (_, i) => {
                // A mountain, not a wash: a Hann window over a jitter, so the
                // cluster rises to a crest and falls away at both ends — the
                // shape a spectrum settles into.
                const n = i / 29;
                const crest = Math.sin(n * Math.PI);
                const jitter = 0.55 + Math.abs(Math.sin(i * 2.17 + 0.7)) * 0.45;
                const h = 5 + crest * jitter * 55;
                return (
                  <i
                    key={i}
                    // px in the string: React only appends the unit to numbers,
                    // and a unitless string is dropped as invalid CSS.
                    style={{ height: `${h.toFixed(1)}px` }}
                    className="w-[3px] rounded-[2px] bg-accent/55"
                  />
                );
              })}
            </span>
            <button
              type="button"
              onClick={openActive}
              aria-label={t('shell.home.openRouting')}
              className="pressable grid h-10 w-10 flex-none place-items-center rounded-full border border-line bg-surface text-text-secondary outline-none hover:border-accent/35 hover:bg-accent-muted hover:text-accent focus-visible:ring-2 focus-visible:ring-accent/50"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="M2.4 6h7.2M6.6 3 9.6 6l-3 3"
                  stroke="currentColor"
                  strokeWidth="1.15"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        )}
      </section>

      <div className="mt-[clamp(16px,2.4vw,28px)] grid grid-cols-2 gap-6">
        <button
          type="button"
          onClick={() => onNavigate('diagnostics')}
          className="aar-glass pressable group relative h-[clamp(124px,15vw,158px)] overflow-hidden px-5 py-5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          {/* The tile's subject drawn once, as line work: a signal's own path
              running off the card's right edge, in the hairline the window
              already speaks. It fills nothing and glows nowhere. */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute -right-6 top-0 h-full w-[62%]"
            viewBox="0 0 300 190"
            fill="none"
            preserveAspectRatio="none"
          >
            <path
              d="M-10 150 C 60 150 90 60 150 60 S 240 130 310 40"
              stroke="rgb(var(--accent-rgb) / 0.3)"
              strokeWidth="1.25"
            />
            <path
              d="M-10 170 C 70 170 110 100 170 100 S 250 160 310 90"
              stroke="rgb(var(--text-muted-rgb) / 0.25)"
              strokeWidth="1"
            />
          </svg>
          <span className="relative grid h-[34px] w-[34px] place-items-center rounded-[9px] border border-line bg-surface-sunken text-text-secondary">
            <svg
              width="15"
              height="15"
              viewBox="0 0 16 16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
            >
              <rect x="2.4" y="2.4" width="4.8" height="4.8" rx="1.5" />
              <rect x="8.8" y="2.4" width="4.8" height="4.8" rx="1.5" />
              <rect x="2.4" y="8.8" width="4.8" height="4.8" rx="1.5" />
              <rect x="8.8" y="8.8" width="4.8" height="4.8" rx="1.5" opacity="0.45" />
            </svg>
          </span>
          <span className="absolute bottom-4 left-5 z-10">
            <span className="block text-base font-medium text-text-primary">
              {t('shell.home.signal')}
            </span>
            <span className="mt-1 block text-sm text-text-muted">
              {t('shell.home.signalSub', { n: devices.length })}
            </span>
          </span>
          <span className="absolute right-5 top-1/2 z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface-sunken text-text-secondary transition-colors group-hover:border-accent/35 group-hover:bg-accent-muted group-hover:text-accent">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M2.4 6h7.2M6.6 3 9.6 6l-3 3"
                stroke="currentColor"
                strokeWidth="1.15"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('activity')}
          className="aar-glass pressable group relative h-[clamp(124px,15vw,158px)] overflow-hidden px-5 py-5 text-left outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
        >
          {/* The histogram: the tile's own subject drawn as line-work bars in
              the muted ink, quiet enough to sit under the arrow button. */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-[78%] w-[58%]"
            viewBox="0 0 280 150"
            fill="none"
            preserveAspectRatio="none"
          >
            {(
              [
                [10, 34],
                [28, 58],
                [46, 44],
                [64, 88],
                [82, 66],
                [100, 112],
                [118, 84],
                [136, 128],
                [154, 96],
                [172, 138],
                [190, 108],
                [208, 148],
                [226, 118],
                [244, 92],
                [262, 62],
              ] as const
            ).map(([x, h], i) => (
              <rect
                key={i}
                x={x}
                y={150 - h}
                width="7"
                height={h}
                rx="3"
                fill="rgb(var(--text-muted-rgb) / 0.14)"
                opacity={0.55 + ((i * 37) % 40) / 100}
              />
            ))}
          </svg>
          <span className="relative grid h-[34px] w-[34px] place-items-center rounded-[9px] border border-line bg-surface-sunken text-text-secondary">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
              <rect x="2" y="8.6" width="2.2" height="4.4" rx="1" />
              <rect x="5.4" y="5.2" width="2.2" height="7.8" rx="1" />
              <rect x="8.8" y="2.6" width="2.2" height="10.4" rx="1" />
              <rect x="12.2" y="6.8" width="2.2" height="6.2" rx="1" />
            </svg>
          </span>
          <span className="absolute bottom-4 left-5 z-10">
            <span className="block text-base font-medium text-text-primary">
              {t('shell.home.activity')}
            </span>
            <span className="mt-1 block truncate text-sm text-text-muted">
              {logs.length === 0 ? t('shell.home.activitySub') : (logs.at(-1)?.message ?? '')}
            </span>
          </span>
          <span className="absolute right-5 top-1/2 z-10 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full border border-line bg-surface-sunken text-text-secondary transition-colors group-hover:border-accent/35 group-hover:bg-accent-muted group-hover:text-accent">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
              <path
                d="M2.4 6h7.2M6.6 3 9.6 6l-3 3"
                stroke="currentColor"
                strokeWidth="1.15"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </button>
      </div>

      <div className="mt-auto flex items-center justify-between pt-5 font-mono text-[11px] uppercase tracking-[0.14em] text-text-muted">
        <span>{t('shell.home.footer', { n: devices.length })}</span>
        <span>AAR {__APP_VERSION__}</span>
      </div>
    </div>
  );
}
