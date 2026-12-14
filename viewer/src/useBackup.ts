import { useCallback, useEffect, useState } from "react";
import {
  allowBackup,
  backupDue,
  canBackup,
  loadBackup,
  pickBackupFolder,
  recordBackup,
  stopBackup,
  writeBackup,
  type Backup,
} from "./lib/backup";
import type { Profile } from "./lib/profiles";

const SETTLE_MS = 1200;

/** Keeps a copy of the open warehouse in the chosen folder after every change. */
export function useBackup(
  profile: Profile | null,
  ready: boolean,
  pack: () => Promise<Uint8Array | null>,
) {
  const [backup, setBackup] = useState<Backup | null>(null);
  const [allowed, setAllowed] = useState(false);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);

  useEffect(() => {
    if (!canBackup()) return;
    loadBackup().then(
      (found) => {
        if (!found) return;
        setBackup(found.backup);
        setAllowed(found.allowed);
      },
      () => undefined,
    );
  }, []);

  const key = profile ? `${profile.id} ${profile.updated}` : "";
  const record = profile ? backup?.saved[profile.id] : undefined;
  const due = !!profile && backupDue(profile, record);
  const error = failed?.key === key ? failed.message : null;

  useEffect(() => {
    if (!profile || !backup || !allowed || !ready || !due || error) return;
    const timer = window.setTimeout(async () => {
      try {
        const bytes = await pack();
        if (!bytes) return;
        const written = await writeBackup(backup, profile, bytes);
        const next = await recordBackup(profile.id, written);
        if (next)
          setBackup((open) => (open?.folder === backup.folder ? { ...open, saved: next } : open));
      } catch (e) {
        if ((e as Error).name === "NotAllowedError") setAllowed(false);
        else if ((e as Error).name === "NotFoundError")
          setFailed({ key, message: "the folder was moved or deleted" });
        else setFailed({ key, message: (e as Error).message });
      }
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [profile, backup, allowed, ready, due, error, pack, key]);

  const choose = useCallback(async () => {
    try {
      const picked = await pickBackupFolder();
      if (!picked) return;
      setFailed(null);
      setBackup(picked);
      setAllowed(true);
    } catch (e) {
      setFailed({ key, message: (e as Error).message });
    }
  }, [key]);

  const resume = useCallback(async () => {
    if (backup) setAllowed(await allowBackup(backup));
  }, [backup]);

  const retry = useCallback(() => setFailed(null), []);

  const stop = useCallback(async () => {
    await stopBackup();
    setBackup(null);
    setFailed(null);
  }, []);

  return {
    supported: canBackup(),
    folder: backup?.folder.name ?? null,
    allowed,
    record,
    due,
    error,
    choose,
    resume,
    retry,
    stop,
  };
}
