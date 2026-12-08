import { useEffect, useState } from "react";
import { engine } from "../engine/client";
import type { Mapping, ProfileSalesResult, RunSettings } from "../engine/messages";
import {
  chooseProfile,
  keepStorage,
  listProfiles,
  uniqueName,
  newId,
  now,
  PROFILE_FORMAT,
  PROFILE_VERSION,
  saveProfile,
  type Profile,
} from "../lib/profiles";

export default function SaveProfile({
  fileName,
  mapping,
  dayfirst,
  warehouse,
  params,
  minutesPerMove,
  locations,
  disabled,
}: {
  fileName: string;
  mapping: Mapping;
  dayfirst: boolean;
  warehouse: RunSettings["warehouse"];
  params: RunSettings["params"];
  minutesPerMove: number;
  locations: { name: string; text: string } | null;
  disabled: boolean;
}) {
  const [name, setName] = useState("My warehouse");
  const [saved, setSaved] = useState<Profile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    listProfiles().then(
      (found) => {
        setSaved(found);
        setName((current) => uniqueName(current, found));
      },
      () => setSaved([]),
    );
  }, []);
  const clash = saved.some((p) => p.name.trim().toLowerCase() === name.trim().toLowerCase());

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const found = await engine.request<ProfileSalesResult>({
        type: "profile-sales",
        mapping,
        dayfirst,
      });
      const id = newId("sales");
      const stamp = now();
      const profile: Profile = {
        format: PROFILE_FORMAT,
        version: PROFILE_VERSION,
        id: newId("warehouse"),
        name: name.trim() || "My warehouse",
        created: stamp,
        updated: stamp,
        exported: null,
        warehouse,
        params,
        minutes_per_move: minutesPerMove,
        mapping,
        dayfirst,
        locations,
        uploads: [
          {
            id,
            name: fileName,
            added: stamp,
            days: found.days,
            first_day: found.report.first_day,
            last_day: found.report.last_day,
            lines: found.report.rows_kept,
            orders: found.report.orders,
            products: found.report.skus,
          },
        ],
        events: [],
      };
      await saveProfile(profile, { [id]: found.csv });
      await keepStorage();
      chooseProfile(profile.id);
      window.location.hash = "#/warehouse";
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <section className="card save-profile" aria-labelledby="save-profile-title" data-tip="run-save">
      <div style={{ flex: "1 1 280px", minWidth: 0 }}>
        <h2 id="save-profile-title">Use it every day</h2>
        <p className="sub" style={{ margin: "4px 0 0" }}>
          Save this warehouse, its settings{locations ? ", where products are now" : ""} and these
          sales in this browser. Then add each day's sales and confirm each night's moves on{" "}
          <strong>My warehouse</strong>.
        </p>
      </div>
      <form
        className="save-profile-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label className="profile-field">
          <span>Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </label>
        <button type="submit" className="btn btn-primary" disabled={disabled || busy || clash}>
          {busy ? "Saving…" : saved.length ? "Save as a new warehouse" : "Save as my warehouse"}
        </button>
      </form>
      {error && (
        <div className="error" role="alert" style={{ flexBasis: "100%" }}>
          Could not save: {error}
        </div>
      )}
      {saved.length > 0 && (
        <p className="muted" style={{ flexBasis: "100%", margin: 0 }}>
          {clash
            ? `"${name.trim()}" is already saved: pick another name. Each warehouse keeps its own sales and moves.`
            : `${saved.length} warehouse${saved.length === 1 ? " is" : "s are"} already saved (${saved.map((p) => p.name).join(", ")}). This one is saved next to ${saved.length === 1 ? "it" : "them"}; nothing is overwritten.`}
        </p>
      )}
      {!locations && (
        <p className="muted" style={{ flexBasis: "100%", margin: 0 }}>
          Tip: add step 3, where products are now, first. Without it the profile assumes an ABC
          layout.
        </p>
      )}
    </section>
  );
}
