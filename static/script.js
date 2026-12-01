
const playerInput = document.getElementById("playerInput");
const searchButton = document.getElementById("searchButton");
const searchResult = document.getElementById("searchResult");

let searchTimer = null;
let searchController = null;

function cancelSearch() {
    clearTimeout(searchTimer);
    searchController?.abort();
    searchController = null;
}

async function searchPlayer() {

    cancelSearch();

    const playerName = playerInput.value.trim();

    if (playerName.length < 2) {
        searchResult.replaceChildren();
        return;
    }

    const controller = new AbortController();
    searchController = controller;

    
searchResult.innerHTML = `
    <div class="basketball-loader" role="status">
        <div class="loader-court" aria-hidden="true">

            <svg class="loader-basketball"
                 viewBox="0 0 40 40">

                <circle cx="20" cy="20" r="18.5"
                        fill="#E85D04"
                        stroke="#171717"
                        stroke-width="2"/>

                <path d="M20 2V38
                         M2 20H38
                         M7 7Q29 20 7 33
                         M33 7Q11 20 33 33"
                      fill="none"
                      stroke="#171717"
                      stroke-width="1.8"/>

            </svg>

            <div class="loader-shadow"></div>

        </div>

        <div class="loader-text">
            SCOUTING PLAYERS...
        </div>
    </div>
`;


    try {

        const response = await fetch(
            "/api/players?search=" +
            encodeURIComponent(playerName),
            {
                signal: controller.signal
            }
        );

        const result = await response.json();

        if (
            controller.signal.aborted ||
            playerInput.value.trim() !== playerName
        ) {
            return;
        }

        if (!response.ok) {
            searchResult.textContent =
                result.error || "Search failed.";
            return;
        }

        if (!result.data || result.data.length === 0) {
            searchResult.textContent = "No players found.";
            return;
        }

        searchResult.replaceChildren();

        result.data.forEach((player, index) => {

            const card = document.createElement("div");

            card.className = "player-card live-search-card";

            card.style.animationDelay =
                `${Math.min(index, 8) * 50}ms`;

            const details = [
                ["Team", player.team?.full_name],
                ["Position", player.position],
                ["Height", player.height],
                ["Weight", player.weight ? player.weight + " lbs" : ""],
                ["Jersey Number", player.jersey_number],
                ["College", player.college],
                ["Draft Year", player.draft_year]
            ];

            const name = document.createElement("h2");

            name.textContent =
                player.first_name + " " + player.last_name;

            card.appendChild(name);

            details.forEach(([label, value]) => {

                const paragraph = document.createElement("p");

                paragraph.textContent =
                    label + ": " + (value ?? "N/A");

                card.appendChild(paragraph);

            });

            const profileButton = document.createElement("a");

            profileButton.textContent = "View Profile";
            profileButton.href = "/player/" + player.id;
            profileButton.className = "profile-button";

            card.appendChild(profileButton);

            searchResult.appendChild(card);

        });

    } catch (error) {

        if (controller.signal.aborted) {
            return;
        }

        searchResult.textContent =
            "Unable to retrieve player information.";

        console.error(error);

    } finally {

        if (searchController === controller) {
            searchController = null;
        }

    }
}

// Automatically search while typing

playerInput.addEventListener("input", () => {

    cancelSearch();

    searchResult.replaceChildren();

    if (playerInput.value.trim().length < 2) {
        return;
    }

    searchTimer = setTimeout(() => {

        searchPlayer();

    }, 500);

});

// Manual search button

searchButton.addEventListener("click", searchPlayer);

// Enter and Escape keys

playerInput.addEventListener("keydown", event => {

    if (event.key === "Enter") {

        event.preventDefault();

        searchPlayer();

    }

    if (event.key === "Escape") {

        cancelSearch();

        searchResult.replaceChildren();

    }

});
