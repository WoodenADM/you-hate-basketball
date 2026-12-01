
import json
import unicodedata

from pathlib import Path
from flask import Blueprint, request, jsonify
from nba_api.stats.static import players

players_api = Blueprint("players_api", __name__)

PLAYERS_PER_PAGE = 24

BASE_DIR = Path(__file__).resolve().parent

ERA_DATA_FILE = BASE_DIR / "data" / "player_eras.json"

ERAS = {
    "1940s-1950s": (1946, 1959),
    "1960s": (1960, 1969),
    "1970s": (1970, 1979),
    "1980s": (1980, 1989),
    "1990s": (1990, 1999),
    "2000s": (2000, 2009),
    "2010s": (2010, 2019),
    "2020s": (2020, 2029)
}


def normalize_name(value):

    value = unicodedata.normalize(
        "NFKD",
        str(value or "")
    )

    return "".join(
        character for character in value
        if not unicodedata.combining(character)
    ).casefold().strip()


def load_era_data():

    try:

        with open(
            ERA_DATA_FILE,
            "r",
            encoding="utf-8"
        ) as file:

            data = json.load(file)

        historical_players = data.get("players", {})

        print(
            f"Loaded {len(historical_players)} "
            "historical player records."
        )

        return historical_players

    except (OSError, ValueError) as error:

        print("ERA DATA ERROR:", error)

        return {}


HISTORICAL_PLAYERS = load_era_data()


def get_all_players():

    directory = []

    for player in players.get_players():

        nba_id = player["id"]

        historical = HISTORICAL_PLAYERS.get(
            str(nba_id),
            {}
        )

        directory.append({

            "nba_id": nba_id,

            "full_name": player["full_name"],

            "first_name": player["first_name"],

            "last_name": player["last_name"],

            "is_active": player["is_active"],

            "from_year": historical.get("from_year"),

            "to_year": historical.get("to_year"),

            "headshot": (
                "https://cdn.nba.com/headshots/"
                f"nba/latest/1040x760/{nba_id}.png"
            )

        })

    return directory


ALL_PLAYERS = get_all_players()


def belongs_to_era(player, era):

    if era not in ERAS:

        return True

    from_year = player.get("from_year")
    to_year = player.get("to_year")

    if from_year is None or to_year is None:

        return False

    start, end = ERAS[era]

    return from_year <= end and to_year >= start


@players_api.route("/api/eras")
def get_eras():

    if not HISTORICAL_PLAYERS:

        return jsonify({
            "error": "Historical player data unavailable."
        }), 503

    results = []

    for era, (start, end) in ERAS.items():

        count = sum(
            1 for player in ALL_PLAYERS
            if belongs_to_era(player, era)
        )

        results.append({

            "era": era,
            "start": start,
            "end": end,
            "count": count

        })

    return jsonify({

        "eras": results,

        "total_players": len(ALL_PLAYERS),

        "historical_records": len(HISTORICAL_PLAYERS)

    })


@players_api.route("/api/directory")
def get_directory():

    letter = request.args.get(
        "letter", "ALL"
    ).upper()

    status = request.args.get(
        "status", "all"
    ).lower()

    sort = request.args.get(
        "sort", "asc"
    ).lower()

    era = request.args.get(
        "era", "all"
    ).lower()

    search = normalize_name(
        request.args.get("search", "")
    )

    try:

        page = max(
            1,
            int(request.args.get("page", 1))
        )

    except (ValueError, TypeError):

        page = 1

    if letter not in (
        ["ALL"] + list("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    ):

        letter = "ALL"

    if status not in ["all", "active", "retired"]:

        status = "all"

    if sort not in ["asc", "desc"]:

        sort = "asc"

    if era != "all" and era not in ERAS:

        return jsonify({
            "error": "Invalid NBA era."
        }), 400

    if era != "all" and not HISTORICAL_PLAYERS:

        return jsonify({
            "error": "Historical player data unavailable."
        }), 503

    filtered_players = list(ALL_PLAYERS)

    # Filter by historical era.

    if era != "all":

        filtered_players = [

            player for player in filtered_players

            if belongs_to_era(player, era)

        ]

    # Filter by player name.

    if search:

        filtered_players = [

            player for player in filtered_players

            if search in normalize_name(
                player["full_name"]
            )

        ]

    # Calculate player counts.

    counts = {

        "all": len(filtered_players),

        "active": sum(
            1 for player in filtered_players
            if player["is_active"]
        ),

        "retired": sum(
            1 for player in filtered_players
            if not player["is_active"]
        )

    }

    # Filter active and retired players.

    if status == "active":

        filtered_players = [

            player for player in filtered_players

            if player["is_active"]

        ]

    elif status == "retired":

        filtered_players = [

            player for player in filtered_players

            if not player["is_active"]

        ]

    # Calculate alphabetical counts.

    letter_counts = {
        character: 0
        for character in "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
    }

    letter_counts["ALL"] = len(filtered_players)

    for player in filtered_players:

        last_name = normalize_name(
            player["last_name"]
        )

        if last_name:

            initial = last_name[0].upper()

            if initial in letter_counts:

                letter_counts[initial] += 1

    # Filter by last-name initial.

    if letter != "ALL":

        filtered_players = [

            player for player in filtered_players

            if normalize_name(
                player["last_name"]
            ).startswith(letter.lower())

        ]

    # Alphabetical sorting.

    filtered_players.sort(

        key=lambda player: (

            normalize_name(player["last_name"]),

            normalize_name(player["first_name"]),

            player["nba_id"]

        ),

        reverse=(sort == "desc")

    )

    # Pagination.

    total = len(filtered_players)

    total_pages = max(
        1,
        (total + PLAYERS_PER_PAGE - 1)
        // PLAYERS_PER_PAGE
    )

    page = min(page, total_pages)

    start = (page - 1) * PLAYERS_PER_PAGE

    end = start + PLAYERS_PER_PAGE

    return jsonify({

        "players": filtered_players[start:end],

        "total": total,

        "page": page,

        "total_pages": total_pages,

        "per_page": PLAYERS_PER_PAGE,

        "letter": letter,

        "letter_counts": letter_counts,

        "status": status,

        "sort": sort,

        "counts": counts,

        "era": era,

        "era_years": ERAS.get(era),

        "search": search

    })
