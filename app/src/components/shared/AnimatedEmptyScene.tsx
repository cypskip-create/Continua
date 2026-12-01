import type { HTMLAttributes } from "react";

export type EmptySceneKind =
  | "saved"
  | "portfolio"
  | "watchlist"
  | "community"
  | "following"
  | "rooms"
  | "notifications";

interface Props extends HTMLAttributes<HTMLDivElement> {
  scene: EmptySceneKind;
}

/**
 * Crisp, brand-matched animated empty-state illustrations in Continua Purple.
 * Uses pure GPU CSS keyframes (automatically paused under prefers-reduced-motion).
 */
export function AnimatedEmptyScene({ scene, className = "", ...rest }: Props) {
  return (
    <div
      aria-hidden="true"
      className={`mx-auto mb-3 flex items-center justify-center select-none ${className}`}
      {...rest}
    >
      <style>{`
        @keyframes continua-float {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-5px); }
        }
        @keyframes continua-float-slow {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(4px); }
        }
        @keyframes continua-bar-breathe {
          0%, 100% { transform: scaleY(0.84); }
          50% { transform: scaleY(1); }
        }
        @keyframes continua-pulse-ring {
          0% { transform: scale(0.92); opacity: 0.55; }
          70% { transform: scale(1.12); opacity: 0.12; }
          100% { transform: scale(0.92); opacity: 0.55; }
        }
        @keyframes continua-wave {
          0%, 100% { transform: scaleY(0.45); }
          50% { transform: scaleY(1); }
        }
        @media (prefers-reduced-motion: reduce) {
          .continua-anim { animation: none !important; }
        }
      `}</style>

      {scene === "saved" && (
        <svg viewBox="0 0 180 124" className="h-28 w-44" fill="none">
          <circle
            cx="90"
            cy="64"
            r="46"
            className="fill-primary/[0.08] continua-anim"
            style={{ transformOrigin: "90px 64px", animation: "continua-pulse-ring 3.6s ease-in-out infinite" }}
          />
          {/* Back stacked card */}
          <rect
            x="48"
            y="24"
            width="84"
            height="68"
            rx="14"
            className="fill-muted/70 stroke-border"
            strokeWidth="1.25"
            style={{ transform: "rotate(-4deg)", transformOrigin: "90px 58px" }}
          />
          {/* Front floating card */}
          <g className="continua-anim" style={{ animation: "continua-float 3.2s ease-in-out infinite" }}>
            <rect
              x="46"
              y="26"
              width="88"
              height="70"
              rx="14"
              className="fill-background stroke-primary/35"
              strokeWidth="1.5"
            />
            <rect x="58" y="42" width="38" height="6" rx="3" className="fill-foreground/20" />
            <rect x="58" y="54" width="54" height="5" rx="2.5" className="fill-muted-foreground/25" />
            <rect x="58" y="65" width="44" height="5" rx="2.5" className="fill-muted-foreground/20" />
            <rect x="58" y="77" width="24" height="9" rx="4.5" className="fill-primary/15" />
            {/* Bookmark ribbon */}
            <path
              d="M110 26h14v28l-7-5-7 5V26Z"
              className="fill-primary"
            />
          </g>
          {/* Floating sparkle accents */}
          <circle cx="144" cy="34" r="3" className="fill-primary/50 continua-anim" style={{ animation: "continua-float-slow 2.8s ease-in-out infinite" }} />
          <circle cx="36" cy="82" r="2.5" className="fill-primary/40 continua-anim" style={{ animation: "continua-float 3.5s ease-in-out infinite" }} />
        </svg>
      )}

      {scene === "portfolio" && (
        <svg viewBox="0 0 180 124" className="h-28 w-44" fill="none">
          <circle
            cx="90"
            cy="64"
            r="46"
            className="fill-primary/[0.08] continua-anim"
            style={{ transformOrigin: "90px 64px", animation: "continua-pulse-ring 3.8s ease-in-out infinite" }}
          />
          {/* Chart card */}
          <rect
            x="38"
            y="24"
            width="104"
            height="76"
            rx="16"
            className="fill-background stroke-primary/30"
            strokeWidth="1.5"
          />
          <line x1="50" y1="84" x2="130" y2="84" className="stroke-border" strokeWidth="1.25" strokeLinecap="round" />
          {/* Breathing bars */}
          <rect
            x="55"
            y="60"
            width="10"
            height="24"
            rx="3.5"
            className="fill-primary/30 continua-anim"
            style={{ transformOrigin: "60px 84px", animation: "continua-bar-breathe 2.4s ease-in-out infinite" }}
          />
          <rect
            x="73"
            y="49"
            width="10"
            height="35"
            rx="3.5"
            className="fill-primary/55 continua-anim"
            style={{ transformOrigin: "78px 84px", animation: "continua-bar-breathe 2.4s ease-in-out 0.3s infinite" }}
          />
          <rect
            x="91"
            y="55"
            width="10"
            height="29"
            rx="3.5"
            className="fill-primary/40 continua-anim"
            style={{ transformOrigin: "96px 84px", animation: "continua-bar-breathe 2.4s ease-in-out 0.6s infinite" }}
          />
          <rect
            x="109"
            y="38"
            width="10"
            height="46"
            rx="3.5"
            className="fill-primary continua-anim"
            style={{ transformOrigin: "114px 84px", animation: "continua-bar-breathe 2.4s ease-in-out 0.9s infinite" }}
          />
          {/* Rising trend badge */}
          <g className="continua-anim" style={{ animation: "continua-float 3s ease-in-out infinite" }}>
            <circle cx="136" cy="28" r="13" className="fill-primary" />
            <path d="M136 22v12M130 28h12" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
          </g>
        </svg>
      )}

      {scene === "watchlist" && (
        <svg viewBox="0 0 180 124" className="h-28 w-44" fill="none">
          <circle
            cx="90"
            cy="62"
            r="46"
            className="fill-primary/[0.08] continua-anim"
            style={{ transformOrigin: "90px 62px", animation: "continua-pulse-ring 3.6s ease-in-out infinite" }}
          />
          <g className="continua-anim" style={{ animation: "continua-float 3.2s ease-in-out infinite" }}>
            <rect x="40" y="24" width="100" height="24" rx="10" className="fill-background stroke-primary/35" strokeWidth="1.4" />
            <circle cx="54" cy="36" r="5" className="fill-primary/25" />
            <rect x="65" y="32" width="32" height="5" rx="2.5" className="fill-foreground/25" />
            <rect x="112" y="31" width="20" height="8" rx="4" className="fill-primary/20" />
          </g>
          <g className="continua-anim" style={{ animation: "continua-float-slow 3.5s ease-in-out infinite" }}>
            <rect x="46" y="54" width="100" height="24" rx="10" className="fill-background stroke-border" strokeWidth="1.4" />
            <circle cx="60" cy="66" r="5" className="fill-primary/45" />
            <rect x="71" y="62" width="38" height="5" rx="2.5" className="fill-foreground/20" />
            <rect x="118" y="61" width="20" height="8" rx="4" className="fill-primary" />
          </g>
          <rect x="40" y="84" width="88" height="18" rx="9" className="fill-muted/70 stroke-border" strokeWidth="1.2" />
        </svg>
      )}

      {scene === "community" && (
        <svg viewBox="0 0 180 124" className="h-28 w-44" fill="none">
          <circle
            cx="90"
            cy="64"
            r="46"
            className="fill-primary/[0.08] continua-anim"
            style={{ transformOrigin: "90px 64px", animation: "continua-pulse-ring 3.6s ease-in-out infinite" }}
          />
          {/* Left floating bubble */}
          <g className="continua-anim" style={{ animation: "continua-float 3.1s ease-in-out infinite" }}>
            <rect x="30" y="26" width="84" height="46" rx="14" className="fill-background stroke-primary/40" strokeWidth="1.5" />
            <circle cx="46" cy="44" r="7" className="fill-primary/20" />
            <rect x="59" y="38" width="40" height="5" rx="2.5" className="fill-foreground/25" />
            <rect x="59" y="48" width="28" height="4.5" rx="2.25" className="fill-muted-foreground/25" />
            <rect x="40" y="58" width="24" height="7" rx="3.5" className="fill-primary/20" />
          </g>
          {/* Right reply bubble */}
          <g className="continua-anim" style={{ animation: "continua-float-slow 3.4s ease-in-out infinite" }}>
            <rect x="72" y="56" width="80" height="42" rx="14" className="fill-primary" />
            <rect x="86" y="69" width="44" height="5" rx="2.5" fill="white" fillOpacity="0.9" />
            <rect x="86" y="79" width="32" height="4.5" rx="2.25" fill="white" fillOpacity="0.6" />
          </g>
        </svg>
      )}

      {scene === "following" && (
        <svg viewBox="0 0 180 124" className="h-28 w-44" fill="none">
          <circle
            cx="90"
            cy="62"
            r="46"
            className="fill-primary/[0.08] continua-anim"
            style={{ transformOrigin: "90px 62px", animation: "continua-pulse-ring 3.8s ease-in-out infinite" }}
          />
          <path d="M54 68C68 50 112 50 126 68" className="stroke-primary/40" strokeWidth="1.75" strokeDasharray="4 4" />
          <g className="continua-anim" style={{ animation: "continua-float 3.2s ease-in-out infinite" }}>
            <circle cx="90" cy="48" r="16" className="fill-primary" />
            <circle cx="90" cy="44" r="5" fill="white" />
            <path d="M81 56c1.5-4 4.5-6 9-6s7.5 2 9 6" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
          </g>
          <g className="continua-anim" style={{ animation: "continua-float-slow 3s ease-in-out infinite" }}>
            <circle cx="48" cy="74" r="12" className="fill-background stroke-primary/45" strokeWidth="1.5" />
            <circle cx="48" cy="71" r="3.5" className="fill-primary/60" />
            <circle cx="132" cy="74" r="12" className="fill-background stroke-primary/45" strokeWidth="1.5" />
            <circle cx="132" cy="71" r="3.5" className="fill-primary/60" />
          </g>
        </svg>
      )}

      {scene === "rooms" && (
        <svg viewBox="0 0 180 124" className="h-28 w-44" fill="none">
          <circle
            cx="90"
            cy="62"
            r="46"
            className="fill-primary/[0.08] continua-anim"
            style={{ transformOrigin: "90px 62px", animation: "continua-pulse-ring 3.2s ease-in-out infinite" }}
          />
          <rect x="44" y="34" width="92" height="56" rx="28" className="fill-background stroke-primary/40" strokeWidth="1.6" />
          {[
            { x: 64, h: 18, d: "0s" },
            { x: 76, h: 30, d: "0.18s" },
            { x: 88, h: 36, d: "0.36s" },
            { x: 100, h: 26, d: "0.54s" },
            { x: 112, h: 16, d: "0.72s" },
          ].map((b) => (
            <rect
              key={b.x}
              x={b.x}
              y={62 - b.h / 2}
              width="5"
              height={b.h}
              rx="2.5"
              className="fill-primary continua-anim"
              style={{ transformOrigin: `${b.x + 2.5}px 62px`, animation: `continua-wave 1.35s ease-in-out ${b.d} infinite` }}
            />
          ))}
        </svg>
      )}

      {scene === "notifications" && (
        <svg viewBox="0 0 180 124" className="h-28 w-44" fill="none">
          <circle
            cx="90"
            cy="62"
            r="46"
            className="fill-primary/[0.08] continua-anim"
            style={{ transformOrigin: "90px 62px", animation: "continua-pulse-ring 3.4s ease-in-out infinite" }}
          />
          <g className="continua-anim" style={{ animation: "continua-float 3s ease-in-out infinite" }}>
            <circle cx="90" cy="60" r="24" className="fill-background stroke-primary/35" strokeWidth="1.5" />
            <path
              d="M90 46c-5.5 0-9.5 4.2-9.5 9.8v5.5L77 66h26l-3.5-4.7v-5.5C99.5 50.2 95.5 46 90 46Z"
              className="fill-primary/85"
            />
            <path d="M86.5 69a3.5 3.5 0 0 0 7 0" className="stroke-primary" strokeWidth="2" strokeLinecap="round" />
          </g>
        </svg>
      )}
    </div>
  );
}
