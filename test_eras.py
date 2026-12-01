
from nba_api.stats.endpoints import commonallplayers

print("Loading historical NBA player data...")

try:

    response = commonallplayers.CommonAllPlayers(
        is_only_current_season=0,
        league_id="00",
        timeout=60
    )

    data = response.get_data_frames()[0]

    print("\nTotal players:", len(data))

    print("\nAvailable columns:")
    print(data.columns.tolist())

    print("\nSample player data:")

    print(
        data[
            [
                "PERSON_ID",
                "DISPLAY_FIRST_LAST",
                "FROM_YEAR",
                "TO_YEAR"
            ]
        ].head(15).to_string(index=False)
    )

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

    data["FROM_YEAR"] = data["FROM_YEAR"].astype(int)
    data["TO_YEAR"] = data["TO_YEAR"].astype(int)

    print("\nPlayers by era:")

    for era, (start, end) in eras.items():

        era_players = data[
            (data["FROM_YEAR"] <= end) &
            (data["TO_YEAR"] >= start)
        ]

        print(f"{era}: {len(era_players)} players")

    print("\nTesting Kobe Bryant:")

    print(
        data[
            data["DISPLAY_FIRST_LAST"] == "Kobe Bryant"
        ][
            [
                "DISPLAY_FIRST_LAST",
                "FROM_YEAR",
                "TO_YEAR"
            ]
        ].to_string(index=False)
    )

    print("\nHistorical player data loaded successfully.")

except Exception as error:

    print("\nERROR:", error)
