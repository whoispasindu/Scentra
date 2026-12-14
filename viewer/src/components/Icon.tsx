import type { PageId } from "../route";

export const PAGE_ICONS: Record<PageId, string> = {
  home: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  about: "M4 11l8-7 8 7v9h-5v-6H9v6H4z",
  run: "M7 5l12 7-12 7z",
  warehouse: "M3 10l9-6 9 6v10H3zM7 20v-6h10v6M7 17h10",
  "3d": "M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5",
  "top-down": "M4 4h16v16H4zM9 4v16M15 4v16M4 15h16",
  "move-plan": "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  "what-if": "M4 18l5-6 4 3 7-9",
  tests: "M5 12l4 4 10-10",
};

export default function Icon({ d, size = 22 }: { d: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
