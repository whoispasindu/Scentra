import { exportName, loadSetting, saveSetting, type Profile } from "./profiles";

type Access = { mode: "readwrite" };

type Folder = FileSystemDirectoryHandle & {
  queryPermission?: (access: Access) => Promise<PermissionState>;
  requestPermission?: (access: Access) => Promise<PermissionState>;
};

type PickerWindow = Window & {
  showDirectoryPicker?: (
    options: Access & { id: string; startIn: "documents" },
  ) => Promise<FileSystemDirectoryHandle>;
};

export interface BackupRecord {
  at: string;
  updated: string;
  file: string;
}

export interface Backup {
  folder: Folder;
  saved: Record<string, BackupRecord>;
}

const SETTING = "backup";
const ACCESS: Access = { mode: "readwrite" };

const granted = (state: PermissionState = "granted") => state === "granted";

export function canBackup(): boolean {
  return typeof (window as PickerWindow).showDirectoryPicker === "function";
}

export async function loadBackup(): Promise<{ backup: Backup; allowed: boolean } | null> {
  const backup = await loadSetting<Backup>(SETTING);
  if (!backup) return null;
  return { backup, allowed: granted(await backup.folder.queryPermission?.(ACCESS)) };
}

export async function pickBackupFolder(): Promise<Backup | null> {
  try {
    const folder = await (window as PickerWindow).showDirectoryPicker!({
      ...ACCESS,
      id: "scentra-backup",
      startIn: "documents",
    });
    const backup: Backup = { folder, saved: {} };
    await saveSetting(SETTING, backup);
    return backup;
  } catch (e) {
    if ((e as Error).name === "AbortError") return null;
    throw e;
  }
}

export async function allowBackup(backup: Backup): Promise<boolean> {
  return granted(await backup.folder.requestPermission?.(ACCESS));
}

export async function stopBackup() {
  await saveSetting(SETTING, undefined);
}

export function backupName(profile: Profile, date = new Date()): string {
  const tag = profile.id.slice(-6);
  return exportName(profile, date).replace(/_([\d-]+)\.zip$/, `_${tag}_$1.zip`);
}

export function backupDue(profile: Profile, record: BackupRecord | undefined): boolean {
  return record?.updated !== profile.updated;
}

let queue: Promise<unknown> = Promise.resolve();

export function writeBackup(
  backup: Backup,
  profile: Profile,
  bytes: Uint8Array,
): Promise<BackupRecord> {
  const write = queue.then(async () => {
    const file = backupName(profile);
    const handle = await backup.folder.getFileHandle(file, { create: true });
    const stream = await handle.createWritable();
    await stream.write(bytes as Uint8Array<ArrayBuffer>);
    await stream.close();
    return { at: new Date().toISOString(), updated: profile.updated, file };
  });
  queue = write.catch(() => undefined);
  return write;
}

export async function recordBackup(id: string, record: BackupRecord) {
  const backup = await loadSetting<Backup>(SETTING);
  if (!backup) return null;
  const saved = { ...backup.saved, [id]: record };
  await saveSetting(SETTING, { ...backup, saved });
  return saved;
}
