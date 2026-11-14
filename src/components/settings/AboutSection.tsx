import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { ROW_BUTTON_CLASS, Row } from '@/components/settings/Row';
import { exportProfile, importProfile, latestProfile, openHelpPage } from '@/lib/invoke';
import { useRouterStore } from '@/stores/routerStore';

/** The version, the tour, the two ways back to an explanation, and the one file
 *  that carries every memory — as the page's last section. */
export function AboutSection({
  language,
  profileBusy,
  setProfileBusy,
  profileNote,
  setProfileNote,
}: {
  language: 'zh-CN' | 'en';
  profileBusy: boolean;
  setProfileBusy: (busy: boolean) => void;
  profileNote: string | null;
  setProfileNote: (note: string | null) => void;
}) {
  const { t } = useTranslation();
  const replayWizard = useRouterStore((s) => s.replayWizard);
  const raiseError = useRouterStore((s) => s.raiseError);
  const addLog = useRouterStore((s) => s.addLog);

  // The two presses and their one-line answers arrive from the page: this
  // section unmounts when the rail moves, and an import still being answered
  // must not lose its one-at-a-time guard — or its path line — to a section
  // switch (the routing section's reset lives in the page for the same reason).
  // The line lives under the row rather than in a toast: a path is something a
  // person reads, copies and clicks, and a toast that vanishes in four seconds
  // is none of those.

  const runProfile = useCallback(
    async (task: () => Promise<string>) => {
      setProfileBusy(true);
      setProfileNote(null);
      try {
        // Held in a local, not read back from state: `profileNote` here is still
        // the previous run's note — the `setProfileNote(null)` above has not been
        // rendered back into this closure, and the record would carry that stale
        // path (or an empty line, on the first press) instead of this one's.
        const note = await task();
        setProfileNote(note);
        addLog(note);
      } catch (e) {
        raiseError(t('settings.profileFailed'), { detail: String(e) });
      } finally {
        setProfileBusy(false);
      }
    },
    [addLog, raiseError, t, setProfileBusy, setProfileNote],
  );

  return (
    <>
      {/* The tour is acknowledged once per version and never returns on
                      its own, and there is no other explanation inside the window
                      — so both ways back to "what did that screen say" live here,
                      beside the version number a bug report would quote. */}
      <Row title={t('settings.replayTour')} desc={t('settings.replayTourDesc')}>
        <button type="button" onClick={replayWizard} className={ROW_BUTTON_CLASS}>
          {t('settings.replayTourAction')}
        </button>
      </Row>
      <Row title={t('settings.help')} desc={t('settings.helpDesc')}>
        <button
          type="button"
          onClick={() =>
            void openHelpPage(language.startsWith('zh') ? 'readme-zh' : 'readme').catch(() => {
              raiseError(t('settings.helpFailed'));
            })
          }
          className={ROW_BUTTON_CLASS}
        >
          {t('settings.helpAction')}
        </button>
      </Row>
      <Row title={t('settings.profile')} desc={t('settings.profileDesc')}>
        <span className="flex items-center gap-2">
          <button
            type="button"
            disabled={profileBusy}
            onClick={() =>
              void runProfile(async () => {
                const path = await exportProfile();
                return t('settings.profileSaved', { path });
              })
            }
            className={ROW_BUTTON_CLASS}
          >
            {t('settings.profileExport')}
          </button>
          <button
            type="button"
            disabled={profileBusy}
            onClick={() =>
              void runProfile(async () => {
                const path = await latestProfile();
                if (path === null) return t('settings.profileNone');
                const report = await importProfile(path);
                // Nothing restored is not "restored 0 files, restart to apply":
                // the profile carried no file this version manages, so there is
                // nothing to restart for.
                if (report.imported.length === 0) return t('settings.profileImportedNone');
                return t('settings.profileImported', {
                  n: report.imported.length,
                  dir: report.backup_dir,
                });
              })
            }
            className={ROW_BUTTON_CLASS}
          >
            {t('settings.profileImport')}
          </button>
        </span>
      </Row>
      {profileNote !== null && (
        <p
          className="-mt-2 max-w-[60ch] break-all font-mono text-xs leading-relaxed text-text-muted"
          data-profile-note
        >
          {profileNote}
        </p>
      )}
      <div className="py-3">
        <div className="mb-1 flex items-center justify-between gap-4">
          <span className="text-sm font-medium text-text-primary">App Audio Router</span>
          {/* The version is a fact, not an achievement: set in the same
                        monospaced muted type as every other number in the app. */}
          <span className="font-mono text-xs tabular-nums text-text-muted">v{__APP_VERSION__}</span>
        </div>
        <p className="max-w-[52ch] text-xs leading-relaxed text-text-muted">
          {t('settings.aboutDesc')}
        </p>
      </div>
    </>
  );
}
