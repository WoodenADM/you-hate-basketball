import requests

nba_id = 2544

seasons = [
    ("2007-08", 1610612739),
    ("2012-13", 1610612748),
    ("2017-18", 1610612739),
    ("2018-19", 1610612747),
    ("2023-24", 1610612747)
]

for season, team_id in seasons:

    year = int(season[:4])

    for test_year in [year, year + 1]:

        url = (
            "https://ak-static.cms.nba.com/"
            "wp-content/uploads/headshots/nba/"
            f"{team_id}/{test_year}/260x190/"
            f"{nba_id}.png"
        )

        try:

            response = requests.get(url, timeout=10)

            if (
                response.status_code == 200
                and response.headers.get(
                    "Content-Type", ""
                ).startswith("image/")
            ):

                filename = (
                    f"lebron_{season}_{test_year}.png"
                )

                with open(filename, "wb") as file:
                    file.write(response.content)

                print(f"{season} | {test_year}: AVAILABLE")

            else:

                print(
                    f"{season} | {test_year}: "
                    f"UNAVAILABLE ({response.status_code})"
                )

        except requests.exceptions.RequestException:

            print(f"{season} | {test_year}: FAILED")