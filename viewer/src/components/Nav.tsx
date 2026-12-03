import { useLayoutEffect, useRef } from "react";
import { href, TABS, type PageId } from "../route";
import Icon, { PAGE_ICONS } from "./Icon";

const PAGES: { id: PageId; label: string }[] = [{ id: "home", label: "Home" }, ...TABS];

export default function Nav({
  current,
  day,
  onGo,
}: {
  current: PageId;
  day: string | null;
  onGo: (page: PageId) => void;
}) {
  const track = useRef<HTMLElement>(null);
  const pill = useRef<HTMLSpanElement>(null);
  const links = useRef<Partial<Record<PageId, HTMLAnchorElement | null>>>({});

  useLayoutEffect(() => {
    const place = () => {
      const link = links.current[current];
      const marker = pill.current;
      if (!link || !marker) return;
      marker.style.width = `${link.offsetWidth}px`;
      marker.style.transform = `translateX(${link.offsetLeft}px)`;
    };
    place();
    const link = links.current[current];
    const bar = track.current;
    if (link && bar) {
      const hidden =
        link.offsetLeft < bar.scrollLeft ||
        link.offsetLeft + link.offsetWidth > bar.scrollLeft + bar.clientWidth;
      if (hidden) bar.scrollLeft = link.offsetLeft - 8;
    }
    const frame = requestAnimationFrame(() => pill.current?.classList.add("is-ready"));
    const observer = new ResizeObserver(place);
    if (track.current) observer.observe(track.current);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [current]);

  return (
    <nav ref={track} className="nav" aria-label="Pages" data-tip="nav">
      <span ref={pill} className="nav-pill" aria-hidden="true" />
      {PAGES.map((page) => (
        <a
          key={page.id}
          ref={(element) => {
            links.current[page.id] = element;
          }}
          href={href({ tab: page.id, day })}
          aria-current={current === page.id ? "page" : undefined}
          onClick={(event) => {
            event.preventDefault();
            onGo(page.id);
          }}
        >
          <Icon d={PAGE_ICONS[page.id]} size={16} />
          {page.label}
        </a>
      ))}
    </nav>
  );
}
