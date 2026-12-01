
from flask import Blueprint, jsonify, request, render_template
from datetime import date, datetime
from zoneinfo import ZoneInfo
from threading import Lock
from time import monotonic
from concurrent.futures import ThreadPoolExecutor

from nba_api.live.nba.endpoints import scoreboard, boxscore
from nba_api.stats.endpoints import scoreboardv3


home_api = Blueprint("home_api", __name__)

CACHE = {}
CACHE_LOCK = Lock()

LEADER_CATEGORIES = [
    ("Points", "points"),
    ("Rebounds", "reboundsTotal"),
    ("Assists", "assists"),
    ("Blocks", "blocks"),
    ("Steals", "steals"),
    ("Three-Pointers", "threePointersMade")
]


# =========================================
# DATE AND CACHE HELPERS
# =========================================

def nba_today():
    try:
        return datetime.now(
            ZoneInfo("America/New_York")
        ).date()
    except Exception:
        return date.today()


def cached_data(key, ttl, loader):

    with CACHE_LOCK:
        entry = CACHE.get(key)

        if entry and monotonic() - entry[0] < ttl:
            return entry[1]

    data = loader()

    with CACHE_LOCK:

        if len(CACHE) >= 300:
            oldest = min(
                CACHE,
                key=lambda k: CACHE[k][0]
            )
            CACHE.pop(oldest, None)

        CACHE[key] = (monotonic(), data)

    return data


# =========================================
# SCOREBOARD
# =========================================

def get_raw_games(selected_date):

    date_key = selected_date.isoformat()

    def load():

        if selected_date == nba_today():

            try:

                data = scoreboard.ScoreBoard(
                    timeout=15
                ).get_dict()["scoreboard"]

                if data.get("gameDate") == date_key:

                    return data["games"]

            except Exception as error:

                print("LIVE SCOREBOARD ERROR:", error)

        return scoreboardv3.ScoreboardV3(
            game_date=date_key,
            timeout=15
        ).get_dict()["scoreboard"]["games"]

    return cached_data(
        ("scoreboard", date_key),
        10 if selected_date == nba_today() else 300,
        load
    )


def format_team(team, status):

    team_id = team.get("teamId")

    return {
        "id": team_id,
        "city": team.get("teamCity") or "",
        "name": team.get("teamName") or "",
        "abbreviation": team.get("teamTricode") or "",
        "score": team.get("score") if status in (2, 3) else None,
        "wins": team.get("wins"),
        "losses": team.get("losses"),
        "logo": (
            f"https://cdn.nba.com/logos/nba/"
            f"{team_id}/global/L/logo.svg"
        ) if team_id else None
    }


def format_game(game):

    status = int(game.get("gameStatus") or 1)

    status_text = game.get(
        "gameStatusText"
    ) or "Scheduled"

    start_time = (
        game.get("gameTimeUTC")
        or game.get("gameDateTimeUTC")
    )

    if unavailable_game(status_text):
        start_time = None

    return {
        "id": str(game.get("gameId", "")),
        "status": status,
        "status_text": status_text,
        "start_time": start_time,
        "period": game.get("period"),
        "game_clock": game.get("gameClock"),
        "away": format_team(
            game.get("awayTeam") or {},
            status
        ),
        "home": format_team(
            game.get("homeTeam") or {},
            status
        )
    }


def unavailable_game(status):

    return any(
        word in status.lower()
        for word in (
            "postponed",
            "cancel",
            "suspended"
        )
    )


def get_games(selected_date):

    games = [
        format_game(game)
        for game in get_raw_games(selected_date)
    ]

    if selected_date == nba_today():

        def synchronize_game(game):

            if game["status"] == 3:
                return game

            if unavailable_game(game["status_text"]):
                return game

            if not valid_game_id(game["id"]):
                return game

            # Skip upcoming games that have not reached
            # their scheduled starting time.

            if game["status"] == 1:

                try:

                    start_time = datetime.fromisoformat(
                        game["start_time"].replace(
                            "Z", "+00:00"
                        )
                    )

                    current_time = datetime.now(
                        ZoneInfo("UTC")
                    )

                    if current_time < start_time:
                        return game

                except (ValueError, TypeError, AttributeError):
                    return game

            try:

                live_game = get_box_score(game["id"])

                live_status = int(
                    live_game.get("gameStatus") or 1
                )

                if live_status not in (2, 3):
                    return game

                game["status"] = live_status

                game["status_text"] = (
                    live_game.get("gameStatusText")
                    or game["status_text"]
                )

                game["period"] = live_game.get(
                    "period",
                    game["period"]
                )

                game["game_clock"] = live_game.get(
                    "gameClock",
                    game["game_clock"]
                )

                away_team = live_game.get("awayTeam") or {}

                home_team = live_game.get("homeTeam") or {}

                game["away"]["score"] = away_team.get(
                    "score",
                    game["away"]["score"]
                )

                game["home"]["score"] = home_team.get(
                    "score",
                    game["home"]["score"]
                )

                print(
                    "LIVE SCOREBOARD SYNCHRONIZED:",
                    game["away"]["abbreviation"],
                    game["away"]["score"],
                    game["home"]["abbreviation"],
                    game["home"]["score"],
                    game["game_clock"]
                )

            except Exception as error:

                print(
                    "LIVE SYNCHRONIZATION ERROR:",
                    error
                )

            return game

        with ThreadPoolExecutor(max_workers=3) as executor:

            games = list(
                executor.map(
                    synchronize_game,
                    games
                )
            )

    return sorted(
        games,
        key=lambda game: game.get("start_time") or ""
    )


# =========================================
# FEATURED MATCHUP RATING
# =========================================

def winning_percentage(team):

    wins = team.get("wins")
    losses = team.get("losses")

    if wins is None or losses is None:
        return None

    wins = int(wins)
    losses = int(losses)

    if wins + losses == 0:
        return None

    return wins / (wins + losses)


def matchup_rating(game):

    away = winning_percentage(game["away"])
    home = winning_percentage(game["home"])

    if away is None or home is None:
        return None

    quality = (away + home) / 2

    balance = 1 - abs(away - home)

    return round(
        100 * (
            0.60 * quality
            + 0.40 * balance
        ),
        2
    )


def choose_featured_game(games):

    candidates = [
        game for game in games
        if not unavailable_game(game["status_text"])
    ]

    if not candidates:
        return None

    for game in candidates:
        game["matchup_rating"] = matchup_rating(game)

    rated = [
        game for game in candidates
        if game["matchup_rating"] is not None
    ]

    if not rated:
        return candidates[0]

    return max(
        rated,
        key=lambda game: game["matchup_rating"]
    )


# =========================================
# BOX SCORE DATA
# =========================================

def get_box_score(game_id):

    def load():

        return boxscore.BoxScore(
            game_id=game_id,
            timeout=15
        ).get_dict()["game"]

    return cached_data(
        ("boxscore", game_id),
        25,
        load
    )


def valid_game_id(game_id):

    return (
        len(game_id) == 10
        and game_id.isdigit()
    )


# =========================================
# DAILY STAT LEADERS
# =========================================

def calculate_daily_leaders(games):

    eligible = [
        game for game in games
        if game["status"] in (2, 3)
        and valid_game_id(game["id"])
    ]

    leaders = {
        category: None
        for category, stat in LEADER_CATEGORIES
    }

    failed_games = []

    def load_game(game):

        try:
            return game["id"], get_box_score(game["id"])
        except Exception as error:
            print("LEADER BOX SCORE ERROR:", error)
            return game["id"], None

    with ThreadPoolExecutor(max_workers=3) as executor:

        results = list(
            executor.map(load_game, eligible)
        )

    for game_id, game_data in results:

        if game_data is None:
            failed_games.append(game_id)
            continue

        for side in ("awayTeam", "homeTeam"):

            team = game_data.get(side) or {}

            for player in team.get("players", []):

                if str(player.get("played")) != "1":
                    continue

                stats = player.get("statistics") or {}

                player_id = player.get("personId")

                if not player_id:
                    continue

                name = (
                    player.get("name")
                    or (
                        f"{player.get('firstName', '')} "
                        f"{player.get('familyName', '')}"
                    ).strip()
                )

                for category, stat in LEADER_CATEGORIES:

                    value = stats.get(stat)

                    if value is None:
                        continue

                    current = leaders[category]

                    if current is None or value > current["value"]:

                        leaders[category] = {
                            "category": category,
                            "name": name,
                            "nba_id": player_id,
                            "team": team.get("teamTricode"),
                            "value": value,
                            "game_id": game_id,
                            "headshot": (
                                "https://cdn.nba.com/headshots/"
                                f"nba/latest/1040x760/{player_id}.png"
                            )
                        }

    return {
        "leaders": leaders,
        "games_started": len(eligible),
        "games_loaded": len(eligible) - len(failed_games),
        "partial": bool(failed_games)
    }


# =========================================
# API ROUTES
# =========================================

@home_api.route("/api/home/scoreboard")
def home_scoreboard():

    today = nba_today()

    try:
        selected = date.fromisoformat(
            request.args.get("date", today.isoformat())
        )
    except ValueError:
        return jsonify({"error": "Invalid date"}), 400

    try:

        games = get_games(selected)

        featured = choose_featured_game(games)

        return jsonify({
            "date": selected.isoformat(),
            "today": today.isoformat(),
            "games": games,
            "featured": featured
        })

    except Exception as error:

        print("HOME SCOREBOARD ERROR:", repr(error))

        return jsonify({
            "error": "NBA scoreboard temporarily unavailable."
        }), 502


@home_api.route("/api/home/leaders")
def home_leaders():

    try:

        selected = date.fromisoformat(
            request.args.get(
                "date",
                nba_today().isoformat()
            )
        )

    except ValueError:
        return jsonify({"error": "Invalid date"}), 400

    try:

        games = get_games(selected)

        result = cached_data(
            ("leaders", selected.isoformat()),
            25,
            lambda: calculate_daily_leaders(games)
        )

        return jsonify({
            "date": selected.isoformat(),
            **result
        })

    except Exception as error:

        print("DAILY LEADERS ERROR:", repr(error))

        return jsonify({
            "error": "Daily leaders temporarily unavailable."
        }), 502


@home_api.route("/api/home/game/<game_id>")
def game_box_score(game_id):

    if not valid_game_id(game_id):
        return jsonify({"error": "Invalid game ID"}), 400

    try:
        return jsonify(get_box_score(game_id))

    except Exception as error:

        print("BOX SCORE ERROR:", repr(error))

        return jsonify({
            "error": "Box score temporarily unavailable."
        }), 502


@home_api.route("/game/<game_id>")
def game_page(game_id):

    if not valid_game_id(game_id):
        return "Invalid game ID", 400

    return render_template(
        "game.html",
        game_id=game_id
    )
