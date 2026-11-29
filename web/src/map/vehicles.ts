// Buses and trains moving on the map, from the timetable (/results/<ref>/vehicles). A vehicle
// is where its timetable puts it: at a stop between arrival and departure, else on the straight
// line between two stops (Assumed), moving at constant speed.

import type { LonLat, Vehicles } from "../api/types";
import type { RGB } from "./colours";

export interface VehicleTrip {
  mode: string;
  route: string;
  path: LonLat[];
  /** Seconds after midnight at each point of the path. */
  timestamps: number[];
  colour: RGB;
}

export interface Fleet {
  trips: VehicleTrip[];
  /** Window of the request, seconds after midnight. */
  start: number;
  end: number;
}

export interface Head {
  trip: VehicleTrip;
  at: LonLat;
}

// Lines named after a colour (as many metros name them) are drawn in it; others get the
// metro ink. Tones lifted to read on both basemaps.
const NAMED: Record<string, RGB> = {
  purple: [156, 64, 196],
  violet: [156, 64, 196],
  green: [36, 168, 84],
  yellow: [242, 200, 24],
  red: [226, 56, 56],
  blue: [52, 120, 230],
  pink: [232, 96, 170],
  magenta: [214, 60, 180],
  orange: [244, 140, 36],
  aqua: [40, 190, 210],
  grey: [150, 160, 170],
  gray: [150, 160, 170],
  brown: [150, 96, 60],
};

export function lineColour(name: string, fallback: RGB): RGB {
  const word =
    name
      .trim()
      .toLowerCase()
      .split(/[\s-]+/)[0] ?? "";
  return NAMED[word] ?? fallback;
}

export const clock = (hhmm: string): number => {
  const [h, m] = hhmm.split(":").map(Number);
  return (h ?? 0) * 3600 + (m ?? 0) * 60;
};

export function fleetFrom(v: Vehicles, ink: { bus: RGB; metro: RGB }): Fleet {
  const trips: VehicleTrip[] = [];
  for (let i = 0; i < v.mode.length; i++) {
    const from = v.offsets[i]!;
    const to = v.offsets[i + 1]!;
    if (to - from < 2) continue; // a single stop call never moves
    const path: LonLat[] = [];
    const timestamps: number[] = [];
    for (let k = from; k < to; k++) {
      path.push([v.lon[k]!, v.lat[k]!]);
      timestamps.push(v.t[k]!);
    }
    const mode = v.mode[i]!;
    const route = v.route[i]!;
    const colour = mode === "bus" ? ink.bus : lineColour(route, ink.metro);
    trips.push({ mode, route, path, timestamps, colour });
  }
  return { trips, start: clock(v.window[0]), end: clock(v.window[1]) };
}

/** Where a trip is at ``t``, or null before its first departure and after its last arrival. */
export function positionAt(trip: VehicleTrip, t: number): LonLat | null {
  const ts = trip.timestamps;
  const n = ts.length;
  if (n === 0 || t < ts[0]! || t > ts[n - 1]!) return null;
  // Last point at or before t.
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (ts[mid]! <= t) lo = mid;
    else hi = mid - 1;
  }
  const a = trip.path[lo]!;
  if (lo === n - 1) return a;
  const b = trip.path[lo + 1]!;
  const span = ts[lo + 1]! - ts[lo]!;
  const f = span > 0 ? (t - ts[lo]!) / span : 0;
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

/** Every vehicle on the road at ``t``. */
export function headsAt(fleet: Fleet, t: number): Head[] {
  const out: Head[] = [];
  for (const trip of fleet.trips) {
    const at = positionAt(trip, t);
    if (at) out.push({ trip, at });
  }
  return out;
}

/** The time ``elapsedMs`` of animation after ``from``, looping over the fleet's window. */
export function loopTime(fleet: Fleet, from: number, elapsedMs: number, speed: number): number {
  const length = fleet.end - fleet.start;
  if (length <= 0) return fleet.start;
  const ahead = from - fleet.start + (elapsedMs / 1000) * speed;
  return fleet.start + (((ahead % length) + length) % length);
}
