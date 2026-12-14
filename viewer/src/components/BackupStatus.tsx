import { longDate } from "../lib/format";
import type { useBackup } from "../useBackup";

function when(iso: string): string {
  const time = new Date(iso);
  const local = new Date(time.getTime() - time.getTimezoneOffset() * 60000).toISOString();
  return `${longDate(local.slice(0, 10))}, ${local.slice(11, 16)}`;
}

export default function BackupStatus({
  backup,
  exported,
  exportedStale,
}: {
  backup: ReturnType<typeof useBackup>;
  exported: string | null;
  exportedStale: boolean;
}) {
  const { supported, folder, allowed, record, due, error } = backup;
  if (!folder)
    return (
      <div className="profile-backup-row" data-tip="profile-backup">
        <p className={`profile-backup${exportedStale ? " is-stale" : ""}`}>
          {exported ? `Last exported ${longDate(exported.slice(0, 10))}.` : "Never exported."}{" "}
          {exportedStale &&
            (supported
              ? "Saved in this browser only: choose a backup folder, or export a copy after each upload."
              : "Saved in this browser only: export a copy after each upload. Automatic backups need Chrome or Edge on a computer.")}
        </p>
        {supported && (
          <button type="button" className="btn btn-small" onClick={() => void backup.choose()}>
            Choose a backup folder
          </button>
        )}
        {error && <p className="profile-backup is-stale">Could not use that folder: {error}.</p>}
      </div>
    );

  const last = record ? `Last backup ${when(record.at)}.` : "No backup yet.";
  const text = !allowed
    ? `Backups to "${folder}" are paused until you allow them again. ${last}`
    : error
      ? `Could not back up to "${folder}": ${error}. ${last}`
      : due
        ? `Backing up to "${folder}"…`
        : `Backed up to "${folder}" on ${when(record!.at)}.`;
  return (
    <div className="profile-backup-row" data-tip="profile-backup">
      <p className={`profile-backup${!allowed || error ? " is-stale" : ""}`} role="status">
        {text}
      </p>
      {!allowed && (
        <button
          type="button"
          className="btn btn-small btn-primary"
          onClick={() => void backup.resume()}
        >
          Resume backups
        </button>
      )}
      {allowed && error && (
        <button type="button" className="btn btn-small" onClick={backup.retry}>
          Try again
        </button>
      )}
      <button type="button" className="btn btn-small" onClick={() => void backup.choose()}>
        Change folder
      </button>
      <button type="button" className="btn btn-small" onClick={() => void backup.stop()}>
        Stop backups
      </button>
    </div>
  );
}
