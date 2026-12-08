import type { TabId } from "../route";

const SHELF = "#e4e2dc";
const BOX = "#d5e5f8";
const HOT = "#2a78d6";
const ROUTE = "#eb6834";

function Frame({ children, night }: { children: React.ReactNode; night?: boolean }) {
  return (
    <svg viewBox="0 0 240 150" className="scene" aria-hidden="true">
      <rect width="240" height="150" rx="14" fill={night ? "#13233d" : "#f4f7fb"} />
      {children}
    </svg>
  );
}

function Rack({ y, boxes, fills }: { y: number; boxes: number; fills?: string[] }) {
  return (
    <g>
      <rect x="18" y={y} width="204" height="30" rx="5" fill={SHELF} />
      {Array.from({ length: boxes }, (_, i) => (
        <rect
          key={i}
          x={24 + i * 25}
          y={y + 5}
          width="20"
          height="20"
          rx="3"
          fill={fills?.[i] ?? BOX}
        />
      ))}
    </g>
  );
}

export function SceneOrders() {
  return (
    <Frame>
      <Rack y={14} boxes={8} />
      <Rack y={104} boxes={8} />
      <line x1="18" x2="222" y1="77" y2="77" stroke="#d8d6cf" strokeDasharray="4 5" />
      <g className="picker">
        <rect
          x="-15"
          y="62"
          width="22"
          height="16"
          rx="3"
          fill="#ffffff"
          stroke="#9aa3ad"
          strokeWidth="1.5"
        />
        <rect x="-12" y="58" width="8" height="8" rx="1.5" fill={HOT} className="picker-box" />
        <circle cx="-10" cy="82" r="2.5" fill="#5b5e66" />
        <circle cx="3" cy="82" r="2.5" fill="#5b5e66" />
        <circle cx="16" cy="56" r="6" fill="#14171c" />
        <rect x="10" y="63" width="12" height="17" rx="5" fill={ROUTE} />
        <line
          x1="10"
          y1="68"
          x2="6"
          y2="66"
          stroke="#14171c"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
      </g>
      {[0, 1, 2].map((i) => (
        <g key={i} className="ticket" style={{ animationDelay: `${i * 0.9}s` }}>
          <rect
            x={178 + i * 14}
            y="46"
            width="16"
            height="20"
            rx="2.5"
            fill="#ffffff"
            stroke="#c9c8c2"
          />
          <line
            x1={181 + i * 14}
            x2={190 + i * 14}
            y1="52"
            y2="52"
            stroke="#9aa3ad"
            strokeWidth="1.5"
          />
          <line
            x1={181 + i * 14}
            x2={188 + i * 14}
            y1="57"
            y2="57"
            stroke="#9aa3ad"
            strokeWidth="1.5"
          />
        </g>
      ))}
    </Frame>
  );
}

const TRAIL_CELLS = [
  [0, 0, 0.1],
  [1, 0, 0.6],
  [2, 0, 0],
  [3, 0, 1.4],
  [4, 0, 0],
  [0, 1, 0],
  [1, 1, 2.1],
  [2, 1, 0.3],
  [3, 1, 0],
  [4, 1, 1.0],
  [0, 2, 1.7],
  [1, 2, 0],
  [2, 2, 2.6],
  [3, 2, 0],
  [4, 2, 0.8],
] as const;

export function SceneTrail() {
  return (
    <Frame>
      {TRAIL_CELLS.map(([c, r, delay]) => {
        const x = 34 + c * 36;
        const y = 22 + r * 38;
        const active = delay > 0;
        return (
          <g key={`${c}-${r}`}>
            <rect x={x} y={y} width="28" height="28" rx="5" fill={SHELF} />
            <rect
              x={x + 3}
              y={y + 3}
              width="22"
              height="22"
              rx="4"
              fill={BOX}
              className={active ? "glow-cell" : undefined}
              style={active ? { animationDelay: `${delay}s` } : undefined}
            />
            {active && (
              <text
                x={x + 14}
                y={y + 4}
                className="plus-one"
                style={{ animationDelay: `${delay}s` }}
                textAnchor="middle"
                fontSize="10"
                fontWeight="800"
                fill={ROUTE}
              >
                +1
              </text>
            )}
          </g>
        );
      })}
    </Frame>
  );
}

export function SceneNight() {
  const stars = [
    [24, 20, 0],
    [60, 12, 0.8],
    [98, 26, 1.6],
    [140, 14, 0.4],
    [200, 30, 1.2],
    [172, 22, 2],
  ];
  return (
    <Frame night>
      {stars.map(([x, y, d]) => (
        <circle
          key={`${x}-${y}`}
          cx={x}
          cy={y}
          r="1.6"
          fill="#dbe7fb"
          className="star"
          style={{ animationDelay: `${d}s` }}
        />
      ))}
      <circle cx="214" cy="20" r="10" fill="#f6e7b0" />
      <circle cx="219" cy="16" r="9" fill="#13233d" />
      <rect x="18" y="44" width="204" height="24" rx="5" fill="#22385a" />
      <rect x="18" y="92" width="204" height="24" rx="5" fill="#22385a" />
      {Array.from({ length: 8 }, (_, i) => (
        <g key={i}>
          <rect x={24 + i * 25} y="48" width="18" height="16" rx="3" fill="#30507c" />
          <rect x={24 + i * 25} y="96" width="18" height="16" rx="3" fill="#30507c" />
        </g>
      ))}
      <path
        id="swap-in"
        d="M33 56 C 40 82, 104 78, 111 104"
        fill="none"
        stroke="#8fb8ec"
        strokeDasharray="3 4"
        strokeWidth="1.5"
      />
      <path id="swap-out" d="M111 104 C 104 130, 40 126, 33 56" fill="none" />
      <rect
        x="-9"
        y="-8"
        width="18"
        height="16"
        rx="3"
        fill="#5598e7"
        stroke="#ffffff"
        strokeWidth="1.5"
      >
        <animateMotion
          dur="4s"
          repeatCount="indefinite"
          keyPoints="0;0;1;1"
          keyTimes="0;0.2;0.6;1"
          calcMode="linear"
        >
          <mpath href="#swap-in" />
        </animateMotion>
      </rect>
      <rect
        x="-9"
        y="-8"
        width="18"
        height="16"
        rx="3"
        fill="#30507c"
        stroke="#8fb8ec"
        strokeWidth="1.5"
      >
        <animateMotion
          dur="4s"
          repeatCount="indefinite"
          keyPoints="0;0;1;1"
          keyTimes="0;0.2;0.6;1"
          calcMode="linear"
        >
          <mpath href="#swap-out" />
        </animateMotion>
      </rect>
      <rect x="86" y="130" width="68" height="14" rx="4" fill="#dbe7fb" />
      <text
        x="120"
        y="140"
        textAnchor="middle"
        fontSize="8"
        fontWeight="800"
        letterSpacing="0.1em"
        fill="#13233d"
      >
        DISPATCH
      </text>
    </Frame>
  );
}

export function SceneTwin() {
  return (
    <Frame>
      <rect x="30" y="16" width="180" height="110" rx="10" fill="#ffffff" stroke="#e4e3df" />
      <rect x="104" y="126" width="32" height="10" fill="#e4e3df" />
      <rect x="86" y="134" width="68" height="6" rx="3" fill="#d6d5cf" />
      <text x="46" y="44" fontSize="9" fontWeight="700" fill="#6b6e75">
        Static
      </text>
      <rect x="46" y="50" width="148" height="14" rx="4" fill="#efeeea" />
      <rect x="46" y="50" width="148" height="14" rx="4" fill="#b9b8b2" className="twin-bar" />
      <text x="46" y="84" fontSize="9" fontWeight="700" fill={HOT}>
        Scentra
      </text>
      <rect x="46" y="90" width="148" height="14" rx="4" fill="#efeeea" />
      <rect
        x="46"
        y="90"
        width="112"
        height="14"
        rx="4"
        fill={HOT}
        className="twin-bar twin-bar-us"
      />
      <g className="twin-check">
        <circle cx="186" cy="97" r="10" fill="#0f7a3d" />
        <path
          d="M181 97l3.5 3.5 6.5-6.5"
          fill="none"
          stroke="#ffffff"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </Frame>
  );
}

function Ant({ begin, back }: { begin: number; back?: boolean }) {
  return (
    <g>
      <g className="ant-body">
        <g className="ant-legs" stroke="#3a2a1c" strokeWidth="1.1" strokeLinecap="round">
          <line x1="-1" y1="0" x2="-4" y2="-5" />
          <line x1="-1" y1="0" x2="-4" y2="5" />
          <line x1="1" y1="0" x2="1" y2="-5.5" />
          <line x1="1" y1="0" x2="1" y2="5.5" />
          <line x1="3" y1="0" x2="6" y2="-5" />
          <line x1="3" y1="0" x2="6" y2="5" />
        </g>
        <ellipse cx="-5" cy="0" rx="4" ry="2.8" fill="#3a2a1c" />
        <ellipse cx="1" cy="0" rx="2.6" ry="2" fill="#4a3624" />
        <circle cx="6" cy="0" r="2.3" fill="#3a2a1c" />
        {back && <rect x="6" y="-3" width="5" height="5" rx="1" fill="#7cb342" />}
      </g>
      <animateMotion
        dur="9s"
        begin={`${-begin}s`}
        repeatCount="indefinite"
        rotate={back ? "auto-reverse" : "auto"}
        keyPoints={back ? "1;0" : "0;1"}
        keyTimes="0;1"
        calcMode="linear"
      >
        <mpath href="#ant-path" />
      </animateMotion>
    </g>
  );
}

export function AntTrail() {
  const d = "M70 92 C 170 20, 260 130, 380 70 S 560 20, 640 80 S 800 120, 900 62";
  return (
    <svg viewBox="0 0 980 140" className="ant-trail" aria-hidden="true">
      <defs>
        <linearGradient id="scent" x1="0" x2="1">
          <stop offset="0" stopColor="#2a78d6" stopOpacity="0.15" />
          <stop offset="0.5" stopColor="#2a78d6" stopOpacity="0.55" />
          <stop offset="1" stopColor="#2a78d6" stopOpacity="0.15" />
        </linearGradient>
      </defs>
      <path id="ant-path" d={d} fill="none" />
      <path
        d={d}
        fill="none"
        stroke="url(#scent)"
        strokeWidth="14"
        strokeLinecap="round"
        className="scent"
      />
      <path
        d={d}
        fill="none"
        stroke="#2a78d6"
        strokeOpacity="0.35"
        strokeWidth="1.5"
        strokeDasharray="2 8"
      />
      <path d="M30 112 Q 70 58 110 112 Z" fill="#c8a477" />
      <path d="M48 112 Q 70 80 92 112 Z" fill="#b48c5c" />
      <ellipse cx="70" cy="104" rx="7" ry="4" fill="#5a4026" />
      <text x="70" y="132" textAnchor="middle" fontSize="12" fontWeight="600" fill="#6b6e75">
        nest
      </text>
      <path d="M890 74 c 18 -30 52 -26 58 4 c -10 24 -46 26 -58 -4 z" fill="#8bc34a" />
      <path d="M892 74 L 944 76" stroke="#5b8f2a" strokeWidth="1.5" />
      <text x="918" y="118" textAnchor="middle" fontSize="12" fontWeight="600" fill="#6b6e75">
        food
      </text>
      {[0, 1.5, 3, 4.5, 6, 7.5].map((t) => (
        <Ant key={`out-${t}`} begin={t} />
      ))}
      {[0.75, 3.75, 6.75].map((t) => (
        <Ant key={`back-${t}`} begin={t} back />
      ))}
    </svg>
  );
}

function Thumb({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 0 160 90" className="thumb" aria-hidden="true">
      <rect width="160" height="90" rx="10" fill="#f4f7fb" />
      {children}
    </svg>
  );
}

const THUMBS: Record<TabId, React.ReactNode> = {
  warehouse: (
    <Thumb>
      <path d="M20 40l60-26 60 26v38H20z" fill="#ffffff" stroke="#e1e0da" />
      <rect x="40" y="50" width="12" height="28" rx="2" fill="#b9b8b2" />
      <rect x="58" y="50" width="12" height="28" rx="2" fill={HOT} className="thumb-pulse" />
      <rect x="90" y="50" width="12" height="28" rx="2" fill="#b9b8b2" />
      <rect x="108" y="50" width="12" height="28" rx="2" fill="#b9b8b2" />
    </Thumb>
  ),
  run: (
    <Thumb>
      <rect x="12" y="14" width="56" height="9" rx="3" fill="#ffffff" stroke="#e1e0da" />
      <rect x="12" y="29" width="56" height="9" rx="3" fill="#ffffff" stroke="#e1e0da" />
      <rect x="12" y="44" width="56" height="9" rx="3" fill="#ffffff" stroke="#e1e0da" />
      <rect x="12" y="62" width="34" height="14" rx="4" fill="#14171c" className="thumb-pulse" />
      <rect x="84" y="56" width="14" height="22" rx="2" fill="#b9b8b2" className="thumb-grow" />
      <rect x="104" y="46" width="14" height="32" rx="2" fill="#b9b8b2" className="thumb-grow" />
      <rect x="124" y="64" width="14" height="14" rx="2" fill={HOT} className="thumb-grow" />
      <line x1="80" x2="146" y1="78" y2="78" stroke="#c9c8c2" />
    </Thumb>
  ),
  "3d": (
    <Thumb>
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i} className="thumb-rise" style={{ animationDelay: `${i * 0.08}s` }}>
          <path d={`M${28 + i * 22} 70 l 12 -40 h 8 l -12 40 z`} fill="#cfd6e0" />
          <path
            d={`M${31 + i * 22} 62 l 2 -7 h 4 l -2 7 z`}
            fill={i === 2 || i === 3 ? HOT : BOX}
          />
          <path d={`M${35 + i * 22} 48 l 2 -7 h 4 l -2 7 z`} fill={i === 2 ? "#0d366b" : BOX} />
        </g>
      ))}
      <rect x="64" y="74" width="34" height="6" rx="2" fill="#9aa3ad" />
    </Thumb>
  ),
  "top-down": (
    <Thumb>
      {Array.from({ length: 7 }, (_, c) =>
        Array.from({ length: 4 }, (_, r) => (
          <rect
            key={`${c}-${r}`}
            x={16 + c * 19}
            y={10 + r * 15}
            width="12"
            height="11"
            rx="2"
            fill={(c + r) % 3 === 0 ? "#9ec5f4" : BOX}
          />
        )),
      )}
      <path
        d="M80 82 V 70 H 49 V 12 H 68 V 70 H 106 V 26 H 125 V 70 H 80"
        fill="none"
        stroke={ROUTE}
        strokeWidth="2.5"
        strokeLinejoin="round"
        pathLength={1}
        className="thumb-route"
      />
    </Thumb>
  ),
  "move-plan": (
    <Thumb>
      {[0, 1, 2].map((i) => (
        <g key={i} className="thumb-row" style={{ animationDelay: `${i * 0.1}s` }}>
          <circle cx="20" cy={22 + i * 22} r="6" fill="#14171c" />
          <text
            x="20"
            y={25 + i * 22}
            textAnchor="middle"
            fontSize="8"
            fontWeight="700"
            fill="#ffffff"
          >
            {i + 1}
          </text>
          <rect x="32" y={18 + i * 22} width="48" height="8" rx="3" fill="#d6d5cf" />
        </g>
      ))}
      <rect x="92" y="12" width="56" height="66" rx="6" fill="#ffffff" stroke="#e1e0da" />
      <path d="M102 24 L 124 62" stroke="#14171c" strokeWidth="2" className="thumb-arrow" />
      <path d="M118 58 l 6 4 l 0 -7 z" fill="#14171c" className="thumb-arrow" />
      <rect x="108" y="68" width="24" height="5" rx="2" fill="#9aa3ad" />
    </Thumb>
  ),
  "what-if": (
    <Thumb>
      <line x1="14" x2="148" y1="52" y2="52" stroke="#c9c8c2" />
      <path
        d="M18 46 L 46 38 L 76 30 L 106 44 L 128 62 L 146 78"
        fill="none"
        stroke={HOT}
        strokeWidth="2.5"
        strokeLinejoin="round"
        pathLength={1}
        className="thumb-route"
      />
      <circle cx="76" cy="30" r="5" fill={HOT} className="thumb-pulse" />
      <rect x="18" y="12" width="40" height="6" rx="3" fill="#d6d5cf" />
    </Thumb>
  ),
  tests: (
    <Thumb>
      {[0, 1, 2].map((i) => (
        <g key={i} className="thumb-rise" style={{ animationDelay: `${i * 0.1}s` }}>
          <rect
            x={12 + i * 48}
            y="18"
            width="40"
            height="54"
            rx="6"
            fill="#ffffff"
            stroke="#e1e0da"
          />
          <rect x={18 + i * 48} y="26" width="22" height="5" rx="2" fill="#d6d5cf" />
          <circle cx={32 + i * 48} cy="52" r="9" fill="#e3f4ea" />
          <path
            d={`M${27 + i * 48} 52 l 3.5 3.5 6 -6`}
            fill="none"
            stroke="#0f7a3d"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      ))}
    </Thumb>
  ),
};

export function ViewThumb({ tab }: { tab: TabId }) {
  return <>{THUMBS[tab]}</>;
}
