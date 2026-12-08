import { useState } from "react";
import { engine } from "../engine/client";
import type { Mapping, ProfileSalesResult, RunSettings } from "../engine/messages";
import {
  keepStorage,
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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      localStorage.setItem("scentra.profile", profile.id);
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
        <button type="submit" className="btn btn-primary" disabled={disabled || busy}>
          {busy ? "Saving…" : "Save as my warehouse"}
        </button>
      </form>
      {error && (
        <div className="error" role="alert" style={{ flexBasis: "100%" }}>
          Could not save: {error}
        </div>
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
