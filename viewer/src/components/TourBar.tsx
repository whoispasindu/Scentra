import { href, type TabId } from "../route";
import { TOUR, tourStep } from "../lib/tour";

interface Props {
  tab: TabId;
  go: (tab: TabId) => void;
}

function Link({ tab, go, primary, children }: Props & { primary?: boolean; children: string }) {
  return (
    <a
      data-tip={primary ? "tour-next" : undefined}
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
    <aside className="tourbar no-print" aria-label="Guide" key={tab}>
      <span className="tour-progress" aria-hidden="true">
        {TOUR.map((s, i) => (
          <i key={s.tab} className={i <= index ? "is-done" : ""} />
        ))}
      </span>
      <div className="tourbar-text">
        <strong>
          <span className="muted">
            {index + 1}/{TOUR.length}
          </span>{" "}
          {step.title}
        </strong>
        <span className="tourbar-hint">{step.hint}</span>
        {step.more && (
          <details className="more more-inline">
            <summary>How to read this</summary>
            <div className="more-body">{step.more}</div>
          </details>
        )}
      </div>
      <div className="tourbar-buttons">
        {previous && (
          <Link tab={previous.tab} go={go}>
            ← Back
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
