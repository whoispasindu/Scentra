import type { WarehouseMeta } from "../data";
import { longDate } from "../lib/format";
import { daysSaved, lastDay, type Profile } from "../lib/profiles";
import WarehouseThumb from "./WarehouseThumb";

export function warehouseShape(profile: Profile, base: WarehouseMeta): string {
  const w = profile.warehouse;
  if ("rows" in w) return `Drawn plan · ${w.levels} levels`;
  const full = { ...base, ...w };
  return `${full.aisles} aisles × ${full.bays} bays × ${full.levels} levels · dispatch ${full.dispatch}`;
}

export default function WarehousePicker({
  profiles,
  activeId,
  base,
  onOpen,
  onAdd,
}: {
  profiles: Profile[];
  activeId: string | null;
  base: WarehouseMeta;
  onOpen: (id: string) => void;
  onAdd: () => void;
}) {
  return (
    <ul className="wh-picker" aria-label="Saved warehouses">
      {profiles.map((p) => {
        const days = daysSaved(p);
        const last = lastDay(p);
        const real = p.locations || p.events.some((e) => e.kind === "resync");
        return (
          <li key={p.id}>
            <a
              href="#/warehouse"
              className={`wh-picker-card${p.id === activeId ? " is-active" : ""}`}
              aria-label={`Open ${p.name}`}
              onClick={(event) => {
                event.preventDefault();
                onOpen(p.id);
              }}
            >
              <span className="wh-picker-thumb">
                <WarehouseThumb warehouse={p.warehouse} base={base} maxHeight={120} compact />
              </span>
              <span className="wh-picker-name">{p.name}</span>
              <span className="wh-picker-meta">{warehouseShape(p, base)}</span>
              <span className="wh-picker-meta">
                {days ? `${days} days of sales, up to ${longDate(last ?? "")}` : "No sales yet"}
              </span>
              <span className="wh-picker-meta">
                {real ? "Real locations" : "ABC start assumed"} · edited{" "}
                {longDate(p.updated.slice(0, 10))}
              </span>
              {p.id === activeId && <span className="chip wh-picker-last">Last opened</span>}
              <span className="wh-picker-open" aria-hidden="true">
                Open →
              </span>
            </a>
          </li>
        );
      })}
      <li>
        <a
          href="#/run"
          className="wh-picker-card wh-picker-add"
          onClick={(event) => {
            event.preventDefault();
            onAdd();
          }}
        >
          <span className="wh-picker-name">+ Add a warehouse</span>
          <span className="wh-picker-meta">Set it up on the Run page, then save it</span>
        </a>
      </li>
    </ul>
  );
}
