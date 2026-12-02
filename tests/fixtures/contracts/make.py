"""Makes historical_contracts.parquet, a small stand-in for nflverse's contracts file (its columns the
job reads, compressed as nflverse's is), and the rows it adds to backups/db_playerids.csv, which both
chores read in the daily job's tests. Made-up players only:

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

ids = HERE.parent / "backups" / "db_playerids.csv"
# CRLF, as DynastyProcess writes it
lines = ids.read_bytes().decode().rstrip("\r\n").split("\r\n")
columns = lines[0].split(",")
kept = [line for line in lines if not line.startswith("9")]
added = []
for i in range(COUNT):
    cells = ["NA"] * len(columns)
    cells[columns.index("mfl_id")] = str(90000 + i)
    cells[columns.index("gsis_id")] = f"00-00{90000 + i}"
    cells[columns.index("name")] = f"Player {i}"
    added.append(",".join(cells))
cb = ["NA"] * len(columns)
cb[columns.index("mfl_id")] = "99000"
cb[columns.index("gsis_id")] = "00-0099000"
ids.write_bytes(("\r\n".join(kept + added + [",".join(cb)]) + "\r\n").encode())
