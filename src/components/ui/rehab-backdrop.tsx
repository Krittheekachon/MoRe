"use client";

import { usePathname } from "next/navigation";

export function RehabBackdrop() {
  const pathname = usePathname();

  if (pathname?.endsWith("/camera")) {
    return null;
  }

  return (
    <div className="rehab-backdrop" aria-hidden="true">
      {/* Subtle upper organic flow arcs echoing steady motion & breath */}
      <svg
        className="rehab-arc-top"
        viewBox="0 0 1440 320"
        preserveAspectRatio="none"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M -40 180 C 260 40, 560 220, 920 110 C 1140 44, 1320 76, 1480 28"
          className="rehab-stroke rehab-stroke--soft"
        />
        <path
          d="M -40 220 C 300 92, 620 250, 980 146 C 1190 86, 1350 114, 1480 74"
          className="rehab-stroke rehab-stroke--dashed"
        />
      </svg>

      {/* Calm rising rehabilitation horizon with smooth healing gradients & milestone nodes */}
      <svg
        className="rehab-horizon"
        viewBox="0 0 1440 340"
        preserveAspectRatio="xMidYMax slice"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="rehabHillBack" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--ui-primary)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--logo-accent)" stopOpacity="0.06" />
          </linearGradient>
          <linearGradient id="rehabHillFront" x1="0" y1="0" x2="1" y2="0.8">
            <stop offset="0%" stopColor="var(--ui-blue)" stopOpacity="0.1" />
            <stop offset="60%" stopColor="var(--logo-accent)" stopOpacity="0.14" />
            <stop offset="100%" stopColor="var(--ui-primary)" stopOpacity="0.18" />
          </linearGradient>
          <linearGradient id="rehabPathGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--ui-primary)" stopOpacity="0.18" />
            <stop offset="60%" stopColor="var(--logo-accent)" stopOpacity="0.45" />
            <stop offset="100%" stopColor="var(--ui-blue)" stopOpacity="0.4" />
          </linearGradient>
        </defs>

        <path
          d="M 0 250 C 260 210, 480 278, 760 224 C 1020 174, 1240 212, 1440 154 L 1440 340 L 0 340 Z"
          fill="url(#rehabHillBack)"
        />
        <path
          d="M 0 282 C 310 248, 560 296, 860 246 C 1120 202, 1290 230, 1440 192 L 1440 340 L 0 340 Z"
          fill="url(#rehabHillFront)"
        />

        <path
          d="M 60 264 C 280 238, 490 264, 720 222 C 940 182, 1150 192, 1370 132"
          stroke="url(#rehabPathGrad)"
          strokeWidth="2.25"
          strokeLinecap="round"
        />

        <circle cx="176" cy="252" r="5" className="rehab-step" />
        <circle cx="388" cy="250" r="5.5" className="rehab-step" />
        <circle cx="628" cy="236" r="6" className="rehab-step rehab-step--mid" />
        <circle cx="888" cy="196" r="7" className="rehab-step rehab-step--mid" />
        <circle cx="1144" cy="176" r="8" className="rehab-step rehab-step--active" />
        <circle cx="1144" cy="176" r="15" className="rehab-step-halo" />
        <circle cx="1312" cy="146" r="6.5" className="rehab-step rehab-step--blue" />
      </svg>
    </div>
  );
}
