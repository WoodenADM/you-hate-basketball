
from nba_api.stats.static import players
from nba_api.stats.endpoints import playergamelog

player = players.find_players_by_full_name("Stephen Curry")[0]

print("Player:", player["full_name"])
print("NBA ID:", player["id"])

game_log = playergamelog.PlayerGameLog(
    player_id=player["id"],
    season="2026-27",
    timeout=30
)

games = game_log.get_data_frames()[0]

print(games[[
    "GAME_DATE",
    "MATCHUP",
    "PTS",
    "REB",
    "AST",
    "STL",
    "BLK"
]].head(5))
