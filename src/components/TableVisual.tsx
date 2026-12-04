"use client";

import { useId } from "react";
import type { TableStatus } from "@/lib/types";

interface TableVisualProps {
  name: string;
  seats: number;
  status: TableStatus;
}

const STATUS_ACCENT: Record<
  TableStatus,
  {
    cushionTop: string;
    cushionBottom: string;
    ringStroke: string;
    plaqueBg: string;
    plaqueText: string;
    runner: string;
    opacity: number;
  }
> = {
  AVAILABLE: {
    cushionTop: "#34d399",
    cushionBottom: "#059669",
    ringStroke: "#10b981",
    plaqueBg: "#18181b",
    plaqueText: "#ffffff",
    runner: "rgba(255, 248, 235, 0.22)",
    opacity: 1,
  },
  OCCUPIED: {
    cushionTop: "#fbbf24",
    cushionBottom: "#d97706",
    ringStroke: "#f59e0b",
    plaqueBg: "#78350f",
    plaqueText: "#fef3c7",
    runner: "rgba(254, 243, 199, 0.28)",
    opacity: 1,
  },
  BILLED: {
    cushionTop: "#38bdf8",
    cushionBottom: "#0284c7",
    ringStroke: "#0ea5e9",
    plaqueBg: "#0c4a6e",
    plaqueText: "#e0f2fe",
    runner: "rgba(224, 242, 254, 0.26)",
    opacity: 1,
  },
  BLOCKED: {
    cushionTop: "#94a3b8",
    cushionBottom: "#64748b",
    ringStroke: "#94a3b8",
    plaqueBg: "#3f3f46",
    plaqueText: "#d4d4d8",
    runner: "rgba(255, 255, 255, 0.1)",
    opacity: 0.58,
  },
};

function Chair({
  x,
  y,
  rotate = 0,
  cushionGradId,
  woodGradId,
}: {
  x: number;
  y: number;
  rotate?: number;
  cushionGradId: string;
  woodGradId: string;
}) {
  return (
    <g transform={`translate(${x}, ${y}) rotate(${rotate})`}>
      {/* Soft floor shadow */}
      <rect x="-11" y="-8" width="22" height="17" rx="5" fill="rgba(0,0,0,0.22)" transform="translate(0, 2)" />
      {/* Upholstered seat cushion */}
      <rect
        x="-10"
        y="-6"
        width="20"
        height="13"
        rx="4"
        fill={`url(#${cushionGradId})`}
        stroke="rgba(0,0,0,0.25)"
        strokeWidth="0.9"
      />
      {/* Subtle cushion sheen */}
      <rect x="-7.5" y="-4" width="15" height="3.5" rx="1.75" fill="rgba(255,255,255,0.24)" />
      {/* Curved solid wood backrest */}
      <rect
        x="-11.5"
        y="-10"
        width="23"
        height="5.2"
        rx="2.6"
        fill={`url(#${woodGradId})`}
        stroke="#45230b"
        strokeWidth="0.9"
      />
      <line x1="-8" y1="-8.5" x2="8" y2="-8.5" stroke="rgba(255,238,214,0.38)" strokeWidth="0.8" strokeLinecap="round" />
    </g>
  );
}

function PlaceSetting({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x}, ${y})`}>
      {/* Stainless steel thali / plate */}
      <circle cx="0" cy="0" r="6.2" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="0.8" />
      <circle cx="0" cy="0" r="4.3" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="0.6" />
      {/* Water tumbler */}
      <circle cx="7.5" cy="-3.5" r="2.1" fill="#cbd5e1" stroke="#64748b" strokeWidth="0.6" />
      <circle cx="7.5" cy="-3.5" r="1.2" fill="#e0f2fe" />
    </g>
  );
}

export function TableVisual({ name, seats, status }: TableVisualProps) {
  const uid = useId().replace(/:/g, "");
  const woodId = `wood-${uid}`;
  const chairWoodId = `cwood-${uid}`;
  const cushionId = `cush-${uid}`;
  const shadowId = `shd-${uid}`;

  const a = STATUS_ACCENT[status];
  const isLarge = seats >= 6;
  const isSmall = seats <= 2;
  const showPlates = status === "OCCUPIED" || status === "BILLED";

  return (
    <div className="w-full flex items-center justify-center py-0.5" style={{ opacity: a.opacity }}>
      {isLarge ? (
        /* 6–8 Seat Solid Teak Banquet Table */
        <svg viewBox="0 0 168 102" className="w-[158px] h-[96px] overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={woodId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#c5854b" />
              <stop offset="50%" stopColor="#9b5f2d" />
              <stop offset="100%" stopColor="#72411b" />
            </linearGradient>
            <linearGradient id={chairWoodId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8d5326" />
              <stop offset="100%" stopColor="#562f12" />
            </linearGradient>
            <linearGradient id={cushionId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={a.cushionTop} />
              <stop offset="100%" stopColor={a.cushionBottom} />
            </linearGradient>
            <filter id={shadowId} x="-15%" y="-15%" width="130%" height="140%">
              <feDropShadow dx="0" dy="4" stdDeviation="3.5" floodColor="#000000" floodOpacity="0.32" />
            </filter>
          </defs>

          {/* Top 3 Chairs */}
          <Chair x={46} y={16} rotate={0} cushionGradId={cushionId} woodGradId={chairWoodId} />
          <Chair x={84} y={16} rotate={0} cushionGradId={cushionId} woodGradId={chairWoodId} />
          <Chair x={122} y={16} rotate={0} cushionGradId={cushionId} woodGradId={chairWoodId} />
          {/* Bottom 3 Chairs */}
          <Chair x={46} y={86} rotate={180} cushionGradId={cushionId} woodGradId={chairWoodId} />
          <Chair x={84} y={86} rotate={180} cushionGradId={cushionId} woodGradId={chairWoodId} />
          <Chair x={122} y={86} rotate={180} cushionGradId={cushionId} woodGradId={chairWoodId} />
          {/* Side Chairs for 8+ seats */}
          {seats >= 8 && (
            <>
              <Chair x={14} y={51} rotate={-90} cushionGradId={cushionId} woodGradId={chairWoodId} />
              <Chair x={154} y={51} rotate={90} cushionGradId={cushionId} woodGradId={chairWoodId} />
            </>
          )}

          {/* Tabletop with realistic bevel & shadow */}
          <g filter={`url(#${shadowId})`}>
            <rect
              x="22"
              y="22"
              width="124"
              height="58"
              rx="13"
              fill={`url(#${woodId})`}
              stroke="#4d290e"
              strokeWidth="1.6"
            />
            {/* Wood grain lines */}
            <path d="M28 33 Q78 30 140 34" stroke="rgba(69,35,11,0.22)" strokeWidth="1" fill="none" />
            <path d="M26 48 Q84 52 142 47" stroke="rgba(69,35,11,0.18)" strokeWidth="1" fill="none" />
            <path d="M29 66 Q90 62 139 67" stroke="rgba(69,35,11,0.22)" strokeWidth="1" fill="none" />
            {/* Inner bevel highlight */}
            <rect
              x="24.5"
              y="24.5"
              width="119"
              height="53"
              rx="10.5"
              fill="none"
              stroke="rgba(255,244,226,0.34)"
              strokeWidth="1.1"
            />
            {/* Subtle woven center runner */}
            <rect x="26" y="45" width="116" height="12" rx="3" fill={a.runner} />
          </g>

          {/* Dining plates when occupied/billed */}
          {showPlates && (
            <>
              <PlaceSetting x={45} y={33} />
              <PlaceSetting x={121} y={33} />
              <PlaceSetting x={45} y={69} />
              <PlaceSetting x={121} y={69} />
            </>
          )}

          {/* Center Table Number Plaque */}
          <g>
            <rect
              x="61"
              y="37"
              width="46"
              height="28"
              rx="9"
              fill={a.plaqueBg}
              stroke={a.ringStroke}
              strokeWidth="2"
            />
            <text
              x="84"
              y="56"
              textAnchor="middle"
              fill={a.plaqueText}
              className="font-extrabold text-[15px] tracking-tight"
            >
              {name}
            </text>
          </g>
        </svg>
      ) : isSmall ? (
        /* 2-Seat Round Bistro Wood Table */
        <svg viewBox="0 0 132 102" className="w-[126px] h-[96px] overflow-visible" aria-hidden="true">
          <defs>
            <radialGradient id={woodId} cx="35%" cy="30%" r="75%">
              <stop offset="0%" stopColor="#cb8c52" />
              <stop offset="60%" stopColor="#9b5f2d" />
              <stop offset="100%" stopColor="#6e3e19" />
            </radialGradient>
            <linearGradient id={chairWoodId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8d5326" />
              <stop offset="100%" stopColor="#562f12" />
            </linearGradient>
            <linearGradient id={cushionId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={a.cushionTop} />
              <stop offset="100%" stopColor={a.cushionBottom} />
            </linearGradient>
            <filter id={shadowId} x="-20%" y="-20%" width="140%" height="145%">
              <feDropShadow dx="0" dy="4" stdDeviation="3.5" floodColor="#000000" floodOpacity="0.32" />
            </filter>
          </defs>

          <Chair x={24} y={51} rotate={-90} cushionGradId={cushionId} woodGradId={chairWoodId} />
          <Chair x={108} y={51} rotate={90} cushionGradId={cushionId} woodGradId={chairWoodId} />

          <g filter={`url(#${shadowId})`}>
            <circle cx="66" cy="51" r="31" fill={`url(#${woodId})`} stroke="#4d290e" strokeWidth="1.6" />
            <circle cx="66" cy="51" r="28" fill="none" stroke="rgba(255,244,226,0.34)" strokeWidth="1.1" />
          </g>

          {showPlates && (
            <>
              <PlaceSetting x={48} y={51} />
              <PlaceSetting x={84} y={51} />
            </>
          )}

          <g>
            <circle cx="66" cy="51" r="15.5" fill={a.plaqueBg} stroke={a.ringStroke} strokeWidth="2" />
            <text
              x="66"
              y="56"
              textAnchor="middle"
              fill={a.plaqueText}
              className="font-extrabold text-[14px] tracking-tight"
            >
              {name}
            </text>
          </g>
        </svg>
      ) : (
        /* 4-Seat Classic Solid Teak Dining Table */
        <svg viewBox="0 0 144 102" className="w-[138px] h-[96px] overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id={woodId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#c5854b" />
              <stop offset="50%" stopColor="#9b5f2d" />
              <stop offset="100%" stopColor="#72411b" />
            </linearGradient>
            <linearGradient id={chairWoodId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#8d5326" />
              <stop offset="100%" stopColor="#562f12" />
            </linearGradient>
            <linearGradient id={cushionId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={a.cushionTop} />
              <stop offset="100%" stopColor={a.cushionBottom} />
            </linearGradient>
            <filter id={shadowId} x="-15%" y="-15%" width="130%" height="140%">
              <feDropShadow dx="0" dy="4" stdDeviation="3.5" floodColor="#000000" floodOpacity="0.32" />
            </filter>
          </defs>

          {/* Top 2 Chairs */}
          <Chair x={50} y={16} rotate={0} cushionGradId={cushionId} woodGradId={chairWoodId} />
          <Chair x={94} y={16} rotate={0} cushionGradId={cushionId} woodGradId={chairWoodId} />
          {/* Bottom 2 Chairs */}
          <Chair x={50} y={86} rotate={180} cushionGradId={cushionId} woodGradId={chairWoodId} />
          <Chair x={94} y={86} rotate={180} cushionGradId={cushionId} woodGradId={chairWoodId} />

          {/* Tabletop */}
          <g filter={`url(#${shadowId})`}>
            <rect
              x="25"
              y="22"
              width="94"
              height="58"
              rx="13"
              fill={`url(#${woodId})`}
              stroke="#4d290e"
              strokeWidth="1.6"
            />
            {/* Wood grain */}
            <path d="M31 33 Q72 29 113 34" stroke="rgba(69,35,11,0.22)" strokeWidth="1" fill="none" />
            <path d="M29 50 Q72 54 115 49" stroke="rgba(69,35,11,0.18)" strokeWidth="1" fill="none" />
            <path d="M32 67 Q74 63 112 68" stroke="rgba(69,35,11,0.22)" strokeWidth="1" fill="none" />
            {/* Inner bevel highlight */}
            <rect
              x="27.5"
              y="24.5"
              width="89"
              height="53"
              rx="10.5"
              fill="none"
              stroke="rgba(255,244,226,0.34)"
              strokeWidth="1.1"
            />
            {/* Center woven table runner */}
            <rect x="29" y="45" width="86" height="12" rx="3" fill={a.runner} />
          </g>

          {/* Stainless steel plates & tumblers when occupied/billed */}
          {showPlates && (
            <>
              <PlaceSetting x={48} y={33} />
              <PlaceSetting x={95} y={33} />
              <PlaceSetting x={48} y={69} />
              <PlaceSetting x={95} y={69} />
            </>
          )}

          {/* Center Table Number Plaque */}
          <g>
            <rect
              x="49"
              y="37"
              width="46"
              height="28"
              rx="9"
              fill={a.plaqueBg}
              stroke={a.ringStroke}
              strokeWidth="2"
            />
            <text
              x="72"
              y="56"
              textAnchor="middle"
              fill={a.plaqueText}
              className="font-extrabold text-[15px] tracking-tight"
            >
              {name}
            </text>
          </g>
        </svg>
      )}
    </div>
  );
}
