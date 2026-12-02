
from balldontlie_service import (
    get_bdl_career_statistics
)


def convert_statistics_row(
    statistics,
    season_id=None,
    team_id=None,
    abbreviation=None,
    team_name=None
):

    row = dict(statistics["averages"])

    for key, value in statistics["totals"].items():

        row[f"{key}_TOTAL"] = value

    row["SEASON_ID"] = season_id
    row["TEAM_ID"] = team_id
    row["TEAM_ABBREVIATION"] = abbreviation
    row["HISTORICAL_TEAM_NAME"] = team_name
    row["HISTORICAL_LOGO"] = None

    return row


def get_adapted_career_stats(
    nba_id,
    season_type="Regular Season"
):

    data = get_bdl_career_statistics(
        nba_id,
        season_type
    )

    career_seasons = []

    for season in data["seasons"]:

        season_id = season["SEASON_ID"]

        teams = season["teams"]

        # Combined statistics for traded players.

        if len(teams) > 1:

            combined_row = convert_statistics_row(
                season,
                season_id=season_id,
                team_id=0,
                abbreviation="TOT",
                team_name="Multiple Teams"
            )

            career_seasons.append(combined_row)

        # Individual team statistics.

        for team in teams:

            team_row = convert_statistics_row(
                team,
                season_id=season_id,
                team_id=team["TEAM_ID"],
                abbreviation=team["TEAM_ABBREVIATION"],
                team_name=team["TEAM_NAME"]
            )

            career_seasons.append(team_row)

    career_averages = None

    if data["career"] is not None:

        career_averages = convert_statistics_row(
            data["career"]
        )

    return career_seasons, career_averages
