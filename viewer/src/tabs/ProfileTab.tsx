import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import FileGuide from "../components/FileGuide";
import { More } from "../components/Motion";
import type { Index } from "../data";
import { engine } from "../engine/client";
import type {
  Inspection,
  LocationsCheck,
  Mapping,
  ProfileMove,
  ProfileSalesResult,
  ProfileState,
} from "../engine/messages";
import type { FloorPlanSpec } from "../lib/floorplan";
import { int, longDate, shortDate } from "../lib/format";
import { label, slotCount } from "../lib/layout";
import { generateLabels, toCsv } from "../lib/naming";
import BackupStatus from "../components/BackupStatus";
import { useBackup } from "../useBackup";
import WarehousePicker, { warehouseShape } from "../components/WarehousePicker";
import WarehouseThumb from "../components/WarehouseThumb";
import {
  activeProfileId,
  addEvent,
  chooseProfile,
  chosenThisVisit,
  addUpload,
  deleteProfile,
  exportName,
  lastDay,
  listProfiles,
  loadSales,
  moveStatus,
  newId,
  now,
  overlap,
  packInBackground,
  packProfile,
  removeEvent,
  removeUpload,
  replaySettings,
  saveProfile,
  setMoveStatus,
  unpackProfile,
  type MoveStatus,
  type Profile,
  type ProfileEvent,
  type Sales,
} from "../lib/profiles";

const MOVE_COLUMNS = [
  "order",
  "sku",
  "product",
  "from_location",
  "to_location",
  "partner_sku",
  "partner_product",
  "moves",
  "status",
];

function download(name: string, data: string | Uint8Array, type: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function slotNames(index: Index, profile: Profile): string[] {
  const w = profile.warehouse;
  if ("rows" in w)
    return (w as FloorPlanSpec).labels?.length ? (w.labels as string[]) : generateLabels(w);
  const meta = { ...index.warehouse, ...w };
  return Array.from({ length: slotCount(meta) }, (_, s) => label(meta, s));
}

function movesCsv(moves: ProfileMove[]): string {
  return toCsv([
    MOVE_COLUMNS,
    ...moves.map((m) => MOVE_COLUMNS.map((c) => String(m[c as keyof ProfileMove] ?? ""))),
  ]);
}

function exportExtras(state: ProfileState | null) {
  return {
    layout_csv: state?.layout_csv,
    moves_csv: state?.tonight ? movesCsv(state.tonight.moves) : undefined,
  };
}

function describe(event: ProfileEvent): string {
  if (event.kind === "resync") return `New locations file ${event.name}`;
  if (event.kind === "manual")
    return `${event.sku} moved to ${event.to}${event.note ? ` (${event.note})` : ""}`;
  const verb = event.kind === "done" ? "Done" : "Skipped";
  return `${verb}: ${event.sku} ${event.from} → ${event.to}${event.partner ? `, swap with ${event.partner}` : ""}`;
}

type Adding =
  | { step: "idle" }
  | { step: "busy"; message: string }
  | { step: "mapping"; name: string; inspection: Inspection; mapping: Mapping; dayfirst: boolean }
  | {
      step: "overlap";
      name: string;
      found: ProfileSalesResult;
      days: string[];
      mapping: Mapping;
      dayfirst: boolean;
    }
  | { step: "added"; text: string };

export default function ProfileTab({ index }: { index: Index }) {
  const [profiles, setProfiles] = useState<Profile[] | null>(null);
  const [activeId, setActiveId] = useState<string | null>(activeProfileId);
  const [picking, setPicking] = useState(() => !chosenThisVisit());
  const [sales, setSales] = useState<{ id: string; sales: Sales } | null>(null);
  const [state, setState] = useState<{ key: string; id: string; state: ProfileState } | null>(null);
  const [replayError, setReplayError] = useState<{ key: string; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [adding, setAdding] = useState<Adding>({ step: "idle" });
  const [salesGuide, setSalesGuide] = useState(false);
  const [manual, setManual] = useState({ sku: "", to: "", night: "" });
  const [placing, setPlacing] = useState<Record<string, string>>({});
  const [resync, setResync] = useState<{
    name: string;
    text: string;
    check: LocationsCheck;
  } | null>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const resyncInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    listProfiles().then(setProfiles, (e: Error) => setError(e.message));
  }, []);

  useEffect(
    () =>
      engine.listen((reply) => {
        if (reply.type === "status") setStatus(reply.message);
      }),
    [],
  );

  const profile = useMemo(() => {
    if (!profiles?.length) return null;
    return profiles.find((p) => p.id === activeId) ?? profiles[0];
  }, [profiles, activeId]);

  useEffect(() => {
    if (!profile) return;
    if (sales?.id === profile.id) return;
    let active = true;
    loadSales(profile).then(
      (found) => active && setSales({ id: profile.id, sales: found }),
      (e: Error) => active && setError(e.message),
    );
    return () => {
      active = false;
    };
  }, [profile, sales?.id]);

  const replayKey = profile
    ? JSON.stringify([
        profile.id,
        profile.uploads,
        profile.events,
        profile.locations?.text.length,
        profile.params,
        profile.minutes_per_move,
      ])
    : "";
  const current = state?.key === replayKey ? state.state : null;
  const shown = current ?? (state?.id === profile?.id ? state?.state : null) ?? null;
  const replayFailed = replayError?.key === replayKey ? replayError.message : null;

  useEffect(() => {
    if (!profile || sales?.id !== profile.id || !profile.uploads.length) return;
    let active = true;
    const key = replayKey;
    const timer = window.setTimeout(() => {
      engine
        .init()
        .then(() => {
          setStatus("Replaying your saved days");
          return engine.request<ProfileState>({
            type: "profile-state",
            settings: replaySettings(profile, sales.sales),
          });
        })
        .then(
          (found) => active && setState({ key, id: profile.id, state: found }),
          (e: Error) => active && setReplayError({ key, message: e.message }),
        );
    }, 400);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [profile, sales, replayKey]);

  const pack = useCallback(async () => {
    if (!profile || sales?.id !== profile.id) return null;
    return packInBackground(profile, sales.sales, exportExtras(current));
  }, [profile, sales, current]);
  const settled = !!profile && (!profile.uploads.length || !!current || !!replayFailed);
  const backup = useBackup(profile, settled && sales?.id === profile?.id, pack);

  const names = useMemo(() => (profile ? slotNames(index, profile) : []), [index, profile]);

  const update = useCallback(async (next: Profile, added: Sales = {}, drop: string[] = []) => {
    setError(null);
    try {
      await saveProfile(next, added, drop);
      setProfiles((list) => [next, ...(list ?? []).filter((p) => p.id !== next.id)]);
      setSales((s) => {
        const base = s?.id === next.id ? { ...s.sales } : {};
        for (const id of drop) delete base[id];
        return { id: next.id, sales: { ...base, ...added } };
      });
    } catch (e) {
      setError(`Could not save to this browser: ${(e as Error).message}`);
    }
  }, []);

  const choose = (id: string) => {
    chooseProfile(id);
    setActiveId(id);
    setPicking(false);
    if (sales?.id !== id) setSales(null);
    setAdding({ step: "idle" });
    setResync(null);
    setPlacing({});
    window.scrollTo({ top: 0 });
  };

  async function importZip(file: File) {
    setError(null);
    try {
      const found = unpackProfile(new Uint8Array(await file.arrayBuffer()));
      const exists = profiles?.some((p) => p.id === found.profile.id);
      if (exists && !window.confirm(`Replace the saved "${found.profile.name}" with this export?`))
        return;
      await saveProfile(found.profile, found.sales);
      setProfiles((list) => [
        found.profile,
        ...(list ?? []).filter((p) => p.id !== found.profile.id),
      ]);
      setSales({ id: found.profile.id, sales: found.sales });
      chooseProfile(found.profile.id);
      setActiveId(found.profile.id);
      setPicking(false);
    } catch (e) {
      setError(`Could not import ${file.name}: ${(e as Error).message}`);
    }
  }

  async function exportZip() {
    if (!profile || sales?.id !== profile.id) return;
    const stamped = { ...profile, exported: now() };
    const bytes = packProfile(stamped, sales.sales, exportExtras(current));
    download(exportName(profile), bytes, "application/zip");
    await update(stamped);
  }

  async function remove() {
    if (!profile) return;
    if (
      !window.confirm(
        `Delete "${profile.name}" from this browser? Its sales and change log are deleted too and cannot be recovered unless you have an export or a backup.`,
      )
    )
      return;
    await deleteProfile(profile);
    setProfiles((list) => (list ?? []).filter((p) => p.id !== profile.id));
    setState(null);
    setSales(null);
    setPicking(true);
  }

  async function readSales(file: File) {
    if (!profile) return;
    setSalesGuide(false);
    setAdding({ step: "busy", message: `Reading ${file.name}` });
    try {
      await engine.init();
      const bytes = await file.arrayBuffer();
      const inspection = await engine.request<Inspection>(
        { type: "inspect", name: file.name, bytes },
        [bytes],
      );
      const saved = profile.mapping;
      const fits = [saved.order_id, saved.sku, saved.date].every((c) =>
        inspection.headers.includes(c),
      );
      const mapping: Mapping = fits
        ? {
            ...saved,
            name: saved.name && inspection.headers.includes(saved.name) ? saved.name : "",
            quantity: "",
          }
        : {
            order_id: inspection.guess.order_id ?? "",
            sku: inspection.guess.sku ?? "",
            date: inspection.guess.date ?? "",
            name: inspection.guess.name ?? "",
            quantity: "",
          };
      if (fits) await saveSales(file.name, mapping, profile.dayfirst);
      else
        setAdding({
          step: "mapping",
          name: file.name,
          inspection,
          mapping,
          dayfirst: profile.dayfirst,
        });
    } catch (e) {
      setAdding({ step: "idle" });
      setError(`Could not read ${file.name}: ${(e as Error).message}`);
    }
  }

  async function saveSales(name: string, mapping: Mapping, dayfirst: boolean) {
    if (!profile) return;
    setAdding({ step: "busy", message: "Checking the rows" });
    try {
      const found = await engine.request<ProfileSalesResult>({
        type: "profile-sales",
        mapping,
        dayfirst,
      });
      if (!found.days.length) throw new Error("no usable rows: check the columns");
      const days = overlap(profile, found.days);
      if (days.length) setAdding({ step: "overlap", name, found, days, mapping, dayfirst });
      else await commitSales(name, found, mapping, dayfirst, "replace");
    } catch (e) {
      setAdding({ step: "idle" });
      setError(`Could not add ${name}: ${(e as Error).message}`);
    }
  }

  async function commitSales(
    name: string,
    found: ProfileSalesResult,
    mapping: Mapping,
    dayfirst: boolean,
    keep: "replace" | "keep",
  ) {
    if (!profile) return;
    const id = newId("sales");
    const report = found.report;
    const { profile: next, removed } = addUpload(
      { ...profile, mapping, dayfirst },
      {
        id,
        name,
        added: now(),
        days: found.days,
        first_day: report.first_day,
        last_day: report.last_day,
        lines: report.rows_kept,
        orders: report.orders,
        products: report.skus,
      },
      keep,
    );
    await update(
      next,
      removed.includes(id) ? {} : { [id]: found.csv },
      removed.filter((r) => r !== id),
    );
    const skipped = report.rows_read - report.rows_kept;
    const kept = next.uploads.find((u) => u.id === id)?.days.length ?? 0;
    setAdding({
      step: "added",
      text: kept
        ? `Added ${int(kept)} of the ${int(found.days.length)} day${found.days.length === 1 ? "" : "s"} in ${name} (the file has ${int(report.rows_kept)} usable lines${skipped ? `; ${int(skipped)} rows skipped` : ""}).`
        : `Nothing added from ${name}: every day in it was already saved.`,
    });
  }

  async function mark(move: ProfileMove, status: MoveStatus | null) {
    if (!profile || !shown?.tonight) return;
    await update(setMoveStatus(profile, shown.tonight.night, move, status));
  }

  async function markAll(status: MoveStatus) {
    if (!profile || !shown?.tonight) return;
    let next = profile;
    for (const move of shown.tonight.moves)
      if (!moveStatus(next, shown.tonight.night, move.sku))
        next = setMoveStatus(next, shown.tonight.night, move, status);
    await update(next);
  }

  async function record(sku: string, to: string, night: string, note: string) {
    if (!profile) return;
    await update(
      addEvent(profile, {
        id: newId("change"),
        at: now(),
        kind: "manual",
        night,
        sku: sku.trim().toUpperCase(),
        to: to.trim(),
        note,
      }),
    );
  }

  async function readResync(file: File) {
    if (!profile) return;
    setError(null);
    try {
      const text = await file.text();
      await engine.init();
      const check = await engine.request<LocationsCheck>({
        type: "locations",
        text,
        warehouse: profile.warehouse,
      });
      setResync({ name: file.name, text, check });
    } catch (e) {
      setError(`Could not read ${file.name}: ${(e as Error).message}`);
    }
  }

  if (profiles === null) return <main className="main muted">Opening your saved warehouses…</main>;

  const hidden = (
    <input
      ref={importInput}
      type="file"
      accept=".zip"
      hidden
      onChange={(event) => {
        const file = event.target.files?.[0];
        event.target.value = "";
        if (file) void importZip(file);
      }}
    />
  );

  if (!profile)
    return (
      <main className="main">
        {hidden}
        <section className="card quickstart" aria-labelledby="profile-empty">
          <div style={{ flex: "1 1 420px", minWidth: 0 }}>
            <h1 id="profile-empty">Save your warehouse</h1>
            <p className="sub">
              Keep your warehouse, its daily sales and every move you make in this browser. Add each
              day's sales, get tonight's moves, and mark what was done. Nothing leaves this browser.
            </p>
            <ol className="profile-steps">
              <li>
                On the Run page, set your warehouse and load your sales (and where products are
                now).
              </li>
              <li>
                After the run, press <strong>Save as my warehouse</strong>.
              </li>
              <li>
                Come back here every day to add the day's sales and confirm the night's moves.
              </li>
            </ol>
          </div>
          <div className="quickstart-actions">
            <a className="btn btn-primary btn-large" href="#/run">
              Set it up on the Run page
            </a>
            <button
              type="button"
              className="btn btn-large"
              onClick={() => importInput.current?.click()}
            >
              Import a saved profile (.zip)
            </button>
            <p className="muted" style={{ margin: 0 }}>
              Used Scentra here before and your warehouses are gone? Import the newest file for each
              one from your backup folder.
            </p>
          </div>
        </section>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
      </main>
    );

  if (profiles.length > 1 && picking)
    return (
      <main className="main">
        {hidden}
        <section className="card home-picker" aria-labelledby="pick-title">
          <div>
            <h1 id="pick-title" style={{ margin: 0, fontSize: 21 }}>
              Which warehouse are you working on?
            </h1>
            <p className="sub" style={{ margin: "4px 0 0" }}>
              {profiles.length} warehouses are saved in this browser. Each keeps its own sales,
              moves and settings.
            </p>
          </div>
          <WarehousePicker
            profiles={profiles}
            activeId={activeId}
            base={index.warehouse}
            onOpen={choose}
            onAdd={() => (window.location.hash = "#/run")}
          />
          <div className="profile-buttons">
            <button type="button" className="btn" onClick={() => importInput.current?.click()}>
              Import a saved profile (.zip)
            </button>
          </div>
        </section>
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
      </main>
    );

  const tonight = shown?.tonight ?? null;
  const night = lastDay(profile);
  const totals = shown?.totals;
  const busyAdding = adding.step === "busy";
  const replaying = !!profile.uploads.length && !current && !replayFailed;
  const exportedStale = !profile.exported || profile.exported < profile.updated;
  const started = profile.created.slice(0, 10);
  const firstNight = profile.uploads.find((u) => u.added.slice(0, 10) === started)?.last_day ?? "";
  const pastNights = (shown?.nights ?? [])
    .filter((n) => n.night >= firstNight)
    .slice(-14)
    .reverse();
  const events = [...profile.events].sort((a, b) => (b.night + b.at).localeCompare(a.night + a.at));

  return (
    <main className="main profile-page">
      {hidden}
      <input
        ref={resyncInput}
        type="file"
        accept=".csv,.tsv,.txt"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void readResync(file);
        }}
      />
      {salesGuide && (
        <FileGuide
          title="Add a day's sales"
          intro={
            <>
              The same kind of file as on the Run page: one row per product per order. It can hold
              one day or many.
            </>
          }
          columns={[
            {
              name: profile.mapping.order_id || "Order id",
              need: "required",
              text: "Groups lines into one pick order",
            },
            {
              name: profile.mapping.sku || "Product code",
              need: "required",
              text: "Your SKU or item code",
            },
            {
              name: profile.mapping.date || "Date",
              need: "required",
              text: "Order date, with or without time",
            },
            {
              name: profile.mapping.name || "Product name",
              need: "optional",
              text: "Shown in the move list",
            },
          ]}
          notes={
            <>
              Files with the same column names as last time are read straight away; otherwise you
              match the columns once. Only order, product, date and name are kept. Days that are
              already saved are flagged before anything is replaced.
            </>
          }
          accept=".csv,.tsv,.txt,.xlsx,.xls,.gz"
          chooseLabel="Choose sales file"
          onClose={() => setSalesGuide(false)}
          onFile={(file) => void readSales(file)}
        />
      )}

      <section
        className="card profile-head"
        aria-labelledby="profile-title"
        data-tip="profile-head"
      >
        <div style={{ flex: "1 1 360px", minWidth: 0 }}>
          <div className="profile-title-row">
            <input
              id="profile-title"
              className="profile-name"
              aria-label="Warehouse name"
              defaultValue={profile.name}
              key={profile.id}
              onBlur={(event) => {
                const name = event.target.value.trim();
                if (name && name !== profile.name)
                  void update({ ...profile, name, updated: now() });
              }}
            />
            {profiles.length > 1 && (
              <span className="chip">
                {profiles.findIndex((p) => p.id === profile.id) + 1} of {profiles.length} warehouses
              </span>
            )}
          </div>
          <p className="sub" style={{ margin: "4px 0 0" }}>
            {night
              ? `${int(profile.uploads.reduce((n, u) => n + u.days.length, 0))} days of sales saved, up to ${longDate(night)}`
              : "No sales saved yet"}
            {shown && ` · ${int(shown.products)} products · ${int(shown.slots)} slots`}
            {shown && shown.fixed > 0 && ` · ${int(shown.fixed)} fixed`}
          </p>
          <BackupStatus backup={backup} exported={profile.exported} exportedStale={exportedStale} />
        </div>
        <div className="profile-actions">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void exportZip()}
            disabled={sales?.id !== profile.id}
          >
            Export profile (.zip)
          </button>
          <button type="button" className="btn" onClick={() => importInput.current?.click()}>
            Import
          </button>
          {profiles.length > 1 && (
            <button type="button" className="btn" onClick={() => setPicking(true)}>
              Switch warehouse
            </button>
          )}
          <a className="btn" href="#/run">
            Add another warehouse
          </a>
          <button type="button" className="btn btn-danger" onClick={() => void remove()}>
            Delete
          </button>
        </div>
      </section>

      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {replayFailed && (
        <div className="error" role="alert">
          Could not replay this profile: {replayFailed}
        </div>
      )}
      {shown?.warnings.map((w) => (
        <div key={w} className="profile-warning" role="note">
          {w}
        </div>
      ))}

      <div className="row">
        <div className="profile-col">
          <section className="card" aria-labelledby="add-sales" data-tip="profile-sales">
            <h2 id="add-sales">1 · Add the day's sales</h2>
            <p className="sub">
              Upload each day's order lines (or several days at once) after picking ends.
            </p>
            {adding.step === "mapping" ? (
              <div className="profile-mapping">
                <p className="muted" style={{ margin: 0 }}>
                  The columns in {adding.name} differ from last time. Match them once:
                </p>
                {(
                  [
                    ["order_id", "Order id", true],
                    ["sku", "Product code", true],
                    ["date", "Date", true],
                    ["name", "Product name", false],
                  ] as const
                ).map(([key, text, required]) => (
                  <label key={key} className="profile-field">
                    <span>
                      {text}
                      {required ? "" : " (optional)"}
                    </span>
                    <select
                      value={adding.mapping[key] ?? ""}
                      onChange={(e) =>
                        setAdding({
                          ...adding,
                          mapping: { ...adding.mapping, [key]: e.target.value },
                        })
                      }
                    >
                      <option value="">{required ? "Choose a column" : "None"}</option>
                      {adding.inspection.headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <label className="profile-check">
                  <input
                    type="checkbox"
                    checked={adding.dayfirst}
                    onChange={(e) => setAdding({ ...adding, dayfirst: e.target.checked })}
                  />
                  Dates are written day first (31/12/2026)
                </label>
                <div className="profile-buttons">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={
                      !adding.mapping.order_id || !adding.mapping.sku || !adding.mapping.date
                    }
                    onClick={() => void saveSales(adding.name, adding.mapping, adding.dayfirst)}
                  >
                    Check and add
                  </button>
                  <button type="button" className="btn" onClick={() => setAdding({ step: "idle" })}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : adding.step === "overlap" ? (
              <div className="profile-mapping">
                <p style={{ margin: 0 }}>
                  <strong>{int(adding.days.length)}</strong> of the {int(adding.found.days.length)}{" "}
                  days in {adding.name} are already saved ({shortDate(adding.days[0])}
                  {adding.days.length > 1
                    ? ` to ${shortDate(adding.days[adding.days.length - 1])}`
                    : ""}
                  ).
                </p>
                <div className="profile-buttons">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() =>
                      void commitSales(
                        adding.name,
                        adding.found,
                        adding.mapping,
                        adding.dayfirst,
                        "replace",
                      )
                    }
                  >
                    Replace those days with this file
                  </button>
                  <button
                    type="button"
                    className="btn"
                    onClick={() =>
                      void commitSales(
                        adding.name,
                        adding.found,
                        adding.mapping,
                        adding.dayfirst,
                        "keep",
                      )
                    }
                  >
                    Keep the saved days, add only new ones
                  </button>
                  <button type="button" className="btn" onClick={() => setAdding({ step: "idle" })}>
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="profile-buttons">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busyAdding}
                  onClick={() => setSalesGuide(true)}
                >
                  {busyAdding ? `${adding.message}…` : "Add a sales file"}
                </button>
                {adding.step === "added" && <span className="naming-ok">✓ {adding.text}</span>}
              </div>
            )}
          </section>

          <section className="card" aria-labelledby="tonight-title" data-tip="profile-tonight">
            <div className="profile-card-head">
              <h2 id="tonight-title">
                2 · Tonight's moves{tonight ? `, after ${longDate(tonight.night)}` : ""}
              </h2>
              {tonight && tonight.moves.length > 0 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    download(`moves_${tonight.night}.csv`, movesCsv(tonight.moves), "text/csv")
                  }
                >
                  Download list
                </button>
              )}
            </div>
            {!profile.uploads.length ? (
              <p className="muted">Add sales first.</p>
            ) : !tonight ? (
              <p className="muted">
                {replayFailed ? "Not available." : `${status || "Replaying"}…`}
              </p>
            ) : tonight.moves.length === 0 ? (
              <p className="muted">
                No move is worth its cost tonight: the busiest products are already near dispatch.
              </p>
            ) : (
              <>
                <p className="sub">
                  Do them in order. Mark each one as it is done, or skipped; only moves marked done
                  change the saved layout.
                </p>
                <div className="table-wrap">
                  <table className="table profile-moves">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Product</th>
                        <th>From → to</th>
                        <th>Swaps with</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tonight.moves.map((m) => {
                        const state = moveStatus(profile, tonight.night, m.sku);
                        return (
                          <tr key={m.sku} data-status={state ?? "open"}>
                            <td>{m.order}</td>
                            <td>
                              <strong>{m.sku}</strong>
                              {m.product && <div className="muted">{m.product}</div>}
                            </td>
                            <td className="mono">
                              {m.from_location} → {m.to_location}
                            </td>
                            <td>
                              {m.partner_sku ? (
                                <span className="mono">{m.partner_sku}</span>
                              ) : (
                                <span className="muted">empty slot</span>
                              )}
                            </td>
                            <td>
                              <span className="seg" role="group" aria-label={`Status of ${m.sku}`}>
                                <button
                                  type="button"
                                  aria-pressed={state === "done"}
                                  onClick={() => void mark(m, state === "done" ? null : "done")}
                                >
                                  Done
                                </button>
                                <button
                                  type="button"
                                  aria-pressed={state === "skipped"}
                                  onClick={() =>
                                    void mark(m, state === "skipped" ? null : "skipped")
                                  }
                                >
                                  Skipped
                                </button>
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="profile-buttons">
                  <button type="button" className="btn" onClick={() => void markAll("done")}>
                    Mark the rest done
                  </button>
                  <span className="muted">
                    Moves left open are treated as not done.
                    {current === null && " Updating…"}
                  </span>
                </div>
              </>
            )}
          </section>

          {shown && shown.unplaced_count > 0 && (
            <section className="card" aria-labelledby="unplaced-title">
              <h2 id="unplaced-title">New products to place · {int(shown.unplaced_count)}</h2>
              <p className="sub">
                These products sold but have no slot yet. Put each in a free slot and record where:
                Scentra suggests a free slot as good as its demand.
              </p>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Picks</th>
                      <th>Placed in</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {shown.unplaced.slice(0, 30).map((u) => {
                      const value = placing[u.sku] ?? u.suggested;
                      return (
                        <tr key={u.sku}>
                          <td>
                            <strong>{u.sku}</strong>
                            {u.product && <div className="muted">{u.product}</div>}
                          </td>
                          <td>{int(u.picks)}</td>
                          <td>
                            <input
                              className="profile-slot"
                              list="profile-slots"
                              value={value}
                              aria-label={`Location for ${u.sku}`}
                              onChange={(e) => setPlacing({ ...placing, [u.sku]: e.target.value })}
                            />
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn"
                              disabled={!names.includes(value.trim())}
                              onClick={() =>
                                void record(
                                  u.sku,
                                  value,
                                  night ?? now().slice(0, 10),
                                  "new product placed",
                                )
                              }
                            >
                              Record
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {shown.unplaced_count > 30 && (
                <p className="muted">
                  Showing the 30 busiest of {int(shown.unplaced_count)}. A fresh locations file
                  places them all at once.
                </p>
              )}
            </section>
          )}

          <section className="card" aria-labelledby="changes-title" data-tip="profile-changes">
            <h2 id="changes-title">3 · Record changes made by hand</h2>
            <p className="sub">
              Moved something yourself? Record it so the saved layout matches the floor. Products
              moved into a taken slot swap places with the product there.
            </p>
            <form
              className="profile-manual"
              onSubmit={(event) => {
                event.preventDefault();
                void record(manual.sku, manual.to, manual.night || night || now().slice(0, 10), "");
                setManual({ sku: "", to: "", night: manual.night });
              }}
            >
              <label className="profile-field">
                <span>Product code</span>
                <input
                  value={manual.sku}
                  onChange={(e) => setManual({ ...manual, sku: e.target.value })}
                  required
                />
              </label>
              <label className="profile-field">
                <span>Now in location</span>
                <input
                  list="profile-slots"
                  value={manual.to}
                  onChange={(e) => setManual({ ...manual, to: e.target.value })}
                  required
                />
              </label>
              <label className="profile-field">
                <span>On (after picking)</span>
                <input
                  type="date"
                  value={manual.night || night || ""}
                  onChange={(e) => setManual({ ...manual, night: e.target.value })}
                />
              </label>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={!names.includes(manual.to.trim()) || !manual.sku.trim()}
              >
                Record move
              </button>
            </form>
            {manual.to && !names.includes(manual.to.trim()) && (
              <p className="drawer-problems" style={{ margin: 0 }}>
                {manual.to} is not a location in this warehouse.
              </p>
            )}
            <div className="profile-resync">
              <div>
                <strong>Many changes, or a stock count?</strong>
                <div className="muted">
                  Upload a fresh "where products are now" file: it replaces the saved layout from
                  the chosen day.
                </div>
              </div>
              <button type="button" className="btn" onClick={() => resyncInput.current?.click()}>
                Upload locations file
              </button>
            </div>
            {resync && (
              <div className="profile-mapping">
                <p style={{ margin: 0 }}>
                  {resync.name}: <strong>{int(resync.check.placed)}</strong> products placed,{" "}
                  {int(resync.check.fixed)} fixed
                  {resync.check.problem_count
                    ? `, ${int(resync.check.problem_count)} lines skipped`
                    : ""}
                  .
                </p>
                {resync.check.problems.length > 0 && (
                  <More summary="Skipped lines">
                    <ul className="locations-problems">
                      {resync.check.problems.map((p) => (
                        <li key={p}>{p}</li>
                      ))}
                    </ul>
                  </More>
                )}
                <div className="profile-buttons">
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={resync.check.placed === 0}
                    onClick={() => {
                      void update(
                        addEvent(profile, {
                          id: newId("resync"),
                          at: now(),
                          kind: "resync",
                          night: manual.night || night || now().slice(0, 10),
                          name: resync.name,
                          text: resync.text,
                        }),
                      );
                      setResync(null);
                    }}
                  >
                    Use it from {longDate(manual.night || night || now().slice(0, 10))}
                  </button>
                  <button type="button" className="btn" onClick={() => setResync(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
            <datalist id="profile-slots">
              {names.slice(0, 6000).map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
          </section>
        </div>

        <div className="profile-col">
          <section className="card" aria-labelledby="design-title" data-tip="profile-design">
            <div className="profile-card-head">
              <h2 id="design-title">Warehouse design</h2>
              {shown && <span className="muted">{int(shown.slots)} slots</span>}
            </div>
            <p className="sub" style={{ margin: "2px 0 10px" }}>
              {warehouseShape(profile, index.warehouse)}
            </p>
            <WarehouseThumb warehouse={profile.warehouse} base={index.warehouse} maxHeight={260} />
            <p className="muted" style={{ margin: "8px 0 0" }}>
              Saved with this warehouse. To change the design, set it up on the Run page and save it
              as a new warehouse.
            </p>
          </section>

          <section className="card" aria-labelledby="progress-title" data-tip="profile-progress">
            <div className="profile-card-head">
              <h2 id="progress-title">Since you started</h2>
              {replaying && <span className="chip">Updating…</span>}
            </div>
            {totals ? (
              <>
                <div className="kpis profile-kpis">
                  <div className="kpi">
                    <div className="label">Moves done</div>
                    <div className="value">{int(totals.done_moves)}</div>
                    <div className="note">{int(totals.manual_moves)} changes by hand</div>
                  </div>
                  <div className="kpi">
                    <div className="label">Walk per order</div>
                    <div className="value">
                      {totals.walk_actual ?? "–"}
                      <small>m</small>
                    </div>
                    <div className="note">
                      {totals.walk_unchanged ?? "–"} m if no move had been made
                    </div>
                  </div>
                  <div className="kpi">
                    <div className="label">Walking saved</div>
                    <div className="value">
                      {totals.saved_pct.toFixed(1)}
                      <small>%</small>
                    </div>
                    <div className="note">{totals.walk_hours_saved} h of walking</div>
                  </div>
                  <div className="kpi">
                    <div className="label">Net labour</div>
                    <div className="value">
                      {totals.net_hours > 0 ? "+" : ""}
                      {totals.net_hours}
                      <small>h</small>
                    </div>
                    <div className="note">after {totals.move_hours} h of moves</div>
                  </div>
                </div>
                <p className="muted" style={{ marginBottom: 0 }}>
                  Modelled, not measured: your saved orders are walked on the layout as it was each
                  day (with the moves marked done) and on the same layout without them, using the
                  route model at {index.walking_speed_mps} m/s and {profile.minutes_per_move} min
                  per move (assumptions).
                </p>
              </>
            ) : (
              <p className="muted">
                {profile.uploads.length ? `${status || "Replaying"}…` : "Add sales first."}
              </p>
            )}
          </section>

          {pastNights.length > 0 && (
            <section className="card" aria-labelledby="nights-title">
              <h2 id="nights-title">Recent nights</h2>
              <div className="table-wrap">
                <table className="table profile-nights">
                  <thead>
                    <tr>
                      <th>Night</th>
                      <th>Moves</th>
                      <th>Done</th>
                      <th>Skip</th>
                      <th>Open</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pastNights.map((n) => (
                      <tr key={n.night}>
                        <td>{shortDate(n.night)}</td>
                        <td>{n.suggested}</td>
                        <td>{n.done}</td>
                        <td>{n.skipped}</td>
                        <td>{Math.max(0, n.suggested - n.done - n.skipped + n.extra)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="muted" style={{ margin: 0 }}>
                Open: suggested but never marked, so treated as not done.
              </p>
            </section>
          )}

          <section className="card" aria-labelledby="history-title">
            <div className="profile-card-head">
              <h2 id="history-title">Saved data</h2>
              {current && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => download("current_layout.csv", current.layout_csv, "text/csv")}
                >
                  Download current layout
                </button>
              )}
            </div>
            <h3>Sales uploads</h3>
            <ul className="profile-list">
              {profile.uploads.map((u) => (
                <li key={u.id}>
                  <div>
                    <strong>{u.name}</strong>
                    <span className="muted">
                      {u.days.length === 1
                        ? shortDate(u.days[0])
                        : `${shortDate(u.days[0])} to ${shortDate(u.days[u.days.length - 1])}`}{" "}
                      · {int(u.days.length)} days · {int(u.lines)} lines
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      if (
                        window.confirm(`Remove ${u.name} and its ${u.days.length} days of sales?`)
                      )
                        void update(removeUpload(profile, u.id), {}, [u.id]);
                    }}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
            <h3>
              Changes <span>{int(events.length)}</span>
            </h3>
            {events.length === 0 ? (
              <p className="muted">No moves recorded yet.</p>
            ) : (
              <ul className="profile-list">
                {events.slice(0, 40).map((e) => (
                  <li key={e.id}>
                    <div>
                      <strong>{shortDate(e.night)}</strong>
                      <span>{describe(e)}</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-small"
                      aria-label={`Undo: ${describe(e)}`}
                      onClick={() => void update(removeEvent(profile, e.id))}
                    >
                      Undo
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {events.length > 40 && (
              <p className="muted">The full log is in the export (changes.csv).</p>
            )}
            <More summary="Settings saved with this profile">
              {"rows" in profile.warehouse
                ? `Drawn plan "${profile.warehouse.name}"`
                : "Rectangular warehouse"}{" "}
              · moves per night K = {profile.params.budget} · fade ρ = {profile.params.rho} ·
              threshold θ = {profile.params.theta} · {profile.minutes_per_move} min per move ·{" "}
              {profile.locations
                ? `started from ${profile.locations.name}`
                : "no locations file (ABC start assumed)"}
              . To change them, set up the Run page and save a new profile.
            </More>
          </section>
        </div>
      </div>
    </main>
  );
}
