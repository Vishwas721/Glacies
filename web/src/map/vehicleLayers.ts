// Moving buses and trains: a fading trail behind each vehicle (TripsLayer) and an icon at its
// head that grows with the zoom (a dot over the whole city, a bus or train up close), and the
// clock that drives them (shown by VehicleClock).

import type { Layer } from "@deck.gl/core";
import { TripsLayer } from "@deck.gl/geo-layers";
import { IconLayer } from "@deck.gl/layers";
import { useEffect, useMemo, useRef, useState } from "react";

import { useVehicles } from "../api/queries";
import type { Theme } from "../ui/theme";
import type { RGB } from "./colours";
import { type Fleet, fleetFrom, type Head, headsAt, loopTime, type VehicleTrip } from "./vehicles";

export const VEHICLE_INK: Record<Theme, { bus: RGB; metro: RGB }> = {
  dark: { bus: [255, 176, 46], metro: [236, 242, 248] },
  light: { bus: [214, 118, 0], metro: [24, 38, 48] },
};

/** Simulated seconds of trail behind a vehicle. */
const TRAIL_S = 150;
export const SPEEDS = [30, 60, 120] as const;
/** Frames drawn per second: enough to look smooth, half the work of 60. */
const FPS = 30;

// White shapes on transparent ground: deck.gl tints them (mask) with each vehicle's colour.
const svg = (body: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">${body}</svg>`,
  )}`;
const BUS = svg(
  '<path fill="#fff" fill-rule="evenodd" d="M14 6h36a6 6 0 0 1 6 6v38a4 4 0 0 1-4 4h-2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-4H22v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-4h-2a4 4 0 0 1-4-4V12a6 6 0 0 1 6-6Zm2 8v16h32V14H16Zm2 26a3 3 0 1 0 0 6 3 3 0 0 0 0-6Zm28 0a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z"/>',
);
const TRAIN = svg(
  '<path fill="#fff" fill-rule="evenodd" d="M20 4h24c7 0 12 5 12 12v28a8 8 0 0 1-6 7.7l5 8.3h-7l-4.6-8H20.6L16 60H9l5-8.3A8 8 0 0 1 8 44V16C8 9 13 4 20 4Zm-4 12v14h32V16H16Zm4 22a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm24 0a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z"/>',
);
const ICONS = {
  bus: { url: BUS, id: "bus", width: 64, height: 64, mask: true },
  metro: { url: TRAIN, id: "train", width: 64, height: 64, mask: true },
};

export function vehicleLayers(fleet: Fleet, time: number, theme: Theme): Layer[] {
  const heads = headsAt(fleet, time);
  return [
    new TripsLayer<VehicleTrip>({
      id: "vehicle-trails",
      data: fleet.trips,
      getPath: (d) => d.path,
      getTimestamps: (d) => d.timestamps,
      getColor: (d) => d.colour,
      getWidth: (d) => (d.mode === "bus" ? 1.5 : 3.5),
      widthUnits: "pixels",
      capRounded: true,
      jointRounded: true,
      fadeTrail: true,
      trailLength: TRAIL_S,
      currentTime: time,
      opacity: theme === "dark" ? 0.75 : 0.85,
    }),
    new IconLayer<Head>({
      id: "vehicle-heads",
      data: heads,
      getIcon: (d) => (d.trip.mode === "bus" ? ICONS.bus : ICONS.metro),
      getPosition: (d) => d.at,
      getColor: (d) => d.trip.colour,
      // Real sizes in metres, so icons are dots across the city and vehicles up close.
      getSize: (d) => (d.trip.mode === "bus" ? 60 : 120),
      sizeUnits: "meters",
      sizeMinPixels: 3,
      sizeMaxPixels: 30,
      billboard: true,
      pickable: true,
    }),
  ];
}

/** The fleet of a result and the clock that moves it; ``on`` false fetches nothing. */
export function useMovingVehicles(city: string, ref: string | null, theme: Theme, on: boolean) {
  const query = useVehicles(city, on ? ref : null);
  const fleet = useMemo(
    () => (query.data ? fleetFrom(query.data, VEHICLE_INK[theme]) : null),
    [query.data, theme],
  );
  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<number>(SPEEDS[1]);
  const [time, setTime] = useState<number | null>(null);
  const shown = fleet ? (time ?? fleet.start) : null;
  // The loop restarts from the time on screen whenever speed or play changes.
  const anchor = useRef<number | null>(null);
  useEffect(() => {
    anchor.current = shown;
  }, [shown]);

  useEffect(() => {
    if (!fleet || !playing || !on) return;
    const from = anchor.current ?? fleet.start;
    const began = performance.now();
    let last = 0;
    let frame = requestAnimationFrame(function tick(now) {
      if (now - last >= 1000 / FPS) {
        last = now;
        setTime(loopTime(fleet, from, now - began, speed));
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [fleet, playing, speed, on]);

  const layers = useMemo(
    () => (fleet && shown !== null && on ? vehicleLayers(fleet, shown, theme) : []),
    [fleet, shown, theme, on],
  );
  return {
    layers,
    fleet,
    time: shown,
    loading: query.isLoading && on,
    error: query.error,
    playing,
    setPlaying,
    speed,
    setSpeed,
  };
}

export type MovingVehicles = ReturnType<typeof useMovingVehicles>;
