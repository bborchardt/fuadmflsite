"""Makes historical_contracts.parquet, a small stand-in for nflverse's contracts file (its columns the
job reads, compressed as nflverse's is), and db_playerids.csv, DynastyProcess's id list for them, in
its columns and CRLF lines. Made-up players only:

    uv run --no-project --with pyarrow python tests/fixtures/contracts/make.py

Players 90000–90319 (gsis 00-0090000…) each have an active contract; besides them, 90000 has an older
active row, 90001 an inactive one, a CB and a player without MFL's id have one each."""

from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

HERE = Path(__file__).parent
COUNT = 320
POSITIONS = ["QB", "RB", "WR", "TE", "K"]
YEAR = pa.struct([("year", pa.string()), ("team", pa.string()), ("cap_number", pa.float64())])


def row(i, gsis, position, active=True, signed=2025, years=3, value=12.0):
    seasons = [{"year": str(signed + n), "team": "Bills", "cap_number": round(value / years, 3)} for n in range(years)]
    return {"player": f"Player {i}", "position": position, "team": "Bills", "is_active": active, "year_signed": signed,
            "years": years, "value": value, "apy": round(value / years, 6), "guaranteed": value / 2,
            "player_page": f"https://overthecap.com/player/player-{i}/{i}/", "gsis_id": gsis,
            "season_history": seasons + [{"year": None, "team": None, "cap_number": None}, {"year": "Total", "team": "Total", "cap_number": value}]}


rows = [row(i, f"00-00{90000 + i}", POSITIONS[i % len(POSITIONS)]) for i in range(COUNT)]
rows += [
    row(0, "00-0090000", "QB", signed=2022, years=2, value=4.0),
    row(1, "00-0090001", "RB", active=False, signed=2021),
    row(9000, "00-0099000", "CB"),
    row(9001, "00-0099001", "WR"),
]
schema = pa.schema([("player", pa.string()), ("position", pa.string()), ("team", pa.string()), ("is_active", pa.bool_()),
                    ("year_signed", pa.int32()), ("years", pa.int32()), ("value", pa.float64()), ("apy", pa.float64()),
                    ("guaranteed", pa.float64()), ("player_page", pa.string()), ("gsis_id", pa.string()),
                    ("season_history", pa.list_(YEAR))])
pq.write_table(pa.Table.from_pylist(rows, schema=schema), HERE / "historical_contracts.parquet", compression="snappy")

# DynastyProcess's columns, as its file has them
columns = ("mfl_id,sportradar_id,fantasypros_id,gsis_id,pff_id,sleeper_id,nfl_id,espn_id,yahoo_id,fleaflicker_id,cbs_id,"
           "pfr_id,cfbref_id,rotowire_id,rotoworld_id,ktc_id,stats_id,stats_global_id,fantasy_data_id,swish_id,name,merge_name,"
           "position,team,birthdate,age,draft_year,draft_round,draft_pick,draft_ovr,twitter_username,height,weight,college,db_season").split(",")


def id_row(mfl, gsis, name):
    cells = ["NA"] * len(columns)
    cells[columns.index("mfl_id")] = mfl
    cells[columns.index("gsis_id")] = gsis
    cells[columns.index("name")] = name
    return ",".join(cells)


lines = [",".join(columns)] + [id_row(str(90000 + i), f"00-00{90000 + i}", f"Player {i}") for i in range(COUNT)]
lines.append(id_row("99000", "00-0099000", "Player 9000"))
(HERE / "db_playerids.csv").write_bytes(("\r\n".join(lines) + "\r\n").encode())
