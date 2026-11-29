import { describe, expect, it } from "vitest";

import type { PlaceEffect } from "../api/types";
import { affects, byPlace, describe as say } from "./relevance";

const effect = (key: string, e: Partial<PlaceEffect> = {}): PlaceEffect => ({
  key,
  faster: 0,
  slower: 0,
  reached: 0,
  lost: 0,
  within_gained: 0,
  within_lost: 0,
  median_change_min: null,
  ...e,
});

const choice = (key: string) => ({ key, label: key.toUpperCase(), latest: true });

describe("byPlace", () => {
  it("keeps only questions that change trips from the place, biggest first", () => {
    // From Doddaballapura only 285-M matters (real numbers from the Bengaluru results).
    const sorted = byPlace(
      [choice("purple"), choice("m285"), choice("east"), choice("feeder")],
      [
        effect("purple"),
        effect("m285", { slower: 150, lost: 10, median_change_min: 1.5 }),
        effect("east", { slower: 2, median_change_min: 1.1 }),
        effect("feeder"),
      ],
      45,
    );

    expect(sorted.relevant.map((r) => r.choice.key)).toEqual(["m285", "east"]);
    expect(sorted.relevant[0]!.tone).toBe("worse");
    expect(sorted.elsewhere.map((c) => c.key)).toEqual(["purple", "feeder"]);
  });

  it("puts a question without an effect (not yet measured) elsewhere", () => {
    expect(byPlace([choice("new")], [], 45).elsewhere).toHaveLength(1);
  });

  it("calls a question with gains and losses mixed", () => {
    const [r] = byPlace([choice("x")], [effect("x", { faster: 3, slower: 1 })], 45).relevant;
    expect(r!.tone).toBe("mixed");
  });
});

describe("describe", () => {
  it("says losses first when most places get further away", () => {
    expect(say(effect("m", { slower: 150, lost: 10, median_change_min: 1.5 }), 45)).toBe(
      "150 places take longer to reach (typically 1.5 min more); 10 places can no longer be reached within 2 hours.",
    );
  });

  it("leads with the 45-minute line when a change crosses it", () => {
    expect(
      say(effect("p", { slower: 1051, lost: 170, within_lost: 43, median_change_min: 7 }), 45),
    ).toMatch(/^43 places fall out of 45-minute reach; 1,051 places take longer/);
  });

  it("speaks of gains when most places get closer", () => {
    expect(say(effect("g", { faster: 1, median_change_min: -12 }), 45)).toBe(
      "1 place gets quicker to reach (typically 12 min less).",
    );
  });

  it("counts any destination that moved", () => {
    expect(affects(effect("a"))).toBe(false);
    expect(affects(effect("b", { reached: 1 }))).toBe(true);
  });
});
