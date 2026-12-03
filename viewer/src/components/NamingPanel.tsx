import { useState } from "react";
import type { FloorPlanSpec } from "../lib/floorplan";
import {
  DEFAULT_RULE,
  LOCATION_HEADER,
  locationRows,
  parseLocationCsv,
  rackParts,
  toCsv,
  TOKENS,
  type NamingRule,
} from "../lib/naming";
import FileGuide from "./FileGuide";

function Choice<T extends string | number | boolean>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onChange: (v: T) => void;
}) {
  return (
    <div className="naming-choice">
      <span>{label}</span>
      <span className="seg" role="group" aria-label={label}>
        {options.map(([v, text]) => (
          <button
            key={String(v)}
            type="button"
            aria-pressed={value === v}
            onClick={() => onChange(v)}
          >
            {text}
          </button>
        ))}
      </span>
    </div>
  );
}

export default function NamingPanel({
  plan,
  labels,
  repeated,
  update,
  commit,
}: {
  plan: FloorPlanSpec;
  labels: string[];
  repeated: string[];
  update: (next: FloorPlanSpec) => void;
  commit: (next: FloorPlanSpec) => void;
}) {
  const rule = plan.naming ?? DEFAULT_RULE;
  const [guide, setGuide] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (patch: Partial<NamingRule>) => commit({ ...plan, naming: { ...rule, ...patch } });
  const vertical = rule.runs === "columns";
  const own = Object.keys(plan.codes ?? {}).length;
  const rows = locationRows(plan, labels);
  const preview = rows.length > 4 ? [...rows.slice(0, 3), rows[rows.length - 1]] : rows;
  const parts = rackParts(plan, rule);
  const sample = parts
    .slice(0, 2)
    .flatMap((p) =>
      [0, 1]
        .slice(0, plan.levels)
        .map((level) => [
          String(p.row + 1),
          String(p.col + 1),
          String(level + 1),
          `WH1-${String(p.aisle).padStart(2, "0")}-${String(p.bay).padStart(3, "0")}-${p.side}${level + 1}`,
        ]),
    );
  const file = (plan.name.replace(/[^\w-]+/g, "_") || "floor_plan") + "_locations.csv";

  return (
    <>
      <section>
        <h3>Pattern</h3>
        <input
          className="pattern-input"
          value={rule.pattern}
          aria-label="Location code pattern"
          onChange={(e) => update({ ...plan, naming: { ...rule, pattern: e.target.value } })}
        />
        <div className="token-list">
          {TOKENS.map((t) => (
            <button
              key={t.token}
              type="button"
              className="token"
              onClick={() => set({ pattern: rule.pattern + t.token })}
              title={`Add ${t.text}`}
            >
              {t.token}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h3>Numbering</h3>
        <div className="naming-choices">
          <Choice
            label="Racks run"
            value={rule.runs}
            options={[
              ["columns", "Up and down"],
              ["rows", "Left to right"],
            ]}
            onChange={(runs) => set({ runs })}
          />
          <label className="naming-check">
            <input
              type="checkbox"
              checked={rule.pairFaces}
              onChange={(e) => set({ pairFaces: e.target.checked })}
            />
            Racks facing one aisle share its number, sides L and R
          </label>
          <Choice
            label="Aisle 1 is at the"
            value={rule.aisleFrom}
            options={[
              ["start", vertical ? "Left" : "Top"],
              ["end", vertical ? "Right" : "Bottom"],
            ]}
            onChange={(aisleFrom) => set({ aisleFrom })}
          />
          <Choice
            label="Bay 1 is at the"
            value={rule.bayFrom}
            options={[
              ["dispatch", "Dispatch end"],
              ["start", vertical ? "Top" : "Left"],
              ["end", vertical ? "Bottom" : "Right"],
            ]}
            onChange={(bayFrom) => set({ bayFrom })}
          />
          <Choice
            label="Aisles as"
            value={rule.aisleStyle === "letter" ? 0 : rule.aisleDigits}
            options={[
              [1, "1"],
              [2, "01"],
              [3, "001"],
              [0, "A"],
            ]}
            onChange={(v) =>
              set(v === 0 ? { aisleStyle: "letter" } : { aisleStyle: "number", aisleDigits: v })
            }
          />
          <Choice
            label="Bays as"
            value={rule.bayDigits}
            options={[
              [1, "1"],
              [2, "01"],
              [3, "001"],
              [4, "0001"],
            ]}
            onChange={(bayDigits) => set({ bayDigits })}
          />
          <Choice
            label="Levels as"
            value={rule.levelStyle}
            options={[
              ["number", "1, 2"],
              ["letter", "A, B"],
            ]}
            onChange={(levelStyle) => set({ levelStyle })}
          />
        </div>
      </section>
      <section>
        <h3>Preview</h3>
        <ul className="naming-preview">
          {preview.map(([r, c, l, code]) => (
            <li key={`${r}-${c}-${l}`}>
              <span className="muted">
                row {r}, col {c}, level {l}
              </span>
              <strong>{code}</strong>
            </li>
          ))}
        </ul>
        {repeated.length ? (
          <p className="drawer-error">
            {repeated.length} code{repeated.length === 1 ? "" : "s"} repeat, such as {repeated[0]}.
            Add {"{level}"}, {"{side}"} or {"{bay}"} to the pattern.
          </p>
        ) : (
          <p className="naming-ok">✓ {labels.length.toLocaleString()} unique codes</p>
        )}
      </section>
      <section>
        <h3>Your own codes</h3>
        <p className="muted" style={{ marginTop: 0 }}>
          Already have location codes in your warehouse system? Import them; they replace the
          generated names for those slots.
        </p>
        <div className="side-buttons">
          <button
            type="button"
            className="btn"
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob([toCsv([LOCATION_HEADER, ...rows])], { type: "text/csv" }),
              );
              const link = document.createElement("a");
              link.href = url;
              link.download = file;
              link.click();
              URL.revokeObjectURL(url);
            }}
          >
            Download list
          </button>
          <button type="button" className="btn" onClick={() => setGuide(true)}>
            Import codes
          </button>
        </div>
        {own > 0 && (
          <p className="naming-own">
            {own.toLocaleString()} imported code{own === 1 ? "" : "s"} in use ·{" "}
            <button
              type="button"
              className="link-button"
              onClick={() => {
                commit({ ...plan, codes: undefined });
                setMessage(null);
              }}
            >
              clear them
            </button>
          </p>
        )}
        {message && (
          <p className={message.ok ? "naming-ok" : "drawer-error"} role="status">
            {message.text}
          </p>
        )}
      </section>
      {guide && (
        <FileGuide
          title="Import your location codes"
          intro={
            <>
              A CSV file with one line per slot: where the slot is on this plan, and the code your
              warehouse system uses for it. Only the slots you list change.
            </>
          }
          table={[LOCATION_HEADER, ...sample]}
          columns={[
            {
              name: "row",
              need: "required",
              text: "Grid row of the rack, as shown when you hover over the plan",
            },
            { name: "column", need: "required", text: "Grid column of the rack" },
            {
              name: "level",
              need: "required",
              text: `Shelf level, 1 to ${plan.levels} (1 = lowest)`,
            },
            {
              name: "location",
              need: "required",
              text: "Your own code for that slot, exactly as in your warehouse system",
            },
          ]}
          notes={
            <>
              Easiest way: <strong>download the full list for this plan</strong>, type your codes in
              the location column in Excel, save as CSV and import it here. Commas, semicolons or
              tabs all work, and the columns can be in any order if the first line names them. Every
              code must be unique.
            </>
          }
          downloads={[
            {
              label: "Download the full list for this plan",
              name: file,
              text: toCsv([LOCATION_HEADER, ...rows]),
            },
            {
              label: "Download this example",
              name: "location_codes_example.csv",
              text: toCsv([LOCATION_HEADER, ...sample]),
            },
          ]}
          accept=".csv,.tsv,.txt"
          chooseLabel="Choose CSV file"
          onClose={() => setGuide(false)}
          onFile={async (f) => {
            const found = parseLocationCsv(await f.text(), plan);
            if (found.applied)
              commit({ ...plan, codes: { ...(plan.codes ?? {}), ...found.codes } });
            const skipped = found.problems.length;
            setMessage({
              ok: found.applied > 0 && skipped === 0,
              text:
                `${found.applied.toLocaleString()} code${found.applied === 1 ? "" : "s"} imported from ${f.name}.` +
                (skipped
                  ? ` ${skipped.toLocaleString()} line${skipped === 1 ? "" : "s"} skipped: ${found.problems
                      .slice(0, 3)
                      .join(" ")}${skipped > 3 ? " …" : ""}`
                  : ""),
            });
          }}
        />
      )}
    </>
  );
}
