import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { markTipsSeen, seenTips, SHOW_TIPS, TIPS } from "../lib/tips";
import type { PageId } from "../route";

interface Box {
  top: number;
  left: number;
  width: number;
  height: number;
}

const BUBBLE = 320;
const GAP = 14;
const PAD = 6;

function find(target: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-tip="${target}"]`);
}

const HEIGHT = 200;

type Side = "below" | "above" | "right" | "left";

function placement(box: Box, width: number): Side {
  const below = window.innerHeight - (box.top + box.height);
  const above = box.top;
  const right = window.innerWidth - (box.left + box.width);
  if (below >= HEIGHT + GAP) return "below";
  if (above >= HEIGHT + GAP) return "above";
  if (right >= width + GAP + 12) return "right";
  if (box.left >= width + GAP + 12) return "left";
  return below >= above ? "below" : "above";
}

function pinned(element: HTMLElement | null): boolean {
  for (let node = element; node; node = node.parentElement) {
    const position = getComputedStyle(node).position;
    if (position === "sticky" || position === "fixed") return true;
  }
  return false;
}

function boxOf(element: HTMLElement): Box {
  const r = element.getBoundingClientRect();
  return {
    top: r.top - PAD,
    left: r.left - PAD,
    width: r.width + 2 * PAD,
    height: r.height + 2 * PAD,
  };
}

export default function Tips({ page }: { page: PageId }) {
  const tips = TIPS[page];
  const [step, setStep] = useState<{ page: PageId; index: number } | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const index = step && step.page === page ? step.index : null;

  useEffect(() => {
    if (seenTips(page)) return;
    const timer = window.setTimeout(() => setStep({ page, index: 0 }), 1100);
    return () => window.clearTimeout(timer);
  }, [page]);

  useEffect(() => {
    const start = () => setStep({ page, index: 0 });
    window.addEventListener(SHOW_TIPS, start);
    return () => window.removeEventListener(SHOW_TIPS, start);
  }, [page]);

  useEffect(() => {
    if (index === null) return;
    const tip = tips[index];
    let frame = 0;
    let tries = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const element = find(tip.target);
        setBox(element ? boxOf(element) : null);
      });
    };
    const locate = () => {
      const element = find(tip.target);
      if (!element) {
        if (tries++ < 20) frame = requestAnimationFrame(() => window.setTimeout(locate, 100));
        else setStep(index + 1 < tips.length ? { page, index: index + 1 } : null);
        return;
      }
      const r = element.getBoundingClientRect();
      const header = document.querySelector(".header")?.getBoundingClientRect().bottom ?? 0;
      const room = window.innerHeight - header;
      if (!pinned(element) && (r.top < header + 8 || r.bottom > window.innerHeight - 120)) {
        const offset = r.height > room * 0.7 ? 16 : (room - r.height) / 2;
        window.scrollTo({ top: window.scrollY + r.top - header - offset, behavior: "smooth" });
      }
      measure();
    };
    locate();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const interval = window.setInterval(measure, 400);
    return () => {
      cancelAnimationFrame(frame);
      window.clearInterval(interval);
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
    };
  }, [index, page, tips]);

  const close = () => {
    markTipsSeen(page);
    setStep(null);
    setBox(null);
  };

  useEffect(() => {
    if (index === null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        markTipsSeen(page);
        setStep(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, page]);

  if (index === null || !box) return null;
  const tip = tips[index];
  const last = index === tips.length - 1;
  const width = Math.min(BUBBLE, window.innerWidth - 24);
  const side = placement(box, width);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  let top: number;
  let left: number;
  let arrow: number;
  if (side === "below" || side === "above") {
    const centre = box.left + box.width / 2;
    top = side === "below" ? box.top + box.height + GAP : box.top - GAP;
    left = Math.max(12, Math.min(vw - width - 12, centre - width / 2));
    arrow = Math.max(18, Math.min(width - 18, centre - left));
  } else {
    const middle = Math.max(box.top, 0) / 2 + Math.min(box.top + box.height, vh) / 2;
    top = Math.max(12, Math.min(vh - HEIGHT - 12, middle - HEIGHT / 2));
    left = side === "right" ? box.left + box.width + GAP : box.left - GAP - width;
    arrow = Math.max(20, Math.min(HEIGHT - 20, middle - top));
  }

  return createPortal(
    <>
      <div
        key={`spot-${page}-${index}`}
        className="tip-spot"
        style={{ top: box.top, left: box.left, width: box.width, height: box.height }}
        aria-hidden="true"
      />
      <div
        className={`tip-bubble tip-${side}`}
        role="dialog"
        aria-label={`Tip ${index + 1} of ${tips.length}: ${tip.title}`}
        style={{ top, left, width, ["--arrow" as string]: `${arrow}px` }}
        key={`${page}-${index}`}
      >
        <div className="tip-head">
          <span className="tip-count">
            {index + 1}/{tips.length}
          </span>
          <strong>{tip.title}</strong>
        </div>
        <p>{tip.text}</p>
        <div className="tip-dots" aria-hidden="true">
          {tips.map((t, i) => (
            <i key={t.target + i} className={i === index ? "is-on" : ""} />
          ))}
        </div>
        <div className="tip-actions">
          <button type="button" className="tip-skip" onClick={close}>
            {last ? "Close" : "Skip tips"}
          </button>
          {index > 0 && (
            <button
              type="button"
              className="btn"
              onClick={() => setStep({ page, index: index - 1 })}
            >
              Back
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            autoFocus
            onClick={() => (last ? close() : setStep({ page, index: index + 1 }))}
          >
            {last ? "Got it" : "Next"}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}
