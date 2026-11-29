// Server state through TanStack Query. Network layers never change while the app runs (a
// rebuild needs a reload), so they are cached for the session.

import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "./client";
import type {
  Accessibility,
  Changes,
  Checks,
  CityDetail,
  Crowding,
  Flows,
  MetricRow,
  ResultSummary,
  Network,
  PlaceEffects,
  Reach,
  RouteDetail,
  RouteList,
  Scenario,
  ScenarioRecord,
  ScenarioSummary,
  Simulation,
  StopCollection,
  Vehicles,
  Zones,
} from "./types";

const forever = { staleTime: Infinity, gcTime: Infinity } as const;
const base = (city: string) => `/api/cities/${city}`;

export const useCities = () =>
  useQuery({
    queryKey: ["cities"],
    queryFn: () => api<{ id: string; name: string; country: string }[]>("/api/cities"),
    ...forever,
  });

/** An empty id waits: pages ask before they know which city is configured. */
export const useCity = (city: string) =>
  useQuery({
    queryKey: ["city", city],
    queryFn: () => api<CityDetail>(base(city)),
    enabled: city !== "",
    ...forever,
  });

export const useRoutes = (city: string) =>
  useQuery({
    queryKey: ["routes", city],
    queryFn: () => api<RouteList>(`${base(city)}/routes`),
    ...forever,
  });

/** Routes calling within 800 m of a point, busiest first; null: nothing asked. */
export const useRoutesNear = (city: string, at: readonly [number, number] | null) =>
  useQuery({
    queryKey: ["routes-near", city, at?.[0], at?.[1]],
    queryFn: () =>
      api<RouteList>(`${base(city)}/routes?near=${at![0].toFixed(5)},${at![1].toFixed(5)}`),
    enabled: at !== null,
    ...forever,
  });

export const useRoute = (city: string, routeIdx: number | null) =>
  useQuery({
    queryKey: ["route", city, routeIdx],
    queryFn: () => api<RouteDetail>(`${base(city)}/routes/${routeIdx}`),
    enabled: routeIdx !== null,
    ...forever,
  });

/** Several routes' stop patterns at once, e.g. the routes a draft scenario changes. */
export const useRouteDetails = (city: string, routeIdx: number[]) =>
  useQueries({
    queries: routeIdx.map((idx) => ({
      queryKey: ["route", city, idx],
      queryFn: () => api<RouteDetail>(`${base(city)}/routes/${idx}`),
      ...forever,
    })),
    combine: (results) => results.map((r) => r.data),
  });

export const useStops = (city: string) =>
  useQuery({
    queryKey: ["stops", city],
    queryFn: () => api<StopCollection>(`${base(city)}/stops`),
    ...forever,
  });

export const useNetwork = (city: string) =>
  useQuery({
    queryKey: ["network", city],
    queryFn: () => api<Network>(`${base(city)}/network`),
    ...forever,
  });

export const useZones = (city: string) =>
  useQuery({
    queryKey: ["zones", city],
    queryFn: () => api<Zones>(`${base(city)}/zones`),
    ...forever,
  });

export const useAccessibility = (
  city: string,
  result: string,
  percentile: number,
  thresholdMin: number,
  enabled = true,
) =>
  useQuery({
    queryKey: ["accessibility", city, result, percentile, thresholdMin],
    queryFn: () =>
      api<Accessibility>(
        `${base(city)}/results/${result}/accessibility?percentile=${percentile}&threshold_min=${thresholdMin}`,
      ),
    enabled,
    ...forever,
  });

export const useScenarios = (city: string) =>
  useQuery({
    queryKey: ["scenarios", city],
    queryFn: () => api<ScenarioSummary[]>(`${base(city)}/scenarios`),
  });

/** Create the scenario, or replace the user's copy of it if it already exists. */
export function useSaveScenario(city: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ scenario, exists }: { scenario: Scenario; exists: boolean }) =>
      exists
        ? api<ScenarioRecord>(`${base(city)}/scenarios/${scenario.scenario_id}`, {
            method: "PATCH",
            // A merge patch with every field replaces the document; dropped optional fields
            // are sent as null so they are removed.
            body: JSON.stringify({ description: null, expected_change: null, ...scenario }),
          })
        : api<ScenarioRecord>(`${base(city)}/scenarios`, {
            method: "POST",
            body: JSON.stringify(scenario),
          }),
    onSuccess: (record) => {
      void client.invalidateQueries({ queryKey: ["scenarios", city] });
      client.setQueryData(["scenario", city, record.scenario.scenario_id], record);
    },
  });
}

export function useStartSimulation(city: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (scenarioId: string) =>
      api<{ job_id: string; status: string }>("/api/simulations", {
        method: "POST",
        body: JSON.stringify({ city, scenario_id: scenarioId }),
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["simulations"] }),
  });
}

const FINISHED = new Set(["completed", "failed", "cancelled"]);

/** Polls every two seconds until the simulation finishes. */
export const useSimulation = (id: string | null) =>
  useQuery({
    queryKey: ["simulation", id],
    queryFn: () => api<Simulation>(`/api/simulations/${id}`),
    enabled: id !== null,
    refetchInterval: (query) =>
      query.state.data && FINISHED.has(query.state.data.status) ? false : 2000,
  });

/**
 * The city's simulations, newest first (ADR 0021). Polled every two seconds while one is
 * queued or running, every fifteen otherwise, so runs started elsewhere show up too.
 */
export const useSimulations = (city: string) =>
  useQuery({
    queryKey: ["simulations", city],
    queryFn: () => api<Simulation[]>(`/api/simulations?city=${city}`),
    refetchInterval: (query) =>
      query.state.data?.some((s) => !FINISHED.has(s.status)) ? 2000 : 15_000,
    retry: false,
  });

export function useCancelSimulation() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<Simulation>(`/api/simulations/${id}/cancel`, { method: "POST" }),
    onSuccess: (sim) => {
      client.setQueryData(["simulation", sim.id], sim);
      void client.invalidateQueries({ queryKey: ["simulations"] });
    },
  });
}

export const useResults = (city: string) =>
  useQuery({
    queryKey: ["results", city],
    queryFn: () => api<ResultSummary[]>(`${base(city)}/results`),
  });

// A result is "baseline" or a scenario run's cache key; results never change once written.
const result = (city: string, ref: string, part: string) => `${base(city)}/results/${ref}/${part}`;

export const useMetrics = (city: string, ref: string | null) =>
  useQuery({
    queryKey: ["metrics", city, ref],
    queryFn: () => api<{ rows: MetricRow[] }>(result(city, ref!, "metrics")),
    enabled: ref !== null,
    ...forever,
  });

export const useChanges = (city: string, ref: string | null) =>
  useQuery({
    queryKey: ["changes", city, ref],
    queryFn: () => api<Changes>(result(city, ref!, "changes")),
    enabled: ref !== null,
    ...forever,
  });

/** What each result changes for trips from one zone; results never change once written. */
export const usePlaceEffects = (city: string, zone: string | null, keys: string[]) =>
  useQuery({
    queryKey: ["effects", city, zone, keys],
    queryFn: () =>
      api<PlaceEffects>(
        `${base(city)}/results/effects?zone=${encodeURIComponent(zone!)}&keys=${keys.join(",")}`,
      ),
    enabled: zone !== null && keys.length > 0,
    ...forever,
  });

/** Destinations of one zone, for the baseline or a scenario run; null zone: nothing asked. */
export const useReach = (city: string, ref: string | null, zone: string | null) =>
  useQuery({
    queryKey: ["reach", city, ref, zone],
    queryFn: () => api<Reach>(`${result(city, ref!, "reach")}?zone=${zone}`),
    enabled: ref !== null && zone !== null,
    ...forever,
  });

export const useCrowding = (city: string, ref: string, enabled: boolean) =>
  useQuery({
    queryKey: ["crowding", city, ref],
    queryFn: () => api<Crowding>(result(city, ref, "crowding")),
    enabled,
    ...forever,
  });

export const useFlows = (city: string, ref: string, enabled: boolean) =>
  useQuery({
    queryKey: ["flows", city, ref],
    queryFn: () => api<Flows>(result(city, ref, "flows")),
    enabled,
    ...forever,
  });

/** Buses and trains on the road 08:00-09:00 on the baseline or a scenario's timetable. */
export const useVehicles = (city: string, ref: string | null) =>
  useQuery({
    queryKey: ["vehicles", city, ref],
    queryFn: () => api<Vehicles>(result(city, ref!, "vehicles")),
    enabled: ref !== null,
    ...forever,
  });

export const useChecks = (city: string, ref: string, enabled: boolean) =>
  useQuery({
    queryKey: ["checks", city, ref],
    queryFn: () => api<Checks>(result(city, ref, "checks")),
    enabled,
    ...forever,
  });
