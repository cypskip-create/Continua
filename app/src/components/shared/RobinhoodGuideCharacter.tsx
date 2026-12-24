import type { HTMLAttributes } from "react";

export type GuideSceneKind =
  | "welcome"
  | "portfolio"
  | "watchlist"
  | "engine"
  | "community"
  | "following"
  | "rooms"
  | "saved"
  | "notifications"
  | "alerts";

interface RobinhoodGuideCharacterProps extends HTMLAttributes<HTMLDivElement> {
  scene: GuideSceneKind;
  size?: "sm" | "md" | "lg";
}

const SIZE_CLASSES: Record<NonNullable<RobinhoodGuideCharacterProps["size"]>, string> = {
  sm: "h-24 w-36",
  md: "h-32 w-48",
  lg: "h-40 w-60",
};

/**
 * Robinhood-inspired flat-vector animated editorial character illustrations.
 * Pure SVG + CSS keyframes (not video), zero neon glows or pulsing halos,
 * and respects prefers-reduced-motion automatically.
 */
export function RobinhoodGuideCharacter({
  scene,
  size = "md",
  className = "",
  ...rest
}: RobinhoodGuideCharacterProps) {
  const svgClass = SIZE_CLASSES[size];

  return (
    <div
      aria-hidden="true"
      className={`mx-auto flex items-center justify-center select-none ${className}`}
      {...rest}
    >
      <style>{`
        @keyframes rh-breathe {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-2.5px); }
        }
        @keyframes rh-wave {
          0%, 100% { transform: rotate(0deg); }
          25% { transform: rotate(-14deg); }
          55% { transform: rotate(10deg); }
          80% { transform: rotate(-8deg); }
        }
        @keyframes rh-point {
          0%, 100% { transform: translateX(0px) translateY(0px); }
          50% { transform: translateX(3px) translateY(-2px); }
        }
        @keyframes rh-blink {
          0%, 44%, 48%, 100% { transform: scaleY(1); }
          46% { transform: scaleY(0.12); }
        }
        @keyframes rh-card-bob {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-3.5px); }
        }
        @keyframes rh-line-draw {
          0% { stroke-dashoffset: 68; }
          45%, 85% { stroke-dashoffset: 0; }
          100% { stroke-dashoffset: 68; }
        }
        @keyframes rh-bar-step {
          0%, 100% { transform: scaleY(0.75); }
          50% { transform: scaleY(1); }
        }
        @keyframes rh-sound-bar {
          0%, 100% { transform: scaleY(0.35); }
          50% { transform: scaleY(1); }
        }
        @keyframes rh-bell-swing {
          0%, 70%, 100% { transform: rotate(0deg); }
          76% { transform: rotate(12deg); }
          84% { transform: rotate(-10deg); }
          92% { transform: rotate(6deg); }
        }
        @media (prefers-reduced-motion: reduce) {
          .rh-anim { animation: none !important; }
        }
      `}</style>

      {(scene === "welcome" || scene === "watchlist") && (
        <svg viewBox="0 0 220 140" className={svgClass} fill="none">
          {/* Flat editorial backdrop card (no glow) */}
          <rect x="20" y="18" width="180" height="106" rx="18" className="fill-card stroke-border" strokeWidth="1.25" />
          {/* Ground line */}
          <line x1="36" y1="112" x2="184" y2="112" className="stroke-border" strokeWidth="1.25" strokeLinecap="round" />

          {/* Floating ticker board */}
          <g className="rh-anim" style={{ animation: "rh-card-bob 3.4s ease-in-out infinite" }}>
            <rect x="112" y="30" width="74" height="54" rx="10" className="fill-background stroke-border" strokeWidth="1.25" />
            <rect x="121" y="38" width="24" height="5" rx="2.5" className="fill-primary" />
            <rect x="151" y="38" width="24" height="5" rx="2.5" fill="#00C875" />
            <path
              d="M121 71 L133 63 L145 67 L159 53 L175 48"
              stroke="#00C875"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="68"
              className="rh-anim"
              style={{ animation: "rh-line-draw 3.8s ease-in-out infinite" }}
            />
            <circle cx="175" cy="48" r="3" fill="#00C875" />
          </g>

          {/* Editorial Investor Character */}
          <g className="rh-anim" style={{ animation: "rh-breathe 3.2s ease-in-out infinite" }}>
            {/* Torso / sweater in Continua Purple */}
            <path d="M52 112 C52 87 63 78 78 78 C93 78 104 87 104 112 Z" className="fill-primary" />
            {/* Collar detail */}
            <path d="M71 79 L78 88 L85 79" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.85" />
            {/* Neck */}
            <rect x="73" y="69" width="10" height="11" rx="4" fill="#8D5524" />
            {/* Head */}
            <circle cx="78" cy="54" r="16" fill="#A06535" />
            {/* Hair */}
            <path d="M62 52 C62 40 70 35 79 35 C89 35 95 42 94 51 C91 45 84 43 76 44 C69 44 65 48 62 52 Z" fill="#1F242D" />
            {/* Eyes (gentle blink) */}
            <g className="rh-anim" style={{ transformOrigin: "78px 54px", animation: "rh-blink 4.6s ease-in-out infinite" }}>
              <circle cx="73" cy="54" r="1.7" fill="#16191D" />
              <circle cx="83" cy="54" r="1.7" fill="#16191D" />
            </g>
            {/* Friendly smile */}
            <path d="M74 60 Q78 64 82 60" stroke="#16191D" strokeWidth="1.7" strokeLinecap="round" />
            {/* Waving / gesturing arm */}
            <g className="rh-anim" style={{ transformOrigin: "96px 88px", animation: "rh-wave 2.6s ease-in-out infinite" }}>
              <path d="M96 89 L111 72" className="stroke-primary" strokeWidth="8.5" strokeLinecap="round" />
              <circle cx="113" cy="69" r="5" fill="#A06535" />
            </g>
          </g>
        </svg>
      )}

      {(scene === "portfolio" || scene === "engine") && (
        <svg viewBox="0 0 220 140" className={svgClass} fill="none">
          <rect x="20" y="18" width="180" height="106" rx="18" className="fill-card stroke-border" strokeWidth="1.25" />
          <line x1="36" y1="112" x2="184" y2="112" className="stroke-border" strokeWidth="1.25" strokeLinecap="round" />

          {/* Clean multi-year analytics whiteboard */}
          <rect x="104" y="28" width="84" height="68" rx="10" className="fill-background stroke-border" strokeWidth="1.25" />
          <rect x="114" y="37" width="34" height="4.5" rx="2.25" className="fill-foreground/25" />
          <rect x="154" y="36" width="24" height="7" rx="3.5" className="fill-primary/20" />
          <rect x="115" y="69" width="10" height="18" rx="2.5" className="fill-muted-foreground/35 rh-anim" style={{ transformOrigin: "120px 87px", animation: "rh-bar-step 2.8s ease-in-out infinite" }} />
          <rect x="131" y="61" width="10" height="26" rx="2.5" className="fill-primary/60 rh-anim" style={{ transformOrigin: "136px 87px", animation: "rh-bar-step 2.8s ease-in-out 0.25s infinite" }} />
          <rect x="147" y="54" width="10" height="33" rx="2.5" className="fill-primary rh-anim" style={{ transformOrigin: "152px 87px", animation: "rh-bar-step 2.8s ease-in-out 0.5s infinite" }} />
          <rect x="163" y="47" width="10" height="40" rx="2.5" fill="#00C875" className="rh-anim" style={{ transformOrigin: "168px 87px", animation: "rh-bar-step 2.8s ease-in-out 0.75s infinite" }} />

          {/* Analyst Character pointing at chart */}
          <g className="rh-anim" style={{ animation: "rh-breathe 3.4s ease-in-out infinite" }}>
            <path d="M44 112 C44 87 55 78 70 78 C85 78 96 87 96 112 Z" fill="#2A313D" />
            <path d="M62 79 L70 94 L78 79" className="fill-primary" />
            <rect x="65" y="69" width="10" height="10" rx="4" fill="#6F4120" />
            <circle cx="70" cy="54" r="15.5" fill="#824F2A" />
            <path d="M55 50 C56 38 64 34 71 34 C81 34 86 41 85 50 C81 44 74 43 68 43 C62 43 58 46 55 50 Z" fill="#16191D" />
            {/* Glasses */}
            <rect x="61.5" y="50.5" width="7" height="5.5" rx="2" stroke="#E6EDF3" strokeWidth="1.3" />
            <rect x="71.5" y="50.5" width="7" height="5.5" rx="2" stroke="#E6EDF3" strokeWidth="1.3" />
            <line x1="68.5" y1="53" x2="71.5" y2="53" stroke="#E6EDF3" strokeWidth="1.2" />
            <g className="rh-anim" style={{ transformOrigin: "70px 53px", animation: "rh-blink 5s ease-in-out infinite" }}>
              <circle cx="65" cy="53.3" r="1.4" fill="#16191D" />
              <circle cx="75" cy="53.3" r="1.4" fill="#16191D" />
            </g>
            <path d="M66 60 Q70 63 74 60" stroke="#16191D" strokeWidth="1.6" strokeLinecap="round" />
            {/* Pointing hand */}
            <g className="rh-anim" style={{ animation: "rh-point 2.8s ease-in-out infinite" }}>
              <path d="M88 89 L106 76" stroke="#2A313D" strokeWidth="8" strokeLinecap="round" />
              <circle cx="108" cy="74" r="4.5" fill="#824F2A" />
            </g>
          </g>
        </svg>
      )}

      {(scene === "community" || scene === "following") && (
        <svg viewBox="0 0 220 140" className={svgClass} fill="none">
          <rect x="20" y="18" width="180" height="106" rx="18" className="fill-card stroke-border" strokeWidth="1.25" />
          <line x1="36" y1="112" x2="184" y2="112" className="stroke-border" strokeWidth="1.25" strokeLinecap="round" />

          {/* Left investor */}
          <g className="rh-anim" style={{ animation: "rh-breathe 3.2s ease-in-out infinite" }}>
            <path d="M46 112 C46 91 56 83 68 83 C80 83 90 91 90 112 Z" className="fill-primary" />
            <circle cx="68" cy="64" r="13.5" fill="#A06535" />
            <path d="M55 61 C56 50 63 47 69 47 C77 47 82 52 81 60 C77 56 71 55 66 55 C61 55 57 57 55 61 Z" fill="#1F242D" />
            <g className="rh-anim" style={{ transformOrigin: "68px 64px", animation: "rh-blink 4.4s ease-in-out infinite" }}>
              <circle cx="64" cy="64" r="1.5" fill="#16191D" />
              <circle cx="72" cy="64" r="1.5" fill="#16191D" />
            </g>
            <path d="M65 69 Q68 72 71 69" stroke="#16191D" strokeWidth="1.5" strokeLinecap="round" />
          </g>

          {/* Right investor */}
          <g className="rh-anim" style={{ animation: "rh-breathe 3.5s ease-in-out 0.4s infinite" }}>
            <path d="M130 112 C130 91 140 83 152 83 C164 83 174 91 174 112 Z" fill="#00C875" />
            <circle cx="152" cy="64" r="13.5" fill="#7C4B27" />
            <circle cx="152" cy="52" r="7.5" fill="#16191D" />
            <g className="rh-anim" style={{ transformOrigin: "152px 64px", animation: "rh-blink 5.1s ease-in-out 1s infinite" }}>
              <circle cx="148" cy="64" r="1.5" fill="#16191D" />
              <circle cx="156" cy="64" r="1.5" fill="#16191D" />
            </g>
            <path d="M149 69 Q152 72 155 69" stroke="#16191D" strokeWidth="1.5" strokeLinecap="round" />
          </g>

          {/* Shared floating stock discussion card */}
          <g className="rh-anim" style={{ animation: "rh-card-bob 3s ease-in-out infinite" }}>
            <rect x="82" y="29" width="56" height="32" rx="10" className="fill-background stroke-border" strokeWidth="1.25" />
            <rect x="91" y="38" width="20" height="4.5" rx="2.25" className="fill-primary" />
            <rect x="115" y="38" width="14" height="4.5" rx="2.25" fill="#00C875" />
            <rect x="91" y="48" width="36" height="4" rx="2" className="fill-muted-foreground/30" />
          </g>
        </svg>
      )}

      {scene === "rooms" && (
        <svg viewBox="0 0 220 140" className={svgClass} fill="none">
          <rect x="20" y="18" width="180" height="106" rx="18" className="fill-card stroke-border" strokeWidth="1.25" />
          <line x1="36" y1="112" x2="184" y2="112" className="stroke-border" strokeWidth="1.25" strokeLinecap="round" />

          {/* Host character with headphones */}
          <g className="rh-anim" style={{ animation: "rh-breathe 3.2s ease-in-out infinite" }}>
            <path d="M52 112 C52 88 63 80 78 80 C93 80 104 88 104 112 Z" className="fill-primary" />
            <circle cx="78" cy="57" r="15" fill="#8D5524" />
            <path d="M62 56 C62 43 69 37 78 37 C87 37 94 43 94 56" stroke="#2A313D" strokeWidth="3.5" strokeLinecap="round" />
            <rect x="59" y="52" width="5" height="10" rx="2.5" fill="#2A313D" />
            <rect x="92" y="52" width="5" height="10" rx="2.5" fill="#2A313D" />
            <g className="rh-anim" style={{ transformOrigin: "78px 57px", animation: "rh-blink 4.5s ease-in-out infinite" }}>
              <circle cx="73" cy="57" r="1.6" fill="#16191D" />
              <circle cx="83" cy="57" r="1.6" fill="#16191D" />
            </g>
            <path d="M74 63 Q78 66 82 63" stroke="#16191D" strokeWidth="1.6" strokeLinecap="round" />
          </g>

          {/* Clean live audio room card */}
          <rect x="114" y="38" width="70" height="50" rx="12" className="fill-background stroke-border" strokeWidth="1.25" />
          <circle cx="127" cy="49" r="3" fill="#00C875" />
          <rect x="134" y="47" width="34" height="4" rx="2" className="fill-foreground/25" />
          {[0, 1, 2, 3, 4].map((idx) => (
            <rect
              key={idx}
              x={124 + idx * 10}
              y={59}
              width="5"
              height="18"
              rx="2.5"
              className="fill-primary rh-anim"
              style={{
                transformOrigin: `${126.5 + idx * 10}px 68px`,
                animation: `rh-sound-bar 1.3s ease-in-out ${idx * 0.16}s infinite`,
              }}
            />
          ))}
        </svg>
      )}

      {(scene === "saved" || scene === "notifications" || scene === "alerts") && (
        <svg viewBox="0 0 220 140" className={svgClass} fill="none">
          <rect x="20" y="18" width="180" height="106" rx="18" className="fill-card stroke-border" strokeWidth="1.25" />
          <line x1="36" y1="112" x2="184" y2="112" className="stroke-border" strokeWidth="1.25" strokeLinecap="round" />

          {/* Calm guide character */}
          <g className="rh-anim" style={{ animation: "rh-breathe 3.3s ease-in-out infinite" }}>
            <path d="M50 112 C50 88 61 80 76 80 C91 80 102 88 102 112 Z" fill="#2A313D" />
            <circle cx="76" cy="57" r="15" fill="#A06535" />
            <path d="M61 54 C62 43 69 39 77 39 C86 39 91 45 90 53 C86 48 80 46 74 47 C68 47 64 50 61 54 Z" fill="#16191D" />
            <g className="rh-anim" style={{ transformOrigin: "76px 57px", animation: "rh-blink 4.8s ease-in-out infinite" }}>
              <circle cx="71" cy="57" r="1.6" fill="#16191D" />
              <circle cx="81" cy="57" r="1.6" fill="#16191D" />
            </g>
            <path d="M72 63 Q76 66 80 63" stroke="#16191D" strokeWidth="1.6" strokeLinecap="round" />
          </g>

          {/* Saved bookmark OR alert bell card */}
          <g className="rh-anim" style={{ animation: "rh-card-bob 3.2s ease-in-out infinite" }}>
            <rect x="114" y="34" width="68" height="58" rx="12" className="fill-background stroke-border" strokeWidth="1.25" />
            {scene === "saved" ? (
              <>
                <path d="M138 34 H158 V62 L148 55 L138 62 Z" className="fill-primary" />
                <rect x="125" y="70" width="44" height="4.5" rx="2.25" className="fill-foreground/25" />
                <rect x="125" y="79" width="30" height="4" rx="2" className="fill-muted-foreground/30" />
              </>
            ) : (
              <g className="rh-anim" style={{ transformOrigin: "148px 50px", animation: "rh-bell-swing 3.4s ease-in-out infinite" }}>
                <path d="M148 45 C141 45 137 50 137 57 V65 L134 69 H162 L159 65 V57 C159 50 155 45 148 45 Z" className="fill-primary" />
                <circle cx="148" cy="73" r="3" className="fill-foreground/70" />
                <circle cx="160" cy="49" r="4" fill="#00C875" />
              </g>
            )}
          </g>
        </svg>
      )}
    </div>
  );
}
