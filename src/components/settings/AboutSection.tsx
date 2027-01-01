import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { ConfirmButton } from '@/components/ui/ConfirmButton';
import { ROW_BUTTON_CLASS, Row } from '@/components/settings/Row';
import { exportProfile, importProfile, latestProfile, openHelpPage } from '@/lib/invoke';
import { useRouterStore } from '@/stores/routerStore';

/** The version, the way back to the documentation, and the one file that
 *  carries every memory — as the page's last section. */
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
  const raiseError = useRouterStore((s) => s.raiseError);
  const addLog = useRouterStore((s) => s.addLog);
  // The update offer lives in the store, not here: the launch pass reads the
  // endpoint before this page exists, and the section unmounts whenever the
  // rail moves — a found version has to survive both.
  const availableUpdate = useRouterStore((s) => s.availableUpdate);
  const updateChecked = useRouterStore((s) => s.updateChecked);
  const updateChecking = useRouterStore((s) => s.updateChecking);
  const updateInstalling = useRouterStore((s) => s.updateInstalling);
  const updateProgress = useRouterStore((s) => s.updateProgress);
  const checkForUpdates = useRouterStore((s) => s.checkForUpdates);
  const installUpdate = useRouterStore((s) => s.installUpdate);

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

  // One of the three answers the row can honestly give, in the order a reader
  // needs them: what is happening now, what is on offer, what the last look
  // said. Null before any look — "up to date" is a claim about the endpoint,
  // not a default.
  const percent =
    updateProgress !== null && updateProgress.total !== null && updateProgress.total > 0
      ? Math.min(100, Math.floor((updateProgress.downloaded * 100) / updateProgress.total))
      : null;
  const updateNote = updateInstalling
    ? percent === null
      ? t('settings.updateDownloadingNoSize')
      : t('settings.updateDownloading', { percent })
    : availableUpdate !== null
      ? t('settings.updateAvailableNote', { version: availableUpdate.version })
      : updateChecked
        ? t('settings.updateCurrent', { version: __APP_VERSION__ })
        : null;

  return (
    <>
      <Row title={t('settings.update')}>
        {availableUpdate !== null ? (
          // The one action here that stops every route at once — the app closes
          // and the installer relaunches it — so it asks once, the same shape
          // the stop-all and reset controls use.
          <span data-update-install>
            <ConfirmButton
              label={t('settings.updateInstall')}
              confirmLabel={t('settings.updateInstallConfirm')}
              onConfirm={() => void installUpdate()}
              disabled={updateInstalling}
            />
          </span>
        ) : (
          <button
            type="button"
            data-update-check
            disabled={updateChecking}
            onClick={() => void checkForUpdates()}
            className={ROW_BUTTON_CLASS}
          >
            {t(updateChecking ? 'settings.updateChecking' : 'settings.updateCheck')}
          </button>
        )}
      </Row>
      {updateNote !== null && (
        <p className="-mt-2 max-w-[60ch] text-xs leading-relaxed text-text-muted" data-update-note>
          {updateNote}
        </p>
      )}
      <Row title={t('settings.help')}>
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
      <Row title={t('settings.profile')}>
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
    </>
  );
}
