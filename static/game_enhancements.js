
/* =========================================
   GAME PAGE ENHANCEMENTS
========================================= */

(() => {

    const gameContent = document.getElementById("gameContent");

    if (!gameContent) return;

    let sortSettings = {};
    let inactiveSettings = {};

    const leaderCategories = [
        ["Points", "points"],
        ["Rebounds", "reboundsTotal"],
        ["Assists", "assists"],
        ["Steals", "steals"],
        ["Blocks", "blocks"],
        ["Three-Pointers", "threePointersMade"]
    ];

    /* =====================================
       PLAYER PROFILE LINKING
    ===================================== */

    function normalizeName(name) {
        return String(name || "")
            .normalize("NFKD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");
    }

    async function openPlayerProfile(name, button) {

        if (button.disabled) return;

        button.disabled = true;

        try {

            const response = await fetch(
                `/api/players?search=${encodeURIComponent(name)}`
            );

            if (!response.ok) {
                throw new Error("Search unavailable");
            }

            const data = await response.json();

            const players = Array.isArray(data)
                ? data
                : data.data || data.players || [];

            const matches = players.filter(player => {

                const fullName = player.full_name ||
                    `${player.first_name || ""} ${player.last_name || ""}`;

                return normalizeName(fullName) ===
                    normalizeName(name);

            });

            if (matches.length !== 1 || !matches[0].id) {
                throw new Error("Player could not be matched");
            }

            window.location.href =
                `/player/${encodeURIComponent(matches[0].id)}`;

        } catch (error) {

            alert(
                "Unable to open this profile automatically. " +
                "Please search for " + name + " on the Search page."
            );

        } finally {

            button.disabled = false;

        }

    }

    gameContent.addEventListener("click", event => {

        const button = event.target.closest(
            "[data-game-player]"
        );

        if (button) {
            openPlayerProfile(
                button.dataset.gamePlayer,
                button
            );
        }

    });

    /* =====================================
       SHOOTING PERCENTAGES
    ===================================== */

    function shootingPercent(made, attempted) {

        if (
            made == null ||
            attempted == null ||
            Number(attempted) === 0
        ) {
            return "—";
        }

        return (
            Number(made) /
            Number(attempted) * 100
        ).toFixed(1) + "%";

    }

    /* =====================================
       ENHANCED PLAYER ROWS
    ===================================== */

    const originalPlayerRow = playerRow;

    playerRow = function(player) {

        const template = document.createElement("template");

        template.innerHTML =
            originalPlayerRow(player).trim();

        const row = template.content.firstElementChild;

        const name = (
            player.name ||
            `${player.firstName || ""} ${player.familyName || ""}`
        ).trim();

        const nameContainer = row.querySelector(
            ".game-player-name"
        );

        if (nameContainer) {

            const button = document.createElement("button");

            button.type = "button";
            button.className = "game-player-link";
            button.dataset.gamePlayer = name;

            while (nameContainer.firstChild) {
                button.appendChild(
                    nameContainer.firstChild
                );
            }

            nameContainer.appendChild(button);

        }

        if (String(player.played) === "1") {

            const stats = player.statistics || {};

            row.cells[9].textContent = shootingPercent(
                stats.fieldGoalsMade,
                stats.fieldGoalsAttempted
            );

            row.cells[11].textContent = shootingPercent(
                stats.threePointersMade,
                stats.threePointersAttempted
            );

            row.cells[13].textContent = shootingPercent(
                stats.freeThrowsMade,
                stats.freeThrowsAttempted
            );

        } else if (row.cells[1]) {

            row.cells[1].colSpan = 17;

            row.cells[1].textContent = (
                player.notPlayingReason ||
                "Did not play"
            ).replaceAll("_", " ");

        }

        return row.outerHTML;

    };

    /* =====================================
       TEAM TOTALS
    ===================================== */

    function teamTotals(team) {

        const s = team.statistics || {};

        return `
            <tr class="game-totals-row">

                <td>TEAM TOTALS</td>

                <td>${minutes(s.minutes)}</td>

                <td>${number(s.points ?? team.score)}</td>

                <td>${number(s.reboundsTotal)}</td>

                <td>${number(s.assists)}</td>

                <td>${number(s.steals)}</td>

                <td>${number(s.blocks)}</td>

                <td>${number(s.turnoversTotal)}</td>

                <td>${shooting(
                    s.fieldGoalsMade,
                    s.fieldGoalsAttempted
                )}</td>

                <td>${shootingPercent(
                    s.fieldGoalsMade,
                    s.fieldGoalsAttempted
                )}</td>

                <td>${shooting(
                    s.threePointersMade,
                    s.threePointersAttempted
                )}</td>

                <td>${shootingPercent(
                    s.threePointersMade,
                    s.threePointersAttempted
                )}</td>

                <td>${shooting(
                    s.freeThrowsMade,
                    s.freeThrowsAttempted
                )}</td>

                <td>${shootingPercent(
                    s.freeThrowsMade,
                    s.freeThrowsAttempted
                )}</td>

                <td>${number(s.reboundsOffensive)}</td>

                <td>${number(s.reboundsDefensive)}</td>

                <td>${number(s.foulsPersonal)}</td>

                <td>—</td>

            </tr>
        `;

    }

    /* =====================================
       SORTABLE STATISTICS
    ===================================== */

    function numericValue(value) {

        const text = value.trim();

        if (text === "—" || text === "") {
            return null;
        }

        if (text.includes(":")) {

            const parts = text.split(":").map(Number);

            return parts[0] * 60 + parts[1];

        }

        const result = parseFloat(
            text.replaceAll(",", "")
        );

        return Number.isFinite(result)
            ? result
            : null;

    }

    function sortTable(table, column, ascending) {

        const groups = table.querySelectorAll(
            "tbody.game-player-group"
        );

        groups.forEach(group => {

            const rows = Array.from(group.rows);

            rows.sort((a, b) => {

                if (column === 0) {

                    const result = a.cells[0].textContent
                        .trim()
                        .localeCompare(
                            b.cells[0].textContent.trim()
                        );

                    return ascending ? result : -result;

                }

                const av = numericValue(
                    a.cells[column].textContent
                );

                const bv = numericValue(
                    b.cells[column].textContent
                );

                if (av === null && bv === null) return 0;
                if (av === null) return 1;
                if (bv === null) return -1;

                return ascending ? av - bv : bv - av;

            });

            rows.forEach(row => group.appendChild(row));

        });

        table.querySelectorAll("thead th").forEach(
            (heading, index) => {

                heading.setAttribute(
                    "aria-sort",
                    index === column
                        ? ascending
                            ? "ascending"
                            : "descending"
                        : "none"
                );

            }
        );

    }

    /* =====================================
       ENHANCED TEAM TABLES
    ===================================== */

    teamTable = function(team) {

        const players = team.players || [];

        const teamId = String(team.teamId);

        const played = players.filter(
            p => String(p.played) === "1"
        );

        const starters = played.filter(
            p => String(p.starter) === "1"
        );

        const bench = played.filter(
            p => String(p.starter) !== "1"
        );

        const inactive = players.filter(
            p => String(p.played) !== "1"
        );

        const columns = [
            "Player", "MIN", "PTS", "REB", "AST",
            "STL", "BLK", "TO", "FG", "FG%",
            "3PT", "3PT%", "FT", "FT%",
            "OREB", "DREB", "PF", "+/-"
        ];

        const headings = columns.map(
            (label, index) => `
                <th aria-sort="none">
                    <button
                        type="button"
                        class="game-sort-button"
                        data-sort-column="${index}">
                        ${label}
                        <span>↕</span>
                    </button>
                </th>
            `
        ).join("");

        return `
            <section class="game-team-section"
                     data-team-id="${esc(teamId)}">

                <div class="game-team-heading">
                    ${logo(team)}
                    <h3>${esc(fullTeam(team))}</h3>
                </div>

                <div class="game-table-wrapper">

                    <table class="game-box-table">

                        <thead>
                            <tr>${headings}</tr>
                        </thead>

                        <tbody>
                            <tr class="game-group-row">
                                <td colspan="18">Starters</td>
                            </tr>
                        </tbody>

                        <tbody class="game-player-group">
                            ${starters.map(playerRow).join("")}
                        </tbody>

                        <tbody>
                            <tr class="game-group-row">
                                <td colspan="18">Bench</td>
                            </tr>
                        </tbody>

                        <tbody class="game-player-group">
                            ${bench.map(playerRow).join("")}
                        </tbody>

                        <tfoot>
                            ${teamTotals(team)}
                        </tfoot>

                    </table>

                </div>

                ${inactive.length ? `
                    <details
                        class="game-inactive-section"
                        ${inactiveSettings[teamId] ? "open" : ""}>

                        <summary>
                            Inactive / Did Not Play
                            (${inactive.length})
                        </summary>

                        <div class="game-table-wrapper">
                            <table class="game-box-table">
                                <tbody>
                                    ${inactive.map(playerRow).join("")}
                                </tbody>
                            </table>
                        </div>

                    </details>
                ` : ""}

            </section>
        `;

    };

    /* =====================================
       GAME LEADERS
    ===================================== */

    function renderGameLeaders(game) {

        const players = [];

        for (const team of [
            game.awayTeam || {},
            game.homeTeam || {}
        ]) {

            for (const player of team.players || []) {

                if (String(player.played) !== "1") {
                    continue;
                }

                players.push({
                    ...player,
                    team: team.teamTricode
                });

            }

        }

        if (!players.length) return "";

        const cards = leaderCategories.map(
            ([category, key]) => {

                const ranked = players.filter(
                    p => p.statistics?.[key] != null
                ).sort(
                    (a, b) =>
                        Number(b.statistics[key]) -
                        Number(a.statistics[key])
                );

                if (!ranked.length) return "";

                const player = ranked[0];

                const name = (
                    player.name ||
                    `${player.firstName || ""} ${player.familyName || ""}`
                ).trim();

                const value = player.statistics[key];

                const tied = ranked.filter(
                    p => Number(p.statistics[key]) ===
                        Number(value)
                ).length;

                const id = Number(player.personId);

                const image = Number.isInteger(id) && id > 0
                    ? `
                        <img
                            src="https://cdn.nba.com/headshots/nba/latest/1040x760/${id}.png"
                            alt="${esc(name)}">
                    `
                    : "";

                return `
                    <button
                        type="button"
                        class="game-leader-card"
                        data-game-player="${esc(name)}">

                        <div class="game-leader-info">

                            <span>${category}</span>

                            <strong>${number(value)}</strong>

                            <h3>${esc(name)}</h3>

                            <small>
                                ${esc(player.team)}
                                ${tied > 1
                                    ? ` · ${tied}-way tie`
                                    : ""}
                            </small>

                        </div>

                        ${image}

                    </button>
                `;

            }
        ).join("");

        return `
            <h2 class="game-section-title">
                Game Leaders
            </h2>

            <div class="game-leaders-grid">
                ${cards}
            </div>
        `;

    }

    /* =====================================
       WINNING TEAM INDICATOR
    ===================================== */

    const originalRenderHeader = renderHeader;

    renderHeader = function(game) {

        originalRenderHeader(game);

        if (Number(game.gameStatus) !== 3) return;

        const away = Number(game.awayTeam?.score);
        const home = Number(game.homeTeam?.score);

        if (
            !Number.isFinite(away) ||
            !Number.isFinite(home) ||
            away === home
        ) return;

        const teams = document.querySelectorAll(
            ".game-matchup .game-team"
        );

        const winner = away > home ? teams[0] : teams[1];

        if (winner) {

            const badge = document.createElement("div");

            badge.className = "game-winner";
            badge.textContent = "WINNER";

            winner.appendChild(badge);

        }

    };

    /* =====================================
       ENHANCED GAME RENDERING
    ===================================== */

    const originalRenderGame = renderGame;

    renderGame = function(game) {

        originalRenderGame(game);

        if (Number(game.gameStatus) <= 1) return;

        gameContent.insertAdjacentHTML(
            "afterbegin",
            renderGameLeaders(game)
        );

        gameContent.querySelectorAll(
            "[data-team-id]"
        ).forEach(section => {

            const teamId = section.dataset.teamId;

            const table = section.querySelector(
                ".game-box-table"
            );

            const settings = sortSettings[teamId];

            if (settings) {

                sortTable(
                    table,
                    settings.column,
                    settings.ascending
                );

            }

            const inactive = section.querySelector(
                ".game-inactive-section"
            );

            if (inactive) {

                inactive.addEventListener("toggle", () => {

                    inactiveSettings[teamId] =
                        inactive.open;

                });

            }

        });

    };

    gameContent.addEventListener("click", event => {

        const button = event.target.closest(
            "[data-sort-column]"
        );

        if (!button) return;

        const section = button.closest(
            "[data-team-id]"
        );

        const table = button.closest("table");

        const teamId = section.dataset.teamId;

        const column = Number(
            button.dataset.sortColumn
        );

        const previous = sortSettings[teamId];

        const ascending =
            previous?.column === column
                ? !previous.ascending
                : column === 0;

        sortSettings[teamId] = {
            column,
            ascending
        };

        sortTable(table, column, ascending);

    });

})();
