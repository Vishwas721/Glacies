"""Crowding and flows on hand-made loads over Toyville's stops (report window 08:30-09:30).

Vehicles leaving A for B at 08:31 (30 aboard), 08:41 (90) and 09:31 (50), B for C at 08:35 (10)
and 08:02 (0.001, rounding residue), and A for B at 07:50 (5, before the demand window); every
vehicle has a design capacity of 60.
"""

from pathlib import Path

import polars as pl
import pytest
from fastapi.testclient import TestClient

from glacies.api.app import create_app
from glacies.config import Settings
from tests.test_api_network import assert_labelled

URL = "/api/cities/toyville/results/baseline"


def hm(text: str) -> int:
    h, m = text.split(":")
    return int(h) * 3600 + int(m) * 60


@pytest.fixture
def client(city_dir: Path) -> TestClient:
    stops = dict(
        pl.read_parquet(city_dir / "transit" / "stops.parquet")
        .select("source_stop_id", "stop_idx")
        .iter_rows()
    )
    a, b, c = stops["A"], stops["B"], stops["C"]
    rows = [
        (a, b, "08:31", 30.0),
        (a, b, "08:41", 90.0),
        (a, b, "09:31", 50.0),
        (b, c, "08:35", 10.0),
        (b, c, "08:02", 0.001),
        (a, b, "07:50", 5.0),
    ]
    folder = city_dir / "assignment" / "baseline"
    folder.mkdir(parents=True)
    pl.DataFrame(
        {
            "from_stop_idx": pl.Series([r[0] for r in rows], dtype=pl.UInt32),
            "to_stop_idx": pl.Series([r[1] for r in rows], dtype=pl.UInt32),
            "departure": pl.Series([hm(r[2]) for r in rows], dtype=pl.UInt32),
            "load": [r[3] for r in rows],
            "capacity": pl.Series([60] * len(rows), dtype=pl.UInt32),
            "vehicle": ["bus_standard"] * len(rows),
        }
    ).write_parquet(folder / "loads.parquet")
    (folder / "manifest.json").write_text("{}", encoding="utf-8")
    return TestClient(create_app(Settings()))


def by_pair(body: dict[str, object], *columns: str) -> dict[tuple[int, int], tuple[object, ...]]:
    pairs = body["pairs"]
    assert isinstance(pairs, dict)
    keys = list(zip(pairs["from_stop_idx"], pairs["to_stop_idx"], strict=True))
    values = [body[c] for c in columns]
    return {k: tuple(v[i] for v in values) for i, k in enumerate(keys)}  # type: ignore[index]


def test_crowding_sums_the_report_hour_per_stop_pair(client: TestClient) -> None:
    body = client.get(f"{URL}/crowding").json()

    rows = by_pair(body, "vehicles", "passengers", "load_factor", "max_load_factor")
    assert body["window"] == ["08:30", "09:30"]
    assert sorted(rows.values()) == [(1, 10.0, 0.167, 0.167), (2, 120.0, 1.0, 1.5)]
    assert body["pairs"]["mode"] == ["bus", "bus"]
    assert_labelled(body)


def test_flows_are_15_minute_frames_with_partial_ones_marked(client: TestClient) -> None:
    body = client.get(f"{URL}/flows").json()

    frames = [(f["start"], f["partial"], f["passenger_segments"]) for f in body["frames"]]
    assert (body["demand_window"], body["report_window"]) == (
        ["08:00", "10:00"],
        ["08:30", "09:30"],
    )
    assert frames == [
        ("08:00", True, 0.0),  # the 08:02 residue is dropped
        ("08:15", True, 0.0),
        ("08:30", False, 130.0),
        ("08:45", False, 0.0),
        ("09:00", False, 0.0),
        ("09:15", False, 0.0),
        ("09:30", True, 50.0),
    ]
    rows = sorted(
        zip(
            body["frame_idx"],
            body["pair_idx"],
            body["passengers"],
            body["load_factor"],
            strict=True,
        )
    )
    pair_of = list(zip(body["pairs"]["from_stop_idx"], body["pairs"]["to_stop_idx"], strict=True))
    assert [(f, pair_of[p], pax, lf) for f, p, pax, lf in rows] == [
        (2, pair_of[0], 120.0, 1.0),
        (2, pair_of[1], 10.0, 0.167),
        (6, pair_of[0], 50.0, 0.833),
    ]
    assert body["dropped_passengers"] == pytest.approx(0.001)
    assert_labelled(body)


def test_results_need_an_assignment_and_a_known_ref(city_dir: Path) -> None:
    client = TestClient(create_app(Settings()))

    assert client.get(f"{URL}/crowding").status_code == 404  # no assignment built
    assert client.get("/api/cities/toyville/results/0123/flows").status_code == 404
    assert client.get("/api/cities/toyville/results/..%5Cbaseline/flows").status_code == 404
    assert client.get(f"{URL}/metrics").status_code == 404  # the baseline compares with nothing


def write_reach(city_dir: Path) -> None:
    """Three zones; zone 0 reaches itself, zone 2 at 10 min (p50) and zone 1 only at p75."""
    (city_dir / "zones").mkdir(exist_ok=True)
    pl.DataFrame(
        {
            "zone_idx": pl.Series([0, 1, 2], dtype=pl.UInt32),
            "h3_cell": ["cell-a", "cell-b", "cell-c"],
        }
    ).write_parquet(city_dir / "zones" / "zones.parquet")
    folder = city_dir / "tt_matrix" / "baseline"
    folder.mkdir(parents=True)
    pl.DataFrame(
        {
            "origin_zone": pl.Series([0, 0, 0, 1], dtype=pl.UInt32),
            "dest_zone": pl.Series([0, 1, 2, 0], dtype=pl.UInt32),
            "p25_s": pl.Series([0, 3000, 540, 60], dtype=pl.UInt16),
            "p50_s": pl.Series([0, 7300, 600, 60], dtype=pl.UInt16),
            "p75_s": pl.Series([0, None, 660, 60], dtype=pl.UInt16),
        }
    ).write_parquet(folder / "part-00000.parquet")
    (folder / "manifest.json").write_text("{}", encoding="utf-8")


def test_reach_lists_one_zones_destinations_nearest_first(city_dir: Path) -> None:
    write_reach(city_dir)
    client = TestClient(create_app(Settings()))

    body = client.get(f"{URL}/reach", params={"zone": "cell-a"}).json()
    p75 = client.get(f"{URL}/reach", params={"zone": "cell-a", "percentile": 75}).json()

    assert (body["zone"], body["percentile"]) == ("cell-a", 50)
    assert list(zip(body["h3_cell"], body["minutes"], strict=True)) == [
        ("cell-a", 0.0),
        ("cell-c", 10.0),
        ("cell-b", 121.7),
    ]
    assert p75["h3_cell"] == ["cell-a", "cell-c"]  # over the limit at p75: not stored
    assert_labelled(body)
    assert client.get(f"{URL}/reach", params={"zone": "nowhere"}).status_code == 404
    assert (
        client.get(f"{URL}/reach", params={"zone": "cell-a", "percentile": 60}).status_code == 422
    )


KEY_SLOWER, KEY_SAME = "a" * 64, "b" * 64


def write_effects(city_dir: Path) -> None:
    """Baseline from zone 0: itself, cell-b at 121.7 min, cell-c at 10 min. Result A: cell-b
    100 s sooner (1.7 min), cell-c at 50 min (40 min later, out of 45 min), cell-d newly at
    20 min. Result B: the baseline matrix again."""
    write_reach(city_dir)
    pl.DataFrame(
        {
            "zone_idx": pl.Series([0, 1, 2, 3], dtype=pl.UInt32),
            "h3_cell": ["cell-a", "cell-b", "cell-c", "cell-d"],
        }
    ).write_parquet(city_dir / "zones" / "zones.parquet")
    matrices = {
        KEY_SLOWER: ([0, 1, 2, 3], [0, 7200, 3000, 1200]),
        KEY_SAME: ([0, 1, 2], [0, 7300, 600]),
    }
    for key, (dests, secs) in matrices.items():
        folder = city_dir / "results" / key / "tt_matrix"
        folder.mkdir(parents=True)
        (folder.parent / "run.json").write_text("{}", encoding="utf-8")
        p50 = pl.Series(secs, dtype=pl.UInt16)
        pl.DataFrame(
            {
                "origin_zone": pl.Series([0] * len(dests), dtype=pl.UInt32),
                "dest_zone": pl.Series(dests, dtype=pl.UInt32),
                "p25_s": p50,
                "p50_s": p50,
                "p75_s": p50,
            }
        ).write_parquet(folder / "part-00000.parquet")
        (folder / "manifest.json").write_text("{}", encoding="utf-8")


def test_effects_say_what_each_result_changes_from_one_zone(city_dir: Path) -> None:
    write_effects(city_dir)
    client = TestClient(create_app(Settings()))
    url = "/api/cities/toyville/results/effects"

    body = client.get(url, params={"zone": "cell-a", "keys": f"{KEY_SLOWER},{KEY_SAME}"}).json()

    slower, same = body["effects"]
    assert (body["percentile"], body["threshold_min"], body["min_change_min"]) == (50, 45, 1.0)
    assert {k: v for k, v in slower.items() if k != "key"} == {
        "faster": 1,
        "slower": 1,
        "reached": 1,
        "lost": 0,
        "within_gained": 1,
        "within_lost": 1,
        "median_change_min": 19.2,  # of -1.7 and +40
    }
    assert same["key"] == KEY_SAME
    assert (same["faster"], same["slower"], same["reached"], same["lost"]) == (0, 0, 0, 0)
    assert same["median_change_min"] is None
    assert_labelled(body)
    assert client.get(url, params={"zone": "nowhere", "keys": KEY_SAME}).status_code == 404
    assert client.get(url, params={"zone": "cell-a", "keys": "c" * 64}).status_code == 404
    assert client.get(url, params={"zone": "cell-a", "keys": ""}).status_code == 422


def test_vehicles_are_trips_on_the_road_with_their_timetable(city_dir: Path) -> None:
    """Toyville's R1 runs A (08:00) -> B (arrive 08:03, leave 08:03:30) -> C (08:06), again at
    08:10; the metro runs P1 23:58 -> D 24:05."""
    client = TestClient(create_app(Settings()))

    body = client.get(f"{URL}/vehicles").json()  # default 08:00-09:00
    late = client.get(f"{URL}/vehicles", params={"start": "08:07", "end": "09:00"}).json()
    night = client.get(f"{URL}/vehicles", params={"start": "23:00", "end": "24:30"}).json()

    assert body["window"] == ["08:00", "09:00"]
    assert (body["mode"], body["route"], body["offsets"]) == (
        ["bus", "bus"],
        ["10", "10"],
        [0, 4, 8],
    )
    first = [hm(c) for c in ("08:00", "08:03")] + [hm("08:03") + 30, hm("08:06")]
    assert body["t"][:4] == first  # the dwell at B is two points
    assert body["lon"][1] == body["lon"][2] == 77.03  # waiting at B
    assert len(late["mode"]) == 1  # the 08:00 trip is over by 08:07
    assert (night["mode"], night["t"][-1]) == (["metro"], hm("24:05"))
    assert_labelled(body)


def test_vehicles_are_gzipped_once_and_windows_are_bounded(city_dir: Path) -> None:
    client = TestClient(create_app(Settings()))

    packed = client.get(f"{URL}/vehicles", headers={"Accept-Encoding": "gzip"})
    plain = client.get(f"{URL}/vehicles", headers={"Accept-Encoding": "identity"})

    assert packed.headers["content-encoding"] == "gzip"
    assert "content-encoding" not in plain.headers
    assert packed.json() == plain.json()
    for start, end in (("08:00", "11:01"), ("09:00", "08:00"), ("8am", "09:00")):
        response = client.get(f"{URL}/vehicles", params={"start": start, "end": end})
        assert response.status_code == 422
    assert client.get(f"/api/cities/toyville/results/{'e' * 64}/vehicles").status_code == 404
