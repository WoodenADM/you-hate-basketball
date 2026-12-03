import os

from dotenv import load_dotenv
from api_manager import balldontlie_get

load_dotenv()

BASE_URL = "https://api.balldontlie.io/v1"


# ========================================
# BALLDONTLIE API REQUEST
# ========================================

def api_get(endpoint, params=None):

    api_key = os.getenv("BALLDONTLIE_API_KEY")

    if not api_key:
        raise RuntimeError(
            "BALLDONTLIE API key is missing"
        )

    response = balldontlie_get(
        f"{BASE_URL}/{endpoint}",
        headers={
            "Authorization": api_key
        },
        params=params,
        timeout=15
    )

    return response.json()
# ========================================
# PAGINATED API REQUEST
# ========================================

def get_all_pages(endpoint, params=None):

    params = dict(params or {})
    params["per_page"] = 100

    records = []
    seen_cursors = set()

    while True:

        result = api_get(endpoint, params)

        page = result["data"]

        records.extend(page)

        print(
            "BALLDONTLIE RECORDS FETCHED:",
            len(records),
            flush=True
        )

        cursor = result.get("meta", {}).get("next_cursor")

        if cursor is None:
            break

        if cursor in seen_cursors:
            raise RuntimeError("Repeated pagination cursor")

        seen_cursors.add(cursor)

        params["cursor"] = cursor

    return records


# ========================================
# PLAYER INFORMATION
# ========================================

def get_player(player_id):

    result = api_get(
        f"players/{int(player_id)}"
    )

    return result["data"]


# ========================================
# PLAYER SEARCH
# ========================================

def search_players(name):

    return get_all_pages(
        "players",
        {
            "search": name.strip()
        }
    )


# ========================================
# RAW PLAYER GAME STATISTICS
# ========================================

def get_player_games(
    player_id,
    season=None,
    season_type="Regular Season"
):
    if season_type not in (
        "Regular Season",
        "Playoffs"
    ):
        raise ValueError("Invalid season type")

    params = {
        "player_ids[]": int(player_id),
        "season_type": (
            "playoffs"
            if season_type == "Playoffs"
            else "regular"
        )
    }

    if season is not None:
        params["seasons[]"] = int(str(season)[:4])

    records = get_all_pages("stats", params)

    stat_keys = [
        "pts", "reb", "ast", "stl", "blk",
        "fgm", "fga", "fg3m", "fg3a",
        "ftm", "fta", "oreb", "dreb",
        "turnover", "pf", "plus_minus"
    ]

    valid_games = []
    seen_games = set()

    excluded_dnp = 0
    excluded_empty = 0

    for record in records:

        minutes = record.get("min")

        empty_statistics = all(
            record.get(key) in (
                0, None, "", "0", "0.0"
            )
            for key in stat_keys
        )

        if minutes is None and all(
            record.get(key) is None
            for key in stat_keys
        ):
            excluded_empty += 1
            continue

        zero_minutes = str(minutes).strip() in (
            "0", "00", "0.0", "0.00",
            "0:00", "00:00", "00:00:00"
        )

        if zero_minutes and empty_statistics:
            excluded_dnp += 1
            continue

        game_id = record["game"]["id"]

        if game_id in seen_games:
            raise ValueError(
                f"Duplicate game record: {game_id}"
            )

        seen_games.add(game_id)
        valid_games.append(record)

    valid_games.sort(
        key=lambda record: record["game"]["date"],
        reverse=True
    )

    print(
        "EXCLUDED EMPTY RECORDS:",
        excluded_empty,
        flush=True
    )

    print(
        "EXCLUDED DNP RECORDS:",
        excluded_dnp,
        flush=True
    )

    return valid_games

# ========================================
# AUTOMATIC PLAYER ID MATCHING
# ========================================

import unicodedata

from nba_api.stats.static import players
from database import load_player_mapping, save_player


def normalize_bdl_name(name):

    name = unicodedata.normalize("NFKD", name)

    return "".join(
        character.lower()
        for character in name
        if character.isalnum()
    )


def resolve_bdl_player_id(nba_id):

    nba_id = int(nba_id)

    nba_player = players.find_player_by_id(nba_id)

    if nba_player is None:
        return None

    full_name = nba_player["full_name"]

    cached_id = load_player_mapping(nba_id)

    if cached_id is not None:
        print(
            "CACHED PLAYER MATCH:",
            full_name,
            nba_id,
            "->",
            cached_id
        )
        return int(cached_id)

    print("SEARCHING BALLDONTLIE:", full_name)

    results = search_players(
        nba_player["last_name"]
    )

    player_name_aliases = {
        1642846: "Airious Bailey"
    }

    target_name = normalize_bdl_name(
        player_name_aliases.get(nba_id, full_name)
    )

    matches = {}

    for result in results:

        result_name = (
            result["first_name"] + " " +
            result["last_name"]
        )

        if normalize_bdl_name(result_name) == target_name:
            matches[int(result["id"])] = result

    if len(matches) != 1:

        print(
            "NO UNIQUE PLAYER MATCH:",
            full_name,
            "| MATCHES:",
            len(matches)
        )

        return None

    matched_player = next(iter(matches.values()))

    bdl_id = int(matched_player["id"])

    save_player(
        matched_player,
        nba_id=nba_id
    )

    print(
        "PLAYER MATCH FOUND:",
        full_name,
        nba_id,
        "->",
        bdl_id
    )

    return bdl_id
# ========================================
# STATISTICS FORMAT CONVERSION
# ========================================

from datetime import date


def convert_minutes(value):

    if value is None:
        return None

    value = str(value).strip()

    if not value:
        return None

    if ":" in value:

        minutes, seconds = value.split(":")

        return float(minutes) + float(seconds) / 60

    return float(value)



def convert_bdl_game(record, nba_id):

    game = record["game"]
    team = record["team"]

    team_id = team["id"]

    is_home = team_id == game["home_team_id"]

    if is_home:

        team_score = game["home_team_score"]
        opponent_score = game["visitor_team_score"]
        opponent_id = game["visitor_team_id"]

    else:

        team_score = game["visitor_team_score"]
        opponent_score = game["home_team_score"]
        opponent_id = game["home_team_id"]

    result = None

    if team_score is not None and opponent_score is not None:

        if team_score > opponent_score:
            result = "W"

        elif team_score < opponent_score:
            result = "L"

    game_date = date.fromisoformat(
        game["date"][:10]
    )

    converted = {
        "Player_ID": int(nba_id),
        "BDL_GAME_ID": game["id"],
        "BDL_TEAM_ID": team_id,
        "BDL_OPPONENT_ID": opponent_id,
        "GAME_DATE": game_date.strftime(
            "%b %d, %Y"
        ).upper(),
        "WL": result,
        "MIN": convert_minutes(record.get("min")),
        "PTS": record.get("pts"),
        "REB": record.get("reb"),
        "AST": record.get("ast"),
        "STL": record.get("stl"),
        "BLK": record.get("blk"),
        "OREB": record.get("oreb"),
        "DREB": record.get("dreb"),
        "TOV": record.get("turnover"),
        "PF": record.get("pf"),
        "PLUS_MINUS": record.get("plus_minus"),
        "FGM": record.get("fgm"),
        "FGA": record.get("fga"),
        "FG_PCT": record.get("fg_pct"),
        "FG3M": record.get("fg3m"),
        "FG3A": record.get("fg3a"),
        "FG3_PCT": record.get("fg3_pct"),
        "FTM": record.get("ftm"),
        "FTA": record.get("fta"),
        "FT_PCT": record.get("ft_pct")
    }

    # Correct suspicious zero-minute records.

    if converted["MIN"] == 0:

        recorded_statistics = [
            "PTS", "REB", "AST",
            "STL", "BLK", "FGM",
            "FGA", "FTM", "FTA",
            "OREB", "DREB", "TOV", "PF"
        ]

        if any(
            converted.get(key) not in (None, 0)
            for key in recorded_statistics
        ):

            converted["MIN"] = None

    return add_game_team_information(
        converted,
        record
    )


def get_converted_player_games(
    nba_id,
    season=None,
    season_type="Regular Season"
):

    bdl_id = resolve_bdl_player_id(nba_id)

    if bdl_id is None:

        raise LookupError(
            f"No unique BALLDONTLIE match for {nba_id}"
        )

    games = get_player_games(
        bdl_id,
        season,
        season_type
    )

    return [
        convert_bdl_game(game, nba_id)
        for game in games
    ]



# ========================================
# TEAM IDENTIFICATION
# ========================================

from nba_api.stats.static import teams

_bdl_team_cache = {}


def get_bdl_teams():

    if _bdl_team_cache:
        return _bdl_team_cache

    records = get_all_pages("teams")

    for team in records:

        _bdl_team_cache[int(team["id"])] = team

    return _bdl_team_cache


def get_team_identity(bdl_team_id):

    bdl_teams = get_bdl_teams()

    team = bdl_teams.get(int(bdl_team_id))

    if team is None:
        return None

    abbreviation = team.get("abbreviation")

    matches = [
        nba_team
        for nba_team in teams.get_teams()
        if nba_team["abbreviation"] == abbreviation
    ]

    nba_team_id = None

    if len(matches) == 1:
        nba_team_id = matches[0]["id"]

    return {
        "bdl_team_id": int(bdl_team_id),
        "nba_team_id": nba_team_id,
        "abbreviation": abbreviation,
        "full_name": team.get("full_name")
    }



def add_game_team_information(converted, record):

    game = record["game"]

    season = game["season"]

    team = get_team_identity(
        converted["BDL_TEAM_ID"]
    )

    opponent = get_team_identity(
        converted["BDL_OPPONENT_ID"]
    )

    team = get_historical_team_identity(
        team,
        season
    )

    opponent = get_historical_team_identity(
        opponent,
        season
    )

    converted["SEASON_YEAR"] = season

    converted["TEAM_ID"] = (
        team["nba_team_id"] if team else None
    )

    converted["TEAM_ABBREVIATION"] = (
        team["abbreviation"] if team else None
    )

    converted["TEAM_NAME"] = (
        team["full_name"] if team else None
    )

    converted["OPPONENT_TEAM_ID"] = (
        opponent["nba_team_id"] if opponent else None
    )

    converted["OPPONENT_TEAM_NAME"] = (
        opponent["full_name"] if opponent else None
    )

    converted["OPPONENT_TEAM_ABBREVIATION"] = (
        opponent["abbreviation"] if opponent else None
    )

    converted["MATCHUP"] = None

    if team and opponent:

        is_home = (
            converted["BDL_TEAM_ID"]
            == game["home_team_id"]
        )

        separator = " vs. " if is_home else " @ "

        converted["MATCHUP"] = (
            team["abbreviation"]
            + separator
            + opponent["abbreviation"]
        )

    return converted


# ========================================
# SEASON AND CAREER STATISTICS AGGREGATION
# ========================================

def aggregate_game_statistics(games):

    if not games:
        return None

    gp = len(games)

    stat_keys = [
        "MIN", "PTS", "REB", "AST",
        "STL", "BLK", "OREB", "DREB",
        "TOV", "PF", "PLUS_MINUS",
        "FGM", "FGA", "FG3M", "FG3A",
        "FTM", "FTA"
    ]

    totals = {"GP": gp}

    # Calculate statistical totals.

    for key in stat_keys:

        values = [
            game.get(key)
            for game in games
        ]

        if any(value is None for value in values):

            totals[key] = None

        else:

            totals[key] = sum(values)

    # Calculate shooting percentages.

    def percentage(made, attempted):

        if made is None or attempted is None:
            return None

        if attempted == 0:
            return None

        return made / attempted

    totals["FG_PCT"] = percentage(
        totals["FGM"],
        totals["FGA"]
    )

    totals["FG3_PCT"] = percentage(
        totals["FG3M"],
        totals["FG3A"]
    )

    totals["FT_PCT"] = percentage(
        totals["FTM"],
        totals["FTA"]
    )

    # Effective field goal percentage.

    totals["EFG_PCT"] = None

    if all(
        totals[key] is not None
        for key in ("FGM", "FG3M", "FGA")
    ):

        if totals["FGA"] > 0:

            totals["EFG_PCT"] = (
                totals["FGM"]
                + 0.5 * totals["FG3M"]
            ) / totals["FGA"]

    # True shooting percentage.

    totals["TS_PCT"] = None

    if all(
        totals[key] is not None
        for key in ("PTS", "FGA", "FTA")
    ):

        denominator = 2 * (
            totals["FGA"]
            + 0.44 * totals["FTA"]
        )

        if denominator > 0:

            totals["TS_PCT"] = (
                totals["PTS"] / denominator
            )

    # Calculate per-game averages.

    averages = {"GP": gp}

    for key in stat_keys:

        value = totals[key]

        averages[key] = (
            value / gp
            if value is not None
            else None
        )
    # Calculate minutes using available game records.

    valid_minutes = [
        game["MIN"]
        for game in games
        if game.get("MIN") is not None
    ]

    averages["MIN"] = (
        sum(valid_minutes) / len(valid_minutes)
        if valid_minutes
        else None
    )

    averages["MIN_GAMES"] = len(valid_minutes)

    averages["MIN_INCOMPLETE"] = (
        len(valid_minutes) != gp
    )
    percentage_keys = [
        "FG_PCT",
        "FG3_PCT",
        "FT_PCT",
        "EFG_PCT",
        "TS_PCT"
    ]

    for key in percentage_keys:

        averages[key] = totals[key]

    return {
        "totals": totals,
        "averages": averages
    }

# ========================================
# HISTORICAL FRANCHISE IDENTIFICATION
# ========================================

HISTORICAL_TEAM_RULES = {

    "OKC": [
        (1967, 2007, "SEA", "Seattle SuperSonics")
    ],

    "WAS": [
        (1961, 1961, "CHP", "Chicago Packers"),
        (1962, 1962, "CHZ", "Chicago Zephyrs"),
        (1963, 1972, "BAL", "Baltimore Bullets"),
        (1973, 1973, "CAP", "Capital Bullets"),
        (1974, 1996, "WSB", "Washington Bullets")
    ],

    "LAL": [
        (1948, 1959, "MNL", "Minneapolis Lakers")
    ],

    "SAC": [
        (1948, 1956, "ROC", "Rochester Royals"),
        (1957, 1971, "CIN", "Cincinnati Royals"),
        (1972, 1974, "KCO", "Kansas City-Omaha Kings"),
        (1975, 1984, "KCK", "Kansas City Kings")
    ],

    "BKN": [
        (1976, 1976, "NYN", "New York Nets"),
        (1977, 2011, "NJN", "New Jersey Nets")
    ],

    "MEM": [
        (1995, 2000, "VAN", "Vancouver Grizzlies")
    ],

    "LAC": [
        (1970, 1977, "BUF", "Buffalo Braves"),
        (1978, 1983, "SDC", "San Diego Clippers")
    ],

    "GSW": [
        (1946, 1961, "PHW", "Philadelphia Warriors"),
        (1962, 1970, "SFW", "San Francisco Warriors")
    ],

    "PHI": [
        (1949, 1962, "SYR", "Syracuse Nationals")
    ],

    "UTA": [
        (1974, 1978, "NOJ", "New Orleans Jazz")
    ],

    "HOU": [
        (1967, 1970, "SDR", "San Diego Rockets")
    ],

    "DET": [
        (1948, 1956, "FTW", "Fort Wayne Pistons")
    ],

    "ATL": [
        (1949, 1950, "TRI", "Tri-Cities Blackhawks"),
        (1951, 1954, "MLH", "Milwaukee Hawks"),
        (1955, 1967, "STL", "St. Louis Hawks")
    ]

}


def get_historical_team_identity(team, season):

    if team is None:
        return None

    identity = dict(team)

    season_year = int(str(season)[:4])

    abbreviation = identity["abbreviation"]

    rules = HISTORICAL_TEAM_RULES.get(
        abbreviation,
        []
    )

    for start, end, historical_abbr, name in rules:

        if start <= season_year <= end:

            identity["abbreviation"] = historical_abbr

            identity["full_name"] = name

            break

    return identity

# ========================================
# FULL CAREER STATISTICS
# ========================================

def format_season_year(year):

    year = int(year)

    return f"{year}-{str(year + 1)[-2:]}"


def build_career_statistics(games):

    if not games:

        return {
            "seasons": [],
            "career": None
        }

    season_groups = {}

    # Group games by season.

    for game in games:

        season = int(game["SEASON_YEAR"])

        season_groups.setdefault(
            season, []
        ).append(game)

    season_results = []

    for season in sorted(
        season_groups,
        reverse=True
    ):

        season_games = season_groups[season]

        statistics = aggregate_game_statistics(
            season_games
        )

        # Group games by team within the season.

        team_groups = {}

        for game in season_games:

            team_id = game["BDL_TEAM_ID"]

            team_groups.setdefault(
                team_id, []
            ).append(game)

        team_results = []

        for team_id, team_games in team_groups.items():

            team_statistics = (
                aggregate_game_statistics(
                    team_games
                )
            )

            first_game = team_games[0]

            team_results.append({
                "TEAM_ID": first_game["TEAM_ID"],
                "BDL_TEAM_ID": team_id,
                "TEAM_ABBREVIATION": first_game[
                    "TEAM_ABBREVIATION"
                ],
                "TEAM_NAME": first_game[
                    "TEAM_NAME"
                ],
                "totals": team_statistics["totals"],
                "averages": team_statistics["averages"]
            })

        season_results.append({
            "SEASON_ID": format_season_year(season),
            "SEASON_YEAR": season,
            "TEAM_COUNT": len(team_results),
            "totals": statistics["totals"],
            "averages": statistics["averages"],
            "teams": team_results
        })

    # Aggregate every game exactly once.

    career_statistics = aggregate_game_statistics(
        games
    )

    return {
        "seasons": season_results,
        "career": career_statistics
    }




def get_bdl_career_statistics(
    nba_id,
    season_type="Regular Season"
):

    from database import (
        load_bdl_statistics,
        save_bdl_statistics,
        BDL_CAREER_CACHE_TTL,
        BDL_HISTORICAL_CACHE_TTL
    )

    nba_id = int(nba_id)

    if season_type not in (
        "Regular Season",
        "Playoffs"
    ):
        raise ValueError("Invalid season type")

    cache_key = f"career:{nba_id}:{season_type}"

    player = players.find_player_by_id(nba_id)

    is_active = (
        player is None
        or player.get("is_active", True)
    )

    ttl = (
        BDL_CAREER_CACHE_TTL
        if is_active
        else BDL_HISTORICAL_CACHE_TTL
    )

    cached = load_bdl_statistics(
        cache_key,
        ttl=ttl
    )

    if cached is not None:
        return cached

    try:

        games = get_converted_player_games(
            nba_id,
            season=None,
            season_type=season_type
        )

        data = build_career_statistics(games)

    except Exception:

        cached = load_bdl_statistics(
            cache_key,
            ttl=ttl,
            allow_expired=True
        )

        if cached is not None:

            print("USING EXPIRED CAREER CACHE")

            return cached

        raise

    # Group downloaded games by season.

    season_groups = {}

    for game in games:

        season = format_season_year(
            game["SEASON_YEAR"]
        )

        season_groups.setdefault(
            season, []
        ).append(game)

    # Save individual seasons from the career download.

    for season, season_games in season_groups.items():

        season_cache_key = (
            f"games:{nba_id}:{season}:{season_type}"
        )

        save_bdl_statistics(
            season_cache_key,
            season_games
        )

    print(
        "INDIVIDUAL SEASONS CACHED:",
        len(season_groups),
        flush=True
    )

    # Save the completed career statistics.

    if data["career"] is not None:

        save_bdl_statistics(
            cache_key,
            data
        )

    return data


# ========================================
# INDIVIDUAL SEASON GAME CACHE
# ========================================

BDL_CURRENT_SEASON_GAME_TTL = 60 * 60

BDL_HISTORICAL_GAME_TTL = 30 * 24 * 60 * 60


def get_bdl_current_season_year():

    today = date.today()

    if today.month >= 10:

        return today.year

    return today.year - 1


def get_cached_bdl_season_games(
    nba_id,
    season,
    season_type="Regular Season"
):

    from database import (
        load_bdl_statistics,
        save_bdl_statistics
    )

    nba_id = int(nba_id)

    if season_type not in (
        "Regular Season",
        "Playoffs"
    ):

        raise ValueError("Invalid season type")

    season_year = int(str(season)[:4])

    season = format_season_year(season_year)

    cache_key = (
        f"games:{nba_id}:{season}:{season_type}"
    )

    current_season = get_bdl_current_season_year()

    ttl = (
        BDL_CURRENT_SEASON_GAME_TTL
        if season_year >= current_season
        else BDL_HISTORICAL_GAME_TTL
    )

    # Check for saved statistics.

    cached = load_bdl_statistics(
        cache_key,
        ttl=ttl
    )

    if cached is not None:

        return cached

    # Retrieve statistics from BALLDONTLIE.

    try:

        games = get_converted_player_games(
            nba_id,
            season,
            season_type
        )

    except Exception:

        cached = load_bdl_statistics(
            cache_key,
            ttl=ttl,
            allow_expired=True
        )

        if cached is not None:

            print("USING EXPIRED GAME CACHE")

            return cached

        raise

    # Save successfully retrieved games.

    if games:

        save_bdl_statistics(
            cache_key,
            games
        )

    return games

# ========================================
# BACKGROUND STATISTICS RETRIEVAL
# ========================================

def request_bdl_career_background(
    nba_id,
    season_type="Regular Season"
):

    from background_tasks import (
        submit_background_task
    )

    nba_id = int(nba_id)

    if season_type not in (
        "Regular Season",
        "Playoffs"
    ):

        raise ValueError("Invalid season type")

    task_key = f"career:{nba_id}:{season_type}"

    return submit_background_task(
        task_key,
        get_bdl_career_statistics,
        nba_id,
        season_type
    )


def request_bdl_season_background(
    nba_id,
    season,
    season_type="Regular Season"
):

    from background_tasks import (
        submit_background_task
    )

    nba_id = int(nba_id)

    if season_type not in (
        "Regular Season",
        "Playoffs"
    ):

        raise ValueError("Invalid season type")

    season_year = int(str(season)[:4])

    season = format_season_year(season_year)

    task_key = (
        f"games:{nba_id}:{season}:{season_type}"
    )

    return submit_background_task(
        task_key,
        get_cached_bdl_season_games,
        nba_id,
        season,
        season_type
    )
def get_bdl_current_roster(team_id):

    team_id = int(team_id)

    matching_teams = []

    for bdl_id in get_bdl_teams():

        identity = get_team_identity(bdl_id)

        if identity and identity["nba_team_id"] == team_id:
            matching_teams.append(bdl_id)

    if len(matching_teams) != 1:
        raise LookupError("Unable to match team")

    bdl_team_id = matching_teams[0]

    records = get_all_pages(
        "players/active",
        {"team_ids[]": bdl_team_id}
    )

    nba_players = {}

    for player in players.get_players():

        name = normalize_bdl_name(player["full_name"])

        nba_players.setdefault(name, []).append(player)

    aliases = {
        "airiousbailey": "acebailey"
    }

    roster = []

    for record in records:

        if record.get("team", {}).get("id") != bdl_team_id:
            continue

        full_name = (
            record["first_name"] + " " +
            record["last_name"]
        )

        name = normalize_bdl_name(full_name)
        name = aliases.get(name, name)

        matches = nba_players.get(name, [])

        if len(matches) != 1:

            print("UNMATCHED ROSTER PLAYER:", full_name)
            continue

        player = matches[0]
        nba_id = player["id"]

        save_player(record, nba_id=nba_id)

        roster.append({
            "nba_id": nba_id,
            "name": player["full_name"],
            "headshot": (
                "https://cdn.nba.com/headshots/nba/latest/"
                f"1040x760/{nba_id}.png"
            )
        })

    if not roster:
        raise ValueError("BALLDONTLIE roster unavailable")

    roster.sort(key=lambda player: (
        player["name"].split()[-1].casefold(),
        player["name"].casefold()
    ))

    print("BALLDONTLIE ROSTER READY:", team_id, len(roster))

    return roster