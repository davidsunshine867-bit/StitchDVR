import React from "react";

export type WatchStyle =
  | "digital-modern"
  | "custom-formula"
  | "crown-mariner"
  | "railroad-pocket"
  | "pilot-flight"
  | "adventure-touch"
  | "indiglow-digital"
  | "military-field"
  | "bauhaus-minimal";

export interface WatchDialProps {
  style: WatchStyle;
  timestamp: number;
  size: number; // Diameter in pixels
  color: string;
  glowColor: string;
  indiglowActive?: boolean;
  onToggleIndiglow?: () => void;
  fps?: number;
}

export const WATCH_STYLE_PRESETS: {
  id: WatchStyle;
  label: string;
  category: "analog" | "digital" | "hybrid";
  description: string;
  previewColor: string;
}[] = [
  {
    id: "digital-modern",
    label: "Digital Modern HUD",
    category: "digital",
    description: "Clean high-contrast digital readout with date and time",
    previewColor: "#FFFFFF",
  },
  {
    id: "custom-formula",
    label: "Custom Token Formula",
    category: "digital",
    description: "Fully custom formula format with {YYYY}, {MM}, {ss}.{cs}",
    previewColor: "#F59E0B",
  },
  {
    id: "crown-mariner",
    label: "Crown Master Mariner",
    category: "analog",
    description: "Luxury Swiss diver homage with ceramic bezel, Mercedes hands & cyclops date",
    previewColor: "#10B981",
  },
  {
    id: "railroad-pocket",
    label: "Train Engineer's Pocket Watch",
    category: "analog",
    description: "Antique American railroad pocket watch with porcelain enamel & sub-second dial",
    previewColor: "#D97706",
  },
  {
    id: "pilot-flight",
    label: "Aviation Flight Chrono (Type-B)",
    category: "analog",
    description: "High-altitude cockpit instrument dial with 12 o'clock triangle & GMT track",
    previewColor: "#38BDF8",
  },
  {
    id: "adventure-touch",
    label: "Multi-Sensor Adventure Touch",
    category: "hybrid",
    description: "Tactical titanium tactile bezel with lower dot-matrix LCD telemetry bar",
    previewColor: "#EF4444",
  },
  {
    id: "indiglow-digital",
    label: "Classic 80s IndiGlow Digital",
    category: "digital",
    description: "Timex-inspired retro sports watch with electric cyan IndiGlow backlight",
    previewColor: "#06B6D4",
  },
  {
    id: "military-field",
    label: "Vintage Field Watch (24-Hour)",
    category: "analog",
    description: "Rugged military canvas dial with dual 12/24h numerals & syringe hands",
    previewColor: "#84CC16",
  },
  {
    id: "bauhaus-minimal",
    label: "Bauhaus Precision Studio",
    category: "analog",
    description: "Ultra-clean modern studio timepiece with slender baton stick hands",
    previewColor: "#E4E4E7",
  },
];

export const WatchDialOverlay: React.FC<WatchDialProps> = ({
  style,
  timestamp,
  size,
  color,
  glowColor,
  indiglowActive = false,
  onToggleIndiglow,
  fps = 30,
}) => {
  if (style === "digital-modern" || style === "custom-formula") {
    return null;
  }

  const d = new Date(timestamp || Date.now());
  const hours = d.getHours();
  const minutes = d.getMinutes();
  const seconds = d.getSeconds();
  const milliseconds = d.getMilliseconds();

  // Smooth continuous angles
  const secondFraction = (seconds * 1000 + milliseconds) / 60000;
  const secondAngle = secondFraction * 360;
  const minuteAngle = ((minutes * 60 + seconds) / 3600) * 360;
  const hourAngle = (((hours % 12) * 3600 + minutes * 60 + seconds) / 43200) * 360;

  const dayOfMonth = d.getDate();
  const monthShort = d.toLocaleDateString("en-US", { month: "short" }).toUpperCase();
  const weekdayShort = d.toLocaleDateString("en-US", { weekday: "short" }).toUpperCase();

  const radius = size / 2;
  const cx = radius;
  const cy = radius;

  // 1. CROWN MASTER MARINER (Luxury Swiss Diver)
  if (style === "crown-mariner") {
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="drop-shadow-2xl select-none">
        <defs>
          <radialGradient id="mariner-bezel" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#0f172a" />
            <stop offset="85%" stopColor="#020617" />
            <stop offset="100%" stopColor="#1e293b" />
          </radialGradient>
          <linearGradient id="gold-accent" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="50%" stopColor="#eab308" />
            <stop offset="100%" stopColor="#ca8a04" />
          </linearGradient>
          <filter id="lume-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="1.5" result="glow" />
            <feComposite in="SourceGraphic" in2="glow" operator="over" />
          </filter>
        </defs>

        {/* Outer Fluted Gold/Steel Bezel */}
        <circle cx={cx} cy={cy} r={radius - 2} fill="#1e293b" stroke="url(#gold-accent)" strokeWidth="3.5" />
        <circle cx={cx} cy={cy} r={radius - 6} fill="#020617" stroke="#334155" strokeWidth="1" />

        {/* Ceramic Bezel Minutes Markings (0 - 60) */}
        {[0, 10, 20, 30, 40, 50].map((m, idx) => {
          const ang = (m / 60) * 360;
          const rad = (ang - 90) * (Math.PI / 180);
          const x = cx + (radius - 12) * Math.cos(rad);
          const y = cy + (radius - 12) * Math.sin(rad);
          return (
            <text
              key={idx}
              x={x}
              y={y + 3}
              textAnchor="middle"
              fill="#94a3b8"
              fontSize={Math.max(7, size * 0.045)}
              fontFamily="monospace"
              fontWeight="bold"
            >
              {m === 0 ? "▼" : m}
            </text>
          );
        })}

        {/* Dial Face */}
        <circle cx={cx} cy={cy} r={radius - 18} fill="url(#mariner-bezel)" stroke="#334155" strokeWidth="1" />

        {/* Dial Hour Lume Markers */}
        {Array.from({ length: 12 }).map((_, i) => {
          if (i === 3) return null; // 3 o'clock has date window
          const ang = (i / 12) * 360;
          const rad = (ang - 90) * (Math.PI / 180);
          const dist = radius - 28;
          const x = cx + dist * Math.cos(rad);
          const y = cy + dist * Math.sin(rad);

          if (i === 0) {
            // Triangle at 12
            return (
              <polygon
                key={i}
                points={`${cx},${cy - dist - 4} ${cx - 5},${cy - dist + 5} ${cx + 5},${cy - dist + 5}`}
                fill="#f8fafc"
                stroke="url(#gold-accent)"
                strokeWidth="1"
                filter="url(#lume-glow)"
              />
            );
          }
          if (i === 6 || i === 9) {
            // Batons at 6 and 9
            return (
              <rect
                key={i}
                x={x - 2}
                y={y - 5}
                width="4"
                height="10"
                rx="1"
                fill="#f8fafc"
                stroke="url(#gold-accent)"
                strokeWidth="0.8"
                filter="url(#lume-glow)"
                transform={`rotate(${ang} ${x} ${y})`}
              />
            );
          }
          // Dots for others
          return (
            <circle
              key={i}
              cx={x}
              cy={y}
              r={Math.max(2.5, size * 0.02)}
              fill="#f8fafc"
              stroke="url(#gold-accent)"
              strokeWidth="0.8"
              filter="url(#lume-glow)"
            />
          );
        })}

        {/* 3 O'Clock Cyclops Date Window */}
        <g transform={`translate(${cx + radius - 38}, ${cy - 8})`}>
          <rect width="18" height="16" rx="2" fill="#ffffff" stroke="#1e293b" strokeWidth="1.5" />
          <text
            x="9"
            y="12"
            textAnchor="middle"
            fill="#020617"
            fontFamily="monospace"
            fontSize="10"
            fontWeight="bold"
          >
            {dayOfMonth}
          </text>
        </g>

        {/* Brand Homage Script */}
        <text
          x={cx}
          y={cy - radius * 0.28}
          textAnchor="middle"
          fill="#f8fafc"
          fontSize={Math.max(6, size * 0.04)}
          fontFamily="sans-serif"
          fontWeight="bold"
          letterSpacing="1.5"
        >
          MARINER
        </text>
        <text
          x={cx}
          y={cy - radius * 0.2}
          textAnchor="middle"
          fill="#38bdf8"
          fontSize={Math.max(4.5, size * 0.028)}
          fontFamily="sans-serif"
        >
          1000ft / 300m
        </text>

        {/* Hour Hand (Mercedes skeleton style) */}
        <g transform={`rotate(${hourAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 8} x2={cx} y2={cy - radius * 0.42} stroke="url(#gold-accent)" strokeWidth="4" strokeLinecap="round" />
          <circle cx={cx} cy={cy - radius * 0.3} r="4.5" fill="#f8fafc" stroke="url(#gold-accent)" strokeWidth="1.2" filter="url(#lume-glow)" />
          {/* Mercedes 3-spoke internal line */}
          <line x1={cx} y1={cy - radius * 0.3} x2={cx} y2={cy - radius * 0.3 - 4.5} stroke="url(#gold-accent)" strokeWidth="0.8" />
          <line x1={cx} y1={cy - radius * 0.3} x2={cx - 3.8} y2={cy - radius * 0.3 + 2.2} stroke="url(#gold-accent)" strokeWidth="0.8" />
          <line x1={cx} y1={cy - radius * 0.3} x2={cx + 3.8} y2={cy - radius * 0.3 + 2.2} stroke="url(#gold-accent)" strokeWidth="0.8" />
        </g>

        {/* Minute Hand (Sword skeleton) */}
        <g transform={`rotate(${minuteAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 10} x2={cx} y2={cy - radius * 0.62} stroke="url(#gold-accent)" strokeWidth="3" strokeLinecap="round" />
          <line x1={cx} y1={cy - radius * 0.15} x2={cx} y2={cy - radius * 0.58} stroke="#f8fafc" strokeWidth="1.8" filter="url(#lume-glow)" />
        </g>

        {/* Sweeping Seconds Hand (Red / Gold Lollipop) */}
        <g transform={`rotate(${secondAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 16} x2={cx} y2={cy - radius * 0.7} stroke="#ef4444" strokeWidth="1.2" />
          <circle cx={cx} cy={cy - radius * 0.48} r="3" fill="#f8fafc" stroke="#ef4444" strokeWidth="1" filter="url(#lume-glow)" />
          <circle cx={cx} cy={cy + 10} r="2.5" fill="#ef4444" />
        </g>

        {/* Center Pin Cap */}
        <circle cx={cx} cy={cy} r="3" fill="url(#gold-accent)" stroke="#020617" strokeWidth="0.8" />
      </svg>
    );
  }

  // 2. TRAIN ENGINEER'S HERITAGE POCKET WATCH
  if (style === "railroad-pocket") {
    const subCx = cx;
    const subCy = cy + radius * 0.4;
    const subRadius = radius * 0.26;
    const subSecondsAngle = ((seconds * 1000 + milliseconds) / 60000) * 360;

    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="drop-shadow-2xl select-none">
        <defs>
          <linearGradient id="pocket-brass" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#fde047" />
            <stop offset="35%" stopColor="#ca8a04" />
            <stop offset="70%" stopColor="#854d0e" />
            <stop offset="100%" stopColor="#eab308" />
          </linearGradient>
          <radialGradient id="porcelain-dial" cx="45%" cy="45%" r="55%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="80%" stopColor="#fbfbf9" />
            <stop offset="100%" stopColor="#ebe9e1" />
          </radialGradient>
        </defs>

        {/* Top Pocket Watch Crown & Bow Ring */}
        <path
          d={`M ${cx - 14} 12 C ${cx - 14} -4, ${cx + 14} -4, ${cx + 14} 12`}
          fill="none"
          stroke="url(#pocket-brass)"
          strokeWidth="4"
        />
        <rect x={cx - 7} y="8" width="14" height="8" rx="2" fill="url(#pocket-brass)" stroke="#713f12" strokeWidth="1" />

        {/* Vintage Engraved Brass Outer Case */}
        <circle cx={cx} cy={cy} r={radius - 4} fill="url(#pocket-brass)" stroke="#713f12" strokeWidth="2.5" />
        <circle cx={cx} cy={cy} r={radius - 9} fill="#451a03" stroke="url(#pocket-brass)" strokeWidth="1" />

        {/* White Porcelain Enamel Dial Face */}
        <circle cx={cx} cy={cy} r={radius - 12} fill="url(#porcelain-dial)" stroke="#d6d3d1" strokeWidth="1" />

        {/* Outer Railway Track Chapter Ring */}
        <circle cx={cx} cy={cy} r={radius - 16} fill="none" stroke="#292524" strokeWidth="1.5" />
        <circle cx={cx} cy={cy} r={radius - 20} fill="none" stroke="#292524" strokeWidth="1" />
        {Array.from({ length: 60 }).map((_, m) => {
          const ang = (m / 60) * 360;
          const rad = (ang - 90) * (Math.PI / 180);
          const isFive = m % 5 === 0;
          const r1 = radius - (isFive ? 14 : 16);
          const r2 = radius - 20;
          const x1 = cx + r1 * Math.cos(rad);
          const y1 = cy + r1 * Math.sin(rad);
          const x2 = cx + r2 * Math.cos(rad);
          const y2 = cy + r2 * Math.sin(rad);
          return <line key={m} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#1c1917" strokeWidth={isFive ? 2 : 0.8} />;
        })}

        {/* 12 Bold American Railroad Numerals */}
        {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((num) => {
          if (num === 6) return null; // 6 is occupied by small seconds subdial
          const ang = (num / 12) * 360;
          const rad = (ang - 90) * (Math.PI / 180);
          const dist = radius - 30;
          const x = cx + dist * Math.cos(rad);
          const y = cy + dist * Math.sin(rad);
          return (
            <text
              key={num}
              x={x}
              y={y + 5}
              textAnchor="middle"
              fill="#1c1917"
              fontFamily="serif"
              fontSize={Math.max(10, size * 0.07)}
              fontWeight="bold"
            >
              {num}
            </text>
          );
        })}

        {/* Red 24-Hour Inner Chapter Ring (Railroad standard) */}
        {[13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24].map((h24, i) => {
          if (i === 5) return null;
          const ang = ((i + 1) / 12) * 360;
          const rad = (ang - 90) * (Math.PI / 180);
          const dist = radius - 44;
          const x = cx + dist * Math.cos(rad);
          const y = cy + dist * Math.sin(rad);
          return (
            <text
              key={h24}
              x={x}
              y={y + 3}
              textAnchor="middle"
              fill="#b91c1c"
              fontFamily="sans-serif"
              fontSize={Math.max(5, size * 0.035)}
              fontWeight="bold"
            >
              {h24 === 24 ? "24" : h24}
            </text>
          );
        })}

        {/* Small Seconds Sub-Dial at 6 O'Clock */}
        <circle cx={subCx} cy={subCy} r={subRadius} fill="#fbfbf9" stroke="#78716c" strokeWidth="1" />
        <circle cx={subCx} cy={subCy} r={subRadius - 3} fill="none" stroke="#78716c" strokeWidth="0.8" />
        {[0, 15, 30, 45].map((s) => {
          const ang = (s / 60) * 360;
          const rad = (ang - 90) * (Math.PI / 180);
          const x = subCx + (subRadius - 7) * Math.cos(rad);
          const y = subCy + (subRadius - 7) * Math.sin(rad);
          return (
            <text
              key={s}
              x={x}
              y={y + 2.5}
              textAnchor="middle"
              fill="#44403c"
              fontSize="6"
              fontFamily="monospace"
              fontWeight="bold"
            >
              {s === 0 ? "60" : s}
            </text>
          );
        })}

        {/* Small Seconds Hand */}
        <g transform={`rotate(${subSecondsAngle} ${subCx} ${subCy})`}>
          <line x1={subCx} y1={subCy + 3} x2={subCx} y2={subCy - subRadius + 4} stroke="#1e3a8a" strokeWidth="1.2" strokeLinecap="round" />
          <circle cx={subCx} cy={subCy} r="1.5" fill="#1e3a8a" />
        </g>

        {/* Heritage Railroad Banner Text */}
        <text
          x={cx}
          y={cy - radius * 0.3}
          textAnchor="middle"
          fill="#292524"
          fontFamily="serif"
          fontSize={Math.max(6, size * 0.042)}
          fontWeight="bold"
          letterSpacing="1"
        >
          RAILROAD SPECIAL
        </text>
        <text
          x={cx}
          y={cy - radius * 0.22}
          textAnchor="middle"
          fill="#78716c"
          fontFamily="serif"
          fontSize={Math.max(4.5, size * 0.028)}
        >
          21 JEWELS • ADJUSTED
        </text>

        {/* Antique Blued Spade Hour Hand */}
        <g transform={`rotate(${hourAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 8} x2={cx} y2={cy - radius * 0.42} stroke="#1e3a8a" strokeWidth="3" strokeLinecap="round" />
          {/* Spade tip */}
          <path
            d={`M ${cx} ${cy - radius * 0.48} C ${cx - 6} ${cy - radius * 0.38}, ${cx + 6} ${cy - radius * 0.38}, ${cx} ${cy - radius * 0.48}`}
            fill="#1e3a8a"
          />
        </g>

        {/* Antique Blued Poire Minute Hand */}
        <g transform={`rotate(${minuteAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 10} x2={cx} y2={cy - radius * 0.65} stroke="#1e3a8a" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx={cx} cy={cy - radius * 0.52} r="3" fill="#1e3a8a" />
        </g>

        {/* Center Pivot Pin */}
        <circle cx={cx} cy={cy} r="3.5" fill="url(#pocket-brass)" stroke="#1c1917" strokeWidth="1" />
      </svg>
    );
  }

  // 3. AVIATION FLIGHT CHRONO (Type-B Cockpit Instrument)
  if (style === "pilot-flight") {
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="drop-shadow-2xl select-none">
        <defs>
          <radialGradient id="pilot-dial" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#18181b" />
            <stop offset="90%" stopColor="#09090b" />
          </radialGradient>
        </defs>

        {/* Matte Black Cockpit Instrument Bezel with 4 Screws */}
        <circle cx={cx} cy={cy} r={radius - 2} fill="#09090b" stroke="#3f3f46" strokeWidth="2" />
        <circle cx={cx} cy={cy} r={radius - 8} fill="url(#pilot-dial)" stroke="#27272a" strokeWidth="1" />

        {/* 12 o'clock Aviation Triangle with 2 dots */}
        <polygon
          points={`${cx},${cy - radius + 15} ${cx - 7},${cy - radius + 28} ${cx + 7},${cy - radius + 28}`}
          fill="#fef08a"
        />
        <circle cx={cx - 11} cy={cy - radius + 22} r="2" fill="#fef08a" />
        <circle cx={cx + 11} cy={cy - radius + 22} r="2" fill="#fef08a" />

        {/* Outer Minute Track (5, 10, 15... 55) - Type-B Pilot Dial */}
        {[5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map((min) => {
          const ang = (min / 60) * 360;
          const rad = (ang - 90) * (Math.PI / 180);
          const dist = radius - 20;
          const x = cx + dist * Math.cos(rad);
          const y = cy + dist * Math.sin(rad);
          return (
            <text
              key={min}
              x={x}
              y={y + 4}
              textAnchor="middle"
              fill="#f4f4f5"
              fontFamily="monospace"
              fontSize={Math.max(7, size * 0.05)}
              fontWeight="bold"
            >
              {min}
            </text>
          );
        })}

        {/* Inner Hour Ring (1 to 12) */}
        <circle cx={cx} cy={cy} r={radius * 0.52} fill="none" stroke="#52525b" strokeWidth="1" />
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((hr) => {
          const ang = (hr / 12) * 360;
          const rad = (ang - 90) * (Math.PI / 180);
          const dist = radius * 0.42;
          const x = cx + dist * Math.cos(rad);
          const y = cy + dist * Math.sin(rad);
          return (
            <text
              key={hr}
              x={x}
              y={y + 3.5}
              textAnchor="middle"
              fill="#fbbf24"
              fontFamily="monospace"
              fontSize={Math.max(6, size * 0.042)}
              fontWeight="bold"
            >
              {hr}
            </text>
          );
        })}

        {/* Altimeter Telemetry Indicator */}
        <text
          x={cx}
          y={cy + radius * 0.65}
          textAnchor="middle"
          fill="#38bdf8"
          fontSize={Math.max(5, size * 0.032)}
          fontFamily="monospace"
          fontWeight="bold"
        >
          FLIGHT CHRONO ZULU
        </text>

        {/* Pilot Skeleton Sword Hour Hand */}
        <g transform={`rotate(${hourAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 8} x2={cx} y2={cy - radius * 0.38} stroke="#fef08a" strokeWidth="4" strokeLinecap="round" />
          <polygon
            points={`${cx},${cy - radius * 0.4} ${cx - 4},${cy - radius * 0.15} ${cx + 4},${cy - radius * 0.15}`}
            fill="#09090b"
            stroke="#fef08a"
            strokeWidth="1.5"
          />
        </g>

        {/* Pilot Long Minute Hand reaching outer minute track */}
        <g transform={`rotate(${minuteAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 10} x2={cx} y2={cy - radius * 0.72} stroke="#f4f4f5" strokeWidth="3" strokeLinecap="round" />
          <line x1={cx} y1={cy - radius * 0.2} x2={cx} y2={cy - radius * 0.68} stroke="#09090b" strokeWidth="1.5" />
        </g>

        {/* Airplane Sweeping Seconds Hand */}
        <g transform={`rotate(${secondAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 16} x2={cx} y2={cy - radius * 0.8} stroke="#38bdf8" strokeWidth="1.2" />
          {/* Mini Airplane Counterweight */}
          <polygon
            points={`${cx},${cy + 14} ${cx - 5},${cy + 10} ${cx + 5},${cy + 10}`}
            fill="#38bdf8"
          />
          <circle cx={cx} cy={cy - radius * 0.6} r="2" fill="#38bdf8" />
        </g>

        {/* Center Cap */}
        <circle cx={cx} cy={cy} r="3.5" fill="#38bdf8" stroke="#09090b" strokeWidth="1" />
      </svg>
    );
  }

  // 4. MULTI-SENSOR ADVENTURE TOUCH (Tissot T-Touch Ana-Digi Homage)
  if (style === "adventure-touch") {
    const timeStr24 = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="drop-shadow-2xl select-none">
        <defs>
          <linearGradient id="touch-titanium" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#475569" />
            <stop offset="50%" stopColor="#1e293b" />
            <stop offset="100%" stopColor="#334155" />
          </linearGradient>
        </defs>

        {/* Tactical Bezel with Compass Markings (N, E, S, W) */}
        <circle cx={cx} cy={cy} r={radius - 2} fill="url(#touch-titanium)" stroke="#64748b" strokeWidth="3" />
        <circle cx={cx} cy={cy} r={radius - 10} fill="#0f172a" stroke="#475569" strokeWidth="1" />

        {/* Cardinal Compass Directions on Bezel */}
        {[
          { dir: "N", ang: 0, col: "#ef4444" },
          { dir: "E", ang: 90, col: "#cbd5e1" },
          { dir: "S", ang: 180, col: "#cbd5e1" },
          { dir: "W", ang: 270, col: "#cbd5e1" },
        ].map((item) => {
          const rad = (item.ang - 90) * (Math.PI / 180);
          const x = cx + (radius - 6) * Math.cos(rad);
          const y = cy + (radius - 6) * Math.sin(rad);
          return (
            <text
              key={item.dir}
              x={x}
              y={y + 3.5}
              textAnchor="middle"
              fill={item.col}
              fontFamily="sans-serif"
              fontSize={Math.max(7, size * 0.05)}
              fontWeight="extrabold"
            >
              {item.dir}
            </text>
          );
        })}

        {/* Carbon Fiber Dial Pattern */}
        <circle cx={cx} cy={cy} r={radius - 16} fill="#020617" stroke="#1e293b" strokeWidth="1" />

        {/* Analog Hour Markers */}
        {Array.from({ length: 12 }).map((_, i) => {
          const ang = (i / 12) * 360;
          const rad = (ang - 90) * (Math.PI / 180);
          const dist = radius - 24;
          const x = cx + dist * Math.cos(rad);
          const y = cy + dist * Math.sin(rad);
          return (
            <rect
              key={i}
              x={x - 1.5}
              y={y - 4}
              width="3"
              height="8"
              rx="1"
              fill="#ef4444"
              transform={`rotate(${ang} ${x} ${y})`}
            />
          );
        })}

        {/* Lower Half Curved LCD Dot-Matrix Telemetry Screen */}
        <g transform={`translate(${cx - radius * 0.65}, ${cy + radius * 0.15})`}>
          <rect
            width={radius * 1.3}
            height={radius * 0.55}
            rx="4"
            fill="#064e3b"
            stroke="#10b981"
            strokeWidth="1"
          />
          <text
            x={radius * 0.65}
            y={radius * 0.22}
            textAnchor="middle"
            fill="#34d399"
            fontFamily="monospace"
            fontSize={Math.max(7, size * 0.05)}
            fontWeight="bold"
          >
            {timeStr24}.{String(Math.floor(milliseconds / 10)).padStart(2, "0")}
          </text>
          <text
            x={radius * 0.65}
            y={radius * 0.42}
            textAnchor="middle"
            fill="#6ee7b7"
            fontFamily="monospace"
            fontSize={Math.max(5, size * 0.032)}
          >
            {weekdayShort} {monthShort} {dayOfMonth} • T-TOUCH
          </text>
        </g>

        {/* High-Lume Sword Hour Hand */}
        <g transform={`rotate(${hourAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 8} x2={cx} y2={cy - radius * 0.42} stroke="#f8fafc" strokeWidth="4" strokeLinecap="round" />
          <line x1={cx} y1={cy - radius * 0.1} x2={cx} y2={cy - radius * 0.38} stroke="#ef4444" strokeWidth="2" />
        </g>

        {/* High-Lume Sword Minute Hand */}
        <g transform={`rotate(${minuteAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 10} x2={cx} y2={cy - radius * 0.62} stroke="#f8fafc" strokeWidth="3" strokeLinecap="round" />
          <line x1={cx} y1={cy - radius * 0.15} x2={cx} y2={cy - radius * 0.58} stroke="#ef4444" strokeWidth="1.5" />
        </g>

        {/* Orange Tactical Seconds Hand */}
        <g transform={`rotate(${secondAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 14} x2={cx} y2={cy - radius * 0.7} stroke="#f97316" strokeWidth="1.5" />
          <circle cx={cx} cy={cy - radius * 0.5} r="2.5" fill="#f97316" />
        </g>

        <circle cx={cx} cy={cy} r="3" fill="#f8fafc" stroke="#0f172a" strokeWidth="1" />
      </svg>
    );
  }

  // 5. INDIGLOW CLASSIC DIGITAL (Timex 80s Sports Watch Homage)
  if (style === "indiglow-digital") {
    const rawHours12 = hours % 12 || 12;
    const timeStr = `${rawHours12}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
    const csStr = String(Math.floor(milliseconds / 10)).padStart(2, "0");
    const ampm = hours >= 12 ? "PM" : "AM";
    const isIndiglowOn = indiglowActive;

    return (
      <div
        className="relative select-none flex flex-col items-center justify-center cursor-pointer transition-all"
        style={{ width: `${size}px` }}
        onClick={onToggleIndiglow}
        title="Click to toggle IndiGlow electric cyan night-light"
      >
        {/* Retro 80s Octagonal Resin Case */}
        <div
          className="w-full rounded-2xl p-3 sm:p-4 border-2 transition-all duration-300 shadow-2xl relative"
          style={{
            backgroundColor: "#18181b",
            borderColor: "#3f3f46",
            boxShadow: isIndiglowOn
              ? "0 0 30px rgba(6, 182, 212, 0.8), inset 0 0 20px rgba(6, 182, 212, 0.5)"
              : "0 10px 25px rgba(0, 0, 0, 0.8)",
          }}
        >
          {/* Top Brand Header */}
          <div className="flex items-center justify-between pb-1 px-1 border-b border-zinc-800 text-[10px] font-sans font-bold text-zinc-400">
            <span className="tracking-widest text-amber-400">TIMEX STYLE</span>
            <span className="text-[9px] bg-cyan-950 text-cyan-400 px-1 rounded border border-cyan-800/60 font-mono">
              INDIGLOW
            </span>
          </div>

          {/* LCD Screen Display Box */}
          <div
            className="my-2 p-2.5 sm:p-3 rounded-lg border transition-all duration-200 flex flex-col justify-between font-mono"
            style={{
              backgroundColor: isIndiglowOn ? "#083344" : "#1e293b",
              borderColor: isIndiglowOn ? "#06b6d4" : "#334155",
              color: isIndiglowOn ? "#a5f3fc" : "#e2e8f0",
              textShadow: isIndiglowOn ? "0 0 10px #06b6d4, 0 0 20px #22d3ee" : "none",
            }}
          >
            {/* Top Info Bar: Weekday Ticks & Month/Day */}
            <div className="flex items-center justify-between text-[11px] font-bold border-b border-black/20 pb-1">
              {/* Weekday indicator ticks */}
              <div className="flex items-center gap-1 text-[9px]">
                {["SU", "MO", "TU", "WE", "TH", "FR", "SA"].map((w, idx) => {
                  const isCurrentDay = d.getDay() === idx;
                  return (
                    <span
                      key={w}
                      className={`px-0.5 rounded ${
                        isCurrentDay
                          ? "bg-black/40 text-amber-400 font-extrabold underline"
                          : "opacity-40"
                      }`}
                    >
                      {w}
                    </span>
                  );
                })}
              </div>

              {/* Date */}
              <div className="text-right text-[10px]">
                <span>{monthShort} </span>
                <span className="font-bold">{dayOfMonth}</span>
              </div>
            </div>

            {/* Main Digital Time Readout with Centiseconds */}
            <div className="flex items-baseline justify-between py-1.5 font-bold tracking-tight">
              <span className="text-xs opacity-75 mr-1">{ampm}</span>
              <span
                className="text-2xl sm:text-3xl font-extrabold tracking-normal"
                style={{ fontSize: `${Math.max(20, size * 0.12)}px` }}
              >
                {timeStr}
              </span>
              <span
                className="text-sm sm:text-base font-bold text-amber-400 ml-1.5"
                style={{ fontSize: `${Math.max(12, size * 0.07)}px` }}
              >
                .{csStr}
              </span>
            </div>

            {/* Bottom Status Bar */}
            <div className="flex items-center justify-between text-[8px] sm:text-[9px] opacity-75 pt-1 border-t border-black/20 uppercase tracking-wider">
              <span>WATER 50M RESIST</span>
              <span>1/100s CHRONO</span>
            </div>
          </div>

          {/* Bottom Push Button Prompt */}
          <div className="flex justify-center pt-0.5">
            <span className="text-[9px] text-zinc-500 font-mono hover:text-cyan-400 transition-colors">
              💡 {isIndiglowOn ? "IndiGlow Active (Tap to Turn Off)" : "Tap to illuminate IndiGlow"}
            </span>
          </div>
        </div>
      </div>
    );
  }

  // 6. VINTAGE FIELD WATCH (24-Hour Military Canvas Dial)
  if (style === "military-field") {
    return (
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="drop-shadow-2xl select-none">
        {/* Dark Olive Military Case */}
        <circle cx={cx} cy={cy} r={radius - 2} fill="#27272a" stroke="#52525b" strokeWidth="2.5" />
        <circle cx={cx} cy={cy} r={radius - 7} fill="#1c1917" stroke="#44403c" strokeWidth="1" />

        {/* 1-12 Outer Hour Numbers */}
        {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => {
          const ang = (n / 12) * 360;
          const rad = (ang - 90) * (Math.PI / 180);
          const dist = radius - 20;
          const x = cx + dist * Math.cos(rad);
          const y = cy + dist * Math.sin(rad);
          return (
            <text
              key={n}
              x={x}
              y={y + 4.5}
              textAnchor="middle"
              fill="#fef08a"
              fontFamily="sans-serif"
              fontSize={Math.max(8, size * 0.06)}
              fontWeight="bold"
            >
              {n}
            </text>
          );
        })}

        {/* 13-24 Inner Military Hour Numbers */}
        {[24, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23].map((n24, i) => {
          const ang = (i / 12) * 360;
          const rad = (ang - 90) * (Math.PI / 180);
          const dist = radius - 34;
          const x = cx + dist * Math.cos(rad);
          const y = cy + dist * Math.sin(rad);
          return (
            <text
              key={n24}
              x={x}
              y={y + 3}
              textAnchor="middle"
              fill="#a1a1aa"
              fontFamily="sans-serif"
              fontSize={Math.max(5, size * 0.035)}
            >
              {n24}
            </text>
          );
        })}

        {/* Vintage Syringe Hour Hand */}
        <g transform={`rotate(${hourAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 8} x2={cx} y2={cy - radius * 0.42} stroke="#fef08a" strokeWidth="3.5" strokeLinecap="round" />
          <line x1={cx} y1={cy - radius * 0.42} x2={cx} y2={cy - radius * 0.48} stroke="#fef08a" strokeWidth="1" />
        </g>

        {/* Vintage Syringe Minute Hand */}
        <g transform={`rotate(${minuteAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 10} x2={cx} y2={cy - radius * 0.65} stroke="#fef08a" strokeWidth="2.5" strokeLinecap="round" />
          <line x1={cx} y1={cy - radius * 0.65} x2={cx} y2={cy - radius * 0.72} stroke="#fef08a" strokeWidth="1" />
        </g>

        {/* Red Arrow Seconds Hand */}
        <g transform={`rotate(${secondAngle} ${cx} ${cy})`}>
          <line x1={cx} y1={cy + 12} x2={cx} y2={cy - radius * 0.78} stroke="#ef4444" strokeWidth="1.2" />
          <polygon
            points={`${cx},${cy - radius * 0.78} ${cx - 3},${cy - radius * 0.68} ${cx + 3},${cy - radius * 0.68}`}
            fill="#ef4444"
          />
        </g>

        <circle cx={cx} cy={cy} r="3" fill="#fef08a" stroke="#18181b" strokeWidth="1" />
      </svg>
    );
  }

  // 7. BAUHAUS MINIMAL PRECISION STUDIO
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="drop-shadow-2xl select-none">
      {/* Sleek Minimalist Rim */}
      <circle cx={cx} cy={cy} r={radius - 2} fill="#09090b" stroke="#27272a" strokeWidth="1.5" />

      {/* 12 Slender Hour Baton Lines */}
      {Array.from({ length: 12 }).map((_, i) => {
        const ang = (i / 12) * 360;
        const rad = (ang - 90) * (Math.PI / 180);
        const r1 = radius - 6;
        const r2 = radius - (i % 3 === 0 ? 18 : 12);
        const x1 = cx + r1 * Math.cos(rad);
        const y1 = cy + r1 * Math.sin(rad);
        const x2 = cx + r2 * Math.cos(rad);
        const y2 = cy + r2 * Math.sin(rad);
        return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#f4f4f5" strokeWidth={i % 3 === 0 ? 2 : 1} />;
      })}

      {/* Minimalist Studio Brand Text */}
      <text
        x={cx}
        y={cy - radius * 0.35}
        textAnchor="middle"
        fill="#a1a1aa"
        fontFamily="sans-serif"
        fontSize={Math.max(6, size * 0.045)}
        letterSpacing="2"
      >
        STUDIO
      </text>

      {/* Sleek Minimal Stick Hour Hand */}
      <g transform={`rotate(${hourAngle} ${cx} ${cy})`}>
        <line x1={cx} y1={cy + 8} x2={cx} y2={cy - radius * 0.48} stroke="#f4f4f5" strokeWidth="3" strokeLinecap="round" />
      </g>

      {/* Sleek Minimal Stick Minute Hand */}
      <g transform={`rotate(${minuteAngle} ${cx} ${cy})`}>
        <line x1={cx} y1={cy + 10} x2={cx} y2={cy - radius * 0.72} stroke="#f4f4f5" strokeWidth="2" strokeLinecap="round" />
      </g>

      {/* Red Needle Seconds Hand */}
      <g transform={`rotate(${secondAngle} ${cx} ${cy})`}>
        <line x1={cx} y1={cy + 15} x2={cx} y2={cy - radius * 0.82} stroke="#ef4444" strokeWidth="1" />
      </g>

      <circle cx={cx} cy={cy} r="3" fill="#ef4444" />
    </svg>
  );
};
export default WatchDialOverlay;
