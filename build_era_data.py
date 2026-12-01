
import json
from pathlib import Path
from datetime import datetime

from nba_api.stats.endpoints import commonallplayers

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DATA_DIR.mkdir(exist_ok=True)

OUTPUT_FILE = DATA_DIR / "player_eras.json"

print("Downloading historical NBA player data...")

try:

    response = commonallplayers.CommonAllPlayers(
        is_only_current_season=0,
        league_id="00",
        timeout=60
    )

    data = response.get_data_frames()[0]

    player_eras = {}
    skipped = 0

    for _, row in data.iterrows():

        try:

            nba_id = str(int(row["PERSON_ID"]))
            from_year = int(row["FROM_YEAR"])
            to_year = int(row["TO_YEAR"])

            if from_year > to_year:
                skipped += 1
                continue

            player_eras[nba_id] = {
                "name": str(row["DISPLAY_FIRST_LAST"]),
                "from_year": from_year,
                "to_year": to_year
            }

        except (ValueError, TypeError, OverflowError):

            skipped += 1

    if not player_eras:
        raise ValueError("No valid player records received.")

    output = {
        "updated_at": datetime.now().isoformat(),
        "total_players": len(player_eras),
        "players": player_eras
    }

    temporary_file = OUTPUT_FILE.with_suffix(".tmp")

    with open(temporary_file, "w", encoding="utf-8") as file:

        json.dump(
            output,
            file,
            indent=4,
            ensure_ascii=False
        )

    temporary_file.replace(OUTPUT_FILE)

    print("\nSUCCESS!")
    print("Players saved:", len(player_eras))
    print("Records skipped:", skipped)
    print("File created:", OUTPUT_FILE)

    eras = {
        "1940s-1950s": (1946, 1959),
        "1960s": (1960, 1969),
        "1970s": (1970, 1979),
        "1980s": (1980, 1989),
        "1990s": (1990, 1999),
        "2000s": (2000, 2009),
        "2010s": (2010, 2019),
        "2020s": (2020, 2029)
    }

    print("\nPlayers by era:")

    for era, (start, end) in eras.items():

        count = sum(
            1 for player in player_eras.values()
            if player["from_year"] <= end
            and player["to_year"] >= start
        )

        print(f"{era}: {count} players")

except Exception as error:

    print("\nERROR:", error)
