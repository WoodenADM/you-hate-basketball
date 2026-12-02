from flask import Flask, render_template, request, jsonify
import requests
from api_manager import balldontlie_get, nba_request
import os
from dotenv import load_dotenv
from datetime import date, datetime
from functools import lru_cache
from nba_api.stats.static import players, teams
from nba_api.stats.endpoints import playergamelog
from nba_api.stats.endpoints import commonplayerinfo
from nba_api.stats.endpoints import playercareerstats
from nba_api.stats.endpoints import commonteamroster
from flask import redirect, url_for
import unicodedata
from players_routes import players_api, get_directory
from database import (
    initialize_database,
    save_player,
    load_player,
    load_player_mapping,
    get_cache_statistics,
    save_career_stats,
    load_career_stats,
    save_game_stats,
    load_game_stats,
    save_team_roster,
    load_team_roster,
    initialize_biography_cache,
    save_player_biography,
    load_player_biography
)

import pandas as pd
import json

load_dotenv()

app = Flask(__name__)

initialize_database()
initialize_biography_cache()

API_KEY = os.getenv("BALLDONTLIE_API_KEY")

# ========================================
# BACKGROUND CAREER LOADING
# ========================================

from background_tasks import (
    submit_background_task
)

from database import (
    load_bdl_statistics,
    BDL_CAREER_CACHE_TTL,
    BDL_HISTORICAL_CACHE_TTL
)



def prepare_background_career(
    nba_id,
    season_type="Regular Season"
):

    from background_tasks import (
        get_background_task_status
    )

    from balldontlie_service import (
        get_bdl_career_statistics
    )

    nba_id = int(nba_id)

    player = players.find_player_by_id(nba_id)

    if player is None:
        return jsonify({
            "error": "Player not found"
        }), 404

    if season_type not in (
        "Regular Season",
        "Playoffs"
    ):
        return jsonify({
            "error": "Invalid competition"
        }), 400

    cache_key = f"career:{nba_id}:{season_type}"

    ttl = (
        BDL_CAREER_CACHE_TTL
        if player.get("is_active", True)
        else BDL_HISTORICAL_CACHE_TTL
    )

    cached = load_bdl_statistics(
        cache_key,
        ttl=ttl
    )

    if cached is not None:
        return None

    task_key = f"comparison:{cache_key}"

    task_status = get_background_task_status(
        task_key
    )["status"]

    if task_status == "complete":

        cached = load_bdl_statistics(
            cache_key,
            ttl=ttl
        )

        if cached is not None:
            return None

        return jsonify({
            "error": "Fresh career statistics unavailable"
        }), 503

    if task_status in ("error", "cancelled"):

        return jsonify({
            "error": "Career retrieval failed"
        }), 503

    if task_status == "not_found":

        try:

            submit_background_task(
                task_key,
                get_bdl_career_statistics,
                nba_id,
                season_type
            )

        except RuntimeError:

            return jsonify({
                "error": "Statistics queue is busy"
            }), 503

    response = jsonify({
        "status": "loading",
        "nba_id": nba_id,
        "season_type": season_type,
        "message": "Retrieving player career statistics..."
    })

    response.headers["Cache-Control"] = "no-store"
    response.headers["Retry-After"] = "3"

    return response, 202


    nba_id = int(nba_id)

    player = players.find_player_by_id(nba_id)

    if player is None:

        return jsonify({
            "error": "Player not found"
        }), 404

    if season_type not in (
        "Regular Season",
        "Playoffs"
    ):

        return jsonify({
            "error": "Invalid competition"
        }), 400

    cache_key = f"career:{nba_id}:{season_type}"

    ttl = (
        BDL_CAREER_CACHE_TTL
        if player.get("is_active", True)
        else BDL_HISTORICAL_CACHE_TTL
    )

    cached = load_bdl_statistics(
        cache_key,
        ttl=ttl
    )

    if cached is not None:
        return None

    try:

        future = submit_background_task(
            f"comparison:{cache_key}",
            get_career_stats,
            nba_id,
            season_type
        )

    except RuntimeError:

        return jsonify({
            "error": "Statistics queue is busy. Please try again."
        }), 503

    if future.done():

        try:

            seasons, averages = future.result()

            if not seasons and not averages:

                return jsonify({
                    "error": "Career statistics unavailable"
                }), 404

        except Exception:

            return jsonify({
                "error": "Unable to retrieve career statistics"
            }), 503

    response = jsonify({
        "status": "loading",
        "nba_id": nba_id,
        "season_type": season_type,
        "message": "Retrieving player career statistics..."
    })

    response.headers["Cache-Control"] = "no-store"
    response.headers["Retry-After"] = "3"

    return response, 202

# ========================================
# PLAYER INFORMATION CACHE
# ========================================


def get_cached_player(player_id):

    player_id = int(player_id)

    # Check SQLite before contacting BallDontLie.

    cached_player = load_player(player_id)

    if cached_player is not None:

        return cached_player

    # Retrieve fresh information from the API.

    try:

        response = balldontlie_get(

            f"https://api.balldontlie.io/v1/players/{player_id}",

            headers={
                "Authorization": API_KEY
            },

            timeout=10

        )

        response.raise_for_status()

        player = response.json()["data"]

        save_player(player)

        return player.copy()

    except requests.exceptions.RequestException as e:

        print("PLAYER API REQUEST FAILED:", e)

        # Use previously saved information if
        # the API is unavailable or rate limited.

        cached_player = load_player(

            player_id,

            allow_expired=True

        )

        if cached_player is not None:

            return cached_player

        raise


def get_current_season():
    today = date.today()

    year = today.year if today.month >= 10 else today.year - 1

    return f"{year}-{str(year + 1)[-2:]}"


# ========================================
# CACHED NBA PLAYER BIOGRAPHY
# ========================================

def get_cached_player_biography(nba_id):

    nba_id = int(nba_id)

    # Check SQLite first.

    try:

        cached_biography = load_player_biography(nba_id)

        if cached_biography is not None:
            return cached_biography

    except Exception as e:

        print("BIOGRAPHY CACHE READ ERROR:", e)

    # Retrieve information from the NBA API.

    try:

        print("FETCHING NBA BIOGRAPHY:", nba_id)

        player_info = nba_request(
            commonplayerinfo.CommonPlayerInfo,
            player_id=nba_id,
            timeout=10
        )

        frame = player_info.get_data_frames()[0]

        if frame.empty:

            raise ValueError(
                "NBA API returned an empty biography"
            )

        # Convert the response into JSON-safe data.

        records = json.loads(
            frame.head(1).to_json(
                orient="records",
                date_format="iso"
            )
        )

        row = records[0]

        def clean(key):

            value = row.get(key)

            if value is None:
                return None

            if isinstance(value, str):

                value = value.strip()

                if not value:
                    return None

            return value

        biography = {

            "position": clean("POSITION"),

            "height": clean("HEIGHT"),

            "weight": clean("WEIGHT"),

            "jersey_number": clean("JERSEY"),

            "college": clean("SCHOOL"),

            "country": clean("COUNTRY"),

            "draft_year": clean("DRAFT_YEAR"),

            "draft_round": clean("DRAFT_ROUND"),

            "draft_number": clean("DRAFT_NUMBER"),

            "birthdate": clean("BIRTHDATE"),

            "team": {

                "full_name": (

                    f"{clean('TEAM_CITY') or ''} "
                    f"{clean('TEAM_NAME') or ''}"

                ).strip() or "Unknown"

            }

        }

    except Exception as e:

        print("NBA BIOGRAPHY API ERROR:", e)

        # Use previously saved information if
        # the NBA API is unavailable.

        try:

            cached_biography = load_player_biography(
                nba_id,
                allow_expired=True
            )

            if cached_biography is not None:
                return cached_biography

        except Exception as cache_error:

            print(
                "BIOGRAPHY FALLBACK ERROR:",
                cache_error
            )

        return None

    # Save the successful API response.

    try:

        save_player_biography(
            nba_id,
            biography
        )

    except Exception as e:

        print("BIOGRAPHY CACHE SAVE ERROR:", e)

    return biography


# ========================================
# PLAYER BIRTHDATE
# ========================================

def get_player_birthdate(nba_id):

    biography = get_cached_player_biography(nba_id)

    if not biography:
        return None

    birthdate = biography.get("birthdate")

    if not birthdate:
        return None

    try:

        return datetime.strptime(
            str(birthdate)[:10],
            "%Y-%m-%d"
        ).date()

    except (ValueError, TypeError):

        return None


# ========================================
# PLAYER AGE
# ========================================

def get_player_age(nba_id, biography=None):

    try:

        if biography is None:

            birthday = get_player_birthdate(nba_id)

        else:

            birthdate = biography.get("birthdate")

            if not birthdate:
                return None

            birthday = datetime.strptime(
                str(birthdate)[:10],
                "%Y-%m-%d"
            ).date()

        if birthday is None:
            return None

        today = date.today()

        age = today.year - birthday.year

        if (today.month, today.day) < (
            birthday.month,
            birthday.day
        ):

            age -= 1

        return age

    except Exception as e:

        print("AGE ERROR:", e)

        return None


def get_legacy_game_stats(player_name, season, season_type="Regular Season"):

    nba_id = None

    current_season = get_current_season()

    try:

        # ========================================
        # IDENTIFY NBA PLAYER
        # ========================================

        matches = players.find_players_by_full_name(
            player_name
        )

        matches = [

            p for p in matches

            if p["full_name"].lower() == player_name.lower()

        ]

        if len(matches) != 1:
            return []

        nba_id = matches[0]["id"]

        # ========================================
        # CHECK SQLITE CACHE
        # ========================================

        cached_games = load_game_stats(

            nba_id,
            season,
            season_type,
            current_season

        )

        if cached_games is not None:

            return cached_games

        # ========================================
        # FETCH NBA GAME STATISTICS
        # ========================================

        print(
            "FETCHING NBA GAME STATS:",
            nba_id,
            season,
            season_type
        )

        game_log = nba_request(
            playergamelog.PlayerGameLog,

            player_id=nba_id,

            season=season,

            season_type_all_star=season_type,

            timeout=30

        )

        games = game_log.get_data_frames()[0]

        # Convert statistics into JSON-safe records.

        game_records = json.loads(

            games.to_json(
                orient="records",
                double_precision=15
            )

        )

        # ========================================
        # SAVE GAME STATISTICS
        # ========================================

        # Do not cache empty game logs.

        if game_records:

            try:

                save_game_stats(
                    nba_id,
                    season,
                    season_type,
                    game_records
                )

            except Exception as cache_error:

                print(
                    "GAME CACHE SAVE ERROR:",
                    cache_error
                )

        return game_records

    except Exception as e:

        print("GAME STATS ERROR:", e)

        # ========================================
        # EXPIRED CACHE FALLBACK
        # ========================================

        if nba_id is not None:

            try:

                cached_games = load_game_stats(

                    nba_id,
                    season,
                    season_type,
                    current_season,
                    allow_expired=True

                )

                if cached_games is not None:

                    return cached_games

            except Exception as cache_error:

                print(
                    "GAME CACHE FALLBACK ERROR:",
                    cache_error
                )

        return []



def get_historical_team(abbreviation, season):

    historical_teams = {
        "SEA": "Seattle SuperSonics",
        "VAN": "Vancouver Grizzlies",
        "NJN": "New Jersey Nets",
        "NOH": "New Orleans Hornets",
        "NOK": "New Orleans/Oklahoma City Hornets",
        "CHH": "Charlotte Hornets",
        "WSB": "Washington Bullets",
        "PHW": "Philadelphia Warriors",
        "SFW": "San Francisco Warriors",
        "BUF": "Buffalo Braves",
        "SDC": "San Diego Clippers",
        "SDR": "San Diego Rockets",
        "KCK": "Kansas City Kings",
        "SYR": "Syracuse Nationals",
        "STL": "St. Louis Hawks",
        "MNL": "Minneapolis Lakers",
        "TOT": "Combined"
    }

    try:
        year = int(str(season)[:4])
    except (ValueError, TypeError):
        year = 0

    if abbreviation == "CHA":
        if 2004 <= year < 2014:
            return "Charlotte Bobcats"

        return "Charlotte Hornets"

    return historical_teams.get(abbreviation, abbreviation)





def build_season_teams(career_seasons):

    nba_teams = {
        team["abbreviation"]: team
        for team in teams.get_teams()
    }

    season_teams = {}

    for row in career_seasons:

        season = row.get("SEASON_ID")
        abbreviation = row.get("TEAM_ABBREVIATION")

        if not season or not abbreviation:
            continue

        if abbreviation == "TOT":
            continue

        historical_name = get_historical_team(
            abbreviation,
            season
        )

        current_team = nba_teams.get(abbreviation)

        if historical_name == abbreviation and current_team:

            team_name = current_team["full_name"]

        else:

            team_name = historical_name

        logo = None

        historical_logo = row.get("HISTORICAL_LOGO")

        if historical_logo:

            logo = "/static/" + historical_logo

        elif (
            current_team
            and team_name == current_team["full_name"]
        ):

            team_id = current_team["id"]

            logo = (
                f"https://cdn.nba.com/logos/nba/"
                f"{team_id}/primary/L/logo.svg"
            )

        team_info = {
            "abbreviation": abbreviation,
            "name": team_name,
            "logo": logo,
            "team_id": row.get("TEAM_ID")
        }

        if season not in season_teams:

            season_teams[season] = []

        if not any(
            team["abbreviation"] == abbreviation
            for team in season_teams[season]
        ):

            season_teams[season].append(team_info)

    return season_teams


    for row in career_seasons:

        season = row.get("SEASON_ID")

        abbreviation = row.get("TEAM_ABBREVIATION")

        if not season or not abbreviation:
            continue

        if abbreviation == "TOT":
            continue

        historical_name = get_historical_team(
            abbreviation,
            season
        )

        current_team = nba_teams.get(abbreviation)

        if historical_name == abbreviation and current_team:

            team_name = current_team["full_name"]

        else:

            team_name = historical_name

        logo = None

        historical_logo = row.get("HISTORICAL_LOGO")

        if historical_logo:

            logo = "/static/" + historical_logo

        elif (
            current_team
            and team_name == current_team["full_name"]
        ):

            team_id = current_team["id"]

            logo = (
                f"https://cdn.nba.com/logos/nba/"
                f"{team_id}/primary/L/logo.svg"
            )

            team_info = {
            "abbreviation": abbreviation,
            "name": team_name,
            "logo": logo,
            "team_id": row.get("TEAM_ID")
        }

        if season not in season_teams:

            season_teams[season] = []

        if not any(
            team["abbreviation"] == abbreviation
            for team in season_teams[season]
        ):

            season_teams[season].append(team_info)

    return season_teams



# ========================================
# HISTORICAL PLAYER HEADSHOTS
# ========================================

@lru_cache(maxsize=2000)
def get_historical_headshot(nba_id, season, team_id):

    latest_headshot = (
        f"https://cdn.nba.com/headshots/nba/latest/"
        f"1040x760/{nba_id}.png"
    )

    if not season or season == "career" or not team_id:
        return latest_headshot

    try:

        year = int(season[:4])

    except (ValueError, TypeError):

        return latest_headshot

    # Create local headshot cache

    cache_folder = os.path.join(
        app.static_folder,
        "images",
        "historical_headshots"
    )

    os.makedirs(cache_folder, exist_ok=True)

    filename = f"{nba_id}_{season}_{team_id}.png"

    file_path = os.path.join(
        cache_folder,
        filename
    )

    local_url = (
        f"/static/images/historical_headshots/"
        f"{filename}"
    )

    # Use previously downloaded headshot

    if os.path.isfile(file_path):

        return local_url

    # Attempt historical NBA headshot

    url = (
        "https://ak-static.cms.nba.com/"
        "wp-content/uploads/headshots/nba/"
        f"{team_id}/{year}/260x190/"
        f"{nba_id}.png"
    )

    try:

        response = requests.get(
            url,
            timeout=5
        )

        content_type = response.headers.get(
            "Content-Type", ""
        )

        if (
            response.status_code == 200
            and content_type.startswith("image/")
            and response.content.startswith(b"\x89PNG\r\n\x1a\n")
        ):

            with open(file_path, "wb") as file:

                file.write(response.content)

            print(
                f"Historical headshot saved: "
                f"{nba_id} | {season}"
            )

            return local_url

    except (requests.exceptions.RequestException, OSError) as e:

        print("HISTORICAL HEADSHOT ERROR:", e)

    # Fall back to latest headshot

    return latest_headshot


# ========================================
# SEASON HEADSHOT API
# ========================================

@app.route("/api/headshot")
def player_headshot():

    nba_id = request.args.get(
        "nba_id", type=int
    )

    season = request.args.get(
        "season", "career"
    )

    team_id = request.args.get(
        "team_id", type=int
    )

    if not nba_id or nba_id <= 0:

        return jsonify({
            "error": "Player ID is required"
        }), 400

    if season != "career":

        if (
            len(season) != 7
            or season[4] != "-"
            or not season[:4].isdigit()
            or not season[5:].isdigit()
        ):

            return jsonify({
                "error": "Invalid season"
            }), 400

    headshot = get_historical_headshot(
        nba_id,
        season,
        team_id
    )

    return jsonify({

        "headshot": headshot,

        "historical": headshot.startswith(
            "/static/images/historical_headshots/"
        )

    })



def prepare_chart_data(career_seasons):

    seasons = {}

    for row in career_seasons:

        season = row["SEASON_ID"]

        if season not in seasons:
            seasons[season] = []

        seasons[season].append(row)

    chart_data = []

    for season in sorted(seasons):

        rows = seasons[season]

        combined = next(
            (
                row for row in rows
                if row["TEAM_ABBREVIATION"] == "TOT"
            ),
            None
        )

        if combined is not None:
            row = combined
        elif len(rows) == 1:
            row = rows[0]
        else:
            continue

        def number(key):

            try:
                value = float(row[key])

                if value != value or value in (
                    float("inf"), float("-inf")
                ):
                    return None

                return value

            except (KeyError, TypeError, ValueError):
                return None

        def percentage(key, attempts):

            value = number(key)
            attempted = number(attempts)

            if value is None or not attempted:
                return None

            return round(value * 100, 1)

        pts = number("PTS")
        fgm = number("FGM")
        fga = number("FGA")
        fta = number("FTA")
        fg3m = number("FG3M")

        ts_pct = None
        efg_pct = None

        if all(v is not None for v in (pts, fga, fta)):

            denominator = 2 * (fga + 0.44 * fta)

            if denominator > 0:
                ts_pct = round(pts / denominator * 100, 1)

        if all(v is not None for v in (fgm, fg3m, fga)):

            if fga > 0:
                efg_pct = round(
                    (fgm + 0.5 * fg3m) / fga * 100, 1
                )

        chart_data.append({
            "season": season,
            "age": number("PLAYER_AGE"),
"career_year": int(season[:4]) - int(min(seasons)[:4]) + 1,
            "team": row["TEAM_ABBREVIATION"],
            "team_name": row.get(
                "HISTORICAL_TEAM_NAME",
                row["TEAM_ABBREVIATION"]
            ),
            "GP": number("GP"),
            "MPG": number("MIN"),
            "PPG": pts,
                        "MIN_TOTAL": number("MIN_TOTAL"),
            "PTS_TOTAL": number("PTS_TOTAL"),
            "REB_TOTAL": number("REB_TOTAL"),
            "AST_TOTAL": number("AST_TOTAL"),
            "STL_TOTAL": number("STL_TOTAL"),
            "BLK_TOTAL": number("BLK_TOTAL"),
            "TOV_TOTAL": number("TOV_TOTAL"),
            "RPG": number("REB"),
            "APG": number("AST"),
            "SPG": number("STL"),
            "BPG": number("BLK"),
            "TPG": number("TOV"),
            "FG_PCT": percentage("FG_PCT", "FGA"),
            "FG3_PCT": percentage("FG3_PCT", "FG3A"),
            "FT_PCT": percentage("FT_PCT", "FTA"),
            "TS_PCT": ts_pct,
            "EFG_PCT": efg_pct
        })

    return chart_data



def convert_totals_to_averages(row):

    row = row.copy()

    def number(key):
        try:
            value = float(row[key])

            if value != value or value in (
                float("inf"), float("-inf")
            ):
                return None

            return value

        except (KeyError, TypeError, ValueError):
            return None

    games = number("GP")

    counting_stats = [
        "MIN", "PTS", "REB", "OREB", "DREB",
        "AST", "STL", "BLK", "TOV", "PF",
        "FGM", "FGA", "FG3M", "FG3A",
        "FTM", "FTA"
    ]

    shooting_stats = [
        ("FGM", "FGA", "FG_PCT"),
        ("FG3M", "FG3A", "FG3_PCT"),
        ("FTM", "FTA", "FT_PCT")
    ]

    # Calculate percentages from exact totals

    for made_key, attempt_key, pct_key in shooting_stats:

        made = number(made_key)
        attempts = number(attempt_key)

        if made is not None and attempts is not None and attempts > 0:

            row[pct_key] = made / attempts

        else:

            row[pct_key] = None

    # Preserve exact totals and calculate averages

    for key in counting_stats:

        total = number(key)

        row[f"{key}_TOTAL"] = total

        if total is not None and games is not None and games > 0:

            row[key] = total / games

        else:

            row[key] = None

    return row





# ========================================
# CACHED NBA CAREER STATISTICS
# ========================================

def get_cached_career_data(nba_id):

    nba_id = int(nba_id)

    cached_data = load_career_stats(nba_id)

    if cached_data is not None:
        return cached_data

    try:

        print("FETCHING NBA CAREER STATS:", nba_id)

        career = nba_request(
            playercareerstats.PlayerCareerStats,
            player_id=nba_id,
            per_mode36="Totals",
            timeout=30
        )

        frames = {
            "regular_seasons":
                career.season_totals_regular_season.get_data_frame(),

            "regular_career":
                career.career_totals_regular_season.get_data_frame(),

            "playoff_seasons":
                career.season_totals_post_season.get_data_frame(),

            "playoff_career":
                career.career_totals_post_season.get_data_frame()
        }

        stats_data = {
            key: json.loads(
                frame.to_json(
                    orient="split",
                    double_precision=15
                )
            )
            for key, frame in frames.items()
        }

    except Exception as e:

        print("NBA CAREER API ERROR:", e)

        cached_data = load_career_stats(
            nba_id,
            allow_expired=True
        )

        if cached_data is not None:
            return cached_data

        raise

    save_career_stats(nba_id, stats_data)

    return stats_data


# ========================================
# PROCESS CAREER STATISTICS
# ========================================

def get_legacy_career_stats(nba_id, season_type="Regular Season"):

    try:

        career = get_cached_career_data(nba_id)

        if season_type == "Playoffs":

            season_data = pd.DataFrame(
                **career["playoff_seasons"]
            )

            career_data = pd.DataFrame(
                **career["playoff_career"]
            )

        else:

            season_data = pd.DataFrame(
                **career["regular_seasons"]
            )

            career_data = pd.DataFrame(
                **career["regular_career"]
            )

        season_data = season_data.copy()

        season_data["_original_order"] = range(
            len(season_data)
        )

        season_data["_combined"] = (
            season_data["TEAM_ABBREVIATION"] == "TOT"
        )

        season_data = season_data.sort_values(
            by=["SEASON_ID", "_combined", "_original_order"],
            ascending=[False, False, False]
        )

        season_data = season_data.drop(
            columns=["_combined", "_original_order"]
        )

        career_seasons = [
            convert_totals_to_averages(row)
            for row in season_data.to_dict("records")
        ]

        for row in career_seasons:

            abbreviation = row["TEAM_ABBREVIATION"]

            row["HISTORICAL_TEAM_NAME"] = get_historical_team(
                abbreviation,
                row["SEASON_ID"]
            )

            historical_logo = abbreviation

            if row["HISTORICAL_TEAM_NAME"] == "Charlotte Bobcats":
                historical_logo = "CHA_BOBCATS"

            logo_path = (
                f"images/historical_teams/{historical_logo}.png"
            )

            if os.path.isfile(
                os.path.join(app.static_folder, logo_path)
            ):
                row["HISTORICAL_LOGO"] = logo_path
            else:
                row["HISTORICAL_LOGO"] = None

        career_averages = (
            convert_totals_to_averages(
                career_data.iloc[0].to_dict()
            )
            if not career_data.empty else None
        )

        return career_seasons, career_averages

    except Exception as e:

        print("CAREER STATS ERROR:", e)

        return [], None




# ========================================
# BALLDONTLIE CAREER STATISTICS INTEGRATION
# ========================================

def get_career_stats(
    nba_id,
    season_type="Regular Season"
):

    from bdl_adapter import get_adapted_career_stats

    try:

        career_seasons, career_averages = (
            get_adapted_career_stats(
                nba_id,
                season_type
            )
        )

        for row in career_seasons:

            abbreviation = row["TEAM_ABBREVIATION"]

            historical_logo = abbreviation

            if (
                row["HISTORICAL_TEAM_NAME"]
                == "Charlotte Bobcats"
            ):

                historical_logo = "CHA_BOBCATS"

            logo_path = (
                f"images/historical_teams/"
                f"{historical_logo}.png"
            )

            if os.path.isfile(
                os.path.join(
                    app.static_folder,
                    logo_path
                )
            ):

                row["HISTORICAL_LOGO"] = logo_path

            else:

                row["HISTORICAL_LOGO"] = None

            row.setdefault("PLAYER_AGE", None)

        print(
            "BALLDONTLIE CAREER READY:",
            nba_id,
            season_type,
            flush=True
        )

        return career_seasons, career_averages

    except Exception as error:

        print(
            "BALLDONTLIE CAREER ERROR:",
            error,
            flush=True
        )

        print("USING LEGACY CAREER FALLBACK")

        return get_legacy_career_stats(
            nba_id,
            season_type
        )

# ========================================
# BALLDONTLIE GAME LOG INTEGRATION
# ========================================

def get_game_stats(
    player_name,
    season,
    season_type="Regular Season"
):

    from balldontlie_service import (
        get_cached_bdl_season_games
    )

    try:

        matches = players.find_players_by_full_name(
            player_name
        )

        matches = [
            player for player in matches
            if player["full_name"].lower()
            == player_name.lower()
        ]

        if len(matches) != 1:

            return []

        nba_id = matches[0]["id"]

        games = get_cached_bdl_season_games(
            nba_id,
            season,
            season_type
        )

        print(
            "BALLDONTLIE GAME LOG READY:",
            player_name,
            season,
            season_type,
            flush=True
        )

        return games

    except Exception as error:

        print(
            "BALLDONTLIE GAME LOG ERROR:",
            error,
            flush=True
        )

        print("USING LEGACY GAME LOG FALLBACK")

        return get_legacy_game_stats(
            player_name,
            season,
            season_type
        )

@app.route("/")
def home():
    return render_template("index.html")
@app.route("/search")
def search_page():
    return render_template("search.html")


@app.route("/players")
def players_page():

    response = app.make_response(get_directory())

    initial_directory = (
        response.get_json()
        if response.status_code == 200
        else None
    )

    return render_template(
        "players.html",
        initial_directory=initial_directory
    )

@app.route("/about")
def about_page():
    return render_template("about.html")


@app.route("/compare")
def compare():
    return render_template("compare.html")



@app.route("/api/players")
def search_players():

    player_name = " ".join(
        request.args.get("search", "").split()
    )

    if not player_name:
        return jsonify({"error": "Enter a player name"}), 400

    if not API_KEY:
        return jsonify({"error": "API key is missing"}), 500

    url = "https://api.balldontlie.io/v1/players"

    headers = {
        "Authorization": API_KEY
    }

    name_parts = player_name.split()

    if len(name_parts) == 1:

        params = {
            "search": player_name,
            "per_page": 100
        }

    else:

        params = {
            "search": name_parts[0],
            "per_page": 100
        }

    try:

        response = balldontlie_get(
            url,
            headers=headers,
            params=params,
            timeout=10
        )

        response.raise_for_status()

        result = response.json()

        if len(name_parts) > 1:

            matching_players = []

            for player in result.get("data", []):

                full_name = (
                    player["first_name"] + " " +
                    player["last_name"]
                ).lower()

                if player_name.lower() in full_name:
                    matching_players.append(player)

            result["data"] = matching_players

        return jsonify(result)

    except requests.exceptions.RequestException as e:

        print("SEARCH API ERROR:", type(e).__name__)
        print("ERROR DETAILS:", e)

        return jsonify({
            "error": "Unable to retrieve NBA data"
        }), 502





def normalize_player_name(name):

    name = unicodedata.normalize("NFKD", name)

    name = "".join(
        char for char in name
        if not unicodedata.combining(char)
    )

    name = name.lower()

    name = "".join(
        char for char in name
        if char.isalnum() or char.isspace()
    )

    return " ".join(name.split())


def remove_name_suffix(name):

    parts = normalize_player_name(name).split()

    suffixes = {
        "jr", "sr", "ii", "iii", "iv", "v"
    }

    if parts and parts[-1] in suffixes:
        parts.pop()

    return " ".join(parts)


def find_nba_player(player_name):

    all_players = players.get_players()

    normalized_name = normalize_player_name(
        player_name
    )

    # First: normalized exact match

    matches = [
        p for p in all_players
        if normalize_player_name(
            p["full_name"]
        ) == normalized_name
    ]

    if len(matches) == 1:
        return matches[0]

    if len(matches) > 1:
        return None

    # Second: match without name suffixes

    base_name = remove_name_suffix(player_name)

    matches = [
        p for p in all_players
        if remove_name_suffix(
            p["full_name"]
        ) == base_name
    ]

    if len(matches) == 1:
        return matches[0]

    # Never automatically select an ambiguous player

    return None


# ========================================
# LOCAL COMPARISON PLAYER SEARCH
# ========================================

@app.route("/api/compare/search")
def compare_player_search():

    search = request.args.get("search", "").strip()

    if len(search) < 2:
        return jsonify({"data": []})

    normalized_search = normalize_player_name(search)

    if not normalized_search:
        return jsonify({"data": []})

    matches = []

    for player in players.get_players():

        full_name = player["full_name"]

        normalized_name = normalize_player_name(
            full_name
        )

        if normalized_search not in normalized_name:
            continue

        if normalized_name == normalized_search:
            rank = 0

        elif normalized_name.startswith(normalized_search):
            rank = 1

        else:
            rank = 2

        matches.append({
            "nba_id": player["id"],
            "first_name": player["first_name"],
            "last_name": player["last_name"],
            "full_name": full_name,
            "position": "",
            "is_active": player.get("is_active", False),
            "rank": rank
        })

    matches.sort(
        key=lambda player: (
            player["rank"],
            not player["is_active"],
            player["full_name"].lower()
        )
    )

    results = matches[:25]

    for player in results:
        player.pop("rank", None)

    print(
        "LOCAL COMPARISON SEARCH:",
        search,
        f"({len(results)} results)"
    )

    return jsonify({
        "data": results
    })
def get_local_player_seasons(nba_id):

    import json
    from pathlib import Path

    file_path = (
        Path(__file__).resolve().parent
        / "data"
        / "player_eras.json"
    )

    try:

        with open(file_path, encoding="utf-8") as file:
            data = json.load(file)

        player = data["players"].get(str(nba_id))

        if not player:
            return []

        first_year = int(player["from_year"])
        last_year = int(player["to_year"])

        return [
            f"{year}-{str(year + 1)[-2:]}"
            for year in range(
                last_year,
                first_year - 1,
                -1
            )
        ]

    except (OSError, ValueError, KeyError, TypeError):

        return []    
@app.route("/api/compare/player")
def compare_player_info():
    player_name = request.args.get("name", "").strip()
    requested_nba_id = request.args.get("nba_id", type=int)

    if "nba_id" in request.args:
        if not requested_nba_id or requested_nba_id <= 0:
            return jsonify({
                "error": "Invalid NBA player ID"
            }), 400

        matched_player = next(
            (
                player
                for player in players.get_players()
                if player["id"] == requested_nba_id
            ),
            None
        )

    elif player_name:
        matched_player = find_nba_player(player_name)

    else:
        return jsonify({
            "error": "Player name or NBA ID is required"
        }), 400

    if matched_player is None:
        return jsonify({
            "error": "Player could not be matched"
        }), 404

    nba_id = matched_player["id"]

    print(
        "COMPARISON PLAYER MATCHED:",
        matched_player["full_name"],
        nba_id
    )

    headshot = (
        f"https://cdn.nba.com/headshots/nba/latest/"
        f"1040x760/{nba_id}.png"
    )

    ttl = (
        BDL_CAREER_CACHE_TTL
        if matched_player.get("is_active", True)
        else BDL_HISTORICAL_CACHE_TTL
    )

    cached = load_bdl_statistics(
        f"career:{nba_id}:Regular Season",
        ttl=ttl
    )

    career_seasons = []

    if cached is not None:
        career_seasons, _ = get_career_stats(nba_id)

        seasons = sorted(
            {
                row["SEASON_ID"]
                for row in career_seasons
            },
            reverse=True
        )
    else:
        seasons = get_local_player_seasons(nba_id)

    return jsonify({
        "nba_id": nba_id,
        "full_name": matched_player["full_name"],
        "headshot": headshot,
        "seasons": seasons,
        "season_teams": build_season_teams(career_seasons),
        "is_active": matched_player.get("is_active", False)
    })
@app.route("/api/compare/stats")
def compare_stats():

    from balldontlie_service import (
        get_cached_bdl_season_games,
        aggregate_game_statistics
    )

    nba_id = request.args.get("nba_id", type=int)
    season = request.args.get("season", "career")
    season_type = request.args.get(
        "season_type", "Regular Season"
    )

    if not nba_id or nba_id <= 0:
        return jsonify({
            "error": "Invalid player ID"
        }), 400

    if season_type not in ["Regular Season", "Playoffs"]:
        return jsonify({
            "error": "Invalid competition"
        }), 400

    career_seasons = []
    stats = None

    # FULL CAREER COMPARISON

    if season == "career":

        pending = prepare_background_career(
            nba_id,
            season_type
        )

        if pending is not None:
            return pending

        career_seasons, stats = get_career_stats(
            nba_id,
            season_type
        )

    # INDIVIDUAL SEASON COMPARISON

    else:

        try:

            year = int(season[:4])

            expected_season = (
                f"{year}-{str(year + 1)[-2:]}"
            )

            if season != expected_season:
                raise ValueError("Invalid season")

        except (ValueError, TypeError):

            return jsonify({
                "error": "Invalid season"
            }), 400

        try:

            games = get_cached_bdl_season_games(
                nba_id,
                season,
                season_type
            )

            result = aggregate_game_statistics(games)

            if result is not None:

                stats = dict(result["averages"])

                for key, value in result["totals"].items():

                    stats[f"{key}_TOTAL"] = value

            # Use existing career charts when cached.
            # Do not download an entire career here.

            cached_career = load_bdl_statistics(
                f"career:{nba_id}:{season_type}",
                ttl=BDL_CAREER_CACHE_TTL
            )

            if cached_career is not None:

                career_seasons, _ = get_career_stats(
                    nba_id,
                    season_type
                )

        except Exception as error:

            print(
                "SEASON COMPARISON ERROR:",
                nba_id,
                season,
                error
            )

            return jsonify({
                "error": "Unable to retrieve season statistics"
            }), 503

    if not stats:

        return jsonify({
            "error": "Statistics unavailable for this selection"
        }), 404

    def stat(key, multiplier=1):

        try:

            value = float(stats[key])

            if value != value or value in (
                float("inf"),
                float("-inf")
            ):
                return None

            return value * multiplier

        except (KeyError, TypeError, ValueError):

            return None

    # ADVANCED SHOOTING STATISTICS

    pts = stat("PTS")
    fga = stat("FGA")
    fta = stat("FTA")
    fgm = stat("FGM")
    fg3m = stat("FG3M")

    ts_pct = None
    efg_pct = None

    if all(v is not None for v in (pts, fga, fta)):

        denominator = 2 * (fga + 0.44 * fta)

        if denominator > 0:

            ts_pct = round(
                pts / denominator * 100,
                1
            )

    if all(v is not None for v in (fgm, fg3m, fga)):

        if fga > 0:

            efg_pct = round(
                (fgm + 0.5 * fg3m) / fga * 100,
                1
            )

    return jsonify({

        "chart_data": prepare_chart_data(career_seasons),

        # GENERAL AVERAGES

        "GP": stat("GP"),
        "MPG": stat("MIN"),
        "PPG": stat("PTS"),
        "RPG": stat("REB"),
        "ORPG": stat("OREB"),
        "DRPG": stat("DREB"),
        "APG": stat("AST"),
        "SPG": stat("STL"),
        "BPG": stat("BLK"),
        "TPG": stat("TOV"),
        "PFPG": stat("PF"),

        # SHOOTING AVERAGES

        "FGM": stat("FGM"),
        "FGA": stat("FGA"),
        "FG_PCT": stat("FG_PCT", 100),

        "FG3M": stat("FG3M"),
        "FG3A": stat("FG3A"),
        "FG3_PCT": stat("FG3_PCT", 100),

        "FTM": stat("FTM"),
        "FTA": stat("FTA"),
        "FT_PCT": stat("FT_PCT", 100),

        # GENERAL TOTALS

        "MIN_TOTAL": stat("MIN_TOTAL"),
        "PTS_TOTAL": stat("PTS_TOTAL"),
        "REB_TOTAL": stat("REB_TOTAL"),
        "AST_TOTAL": stat("AST_TOTAL"),
        "TOV_TOTAL": stat("TOV_TOTAL"),

        # SHOOTING TOTALS

        "FGM_TOTAL": stat("FGM_TOTAL"),
        "FGA_TOTAL": stat("FGA_TOTAL"),
        "FG3M_TOTAL": stat("FG3M_TOTAL"),
        "FG3A_TOTAL": stat("FG3A_TOTAL"),
        "FTM_TOTAL": stat("FTM_TOTAL"),
        "FTA_TOTAL": stat("FTA_TOTAL"),

        # DEFENSIVE TOTALS

        "OREB_TOTAL": stat("OREB_TOTAL"),
        "DREB_TOTAL": stat("DREB_TOTAL"),
        "STL_TOTAL": stat("STL_TOTAL"),
        "BLK_TOTAL": stat("BLK_TOTAL"),
        "PF_TOTAL": stat("PF_TOTAL"),

        # ADVANCED STATISTICS

        "TS_PCT": ts_pct,
        "EFG_PCT": efg_pct

    })

    




# ========================================
# HISTORICAL TEAM ROSTER CAROUSEL
# ========================================

def get_team_roster(team_id, season):

    team_id = int(team_id)
    current_season = get_current_season()

    try:
        cached_roster = load_team_roster(team_id, season, current_season)
        if cached_roster is not None:
            return cached_roster
    except Exception as cache_error:
        print("ROSTER CACHE READ ERROR:", cache_error)

    try:
        print("FETCHING NBA TEAM ROSTER:", team_id, season)
        roster_data = nba_request(
            commonteamroster.CommonTeamRoster,
            team_id=team_id,
            season=season,
            timeout=20
        )
        roster_frame = roster_data.get_data_frames()[0]
        roster = []

        for row in roster_frame.to_dict("records"):
            nba_player_id = int(row["PLAYER_ID"])
            player_name = str(row["PLAYER"]).strip()
            roster.append({
                "nba_id": nba_player_id,
                "name": player_name,
                "headshot": (
                    "https://cdn.nba.com/headshots/nba/latest/"
                    f"1040x760/{nba_player_id}.png"
                )
            })

        roster.sort(key=lambda player: (
            player["name"].split()[-1].casefold(),
            player["name"].casefold()
        ))

        if not roster:
            raise ValueError("NBA API returned an empty team roster")

    except Exception as e:
        print("NBA TEAM ROSTER ERROR:", e)
        try:
            cached_roster = load_team_roster(
                team_id, season, current_season, allow_expired=True
            )
            if cached_roster is not None:
                return cached_roster
        except Exception as cache_error:
            print("ROSTER CACHE FALLBACK ERROR:", cache_error)
        raise

    try:
        save_team_roster(team_id, season, roster)
    except Exception as cache_error:
        print("ROSTER CACHE SAVE ERROR:", cache_error)

    return roster


# ========================================
# TEAM ROSTER API
# ========================================

@app.route("/api/team-roster")
def team_roster_api():

    team_id = request.args.get(
        "team_id", type=int
    )

    season = request.args.get("season", "")

    if not team_id or team_id <= 0:

        return jsonify({
            "error": "Invalid team ID"
        }), 400

    if (
        len(season) != 7
        or season[4] != "-"
        or not season[:4].isdigit()
        or not season[5:].isdigit()
    ):

        return jsonify({
            "error": "Invalid season"
        }), 400

    year = int(season[:4])

    if (
        year < 1946
        or year > int(get_current_season()[:4])
        or season[5:] != str(year + 1)[-2:]
    ):

        return jsonify({
            "error": "Invalid season"
        }), 400

    try:

        roster = get_team_roster(
            team_id,
            season
        )

        return jsonify({

            "team_id": team_id,

            "season": season,

            "players": roster

        })

    except Exception as e:

        print("TEAM ROSTER ERROR:", e)

        return jsonify({
            "error": "Team roster unavailable"
        }), 502


# ========================================
# NBA ID TO BALLDONTLIE ID
# ========================================



def resolve_roster_player(nba_id):

    nba_id = int(nba_id)

    # Check the permanent ID mapping first.

    cached_id = load_player_mapping(nba_id)

    if cached_id is not None:

        return cached_id

    # Find the player using the NBA ID.

    nba_player = next(

        (
            player

            for player in players.get_players()

            if player["id"] == nba_id
        ),

        None

    )

    if nba_player is None:

        return None

    player_name = nba_player["full_name"]

    # Search BallDontLie only when necessary.

    response = balldontlie_get(

        "https://api.balldontlie.io/v1/players",

        headers={
            "Authorization": API_KEY
        },

        params={

            "search": player_name.split()[0],

            "per_page": 100

        },

        timeout=10

    )

    response.raise_for_status()

    results = response.json().get("data", [])

    # ========================================
    # EXACT NAME MATCHES
    # ========================================

    exact_matches = []

    for result in results:

        full_name = (

            result["first_name"] + " " +

            result["last_name"]

        )

        if (

            normalize_player_name(full_name)

            == normalize_player_name(player_name)

        ):

            exact_matches.append(result)

    if len(exact_matches) == 1:

        player = exact_matches[0]

        save_player(player, nba_id=nba_id)

        return int(player["id"])

    if len(exact_matches) > 1:

        return None

    # ========================================
    # MATCH WITHOUT NAME SUFFIXES
    # ========================================

    suffix_matches = []

    for result in results:

        full_name = (

            result["first_name"] + " " +

            result["last_name"]

        )

        if (

            remove_name_suffix(full_name)

            == remove_name_suffix(player_name)

        ):

            suffix_matches.append(result)

    if len(suffix_matches) == 1:

        player = suffix_matches[0]

        save_player(player, nba_id=nba_id)

        return int(player["id"])

    return None

# ========================================
# RESOLVE TEAMMATE PROFILE
# ========================================

@app.route("/api/roster-player/<int:nba_id>")
def roster_player_api(nba_id):

    nba_player = next(
        (
            player
            for player in players.get_players()
            if player["id"] == nba_id
        ),
        None
    )

    if nba_player is None:

        return jsonify({
            "error": "Player profile unavailable"
        }), 404

    season = request.args.get("season", "")

    season_type = request.args.get(
        "season_type",
        "Regular Season"
    )

    roster_team = request.args.get(
        "roster_team",
        type=int
    )

    print(
        "DIRECT NBA ROSTER NAVIGATION:",
        nba_player["full_name"],
        nba_id,
        season
    )

    return jsonify({

        "url": url_for(
            "player_profile",
            direct_nba_id=nba_id,
            season=season,
            season_type=season_type,
            roster_team=roster_team
        )

    })



@app.route("/player/<int:player_id>")
@app.route("/player/nba/<int:direct_nba_id>")
def player_profile(player_id=None, direct_nba_id=None):

    try:

        biography = None

        # ========================================
        # DIRECT NBA PLAYER PROFILE
        # ========================================

        if direct_nba_id is not None:

            matched_player = next(
                (
                    p for p in players.get_players()
                    if p["id"] == direct_nba_id
                ),
                None
            )

            if matched_player is None:
                return "Player not found.", 404

            player_name = matched_player["full_name"]

            player = {

                "first_name": matched_player["first_name"],

                "last_name": matched_player["last_name"],

                "position": None,

                "height": None,

                "weight": None,

                "jersey_number": None,

                "college": None,

                "country": None,

                "draft_year": None,

                "draft_round": None,

                "draft_number": None,

                "team": {
                    "full_name": "Unknown"
                }

            }

            # Retrieve the cached NBA biography.

            biography = get_cached_player_biography(
                direct_nba_id
            )

            if biography is not None:

                player.update(biography)

            print(
                "DIRECT NBA PROFILE:",
                player_name,
                direct_nba_id
            )

        # ========================================
        # EXISTING BALLDONTLIE PROFILE
        # ========================================

        else:

            if not API_KEY:
                return "API key is missing", 500

            player = get_cached_player(player_id)

            player_name = (
                player["first_name"] + " " +
                player["last_name"]
            )

            matched_player = find_nba_player(
                player_name
            )

            if matched_player is not None:

                biography = get_cached_player_biography(
                    matched_player["id"]
                )

        # ========================================
        # HEADSHOT AND AGE
        # ========================================

        headshot = None

        age = None

        nba_id = None

        if matched_player is not None:

            nba_id = matched_player["id"]

            headshot = (
                f"https://cdn.nba.com/headshots/nba/latest/"
                f"1040x760/{nba_id}.png"
            )

            if biography is not None:

                age = get_player_age(
                    nba_id,
                    biography=biography
                )

        player["age"] = age
        # SEASON TYPE

        current_season = get_current_season()

        season_type = request.args.get(
            "season_type", "Regular Season"
        )

        if season_type not in ["Regular Season", "Playoffs"]:
            season_type = "Regular Season"

                # CAREER STATISTICS

        career_seasons = []
        career_averages = None
        regular_seasons = []

        if nba_id is not None:

            ttl = (
                BDL_CAREER_CACHE_TTL
                if matched_player.get("is_active", True)
                else BDL_HISTORICAL_CACHE_TTL
            )

            cached_regular = load_bdl_statistics(
                f"career:{nba_id}:Regular Season",
                ttl=ttl
            )

            if cached_regular is not None:

                regular_seasons, regular_averages = (
                    get_career_stats(
                        nba_id,
                        "Regular Season"
                    )
                )

                if season_type == "Regular Season":

                    career_seasons = regular_seasons
                    career_averages = regular_averages

            if season_type == "Playoffs":

                cached_playoffs = load_bdl_statistics(
                    f"career:{nba_id}:Playoffs",
                    ttl=ttl
                )

                if cached_playoffs is not None:

                    career_seasons, career_averages = (
                        get_career_stats(
                            nba_id,
                            "Playoffs"
                        )
                    )

        # HISTORICAL TEAM INFORMATION

        season_teams = build_season_teams(
            regular_seasons
        )

        # AVAILABLE SEASONS

        seasons = sorted(
            {
                row["SEASON_ID"]
                for row in regular_seasons
                if row.get("SEASON_ID")
            },
            reverse=True
        )

        if not seasons:

            seasons = get_local_player_seasons(nba_id)

        if not seasons:

            seasons = [current_season]

        default_season = (
            current_season
            if current_season in seasons
            else seasons[0]
        )

        season = request.args.get(
            "season", default_season
        )

        if season not in seasons:

            season = default_season

        selected_season_teams = season_teams.get(
            season, []
        )

        # PRESERVE TEAM ROSTER DURING NAVIGATION

        requested_roster_team = request.args.get(
            "roster_team", type=int
        )

        requested_season = request.args.get(
            "season", season
        )

        if requested_roster_team and nba_id is not None:

            try:

                requested_team_info = next(
                    (
                        team
                        for team in teams.get_teams()
                        if team["id"] == requested_roster_team
                    ),
                    None
                )

                if requested_team_info:

                    requested_roster = get_team_roster(
                        requested_roster_team,
                        requested_season
                    )

                    player_on_roster = any(
                        int(member["nba_id"]) == int(nba_id)
                        for member in requested_roster
                    )

                    if player_on_roster:

                        season = requested_season

                        if season not in seasons:

                            seasons.append(season)
                            seasons.sort(reverse=True)

                        matching_team = next(
                            (
                                team
                                for team in season_teams.get(season, [])
                                if team.get("team_id") == requested_roster_team
                            ),
                            None
                        )

                        if matching_team:

                            selected_season_teams = [
                                matching_team
                            ]

                        else:

                            selected_season_teams = [
                                {
                                    "team_id": requested_roster_team,

                                    "abbreviation": (
                                        requested_team_info["abbreviation"]
                                    ),

                                    "name": (
                                        requested_team_info["full_name"]
                                    ),

                                    "logo": (
                                        "https://cdn.nba.com/logos/nba/"
                                        f"{requested_roster_team}/primary/L/logo.svg"
                                    )
                                }
                            ]

                        print(
                            "ROSTER VERIFIED:",
                            player_name,
                            season,
                            selected_season_teams[0]["name"]
                        )

                    else:

                        print(
                            "PLAYER NOT ON REQUESTED ROSTER:",
                            player_name,
                            requested_season,
                            requested_roster_team
                        )

            except Exception as e:

                print(
                    "ROSTER VALIDATION ERROR:",
                    e
                )

                # GAME STATISTICS

        games = get_game_stats(
            matched_player["full_name"]
            if matched_player else player_name,
            season,
            season_type
        )

        # RESTORE TEAM INFORMATION FROM GAME LOGS

        if not selected_season_teams and games:

            discovered_teams = {}

            for game in games:

                team_id = game.get("TEAM_ID")
                abbreviation = game.get("TEAM_ABBREVIATION")
                team_name = game.get("TEAM_NAME")

                if not team_id or not abbreviation:
                    continue

                discovered_teams[team_id] = {
                    "team_id": team_id,
                    "abbreviation": abbreviation,
                    "name": team_name or abbreviation,
                    "logo": (
                        "https://cdn.nba.com/logos/nba/"
                        f"{team_id}/primary/L/logo.svg"
                    )
                }

            selected_season_teams = list(
                discovered_teams.values()
            )

        averages = None

                # SEASON AVERAGES

        if games:

            import math

            total_games = len(games)

            def safe_total(key):

                values = []

                for game in games:

                    try:
                        value = float(game.get(key))

                        if not math.isfinite(value):
                            return None

                        values.append(value)

                    except (TypeError, ValueError):
                        return None

                return sum(values) if values else None

            def safe_average(key):

                total = safe_total(key)

                if total is None:
                    return None

                return round(total / total_games, 1)

            def safe_percentage(made, attempted):

                if made is None or attempted is None:
                    return None

                if attempted <= 0:
                    return None

                return round(made / attempted * 100, 1)

            fgm = safe_total("FGM")
            fga = safe_total("FGA")

            fg3m = safe_total("FG3M")
            fg3a = safe_total("FG3A")

            ftm = safe_total("FTM")
            fta = safe_total("FTA")

            pts = safe_total("PTS")

            efg_pct = None
            ts_pct = None

            if (
                fgm is not None
                and fg3m is not None
                and fga is not None
                and fga > 0
            ):

                efg_pct = round(
                    (fgm + 0.5 * fg3m) / fga * 100,
                    1
                )

            if (
                pts is not None
                and fga is not None
                and fta is not None
            ):

                denominator = 2 * (fga + 0.44 * fta)

                if denominator > 0:

                    ts_pct = round(
                        pts / denominator * 100,
                        1
                    )

            averages = {

                "GP": total_games,

                "MPG": safe_average("MIN"),
                "PPG": safe_average("PTS"),
                "RPG": safe_average("REB"),
                "APG": safe_average("AST"),

                "SPG": safe_average("STL"),
                "BPG": safe_average("BLK"),

                "ORPG": safe_average("OREB"),
                "DRPG": safe_average("DREB"),

                "TPG": safe_average("TOV"),
                "PFPG": safe_average("PF"),

                "PLUS_MINUS": safe_average("PLUS_MINUS"),

                "FGM": safe_average("FGM"),
                "FGA": safe_average("FGA"),

                "FG3M": safe_average("FG3M"),
                "FG3A": safe_average("FG3A"),

                "FTM": safe_average("FTM"),
                "FTA": safe_average("FTA"),

                "FG_PCT": safe_percentage(fgm, fga),

                "FG3_PCT": safe_percentage(fg3m, fg3a),

                "FT_PCT": safe_percentage(ftm, fta),

                "EFG_PCT": efg_pct,
                "TS_PCT": ts_pct

            }

            for key in [

                "MIN", "PTS", "REB", "AST",
                "OREB", "DREB", "STL", "BLK",
                "TOV", "PF", "PLUS_MINUS",
                "FGM", "FGA", "FG3M", "FG3A",
                "FTM", "FTA"

            ]:

                averages[f"{key}_TOTAL"] = safe_total(key)

        # RENDER PLAYER PROFILE

        return render_template(
            "player.html",
            player=player,
            games=games,
            season=season,
            seasons=seasons,
            averages=averages,
            season_type=season_type,
            headshot=headshot,
            age=age,
            career_seasons=career_seasons,
            career_averages=career_averages,
            chart_data=prepare_chart_data(career_seasons),
            selected_season_teams=selected_season_teams,
nba_id=nba_id
        )

    except requests.exceptions.RequestException as e:

        print("PLAYER API ERROR:", e)

        return "Unable to retrieve player information.", 502

# ========================================
# DATABASE STATUS
# ========================================

@app.route("/api/cache-status")
def cache_status():

    return jsonify(get_cache_statistics())

from home_routes import home_api

app.register_blueprint(home_api)
app.register_blueprint(players_api)

if __name__ == "__main__":
    app.run(debug=False)