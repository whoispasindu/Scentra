import { longDate } from "../lib/format";
import { daysSaved, lastDay, type Profile } from "../lib/profiles";

export default function WarehousePicker({
  profiles,
  activeId,
  onOpen,
  onAdd,
}: {
  profiles: Profile[];
  activeId: string | null;
  onOpen: (id: string) => void;
  onAdd: () => void;
}) {
  return (
    <ul className="wh-picker" aria-label="Saved warehouses">
      {profiles.map((p) => {
        const days = daysSaved(p);
        const last = lastDay(p);
        const shape = "rows" in p.warehouse ? "Drawn plan" : "Rectangle";
        const real = p.locations || p.events.some((e) => e.kind === "resync");
        return (
          <li key={p.id}>
            <button
              type="button"
              className={`wh-picker-card${p.id === activeId ? " is-active" : ""}`}
              onClick={() => onOpen(p.id)}
            >
              <span className="wh-picker-name">{p.name}</span>
              <span className="wh-picker-meta">
                {days ? `${days} days of sales, up to ${longDate(last ?? "")}` : "No sales yet"}
              </span>
              <span className="wh-picker-meta">
                {shape} · {real ? "real locations" : "ABC start assumed"} · edited{" "}
                {longDate(p.updated.slice(0, 10))}
              </span>
              {p.id === activeId && <span className="chip wh-picker-last">Last opened</span>}
              <span className="wh-picker-open" aria-hidden="true">
                Open →
              </span>
            </button>
          </li>
        );
      })}
      <li>
        <button type="button" className="wh-picker-card wh-picker-add" onClick={onAdd}>
          <span className="wh-picker-name">+ Add a warehouse</span>
          <span className="wh-picker-meta">Set it up on the Run page, then save it</span>
        </button>
      </li>
    </ul>
  );
}
