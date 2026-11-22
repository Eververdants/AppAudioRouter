import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { AboutSection } from '@/components/settings/AboutSection';
import { AppearanceSection } from '@/components/settings/AppearanceSection';
import { BackgroundSection } from '@/components/settings/BackgroundSection';
import { DelaySection } from '@/components/settings/DelaySection';
import { Rail, type SettingsSection } from '@/components/settings/Rail';
import { RoutingSection } from '@/components/settings/RoutingSection';
import { useSectionLabel } from '@/components/settings/hooks/useSectionLabel';
import { useLanguage } from '@/hooks/useLanguage';
import { useTheme } from '@/hooks/useTheme';
import { MAIN_THREAD_TRANSFORM, SPRING_GLIDE } from '@/lib/motion';
import { isEditableTarget } from '@/lib/productionGuards';
import type { ResetOutcome } from '@/lib/types';
import { useRouterStore } from '@/stores/routerStore';

/**
 * Settings as a full page (not a modal): slides in over the content area from
 * the title-bar gear and slides back out.
 *
 * Laid out the way a settings surface is read: a rail of sections down the left
 * and the chosen section's rows filling the right. The old single column grew
 * with every addition — one long scroll where appearance, routing, delays and
 * the about box all competed for the same attention — and a rail gives each
 * group of decisions its own place without a card around any of them. The page
 * itself is still one flat paper: a rail, a hairline, and rows.
 *
 * What stays in this file is the page's own choreography: which section is
 * showing, the one entrance-only arrival that carries it in, and the Escape
 * that closes the page (and stands down for whatever has the focus). The sync
 * assistant is not mounted here — a route group opens the same one, so the
 * window owns it (see `App.tsx`); the page only yields Escape to it.
 * `settings/*` holds the line shapes (`Row`, `Block`, `DelayRow`,
 * `RememberedChip`), the rail, the six sections, and the two facts the sections
 * ask about — which programs are duplicating, and what each section is called.
 * A section reads the store fields only it uses; the device list arrives as a
 * prop because several sections share it.
 */
export function SettingsPage({ onBack }: { onBack: () => void }) {
  const devices = useRouterStore((s) => s.devices);
  const diagnosticsOpen = useRouterStore((s) => s.diagnosticsOpen);
  // The sync assistant is the window's now (a route group opens the same one);
  // this page only stands down its own Escape while it is up.
  const syncOpen = useRouterStore((s) => s.syncOpen);
  const { theme, setTheme } = useTheme();
  const { language, setLanguage } = useLanguage();
  const sectionLabel = useSectionLabel();

  const [section, setSection] = useState<SettingsSection>('appearance');
  // What the last "reset per-app output" press cleared, and whether it is still
  // being answered. Both live here rather than in the routing section because a
  // section unmounts when the page switches: kept there, the answer would vanish
  // with the switch, and `resetBusy` — the one wipe at a time guard — could be
  // walked around by leaving and coming back mid-press.
  const [resetOutcome, setResetOutcome] = useState<ResetOutcome | null>(null);
  const [resetBusy, setResetBusy] = useState(false);
  // The profile import/export's in-flight flag and its one-line answer live here
  // for the same reason: the about section unmounts when the rail moves, and an
  // import still being answered must not lose its one-at-a-time guard — or its
  // path line — to a section switch (a second press mid-import would race the
  // first for the same memory write and backup).
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileNote, setProfileNote] = useState<string | null>(null);
  // The section that is already on the paper when the page opens lands in
  // place; only a *change* of section plays the arrival. A ref rather than
  // state: it is read on the section's own mount, so it has to be a value that
  // flips after the first render without causing one of its own.
  const firstSection = useRef(true);
  useEffect(() => {
    firstSection.current = false;
  }, []);

  useEffect(() => {
    // Capture phase, and the key is consumed: this page is a full surface, and
    // the Escape that closes it must not also land in whatever sits underneath
    // — a route's undo offer lives one bubble-phase listener away, and spending
    // it silently as a side effect of leaving the page is the exact loss the
    // toast's own comment describes. The stage's pickers and the routed
    // capsule coordinate the same key the same way.
    const onKey = (e: KeyboardEvent) => {
      // Escape belongs to the control that has the focus first: the delay
      // stepper's field, the carrier dropdowns — a listbox that closes
      // itself on Escape carries `data-owns-escape`, so the page stands down
      // for it rather than taking the whole surface down with it. The sync
      // assistant and the diagnostics sheet own the key for their whole open
      // life, the same bargain: each hangs its own window capture listener,
      // and stopPropagation cannot keep a same-node listener from firing, so
      // the page yields rather than closing underneath the sheet.
      if (syncOpen !== null || diagnosticsOpen || isEditableTarget(e.target)) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        onBack();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onBack, syncOpen, diagnosticsOpen]);

  return (
    <div className="flex h-full min-h-0">
      {/* The rail: one section per row, the chosen one marked by a quiet
          fill. It is a place in the title bar, not a pushed page, so it
          carries no back button: the way out is the place the reader came
          from. */}
      <Rail section={section} setSection={setSection} />

      {/* The chosen section, on the paper. One entrance-only arrival keyed by
          the section, so a change of section reads as a new page arriving — and
          no exit: the outgoing section unmounts at once, the way the top-level
          view swap does. ⚠️ Do not wrap this in `AnimatePresence mode="wait"`:
          the theme/language rule is a `layoutId` element, and while one animates
          inside the outgoing section the exit never reports complete, so
          `mode="wait"` holds the next section back forever (choosing a theme or
          language and then changing section left the paper blank). */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[640px] px-8 py-8">
          <motion.div
            key={section}
            initial={firstSection.current ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SPRING_GLIDE}
            transformTemplate={MAIN_THREAD_TRANSFORM}
          >
            {/* The heading rides the same arrival as its rows: a title that
                snaps while the content beneath it eases in reads as two
                half-animations, not as one page change. */}
            <h1 className="mb-4 text-base font-semibold tracking-tight text-text-primary">
              {sectionLabel(section)}
            </h1>
            {section === 'appearance' && (
              <AppearanceSection
                theme={theme}
                setTheme={setTheme}
                language={language}
                setLanguage={setLanguage}
              />
            )}

            {section === 'routing' && (
              <RoutingSection
                devices={devices}
                resetOutcome={resetOutcome}
                setResetOutcome={setResetOutcome}
                resetBusy={resetBusy}
                setResetBusy={setResetBusy}
              />
            )}

            {section === 'background' && <BackgroundSection />}

            {section === 'delays' && <DelaySection devices={devices} />}

            {section === 'about' && (
              <AboutSection
                language={language}
                profileBusy={profileBusy}
                setProfileBusy={setProfileBusy}
                profileNote={profileNote}
                setProfileNote={setProfileNote}
              />
            )}
          </motion.div>
        </div>
      </div>
    </div>
  );
}
