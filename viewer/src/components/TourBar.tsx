import { href, type TabId } from "../route";
import { TOUR, tourStep } from "../lib/tour";

interface Props {
  tab: TabId;
  go: (tab: TabId) => void;
}

function Link({ tab, go, primary, children }: Props & { primary?: boolean; children: string }) {
  return (
    <a
      className={`btn${primary ? " btn-primary" : ""}`}
      href={href({ tab, day: null })}
      onClick={(event) => {
        event.preventDefault();
        go(tab);
        window.scrollTo({ top: 0 });
      }}
    >
      {children}
    </a>
  );
}

export default function TourBar({ tab, go }: Props) {
  const { step, index } = tourStep(tab);
  const previous = TOUR[index - 1];
  const next = TOUR[index + 1];
  return (
    <aside className="tourbar no-print" aria-label="Guide">
      <span className="badge-num">{index + 1}</span>
      <div style={{ flex: "1 1 420px", minWidth: 0 }}>
        <strong>
          Step {index + 1} of {TOUR.length}: {step.title}
        </strong>
        <span className="tourbar-hint">{step.hint}</span>
      </div>
      <div className="tourbar-buttons">
        {previous && (
          <Link tab={previous.tab} go={go}>
            {`← ${index === 1 ? "Back to Run" : "Back"}`}
          </Link>
        )}
        {next ? (
          <Link tab={next.tab} go={go} primary>
            {`Next: ${next.title} →`}
          </Link>
        ) : (
          <Link tab="run" go={go} primary>
            Try your own data →
          </Link>
        )}
      </div>
    </aside>
  );
}
