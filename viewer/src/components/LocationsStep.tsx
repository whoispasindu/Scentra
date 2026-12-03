import { useState } from "react";
import type { LocationsCheck } from "../engine/messages";
import { int } from "../lib/format";
import { toCsv } from "../lib/naming";
import FileGuide from "./FileGuide";
import { More } from "./Motion";

export interface LocationsFile {
  name: string;
  text: string;
}

const SAMPLE_PRODUCTS = [
  ["85123A", "WHITE HANGING HEART T-LIGHT HOLDER"],
  ["22423", "REGENCY CAKESTAND 3 TIER"],
  ["84879", "ASSORTED COLOUR BIRD ORNAMENT"],
  ["21212", "PACK OF 72 RETROSPOT CAKE CASES"],
  ["20725", "LUNCH BAG RED RETROSPOT"],
];

export const LOCATION_COLUMNS = ["code", "name", "location", "fixed"];

function example(labels: string[]): string[][] {
  const picks = [
    0,
    1,
    Math.floor(labels.length / 3),
    Math.floor(labels.length / 2),
    labels.length - 1,
  ];
  return [
    LOCATION_COLUMNS,
    ...SAMPLE_PRODUCTS.map(([code, name], i) => [
      code,
      name,
      labels[picks[i]] ?? "",
      i === 1 ? "yes" : "",
    ]),
  ];
}

export default function LocationsStep({
  labels,
  value,
  check,
  checking,
  error,
  busy,
  onChoose,
  onClear,
}: {
  labels: string[];
  value: LocationsFile | null;
  check: LocationsCheck | null;
  checking: boolean;
  error: string | null;
  busy: boolean;
  onChoose: (file: LocationsFile) => void;
  onClear: () => void;
}) {
  const [guide, setGuide] = useState(false);
  const table = example(labels);
  const skipped = check?.problem_count ?? 0;
  return (
    <>
      {guide && (
        <FileGuide
          title="Where your products are now"
          intro={
            <>
              One line per product: its code, and the slot it sits in today. Every layout in the
              comparison starts from here, and products marked <strong>fixed</strong> never move.
            </>
          }
          table={table}
          columns={[
            {
              name: "code",
              need: "required",
              text: "Product code, the same as in your order file (Item Code)",
            },
            {
              name: "name",
              need: "optional",
              text: "Product name, only to help you read the file",
            },
            {
              name: "location",
              need: "required",
              text: `Slot name in this warehouse, such as ${labels[0] ?? "A01-B01-L1"}`,
            },
            {
              name: "fixed",
              need: "optional",
              text: "yes (or x, 1, true) if the product must stay where it is: no layout moves it, and nothing else takes its slot",
            },
          ]}
          notes={
            <>
              Location names must match this warehouse's slot names (step 1); for a drawn plan,
              those are its location names, so your own codes work once they are imported in the
              drawer. Easiest way: <strong>download every slot name</strong>, fill in the code of
              the product in each slot, and leave empty slots blank. Columns can be in any order if
              the first line names them; commas, semicolons or tabs all work. One product per slot.
            </>
          }
          downloads={[
            {
              label: "Download every slot name",
              name: "slot_list.csv",
              text: toCsv([LOCATION_COLUMNS, ...labels.map((l) => ["", "", l, ""])]),
            },
            { label: "Download this example", name: "locations_example.csv", text: toCsv(table) },
          ]}
          accept=".csv,.tsv,.txt"
          chooseLabel="Choose locations file"
          onClose={() => setGuide(false)}
          onFile={async (file) => onChoose({ name: file.name, text: await file.text() })}
        />
      )}
      <div className="locations-drop">
        <div style={{ flex: "1 1 200px", minWidth: 0 }}>
          <div className="locations-name">{value ? value.name : "No locations file"}</div>
          <div className="sub" style={{ margin: 0 }}>
            {value
              ? checking
                ? "Checking against the warehouse…"
                : check
                  ? `${int(check.placed)} products placed · ${int(check.fixed)} fixed${skipped ? ` · ${int(skipped)} lines skipped` : ""}`
                  : "Not checked yet"
              : "Without it, every layout starts from an ABC layout learnt from your orders"}
          </div>
        </div>
        <button type="button" className="btn" disabled={busy} onClick={() => setGuide(true)}>
          {value ? "Replace" : "Choose file"}
        </button>
        {value && (
          <button type="button" className="btn" disabled={busy} onClick={onClear}>
            Remove
          </button>
        )}
      </div>
      {error && <div className="drawer-error">{error}</div>}
      {value && check && !checking && (
        <div className="locations-report">
          <div className="locations-stats">
            {[
              [int(check.placed), "products placed"],
              [int(check.fixed), "fixed, never moved"],
              [check.in_orders === null ? "–" : int(check.in_orders), "appear in your orders"],
            ].map(([v, text]) => (
              <div key={text}>
                <strong>{v}</strong>
                <span className="muted">{text}</span>
              </div>
            ))}
          </div>
          {check.in_orders !== null && check.in_orders < check.placed && (
            <p className="muted">
              {int(check.placed - check.in_orders)} listed products never appear in your orders;
              their slots count as taken.
            </p>
          )}
          {skipped > 0 && (
            <More summary={`${int(skipped)} line${skipped === 1 ? "" : "s"} skipped`}>
              <ul className="locations-problems">
                {check.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
                {skipped > check.problems.length && (
                  <li>… and {int(skipped - check.problems.length)} more</li>
                )}
              </ul>
            </More>
          )}
          <p className="naming-ok" style={{ margin: 0 }}>
            ✓ Results will compare against your current layout, and fixed products stay put.
          </p>
        </div>
      )}
    </>
  );
}
