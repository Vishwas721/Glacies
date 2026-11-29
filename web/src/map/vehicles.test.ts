import { describe, expect, it } from "vitest";

import type { Vehicles } from "../api/types";
import { fleetFrom, headsAt, lineColour, loopTime, positionAt } from "./vehicles";

const INK = {
  bus: [1, 1, 1] as [number, number, number],
  metro: [2, 2, 2] as [number, number, number],
};

// Toyville's R1 at 08:00: A (08:00) -> B (arrive 08:03, leave 08:03:30) -> C (08:06); a
// metro trip on the Purple line; and a trip with one stop call, which never moves.
const V: Vehicles = {
  fields: {},
  window: ["08:00", "09:00"],
  mode: ["bus", "metro", "bus"],
  route: ["10", "Purple", "lonely"],
  offsets: [0, 4, 6, 7],
  lon: [77.02, 77.03, 77.03, 77.04, 77.0, 77.1, 77.5],
  lat: [12.02, 12.03, 12.03, 12.04, 12.0, 12.0, 12.5],
  t: [28800, 28980, 29010, 29160, 28800, 29400, 28900],
};

describe("fleetFrom", () => {
  it("splits trips by offsets, colours buses and named metro lines, drops trips that never move", () => {
    const fleet = fleetFrom(V, INK);
    expect(fleet.trips).toHaveLength(2);
    expect(fleet.trips[0]!.path).toHaveLength(4);
    expect(fleet.trips[0]!.colour).toEqual(INK.bus);
    expect(fleet.trips[1]!.colour).toEqual(lineColour("purple", INK.metro));
    expect([fleet.start, fleet.end]).toEqual([28800, 32400]);
  });
});

describe("positionAt", () => {
  const bus = fleetFrom(V, INK).trips[0]!;

  it("moves in a straight line between stops", () => {
    const [lon, lat] = positionAt(bus, 28890)!; // half way A -> B
    expect(lon).toBeCloseTo(77.025);
    expect(lat).toBeCloseTo(12.025);
  });

  it("waits at a stop between arrival and departure", () => {
    expect(positionAt(bus, 28995)).toEqual([77.03, 12.03]);
  });

  it("is off the road before its first departure and after its last arrival", () => {
    expect(positionAt(bus, 28799)).toBeNull();
    expect(positionAt(bus, 29160)).toEqual([77.04, 12.04]);
    expect(positionAt(bus, 29161)).toBeNull();
  });
});

describe("headsAt", () => {
  it("lists every vehicle on the road", () => {
    const fleet = fleetFrom(V, INK);
    expect(headsAt(fleet, 29000).map((h) => h.trip.route)).toEqual(["10", "Purple"]);
    expect(headsAt(fleet, 29300).map((h) => h.trip.route)).toEqual(["Purple"]);
  });
});

describe("loopTime", () => {
  it("advances at the chosen speed and wraps round the window", () => {
    const fleet = fleetFrom(V, INK);
    expect(loopTime(fleet, 28800, 1000, 60)).toBe(28860);
    expect(loopTime(fleet, 32340, 2000, 60)).toBe(28800 + 60);
  });
});

describe("lineColour", () => {
  it("uses the colour a line is named after, else the fallback", () => {
    expect(lineColour("Green", INK.metro)).not.toEqual(INK.metro);
    expect(lineColour("Yellow Line", INK.metro)).toEqual(lineColour("yellow", INK.metro));
    expect(lineColour("M1", INK.metro)).toEqual(INK.metro);
  });
});
