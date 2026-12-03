import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

export interface GuideColumn {
  name: string;
  need: "required" | "optional";
  text: string;
}

export interface GuideDownload {
  label: string;
  name: string;
  text: string;
  type?: string;
}

function save(d: GuideDownload) {
  const url = URL.createObjectURL(new Blob([d.text], { type: d.type ?? "text/csv" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = d.name;
  link.click();
  URL.revokeObjectURL(url);
}

export default function FileGuide({
  title,
  intro,
  columns,
  table,
  text,
  notes,
  downloads = [],
  accept,
  chooseLabel = "Choose file",
  onFile,
  onClose,
}: {
  title: string;
  intro: React.ReactNode;
  columns?: GuideColumn[];
  table?: string[][];
  text?: string;
  notes?: React.ReactNode;
  downloads?: GuideDownload[];
  accept: string;
  chooseLabel?: string;
  onFile: (file: File) => void;
  onClose: () => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
  return createPortal(
    <div className="guide-backdrop" role="presentation" onClick={onClose}>
      <div
        className="guide"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <header className="guide-head">
          <h2>{title}</h2>
          <button type="button" className="guide-close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="guide-body">
          <p className="guide-intro">{intro}</p>
          <div className="guide-example">
            <span className="guide-label">Example: how your file should look</span>
            {table && (
              <div className="scroll-x">
                <table className="guide-table">
                  <thead>
                    <tr>
                      {table[0].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {table.slice(1).map((row, i) => (
                      <tr key={i}>
                        {row.map((v, j) => (
                          <td key={j}>{v}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {table && (
              <pre className="guide-raw" aria-label="The same example as raw text">
                {table.map((row) => row.join(",")).join("\n")}
              </pre>
            )}
            {text && <pre className="guide-raw">{text}</pre>}
          </div>
          {columns && (
            <ul className="guide-columns">
              {columns.map((c) => (
                <li key={c.name}>
                  <strong>{c.name}</strong>
                  <span className={`guide-need ${c.need === "required" ? "is-required" : ""}`}>
                    {c.need}
                  </span>
                  <span>{c.text}</span>
                </li>
              ))}
            </ul>
          )}
          {notes && <div className="guide-notes">{notes}</div>}
        </div>
        <footer className="guide-foot">
          {downloads.map((d) => (
            <button key={d.name} type="button" className="btn" onClick={() => save(d)}>
              {d.label}
            </button>
          ))}
          <span className="toolbar-gap" />
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            autoFocus
            onClick={() => picker.current?.click()}
          >
            {chooseLabel}
          </button>
          <input
            ref={picker}
            type="file"
            accept={accept}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) {
                onFile(file);
                onClose();
              }
            }}
          />
        </footer>
      </div>
    </div>,
    document.body,
  );
}
