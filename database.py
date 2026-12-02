
import sqlite3
import json
import time

from pathlib import Path
from contextlib import closing


# ========================================
# DATABASE CONFIGURATION
# ========================================

DATABASE_PATH = Path(__file__).resolve().parent / "basketball.db"

PLAYER_CACHE_TTL = 24 * 60 * 60

CAREER_CACHE_TTL = 6 * 60 * 60

CURRENT_GAME_CACHE_TTL = 60 * 60

HISTORICAL_GAME_CACHE_TTL = 30 * 24 * 60 * 60

CURRENT_ROSTER_CACHE_TTL = 6 * 60 * 60

HISTORICAL_ROSTER_CACHE_TTL = 30 * 24 * 60 * 60


# ========================================
# DATABASE CONNECTION
# ========================================

def get_connection():

    connection = sqlite3.connect(
        DATABASE_PATH,
        timeout=10
    )

    connection.row_factory = sqlite3.Row

    return connection


# ========================================
# INITIALIZE DATABASE
# ========================================

def initialize_database():

    with closing(get_connection()) as connection:

        connection.execute("PRAGMA journal_mode=WAL")

        connection.execute("""

            CREATE TABLE IF NOT EXISTS player_cache (

                player_id INTEGER PRIMARY KEY,
                player_data TEXT NOT NULL,
                updated_at REAL NOT NULL

            )

        """)

        connection.execute("""

            CREATE TABLE IF NOT EXISTS player_id_mapping (

                nba_id INTEGER PRIMARY KEY,
                player_id INTEGER NOT NULL

            )

        """)

        connection.execute("""

            CREATE TABLE IF NOT EXISTS career_stats_cache (

                nba_id INTEGER PRIMARY KEY,
                stats_data TEXT NOT NULL,
                updated_at REAL NOT NULL

            )

        """)

        connection.execute("""

            CREATE TABLE IF NOT EXISTS game_stats_cache (

                nba_id INTEGER NOT NULL,
                season TEXT NOT NULL,
                season_type TEXT NOT NULL,
                game_data TEXT NOT NULL,
                updated_at REAL NOT NULL,

                PRIMARY KEY (
                    nba_id,
                    season,
                    season_type
                )

            )

        """)

        connection.execute("""

            CREATE TABLE IF NOT EXISTS team_roster_cache (

                team_id INTEGER NOT NULL,
                season TEXT NOT NULL,
                roster_data TEXT NOT NULL,
                updated_at REAL NOT NULL,

                PRIMARY KEY (
                    team_id,
                    season
                )

            )

        """)

        connection.commit()

    print("DATABASE READY:", DATABASE_PATH)


# ========================================
# SAVE PLAYER INFORMATION
# ========================================

def save_player(player, nba_id=None):

    player_id = int(player["id"])

    with closing(get_connection()) as connection:

        connection.execute("""

            INSERT INTO player_cache (
                player_id,
                player_data,
                updated_at
            )

            VALUES (?, ?, ?)

            ON CONFLICT(player_id) DO UPDATE SET

                player_data = excluded.player_data,
                updated_at = excluded.updated_at

        """, (

            player_id,
            json.dumps(player),
            time.time()

        ))

        if nba_id is not None:

            connection.execute("""

                INSERT INTO player_id_mapping (
                    nba_id,
                    player_id
                )

                VALUES (?, ?)

                ON CONFLICT(nba_id) DO UPDATE SET

                    player_id = excluded.player_id

            """, (

                int(nba_id),
                player_id

            ))

        connection.commit()

    print("SQLITE PLAYER SAVED:", player_id)


# ========================================
# LOAD PLAYER INFORMATION
# ========================================

def load_player(player_id, allow_expired=False):

    with closing(get_connection()) as connection:

        row = connection.execute("""

            SELECT player_data, updated_at

            FROM player_cache

            WHERE player_id = ?

        """, (int(player_id),)).fetchone()

    if row is None:
        return None

    cache_age = time.time() - row["updated_at"]

    if cache_age > PLAYER_CACHE_TTL:

        if not allow_expired:
            return None

        print(
            "SQLITE EXPIRED CACHE FALLBACK:",
            player_id
        )

    else:

        print(
            "SQLITE PLAYER CACHE HIT:",
            player_id
        )

    return json.loads(row["player_data"])


# ========================================
# LOAD PLAYER ID MAPPING
# ========================================

def load_player_mapping(nba_id):

    with closing(get_connection()) as connection:

        row = connection.execute("""

            SELECT player_id

            FROM player_id_mapping

            WHERE nba_id = ?

        """, (int(nba_id),)).fetchone()

    if row is None:
        return None

    print(
        "SQLITE ID MAPPING HIT:",
        nba_id,
        "->",
        row["player_id"]
    )

    return row["player_id"]


# ========================================
# SAVE CAREER STATISTICS
# ========================================

def save_career_stats(nba_id, stats_data):

    with closing(get_connection()) as connection:

        connection.execute("""

            INSERT INTO career_stats_cache (
                nba_id,
                stats_data,
                updated_at
            )

            VALUES (?, ?, ?)

            ON CONFLICT(nba_id) DO UPDATE SET

                stats_data = excluded.stats_data,
                updated_at = excluded.updated_at

        """, (

            int(nba_id),
            json.dumps(stats_data, allow_nan=False),
            time.time()

        ))

        connection.commit()

    print(
        "SQLITE CAREER STATS SAVED:",
        nba_id
    )


# ========================================
# LOAD CAREER STATISTICS
# ========================================

def load_career_stats(nba_id, allow_expired=False):

    with closing(get_connection()) as connection:

        row = connection.execute("""

            SELECT stats_data, updated_at

            FROM career_stats_cache

            WHERE nba_id = ?

        """, (int(nba_id),)).fetchone()

    if row is None:
        return None

    cache_age = time.time() - row["updated_at"]

    if cache_age > CAREER_CACHE_TTL:

        if not allow_expired:
            return None

        print(
            "SQLITE CAREER STATS FALLBACK:",
            nba_id
        )

    else:

        print(
            "SQLITE CAREER STATS CACHE HIT:",
            nba_id
        )

    return json.loads(row["stats_data"])


# ========================================
# SAVE GAME STATISTICS
# ========================================

def save_game_stats(nba_id, season, season_type, games):

    with closing(get_connection()) as connection:

        connection.execute("""

            INSERT INTO game_stats_cache (
                nba_id,
                season,
                season_type,
                game_data,
                updated_at
            )

            VALUES (?, ?, ?, ?, ?)

            ON CONFLICT(
                nba_id,
                season,
                season_type
            )

            DO UPDATE SET

                game_data = excluded.game_data,
                updated_at = excluded.updated_at

        """, (

            int(nba_id),
            season,
            season_type,
            json.dumps(games, allow_nan=False),
            time.time()

        ))

        connection.commit()

    print(
        "SQLITE GAME STATS SAVED:",
        nba_id,
        season,
        season_type
    )


# ========================================
# LOAD GAME STATISTICS
# ========================================

def load_game_stats(
    nba_id,
    season,
    season_type,
    current_season,
    allow_expired=False
):

    with closing(get_connection()) as connection:

        row = connection.execute("""

            SELECT game_data, updated_at

            FROM game_stats_cache

            WHERE nba_id = ?

            AND season = ?

            AND season_type = ?

        """, (

            int(nba_id),
            season,
            season_type

        )).fetchone()

    if row is None:
        return None

    cache_age = time.time() - row["updated_at"]

    cache_ttl = (

        CURRENT_GAME_CACHE_TTL

        if season == current_season

        else HISTORICAL_GAME_CACHE_TTL

    )

    if cache_age > cache_ttl:

        if not allow_expired:
            return None

        print(
            "SQLITE GAME STATS FALLBACK:",
            nba_id,
            season,
            season_type
        )

    else:

        print(
            "SQLITE GAME STATS CACHE HIT:",
            nba_id,
            season,
            season_type
        )

    return json.loads(row["game_data"])


# ========================================
# SAVE TEAM ROSTER
# ========================================

def save_team_roster(team_id, season, roster):

    with closing(get_connection()) as connection:

        connection.execute("""

            INSERT INTO team_roster_cache (
                team_id,
                season,
                roster_data,
                updated_at
            )

            VALUES (?, ?, ?, ?)

            ON CONFLICT(team_id, season)

            DO UPDATE SET

                roster_data = excluded.roster_data,
                updated_at = excluded.updated_at

        """, (

            int(team_id),
            season,
            json.dumps(roster, allow_nan=False),
            time.time()

        ))

        connection.commit()

    print(
        "SQLITE TEAM ROSTER SAVED:",
        team_id,
        season
    )


# ========================================
# LOAD TEAM ROSTER
# ========================================

def load_team_roster(
    team_id,
    season,
    current_season,
    allow_expired=False
):

    with closing(get_connection()) as connection:

        row = connection.execute("""

            SELECT roster_data, updated_at

            FROM team_roster_cache

            WHERE team_id = ?

            AND season = ?

        """, (

            int(team_id),
            season

        )).fetchone()

    if row is None:
        return None

    cache_age = time.time() - row["updated_at"]

    cache_ttl = (

        CURRENT_ROSTER_CACHE_TTL

        if season == current_season

        else HISTORICAL_ROSTER_CACHE_TTL

    )

    if cache_age > cache_ttl:

        if not allow_expired:
            return None

        print(
            "SQLITE TEAM ROSTER FALLBACK:",
            team_id,
            season
        )

    else:

        print(
            "SQLITE TEAM ROSTER CACHE HIT:",
            team_id,
            season
        )

    return json.loads(row["roster_data"])


# ========================================
# NBA PLAYER BIOGRAPHY CACHE
# ========================================

BIOGRAPHY_CACHE_TTL = 24 * 60 * 60


def initialize_biography_cache():

    with closing(get_connection()) as connection:

        connection.execute("""

            CREATE TABLE IF NOT EXISTS player_biography_cache (

                nba_id INTEGER PRIMARY KEY,
                biography_data TEXT NOT NULL,
                updated_at REAL NOT NULL

            )

        """)

        connection.commit()


# ========================================
# SAVE PLAYER BIOGRAPHY
# ========================================

def save_player_biography(nba_id, biography):

    with closing(get_connection()) as connection:

        connection.execute("""

            INSERT INTO player_biography_cache (
                nba_id,
                biography_data,
                updated_at
            )

            VALUES (?, ?, ?)

            ON CONFLICT(nba_id) DO UPDATE SET

                biography_data = excluded.biography_data,
                updated_at = excluded.updated_at

        """, (

            int(nba_id),
            json.dumps(biography, allow_nan=False),
            time.time()

        ))

        connection.commit()

    print("SQLITE BIOGRAPHY SAVED:", nba_id)


# ========================================
# LOAD PLAYER BIOGRAPHY
# ========================================

def load_player_biography(
    nba_id,
    allow_expired=False
):

    with closing(get_connection()) as connection:

        row = connection.execute("""

            SELECT biography_data, updated_at

            FROM player_biography_cache

            WHERE nba_id = ?

        """, (int(nba_id),)).fetchone()

    if row is None:
        return None

    cache_age = time.time() - row["updated_at"]

    if cache_age > BIOGRAPHY_CACHE_TTL:

        if not allow_expired:
            return None

        print(
            "SQLITE BIOGRAPHY FALLBACK:",
            nba_id
        )

    else:

        print(
            "SQLITE BIOGRAPHY CACHE HIT:",
            nba_id
        )

    return json.loads(row["biography_data"])


# ========================================
# DATABASE STATISTICS
# ========================================

def get_cache_statistics():

    with closing(get_connection()) as connection:

        player_count = connection.execute(
            "SELECT COUNT(*) FROM player_cache"
        ).fetchone()[0]

        mapping_count = connection.execute(
            "SELECT COUNT(*) FROM player_id_mapping"
        ).fetchone()[0]

        career_count = connection.execute(
            "SELECT COUNT(*) FROM career_stats_cache"
        ).fetchone()[0]

        game_count = connection.execute(
            "SELECT COUNT(*) FROM game_stats_cache"
        ).fetchone()[0]

        roster_count = connection.execute(
            "SELECT COUNT(*) FROM team_roster_cache"
        ).fetchone()[0]

        biography_count = connection.execute(
            "SELECT COUNT(*) FROM player_biography_cache"
        ).fetchone()[0]

    return {

        "cached_players": player_count,

        "player_id_mappings": mapping_count,

        "cached_career_stats": career_count,

        "cached_game_stats": game_count,

        "cached_team_rosters": roster_count,

        "cached_player_biographies": biography_count

    }

# ========================================
# BALLDONTLIE STATISTICS CACHE
# ========================================

BDL_CACHE_VERSION = 1

BDL_CAREER_CACHE_TTL = 6 * 60 * 60

BDL_HISTORICAL_CACHE_TTL = 30 * 24 * 60 * 60


def initialize_bdl_cache():

    with closing(get_connection()) as connection:

        connection.execute("""

            CREATE TABLE IF NOT EXISTS bdl_statistics_cache (

                cache_key TEXT PRIMARY KEY,
                stats_data TEXT NOT NULL,
                updated_at REAL NOT NULL

            )

        """)

        connection.commit()


def save_bdl_statistics(cache_key, data):

    initialize_bdl_cache()

    cache_key = f"v{BDL_CACHE_VERSION}:{cache_key}"

    with closing(get_connection()) as connection:

        connection.execute("""

            INSERT INTO bdl_statistics_cache (
                cache_key,
                stats_data,
                updated_at
            )

            VALUES (?, ?, ?)

            ON CONFLICT(cache_key) DO UPDATE SET

                stats_data = excluded.stats_data,
                updated_at = excluded.updated_at

        """, (

            cache_key,
            json.dumps(data, allow_nan=False),
            time.time()

        ))

        connection.commit()

    print("BDL CACHE SAVED:", cache_key)


def load_bdl_statistics(
    cache_key,
    ttl=BDL_CAREER_CACHE_TTL,
    allow_expired=False
):

    initialize_bdl_cache()

    cache_key = f"v{BDL_CACHE_VERSION}:{cache_key}"

    with closing(get_connection()) as connection:

        row = connection.execute("""

            SELECT stats_data, updated_at

            FROM bdl_statistics_cache

            WHERE cache_key = ?

        """, (cache_key,)).fetchone()

    if row is None:

        print("BDL CACHE MISS:", cache_key)

        return None

    age = time.time() - row["updated_at"]

    if age > ttl and not allow_expired:

        print("BDL CACHE EXPIRED:", cache_key)

        return None

    print("BDL CACHE HIT:", cache_key)

    return json.loads(row["stats_data"])
