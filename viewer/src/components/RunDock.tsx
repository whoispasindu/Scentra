import { href } from "../route";
import { dismissBatch, setDockOpen, summarise, useRerunState } from "../lib/reruns";
import RunBoard, { RunHeader } from "./RunBoard";

export default function RunDock({ onOpenTests }: { onOpenTests: () => void }) {
  const state = useRerunState();
  const sum = summarise(state);
  if (!state.batch.length) return null;
  const open = state.open;
  return (
    <aside
      className={`run-dock ${open ? "is-open" : ""} ${sum.finished ? "is-finished" : ""}`}
      aria-label="Test runner"
    >
      <div className="run-dock-top">
        <button
          type="button"
          className="run-dock-toggle"
          aria-expanded={open}
          onClick={() => setDockOpen(!open)}
        >
          <RunHeader compact />
          <span className="run-dock-chevron" aria-hidden="true" />
        </button>
        {sum.finished && (
          <button
            type="button"
            className="run-dock-close"
            aria-label="Close the test runner"
            onClick={dismissBatch}
          >
            ×
          </button>
        )}
      </div>
      {open && (
        <div className="run-dock-body">
          <RunBoard variant="dock" />
          <a
            className="btn btn-primary"
            href={href({ tab: "tests", day: null })}
            onClick={(event) => {
              event.preventDefault();
              setDockOpen(false);
              onOpenTests();
            }}
          >
            Open the Tests page →
          </a>
        </div>
      )}
    </aside>
  );
}
