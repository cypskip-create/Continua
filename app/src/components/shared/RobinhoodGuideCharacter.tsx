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
  md: "h-36 w-56",
  lg: "h-48 w-72",
};

/**
 * Robinhood-inspired editorial flat-vector animated character illustrations.
 * Multi-part pure SVG + GPU CSS keyframes (not video), zero neon glows or
 * blurred halos, and automatically paused under prefers-reduced-motion.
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
        @keyframes rh-torso {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-2px); }
        }
        @keyframes rh-head-tilt {
          0%, 100% { transform: rotate(0deg); }
          45% { transform: rotate(2.6deg); }
          80% { transform: rotate(-1.5deg); }
        }
        @keyframes rh-forearm-wave {
          0%, 100% { transform: rotate(0deg); }
          20% { transform: rotate(-16deg); }
          42% { transform: rotate(12deg); }
          64% { transform: rotate(-11deg); }
          82% { transform: rotate(6deg); }
        }
        @keyframes rh-arm-gesture {
          0%, 100% { transform: rotate(0deg) translateY(0px); }
          50% { transform: rotate(-5deg) translateY(-2.5px); }
        }
        @keyframes rh-blink {
          0%, 45%, 49%, 100% { transform: scaleY(1); }
          47% { transform: scaleY(0.1); }
        }
        @keyframes rh-float-a {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-4.5px); }
        }
        @keyframes rh-float-b {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(3.5px); }
        }
        @keyframes rh-line-draw {
          0% { stroke-dashoffset: 110; }
          48%, 84% { stroke-dashoffset: 0; }
          100% { stroke-dashoffset: 110; }
        }
        @keyframes rh-dot-pop {
          0%, 38% { transform: scale(0.4); opacity: 0.25; }
          50%, 84% { transform: scale(1); opacity: 1; }
          100% { transform: scale(0.4); opacity: 0.25; }
        }
        @keyframes rh-bar-grow {
          0%, 100% { transform: scaleY(0.76); }
          50% { transform: scaleY(1); }
        }
        @keyframes rh-eq {
          0%, 100% { transform: scaleY(0.32); }
          50% { transform: scaleY(1); }
        }
        @keyframes rh-bell-ring {
          0%, 66%, 100% { transform: rotate(0deg); }
          73% { transform: rotate(13deg); }
          80% { transform: rotate(-11deg); }
          87% { transform: rotate(7deg); }
          94% { transform: rotate(-4deg); }
        }
        @keyframes rh-typing {
          0%, 80%, 100% { opacity: 0.28; transform: translateY(0px); }
          40% { opacity: 1; transform: translateY(-2px); }
        }
        @media (prefers-reduced-motion: reduce) {
          .rh-anim { animation: none !important; }
        }
      `}</style>

      {(scene === "welcome" || scene === "watchlist") && (
        <svg viewBox="0 0 280 176" className={svgClass} fill="none">
          {/* Crisp flat editorial frame */}
          <rect x="14" y="14" width="252" height="148" rx="22" className="fill-muted/35 stroke-border/70" strokeWidth="1.25" />
          {/* Subtle architectural horizon */}
          <line x1="32" y1="146" x2="248" y2="146" className="stroke-border" strokeWidth="1.4" strokeLinecap="round" />

          {/* Floating NSE Live Chart Display */}
          <g className="rh-anim" style={{ animation: "rh-float-a 4s ease-in-out infinite" }}>
            <rect x="134" y="34" width="114" height="78" rx="14" className="fill-card stroke-border" strokeWidth="1.4" />
            {/* Window header */}
            <rect x="146" y="45" width="32" height="6" rx="3" className="fill-primary" />
            <rect x="208" y="44" width="28" height="9" rx="4.5" fill="#00C875" fillOpacity="0.16" />
            <rect x="213" y="47.5" width="18" height="2.5" rx="1.25" fill="#00C875" />
            {/* Subtle horizontal chart guides */}
            <line x1="146" y1="68" x2="236" y2="68" className="stroke-border/60" strokeWidth="1" strokeDasharray="3 3" />
            <line x1="146" y1="86" x2="236" y2="86" className="stroke-border/60" strokeWidth="1" strokeDasharray="3 3" />
            {/* Mini candlestick accents */}
            <rect x="150" y="83" width="5" height="13" rx="1.5" fill="#00C875" fillOpacity="0.35" />
            <rect x="164" y="77" width="5" height="19" rx="1.5" fill="#00C875" fillOpacity="0.45" />
            <rect x="178" y="81" width="5" height="15" rx="1.5" fill="#EF4444" fillOpacity="0.35" />
            <rect x="192" y="70" width="5" height="26" rx="1.5" fill="#00C875" fillOpacity="0.55" />
            {/* Smooth animated trendline */}
            <path
              d="M148 93 L164 84 L179 88 L197 72 L214 75 L233 59"
              stroke="#00C875"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="110"
              className="rh-anim"
              style={{ animation: "rh-line-draw 4.2s ease-in-out infinite" }}
            />
            <circle
              cx="233"
              cy="59"
              r="3.8"
              fill="#00C875"
              className="rh-anim"
              style={{ transformOrigin: "233px 59px", animation: "rh-dot-pop 4.2s ease-in-out infinite" }}
            />
          </g>

          {/* Secondary floating ticker chip */}
          <g className="rh-anim" style={{ animation: "rh-float-b 3.4s ease-in-out infinite" }}>
            <rect x="164" y="119" width="76" height="20" rx="10" className="fill-card stroke-border" strokeWidth="1.25" />
            <circle cx="176" cy="129" r="3.5" fill="#00C875" />
            <rect x="184" y="127" width="24" height="4" rx="2" className="fill-foreground/75" />
            <rect x="213" y="127" width="18" height="4" rx="2" fill="#00C875" />
          </g>

          {/* Editorial Investor Character (articulated torso + tilting head + waving forearm) */}
          <g className="rh-anim" style={{ animation: "rh-torso 3.4s ease-in-out infinite" }}>
            {/* Shoulders & tailored hoodie/sweater */}
            <path d="M40 146 C41 112 56 98 81 98 C106 98 121 112 122 146 Z" className="fill-primary" />
            {/* Subtle collar & jacket lapel lines */}
            <path d="M68 99 L81 114 L94 99" stroke="#FFFFFF" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" strokeOpacity="0.9" />
            <path d="M61 116 C61 128 63 137 64 146" stroke="#16191D" strokeOpacity="0.16" strokeWidth="2" strokeLinecap="round" />

            {/* Left resting arm holding sleek phone */}
            <path d="M51 112 C42 122 44 134 55 138" className="stroke-primary" strokeWidth="11" strokeLinecap="round" />
            <rect x="52" y="126" width="15" height="20" rx="3.5" fill="#1F242D" stroke="#FFFFFF" strokeOpacity="0.25" strokeWidth="1" />
            <rect x="55" y="131" width="9" height="8" rx="1.5" fill="#00C875" fillOpacity="0.7" />
            <circle cx="54" cy="138" r="5.5" fill="#9A6135" />

            {/* Articulated waving right arm */}
            <path d="M107 110 L118 99" className="stroke-primary" strokeWidth="10.5" strokeLinecap="round" />
            <g className="rh-anim" style={{ transformOrigin: "118px 99px", animation: "rh-forearm-wave 2.8s ease-in-out infinite" }}>
              <path d="M118 99 L127 81" className="stroke-primary" strokeWidth="9.5" strokeLinecap="round" />
              <circle cx="129" cy="77" r="6" fill="#9A6135" />
              {/* Friendly wave accent ticks */}
              <path d="M138 71 L142 68 M140 78 L145 78" className="stroke-primary" strokeWidth="1.8" strokeLinecap="round" strokeOpacity="0.65" />
            </g>

            {/* Neck with warm chin shadow */}
            <rect x="74" y="84" width="14" height="17" rx="6" fill="#845029" />
            <path d="M74 91 Q81 96 88 91" fill="#6D3F1E" fillOpacity="0.45" />

            {/* Sculpted Head Group */}
            <g className="rh-anim" style={{ transformOrigin: "81px 86px", animation: "rh-head-tilt 4.6s ease-in-out infinite" }}>
              {/* Ears */}
              <circle cx="62" cy="69" r="4.5" fill="#9A6135" />
              <circle cx="100" cy="69" r="4.5" fill="#9A6135" />
              {/* Face */}
              <rect x="63" y="44" width="36" height="44" rx="18" fill="#A56A3B" />
              {/* Layered hair */}
              <path d="M61 63 C60 44 70 36 82 36 C95 36 102 45 101 62 C97 53 91 50 82 51 C73 51 66 55 61 63 Z" fill="#1B1F27" />
              <path d="M71 42 C77 38 87 38 93 43" stroke="#343B48" strokeWidth="2" strokeLinecap="round" />
              {/* Expressive eyebrows */}
              <path d="M70 61 Q74 59 77 61" stroke="#1B1F27" strokeWidth="1.8" strokeLinecap="round" />
              <path d="M85 61 Q88 59 92 61" stroke="#1B1F27" strokeWidth="1.8" strokeLinecap="round" />
              {/* Blinking eyes with catchlights */}
              <g className="rh-anim" style={{ transformOrigin: "81px 67px", animation: "rh-blink 4.4s ease-in-out infinite" }}>
                <circle cx="74" cy="67" r="2.4" fill="#16191D" />
                <circle cx="74.8" cy="66.2" r="0.8" fill="#FFFFFF" />
                <circle cx="88" cy="67" r="2.4" fill="#16191D" />
                <circle cx="88.8" cy="66.2" r="0.8" fill="#FFFFFF" />
              </g>
              {/* Soft nose & warm smile */}
              <path d="M81 68 L80 73 L82.5 73" stroke="#7A4923" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M75.5 77.5 Q81 82.5 86.5 77.5" stroke="#1B1F27" strokeWidth="1.9" strokeLinecap="round" />
            </g>
          </g>
        </svg>
      )}

      {(scene === "portfolio" || scene === "engine") && (
        <svg viewBox="0 0 280 176" className={svgClass} fill="none">
          <rect x="14" y="14" width="252" height="148" rx="22" className="fill-muted/35 stroke-border/70" strokeWidth="1.25" />
          <line x1="32" y1="146" x2="248" y2="146" className="stroke-border" strokeWidth="1.4" strokeLinecap="round" />

          {/* Engine Multi-Year Analytics Board */}
          <rect x="128" y="30" width="120" height="90" rx="14" className="fill-card stroke-border" strokeWidth="1.4" />
          <rect x="140" y="42" width="44" height="5.5" rx="2.75" className="fill-foreground/30" />
          <rect x="204" y="40" width="32" height="10" rx="5" className="fill-primary/18" />
          <rect x="210" y="43.5" width="20" height="3" rx="1.5" className="fill-primary" />
          {/* Baseline */}
          <line x1="140" y1="106" x2="236" y2="106" className="stroke-border" strokeWidth="1.25" strokeLinecap="round" />
          {/* Staggered animated flat bars */}
          <rect x="144" y="82" width="14" height="24" rx="3.5" className="fill-muted-foreground/35 rh-anim" style={{ transformOrigin: "151px 106px", animation: "rh-bar-grow 3s ease-in-out infinite" }} />
          <rect x="166" y="72" width="14" height="34" rx="3.5" className="fill-primary/55 rh-anim" style={{ transformOrigin: "173px 106px", animation: "rh-bar-grow 3s ease-in-out 0.25s infinite" }} />
          <rect x="188" y="63" width="14" height="43" rx="3.5" className="fill-primary rh-anim" style={{ transformOrigin: "195px 106px", animation: "rh-bar-grow 3s ease-in-out 0.5s infinite" }} />
          <rect x="210" y="54" width="14" height="52" rx="3.5" fill="#00C875" className="rh-anim" style={{ transformOrigin: "217px 106px", animation: "rh-bar-grow 3s ease-in-out 0.75s infinite" }} />

          {/* Floating verified score badge */}
          <g className="rh-anim" style={{ animation: "rh-float-a 3.4s ease-in-out infinite" }}>
            <circle cx="242" cy="36" r="12" fill="#00C875" />
            <path d="M237 36 L240.5 39.5 L247.5 32.5" stroke="#FFFFFF" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
          </g>

          {/* Editorial Analyst Character */}
          <g className="rh-anim" style={{ animation: "rh-torso 3.6s ease-in-out infinite" }}>
            {/* Blazer + shirt */}
            <path d="M36 146 C37 113 51 98 76 98 C101 98 115 113 116 146 Z" fill="#232934" />
            <path d="M64 98 L76 122 L88 98 Z" className="fill-primary" />
            <path d="M64 98 L76 112 L88 98" stroke="#FFFFFF" strokeOpacity="0.85" strokeWidth="1.8" strokeLinejoin="round" />

            {/* Pointing articulated arm */}
            <g className="rh-anim" style={{ transformOrigin: "102px 110px", animation: "rh-arm-gesture 3s ease-in-out infinite" }}>
              <path d="M101 111 L126 95" stroke="#232934" strokeWidth="10" strokeLinecap="round" />
              <circle cx="129" cy="93" r="5.5" fill="#7D4C29" />
            </g>

            {/* Neck */}
            <rect x="69" y="84" width="14" height="16" rx="6" fill="#6D4021" />

            {/* Head with glasses */}
            <g className="rh-anim" style={{ transformOrigin: "76px 86px", animation: "rh-head-tilt 5s ease-in-out infinite" }}>
              <circle cx="57.5" cy="69" r="4.2" fill="#7D4C29" />
              <circle cx="94.5" cy="69" r="4.2" fill="#7D4C29" />
              <rect x="58.5" y="45" width="35" height="43" rx="17.5" fill="#8A552F" />
              <path d="M57 62 C57 44 65 37 76 37 C88 37 95 45 95 61 C90 52 84 50 76 50 C68 50 61 54 57 62 Z" fill="#15181F" />
              {/* Minimalist glasses */}
              <rect x="62.5" y="61.5" width="11" height="8.5" rx="3" stroke="#E5E9F0" strokeWidth="1.6" fill="#FFFFFF" fillOpacity="0.08" />
              <rect x="78.5" y="61.5" width="11" height="8.5" rx="3" stroke="#E5E9F0" strokeWidth="1.6" fill="#FFFFFF" fillOpacity="0.08" />
              <line x1="73.5" y1="65.5" x2="78.5" y2="65.5" stroke="#E5E9F0" strokeWidth="1.5" />
              <g className="rh-anim" style={{ transformOrigin: "76px 66px", animation: "rh-blink 5.2s ease-in-out infinite" }}>
                <circle cx="68" cy="66" r="2" fill="#16191D" />
                <circle cx="84" cy="66" r="2" fill="#16191D" />
              </g>
              <path d="M71 77 Q76 81 81 77" stroke="#16191D" strokeWidth="1.8" strokeLinecap="round" />
            </g>
          </g>
        </svg>
      )}

      {(scene === "community" || scene === "following") && (
        <svg viewBox="0 0 280 176" className={svgClass} fill="none">
          <rect x="14" y="14" width="252" height="148" rx="22" className="fill-muted/35 stroke-border/70" strokeWidth="1.25" />
          <line x1="32" y1="146" x2="248" y2="146" className="stroke-border" strokeWidth="1.4" strokeLinecap="round" />

          {/* Left investor */}
          <g className="rh-anim" style={{ animation: "rh-torso 3.3s ease-in-out infinite" }}>
            <path d="M44 146 C45 117 57 105 78 105 C99 105 111 117 112 146 Z" className="fill-primary" />
            <rect x="72" y="93" width="12" height="14" rx="5" fill="#8B5630" />
            <g className="rh-anim" style={{ transformOrigin: "78px 94px", animation: "rh-head-tilt 4.8s ease-in-out infinite" }}>
              <rect x="62" y="58" width="32" height="38" rx="16" fill="#A56A3B" />
              <path d="M61 73 C61 57 69 51 78 51 C88 51 95 58 95 72 C90 65 84 63 77 63 C70 63 64 67 61 73 Z" fill="#1B1F27" />
              <g className="rh-anim" style={{ transformOrigin: "78px 77px", animation: "rh-blink 4.3s ease-in-out infinite" }}>
                <circle cx="72" cy="77" r="2.1" fill="#16191D" />
                <circle cx="84" cy="77" r="2.1" fill="#16191D" />
              </g>
              <path d="M73 86 Q78 90 83 86" stroke="#16191D" strokeWidth="1.8" strokeLinecap="round" />
            </g>
          </g>

          {/* Right investor */}
          <g className="rh-anim" style={{ animation: "rh-torso 3.6s ease-in-out 0.35s infinite" }}>
            <path d="M168 146 C169 117 181 105 202 105 C223 105 235 117 236 146 Z" fill="#00C875" />
            <rect x="196" y="93" width="12" height="14" rx="5" fill="#6D4021" />
            <g className="rh-anim" style={{ transformOrigin: "202px 94px", animation: "rh-head-tilt 5.2s ease-in-out 0.6s infinite" }}>
              <circle cx="202" cy="54" r="10.5" fill="#15181F" />
              <rect x="186" y="58" width="32" height="38" rx="16" fill="#845029" />
              <path d="M186 71 C187 58 194 53 202 53 C211 53 217 59 218 71 C212 65 207 63 201 63 C195 63 190 66 186 71 Z" fill="#15181F" />
              <g className="rh-anim" style={{ transformOrigin: "202px 77px", animation: "rh-blink 5s ease-in-out 1.1s infinite" }}>
                <circle cx="196" cy="77" r="2.1" fill="#16191D" />
                <circle cx="208" cy="77" r="2.1" fill="#16191D" />
              </g>
              <path d="M197 86 Q202 90 207 86" stroke="#16191D" strokeWidth="1.8" strokeLinecap="round" />
            </g>
          </g>

          {/* Shared interactive Moo-style discussion card */}
          <g className="rh-anim" style={{ animation: "rh-float-a 3.4s ease-in-out infinite" }}>
            <rect x="102" y="28" width="76" height="44" rx="12" className="fill-card stroke-border" strokeWidth="1.4" />
            <rect x="113" y="38" width="26" height="5.5" rx="2.75" className="fill-primary" />
            <rect x="145" y="38" width="22" height="5.5" rx="2.75" fill="#00C875" />
            <rect x="113" y="49" width="52" height="4.5" rx="2.25" className="fill-muted-foreground/35" />
            {/* Animated typing/activity dots */}
            <circle cx="117" cy="61" r="2.2" className="fill-primary rh-anim" style={{ animation: "rh-typing 1.6s ease-in-out infinite" }} />
            <circle cx="126" cy="61" r="2.2" className="fill-primary rh-anim" style={{ animation: "rh-typing 1.6s ease-in-out 0.25s infinite" }} />
            <circle cx="135" cy="61" r="2.2" className="fill-primary rh-anim" style={{ animation: "rh-typing 1.6s ease-in-out 0.5s infinite" }} />
          </g>
        </svg>
      )}

      {scene === "rooms" && (
        <svg viewBox="0 0 280 176" className={svgClass} fill="none">
          <rect x="14" y="14" width="252" height="148" rx="22" className="fill-muted/35 stroke-border/70" strokeWidth="1.25" />
          <line x1="32" y1="146" x2="248" y2="146" className="stroke-border" strokeWidth="1.4" strokeLinecap="round" />

          {/* Host with studio headphones */}
          <g className="rh-anim" style={{ animation: "rh-torso 3.4s ease-in-out infinite" }}>
            <path d="M44 146 C45 114 59 100 84 100 C109 100 123 114 124 146 Z" className="fill-primary" />
            <rect x="77" y="86" width="14" height="16" rx="6" fill="#7D4C29" />
            <g className="rh-anim" style={{ transformOrigin: "84px 88px", animation: "rh-head-tilt 4.4s ease-in-out infinite" }}>
              <rect x="66" y="48" width="36" height="42" rx="18" fill="#9A6135" />
              {/* Headphone band + earcups */}
              <path d="M62 69 C62 47 71 39 84 39 C97 39 106 47 106 69" stroke="#232934" strokeWidth="4.5" strokeLinecap="round" />
              <rect x="58" y="61" width="8" height="17" rx="4" fill="#232934" />
              <rect x="102" y="61" width="8" height="17" rx="4" fill="#232934" />
              <g className="rh-anim" style={{ transformOrigin: "84px 69px", animation: "rh-blink 4.6s ease-in-out infinite" }}>
                <circle cx="77" cy="69" r="2.2" fill="#16191D" />
                <circle cx="91" cy="69" r="2.2" fill="#16191D" />
              </g>
              <path d="M78 79 Q84 83.5 90 79" stroke="#16191D" strokeWidth="1.9" strokeLinecap="round" />
            </g>
          </g>

          {/* Live Room Equalizer Card */}
          <rect x="138" y="42" width="104" height="72" rx="14" className="fill-card stroke-border" strokeWidth="1.4" />
          <circle cx="154" cy="57" r="4" fill="#00C875" />
          <rect x="163" y="54.5" width="44" height="5" rx="2.5" className="fill-foreground/35" />
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <rect
              key={idx}
              x={152 + idx * 13}
              y={71}
              width="6.5"
              height="28"
              rx="3.25"
              className="fill-primary rh-anim"
              style={{
                transformOrigin: `${155.25 + idx * 13}px 85px`,
                animation: `rh-eq 1.25s ease-in-out ${idx * 0.14}s infinite`,
              }}
            />
          ))}
        </svg>
      )}

      {(scene === "saved" || scene === "notifications" || scene === "alerts") && (
        <svg viewBox="0 0 280 176" className={svgClass} fill="none">
          <rect x="14" y="14" width="252" height="148" rx="22" className="fill-muted/35 stroke-border/70" strokeWidth="1.25" />
          <line x1="32" y1="146" x2="248" y2="146" className="stroke-border" strokeWidth="1.4" strokeLinecap="round" />

          {/* Editorial guide character */}
          <g className="rh-anim" style={{ animation: "rh-torso 3.5s ease-in-out infinite" }}>
            <path d="M44 146 C45 114 59 100 84 100 C109 100 123 114 124 146 Z" fill="#232934" />
            <path d="M72 100 L84 114 L96 100" className="stroke-primary" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            <rect x="77" y="86" width="14" height="16" rx="6" fill="#8B5630" />
            <g className="rh-anim" style={{ transformOrigin: "84px 88px", animation: "rh-head-tilt 4.7s ease-in-out infinite" }}>
              <rect x="66" y="48" width="36" height="42" rx="18" fill="#A56A3B" />
              <path d="M64 65 C64 47 72 40 84 40 C96 40 103 48 102 64 C97 56 91 53 84 53 C76 53 69 57 64 65 Z" fill="#1B1F27" />
              <g className="rh-anim" style={{ transformOrigin: "84px 69px", animation: "rh-blink 4.9s ease-in-out infinite" }}>
                <circle cx="77" cy="69" r="2.2" fill="#16191D" />
                <circle cx="91" cy="69" r="2.2" fill="#16191D" />
              </g>
              <path d="M78 79 Q84 83.5 90 79" stroke="#16191D" strokeWidth="1.9" strokeLinecap="round" />
            </g>
          </g>

          {/* Saved binder or Alert bell card */}
          <g className="rh-anim" style={{ animation: "rh-float-a 3.5s ease-in-out infinite" }}>
            <rect x="144" y="40" width="96" height="80" rx="14" className="fill-card stroke-border" strokeWidth="1.4" />
            {scene === "saved" ? (
              <>
                <path d="M178 40 H206 V78 L192 68 L178 78 Z" className="fill-primary" />
                <rect x="158" y="90" width="66" height="5.5" rx="2.75" className="fill-foreground/30" />
                <rect x="158" y="102" width="44" height="4.5" rx="2.25" className="fill-muted-foreground/35" />
              </>
            ) : (
              <g className="rh-anim" style={{ transformOrigin: "192px 62px", animation: "rh-bell-ring 3.4s ease-in-out infinite" }}>
                <path d="M192 56 C182 56 176 63 176 73 V84 L172 90 H212 L208 84 V73 C208 63 202 56 192 56 Z" className="fill-primary" />
                <circle cx="192" cy="96" r="4" className="fill-foreground/75" />
                <circle cx="209" cy="61" r="5.5" fill="#00C875" />
              </g>
            )}
          </g>
        </svg>
      )}
    </div>
  );
}
