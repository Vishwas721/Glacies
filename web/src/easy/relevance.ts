// Which answered questions matter for the place picked in step 1, and what they do there, in
// plain words. The numbers come from /results/effects: door-to-door times from the place's
// zone to every destination, scenario against baseline (Simulated).

import type { PlaceEffect } from "../api/types";
import type { ResultChoice } from "../compare/results";

export interface Relevant {
  choice: ResultChoice;
  effect: PlaceEffect;
  /** Overall direction for trips from the place. */
  tone: "better" | "worse" | "mixed";
  /** One plain sentence about the place. */
  says: string;
}

export interface ByPlace {
  relevant: Relevant[];
  elsewhere: ResultChoice[];
}

export const affects = (e: PlaceEffect) => e.faster + e.slower + e.reached + e.lost > 0;

// Crossing the 45-minute line or the 2-hour limit matters more than a minute either way.
const size = (e: PlaceEffect) =>
  10 * (e.within_gained + e.within_lost) + 5 * (e.reached + e.lost) + e.faster + e.slower;

const places = (n: number) => `${n.toLocaleString("en-GB")} place${n === 1 ? "" : "s"}`;
/** "3 places take", "1 place takes". */
const verb = (n: number, plural: string) => `${places(n)} ${n === 1 ? `${plural}s` : plural}`;

function minutes(m: number | null): string {
  if (m === null) return "";
  const a = Math.abs(m);
  return ` (typically ${a < 10 ? a.toFixed(1) : Math.round(a)} min ${m > 0 ? "more" : "less"})`;
}

/** e.g. "150 places take longer to reach (typically 1.5 min more); 10 drop out of reach." */
export function describe(e: PlaceEffect, thresholdMin: number): string {
  const parts: string[] = [];
  const better = e.faster + e.reached;
  const worse = e.slower + e.lost;
  if (e.within_gained)
    parts.push(`${verb(e.within_gained, "come")} within ${thresholdMin} minutes`);
  if (e.within_lost)
    parts.push(`${verb(e.within_lost, "fall")} out of ${thresholdMin}-minute reach`);
  const typical = minutes(e.median_change_min);
  if (worse >= better) {
    if (e.slower) parts.push(`${verb(e.slower, "take")} longer to reach${typical}`);
    if (e.lost) parts.push(`${places(e.lost)} can no longer be reached within 2 hours`);
    if (e.faster) parts.push(`${verb(e.faster, "get")} quicker`);
    if (e.reached) parts.push(`${verb(e.reached, "come")} within 2 hours`);
  } else {
    if (e.faster) parts.push(`${verb(e.faster, "get")} quicker to reach${typical}`);
    if (e.reached) parts.push(`${verb(e.reached, "come")} within 2 hours`);
    if (e.slower) parts.push(`${verb(e.slower, "take")} longer`);
    if (e.lost) parts.push(`${verb(e.lost, "drop")} out of reach`);
  }
  const text = parts.join("; ");
  return text ? `${text[0]!.toUpperCase()}${text.slice(1)}.` : "No change.";
}

/** Questions that change trips from the place, biggest first; the rest keep their order. */
export function byPlace(
  ready: ResultChoice[],
  effects: PlaceEffect[],
  thresholdMin: number,
): ByPlace {
  const found = new Map(effects.map((e) => [e.key, e]));
  const relevant: Relevant[] = [];
  const elsewhere: ResultChoice[] = [];
  for (const choice of ready) {
    const effect = found.get(choice.key);
    if (!effect || !affects(effect)) {
      elsewhere.push(choice);
      continue;
    }
    const better = effect.faster + effect.reached;
    const worse = effect.slower + effect.lost;
    const tone = better && worse ? "mixed" : better ? "better" : "worse";
    relevant.push({ choice, effect, tone, says: describe(effect, thresholdMin) });
  }
  relevant.sort((a, b) => size(b.effect) - size(a.effect));
  return { relevant, elsewhere };
}
