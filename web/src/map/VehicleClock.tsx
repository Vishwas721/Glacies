// The clock over the map for moving buses and trains: time, play/pause, speed, and what the
// dots are.

import { NatureBadge } from "../ui/Quantity";
import { type MovingVehicles, SPEEDS } from "./vehicleLayers";

const hhmm = (s: number) => {
  const m = Math.floor(s / 60);
  return `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export function VehicleClock({ v, onClose }: { v: MovingVehicles; onClose?: () => void }) {
  if (v.error) return <div className="vehicle-clock">Vehicles unavailable: {v.error.message}</div>;
  if (!v.fleet || v.time === null)
    return <div className="vehicle-clock">{v.loading ? "Loading buses and trains…" : null}</div>;
  const buses = v.fleet.trips.filter((t) => t.mode === "bus").length;
  return (
    <div className="vehicle-clock" role="group" aria-label="Buses and trains moving">
      <div className="vc-row">
        <button
          type="button"
          className="vc-play"
          aria-label={v.playing ? "Pause" : "Play"}
          onClick={() => v.setPlaying(!v.playing)}
        >
          {v.playing ? "❚❚" : "▶"}
        </button>
        <strong className="vc-time">{hhmm(v.time)}</strong>
        <span className="vc-speeds">
          {SPEEDS.map((s) => (
            <button
              key={s}
              type="button"
              className={s === v.speed ? "on" : undefined}
              aria-pressed={s === v.speed}
              onClick={() => v.setSpeed(s)}
            >
              ×{s}
            </button>
          ))}
        </span>
        {onClose && (
          <button type="button" className="vc-close" aria-label="Hide vehicles" onClick={onClose}>
            ×
          </button>
        )}
      </div>
      <p className="vc-note">
        <span className="swatch bus" /> {buses.toLocaleString("en-GB")} bus trips{" "}
        <span className="swatch metro" /> {(v.fleet.trips.length - buses).toLocaleString("en-GB")}{" "}
        metro trips, as timetabled <NatureBadge nature="observed" />; straight between stops{" "}
        <NatureBadge nature="assumed" />
      </p>
    </div>
  );
}
