import type { HTMLAttributes } from "react";
import { RobinhoodGuideCharacter, type GuideSceneKind } from "./RobinhoodGuideCharacter";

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
 * Animated flat-vector editorial character scenes for empty states across the app.
 * Replaces earlier pulsing halo graphics with Robinhood-inspired animated guides.
 */
export function AnimatedEmptyScene({ scene, className = "", ...rest }: Props) {
  return (
    <RobinhoodGuideCharacter
      scene={scene as GuideSceneKind}
      size="md"
      className={`mb-3 ${className}`}
      {...rest}
    />
  );
}
