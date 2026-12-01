
import os
import requests

print("\n=== RENDER API CONNECTIVITY TEST ===", flush=True)

api_key = os.getenv("BALLDONTLIE_API_KEY")

if not api_key:
    print("FAILED: API key missing", flush=True)

else:
    try:
        response = requests.get(
            "https://api.balldontlie.io/v1/stats",
            headers={"Authorization": api_key},
            params={
                "player_ids[]": 115,
                "seasons[]": 2023,
                "postseason": "false",
                "per_page": 1
            },
            timeout=15
        )

        print("STATUS CODE:", response.status_code, flush=True)

        if response.status_code == 200:
            records = response.json().get("data", [])

            if records:
                game = records[0]

                print("SUCCESS: BALLDONTLIE CONNECTED", flush=True)
                print("PLAYER: Stephen Curry", flush=True)
                print("DATE:", game["game"]["date"], flush=True)
                print("POINTS:", game["pts"], flush=True)
                print("REBOUNDS:", game["reb"], flush=True)
                print("ASSISTS:", game["ast"], flush=True)
            else:
                print("CONNECTED BUT NO DATA RETURNED", flush=True)

        else:
            print("FAILED: API returned an error", flush=True)

    except Exception as error:
        print("FAILED:", type(error).__name__, flush=True)

print("=== RENDER API TEST COMPLETE ===\n", flush=True)
