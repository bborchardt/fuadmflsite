"""Makes small stand-ins for the files the usage source reads (jobs/nfl-usage.mjs), with the columns it
reads and the types nflverse's and ffverse's have, and db_playerids.csv for them. Made-up players only:

    uv run --no-project --with pyarrow python tests/fixtures/usage/make.py

Players 80000–80319 (gsis 00-0080000…, pfr P80000…) are WRs on DAL with a snap each in week 1 of
2026; 80000 catches a 12-yard pass from QB 80320 in the red zone, charted by FTN, and has expected
stats that week and in a playoff week; 80000 played in 2025 as well."""

from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

HERE = Path(__file__).parent
COUNT = 320
QB = f"00-00{80000 + COUNT}"


def gsis(i):
    return f"00-00{80000 + i}"


def write(name, rows, schema):
    pq.write_table(pa.Table.from_pylist(rows, schema=schema), HERE / name, compression="snappy")


PBP = pa.schema([("game_id", pa.string()), ("play_id", pa.float64()), ("season_type", pa.string()), ("week", pa.int32()),
                 ("posteam", pa.string()), ("play_type", pa.string()), ("yardline_100", pa.float64()), ("down", pa.float64()),
                 ("pass_attempt", pa.float64()), ("sack", pa.float64()), ("complete_pass", pa.float64()), ("yards_gained", pa.float64()),
                 ("air_yards", pa.float64()), ("qb_dropback", pa.float64()), ("epa", pa.float64()), ("cpoe", pa.float64()),
                 ("passer_player_id", pa.string()), ("receiver_player_id", pa.string()), ("rusher_player_id", pa.string()),
                 ("two_point_attempt", pa.float64())])


def pbp(season):
    return [{"game_id": f"{season}_01_DAL_NYG", "play_id": 40.0, "season_type": "REG", "week": 1, "posteam": "DAL", "play_type": "pass",
             "yardline_100": 15.0, "down": 3.0, "pass_attempt": 1.0, "sack": 0.0, "complete_pass": 1.0, "yards_gained": 12.0,
             "air_yards": 8.0, "qb_dropback": 1.0, "epa": 1.2, "cpoe": 20.5, "passer_player_id": QB, "receiver_player_id": gsis(0),
             "rusher_player_id": None, "two_point_attempt": 0.0}]


write("play_by_play_2026.parquet", pbp(2026), PBP)
write("play_by_play_2025.parquet", pbp(2025), PBP)

write("snap_counts_2026.parquet", [{"game_id": "2026_01_DAL_NYG", "game_type": "REG", "week": 1, "pfr_player_id": f"P{80000 + i}", "team": "DAL",
                                    "offense_snaps": 50.0 + i % 10} for i in range(COUNT)],
      pa.schema([("game_id", pa.string()), ("game_type", pa.string()), ("week", pa.int32()), ("pfr_player_id", pa.string()), ("team", pa.string()),
                 ("offense_snaps", pa.float64())]))

FTN = pa.schema([("nflverse_game_id", pa.string()), ("nflverse_play_id", pa.int32()), ("is_catchable_ball", pa.bool_()), ("is_contested_ball", pa.bool_())])
for season in (2026, 2025):
    write(f"ftn_charting_{season}.parquet", [{"nflverse_game_id": f"{season}_01_DAL_NYG", "nflverse_play_id": 40, "is_catchable_ball": True,
                                               "is_contested_ball": False}], FTN)

write("depth_charts_2026.parquet", [{"dt": "2026-12-11T17:01:01Z", "gsis_id": gsis(0), "pos_abb": "WR", "pos_rank": 2}],
      pa.schema([("dt", pa.string()), ("gsis_id", pa.string()), ("pos_abb", pa.string()), ("pos_rank", pa.int32())]))

EP_COLUMNS = ["pass_yards_gained_exp", "pass_touchdown_exp", "pass_interception_exp", "pass_two_point_conv_exp", "rush_yards_gained_exp",
              "rush_touchdown_exp", "rush_two_point_conv_exp", "receptions_exp", "rec_yards_gained_exp", "rec_touchdown_exp",
              "rec_two_point_conv_exp", "pass_touchdown", "rush_touchdown", "rec_touchdown", "rush_yards_gained", "rec_yards_gained"]
EP = pa.schema([("season", pa.int32()), ("week", pa.int32()), ("player_id", pa.string())] + [(c, pa.float64()) for c in EP_COLUMNS])


def ep(season, week):
    return {"season": season, "week": week, "player_id": gsis(0), **{c: 0.0 for c in EP_COLUMNS},
            "receptions_exp": 0.81, "rec_yards_gained_exp": 9.5, "rec_touchdown_exp": 0.22, "rec_touchdown": 1.0, "rec_yards_gained": 12.0}


write("ep_weekly_2026.parquet", [ep(2026, 1), ep(2026, 19)], EP)
write("ep_weekly_2025.parquet", [ep(2025, 1)], EP)

NGS = {
    "passing": ["avg_time_to_throw", "aggressiveness"],
    "rushing": ["rush_yards_over_expected_per_att", "percent_attempts_gte_eight_defenders"],
    "receiving": ["avg_separation", "avg_yac_above_expectation"],
}
for kind, columns in NGS.items():
    write(f"ngs_{kind}.parquet", [{"season": 2026, "season_type": "REG", "week": 0, "player_gsis_id": gsis(0), **{c: 3.1 for c in columns}}],
          pa.schema([("season", pa.int32()), ("season_type", pa.string()), ("week", pa.int32()), ("player_gsis_id", pa.string())]
                    + [(c, pa.float64()) for c in columns]))

PFR = {"pass": ["pressure_pct", "bad_throw_pct"], "rush": ["yac_att", "brk_tkl"], "rec": ["drop_percent", "brk_tkl"]}
for kind, columns in PFR.items():
    write(f"advstats_season_{kind}.parquet", [{"season": 2026, "pfr_id": "P80000", **{c: 0.05 for c in columns}}],
          pa.schema([("season", pa.int32()), ("pfr_id", pa.string())] + [(c, pa.float64()) for c in columns]))

lines = ["mfl_id,gsis_id,pfr_id,name,position"]
lines += [f"{80000 + i},{gsis(i)},P{80000 + i},Player {i},WR" for i in range(COUNT)]
lines += [f"{80000 + COUNT},{QB},NA,Player QB,QB"]
(HERE / "db_playerids.csv").write_bytes(("\r\n".join(lines) + "\r\n").encode())
