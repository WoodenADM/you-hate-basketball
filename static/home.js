
/* =========================================
   YOU HATE BASKETBALL — HOME PAGE
========================================= */

const tickerGames = document.getElementById("homeTickerGames");
const tickerStatus = document.getElementById("homeTickerStatus");
const featured = document.getElementById("homeFeatured");
const gamesGrid = document.getElementById("homeGamesGrid");
const dateNavigation = document.getElementById("homeDateNavigation");
const selectedDateLabel = document.getElementById("homeSelectedDate");
const todayLabel = document.getElementById("homeTodayLabel");
const leadersDate = document.getElementById("homeLeadersDate");
const leadersGrid = document.getElementById("homeLeadersGrid");

const categories = [
    "Points",
    "Rebounds",
    "Assists",
    "Blocks",
    "Steals",
    "Three-Pointers"
];

function nbaToday() {
    const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date());

    const values = Object.fromEntries(
        parts.map(p => [p.type, p.value])
    );

    return `${values.year}-${values.month}-${values.day}`;
}

let today = nbaToday();
let selectedDate = today;
let requestVersion = 0;
let leaderVersion = 0;
let refreshing = false;


/* =========================================
   HELPERS
========================================= */

function escapeHTML(value) {
    return String(value ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function parseDate(value) {
    return new Date(value + "T12:00:00Z");
}

function shiftDate(value, amount) {
    const result = parseDate(value);
    result.setUTCDate(result.getUTCDate() + amount);
    return result.toISOString().slice(0, 10);
}

function formatDate(value) {
    return parseDate(value).toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC"
    });
}

function shortDate(value) {
    return parseDate(value).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        timeZone: "UTC"
    });
}

function formatScore(score) {
    return score == null ? "—" : escapeHTML(score);
}

function gameStatus(game) {
    if (game.status === 1 && game.start_time) {
        const start = new Date(game.start_time);

        if (!Number.isNaN(start.getTime())) {
            return start.toLocaleTimeString("en-US", {
                hour: "numeric",
                minute: "2-digit",
                timeZoneName: "short"
            });
        }
    }

    return game.status_text || "Scheduled";
}
function liveGameStatus(game) {

    const status = gameStatus(game);

    if (Number(game.status) !== 2) {
        return escapeHTML(status);
    }

    let displayStatus = status;

    const period = Number(game.period);

    const rawClock = String(
        game.game_clock || ""
    ).trim();

    let clock = "";

    // Convert NBA clock format: PT06M42.00S

    const match = rawClock.match(
        /^PT(?:(\d+)M)?(\d+(?:\.\d+)?)S$/i
    );

    if (match) {

        const minutes = Number(match[1] || 0);

        const seconds = Math.floor(
            Number(match[2])
        );

        clock = `${minutes}:${String(seconds).padStart(2, "0")}`;

    } else if (/^\d+:\d{2}(?:\.\d+)?$/.test(rawClock)) {

        clock = rawClock;

    }

    // Preserve halftime and quarter breaks.

    if (/half|end of/i.test(status)) {

        displayStatus = status;

    } else if (clock && period > 0) {

        const quarter = period <= 4
            ? `Q${period}`
            : period === 5
                ? "OT"
                : `${period - 4}OT`;

        displayStatus = `${quarter} · ${clock}`;

    }

    return `
        <span class="home-live-indicator">
            <span class="home-live-dot"></span>
            LIVE
        </span>
        <span>${escapeHTML(displayStatus)}</span>
    `;
}
function gameLink(game) {
    return `/game/${encodeURIComponent(game.id)}`;
}

function teamLogo(team) {
    const id = Number(team.id);

    if (!Number.isInteger(id) || id <= 0) {
        return "";
    }

    return `
        <img
            src="https://cdn.nba.com/logos/nba/${id}/global/L/logo.svg"
            alt="${escapeHTML(team.name)}"
            loading="lazy"
        >
    `;
}

function message(text) {
    return `
        <div class="home-message">
            ${escapeHTML(text)}
        </div>
    `;
}

function teamRecord(team) {
    if (team.wins == null || team.losses == null) {
        return "";
    }

    return `${team.wins}-${team.losses}`;
}

async function fetchJSON(url) {
    const response = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(90000)
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || "Data unavailable.");
    }

    return data;
}


/* =========================================
   HOME PAGE STYLE ADDITIONS
========================================= */

const homeStyles = document.createElement("style");

homeStyles.textContent = `
    .home-ticker-card,
    .home-game-card,
    .home-main-leader,
    .home-leader-card {
        text-decoration: none;
    }

    .home-ticker-card,
    .home-game-card {
        cursor: pointer;
    }

    .home-ticker-card:hover {
        outline: 1px solid #E85D04;
    }

    .home-orange-button {
        text-decoration: none;
        cursor: pointer;
    }

    .home-team-record {
        color: #BBBBBB;
        font-size: 14px;
        margin-top: 6px;
    }

    .home-matchup-rating {
        color: #E85D04;
        font-size: 13px;
        margin-top: 10px;
        font-weight: 700;
    }

    .home-leader-card,
    .home-main-leader {
        position: relative;
        cursor: pointer;
        text-align: left;
        font-family: inherit;
    }

    .home-leader-team {
        color: #AAAAAA;
        font-size: 12px;
        margin-top: 5px;
    }

    .home-leaders-notice {
        grid-column: 1 / -1;
        color: #777777;
        font-size: 13px;
        margin-bottom: 5px;
    }

    .home-main-leader {
        width: 100%;
        padding: 0;
    }

    .home-leader-card {
        width: 100%;
    }

    .home-leader-card:focus-visible,
    .home-main-leader:focus-visible {
        outline: 2px solid #E85D04;
    }
`;

document.head.appendChild(homeStyles);


/* =========================================
   SCOREBOARD TICKER
========================================= */

function renderTicker(games) {
    if (!games.length) {
        tickerGames.innerHTML = message(
            "No NBA games scheduled today."
        );
        return;
    }

    const previousScroll = tickerGames.scrollLeft;

    tickerGames.innerHTML = games.map(game => `
        <a class="home-ticker-card"
           href="${gameLink(game)}">

            <span class="home-game-status">
                ${liveGameStatus(game)}
            </span>

            <div class="home-ticker-team">
                ${teamLogo(game.away)}
                <span>${escapeHTML(game.away.abbreviation)}</span>
                <strong>${formatScore(game.away.score)}</strong>
            </div>

            <div class="home-ticker-team">
                ${teamLogo(game.home)}
                <span>${escapeHTML(game.home.abbreviation)}</span>
                <strong>${formatScore(game.home.score)}</strong>
            </div>

        </a>
    `).join("");

    tickerGames.scrollLeft = previousScroll;
}


/* =========================================
   FEATURED MATCHUP
========================================= */

function renderFeatured(game) {
    if (!game) {
        featured.innerHTML = message(
            "No featured matchup scheduled today."
        );
        return;
    }

    const score = game.status === 1
        ? ""
        : `${formatScore(game.away.score)} – ${formatScore(game.home.score)}`;

    const rating = game.matchup_rating == null
        ? ""
        : `
            <div class="home-matchup-rating">
                Matchup Rating:
                ${Number(game.matchup_rating).toFixed(1)}/100
            </div>
        `;

    featured.innerHTML = `
        <div class="home-featured-info">

            <span class="home-featured-label">
                Featured Matchup
            </span>

            <div class="home-featured-team">
                <span>${escapeHTML(game.away.city.toUpperCase())}</span>
                <h1>${escapeHTML(game.away.name.toUpperCase())}</h1>
                <div class="home-team-record">
                    ${escapeHTML(teamRecord(game.away))}
                </div>
            </div>

            <span class="home-versus">VERSUS</span>

            <div class="home-featured-team">
                <span>${escapeHTML(game.home.city.toUpperCase())}</span>
                <h1>${escapeHTML(game.home.name.toUpperCase())}</h1>
                <div class="home-team-record">
                    ${escapeHTML(teamRecord(game.home))}
                </div>
            </div>

            ${rating}

            <div class="home-featured-date">
                ${escapeHTML(formatDate(today))}
            </div>

            <div class="home-featured-time">
                ${score ? score + "<br>" : ""}
                ${liveGameStatus(game)}
            </div>

            <a class="home-orange-button"
               href="${gameLink(game)}">
                View Matchup
                <span>↗</span>
            </a>

        </div>

        <div class="home-featured-logos">

            <div class="home-featured-logo home-logo-orange">
                ${teamLogo(game.away)}
            </div>

            <div class="home-featured-logo home-logo-cream">
                ${teamLogo(game.home)}
            </div>

        </div>
    `;
}


/* =========================================
   DATE NAVIGATION
========================================= */

function renderDates() {
    let html = `
        <button class="home-date-arrow"
                data-shift="-1"
                aria-label="Previous day">
            ‹
        </button>
    `;

    for (let offset = -2; offset <= 2; offset++) {
        const value = shiftDate(selectedDate, offset);
        const day = parseDate(value);
        const active = value === selectedDate;

        const weekday = day.toLocaleDateString("en-US", {
            weekday: "short",
            timeZone: "UTC"
        }).toUpperCase();

        html += `
            <button
                class="home-date-button ${active ? "active" : ""}"
                data-date="${value}"
                aria-pressed="${active}">
                <span>${weekday}</span>
                <strong>${day.getUTCDate()}</strong>
            </button>
        `;
    }

    html += `
        <button class="home-date-arrow"
                data-shift="1"
                aria-label="Next day">
            ›
        </button>
    `;

    dateNavigation.innerHTML = html;
    selectedDateLabel.textContent = formatDate(selectedDate);
    todayLabel.textContent = selectedDate === today ? "TODAY" : "";
    leadersDate.textContent = shortDate(selectedDate);
}

dateNavigation.addEventListener("click", event => {
    const button = event.target.closest("button");

    if (!button) return;

    if (button.dataset.date) {
        selectedDate = button.dataset.date;
    } else if (button.dataset.shift) {
        selectedDate = shiftDate(
            selectedDate,
            Number(button.dataset.shift)
        );
    }

    renderDates();
    loadSelectedGames(true);
    loadLeaders(true);
});


/* =========================================
   GAME CARDS
========================================= */

function renderGames(games) {
    if (!games.length) {
        gamesGrid.innerHTML = message(
            "No NBA games found for this date."
        );
        return;
    }

    gamesGrid.innerHTML = games.map(game => `
        <a class="home-game-card"
           href="${gameLink(game)}">

            <div class="home-game-status">
                ${liveGameStatus(game)}
            </div>

            <div class="home-game-team">
                ${teamLogo(game.away)}
                <strong>${escapeHTML(game.away.abbreviation)}</strong>
                <span class="home-game-score">
                    ${formatScore(game.away.score)}
                </span>
            </div>

            <div class="home-game-divider"></div>

            <div class="home-game-team">
                ${teamLogo(game.home)}
                <strong>${escapeHTML(game.home.abbreviation)}</strong>
                <span class="home-game-score">
                    ${formatScore(game.home.score)}
                </span>
            </div>

            <div class="home-box-score-button">
                ${game.status === 1 ? "View Matchup" : "Box Score"}
                <span>↗</span>
            </div>

        </a>
    `).join("");
}


/* =========================================
   DAILY STAT LEADERS
========================================= */

function leaderHeadshot(player) {
    const id = Number(player.nba_id);

    if (!Number.isInteger(id) || id <= 0) {
        return "";
    }

    return `https://cdn.nba.com/headshots/nba/latest/1040x760/${id}.png`;
}

function renderLeaders(data) {
    const leaders = data.leaders || {};

    leadersDate.textContent = shortDate(data.date);

    if (!data.games_started) {
        leadersGrid.innerHTML = message(
            "Daily stat leaders will appear once games begin."
        );
        return;
    }

    if (!data.games_loaded) {
        leadersGrid.innerHTML = message(
            "Player statistics are temporarily unavailable."
        );
        return;
    }

    const points = leaders["Points"];

    let html = "";

    if (data.partial) {
        html += `
            <div class="home-leaders-notice">
                Partial results:
                ${data.games_loaded} of
                ${data.games_started} games loaded.
            </div>
        `;
    }

    if (points) {
        html += `
            <button class="home-main-leader"
                    data-player="${escapeHTML(points.name)}">

                <div class="home-main-leader-category">
                    Points
                </div>

                <img
                    src="${leaderHeadshot(points)}"
                    alt="${escapeHTML(points.name)}"
                    class="home-main-leader-image">

                <div class="home-main-leader-info">

                    <div class="home-main-leader-value">
                        ${escapeHTML(points.value)}
                    </div>

                    <h3>${escapeHTML(points.name)}</h3>

                    <div class="home-leader-team">
                        ${escapeHTML(points.team)}
                    </div>

                    <div class="home-leader-profile">
                        Player Profile
                        <span>↗</span>
                    </div>

                </div>

            </button>
        `;
    } else {
        html += `
            <article class="home-leader-placeholder">
                Points
                <strong>—</strong>
            </article>
        `;
    }

    html += `<div class="home-other-leaders">`;

    for (const category of categories.slice(1)) {
        const player = leaders[category];

        if (!player) {
            html += `
                <article class="home-leader-card">
                    <div class="home-leader-info">
                        <span class="home-leader-category">
                            ${category}
                        </span>
                        <strong class="home-leader-value">—</strong>
                    </div>
                </article>
            `;
            continue;
        }

        html += `
            <button class="home-leader-card"
                    data-player="${escapeHTML(player.name)}">

                <div class="home-leader-info">

                    <span class="home-leader-category">
                        ${category}
                    </span>

                    <strong class="home-leader-value">
                        ${escapeHTML(player.value)}
                    </strong>

                    <h3>${escapeHTML(player.name)}</h3>

                    <div class="home-leader-team">
                        ${escapeHTML(player.team)}
                    </div>

                </div>

                <img
                    src="${leaderHeadshot(player)}"
                    alt="${escapeHTML(player.name)}"
                    class="home-leader-image">

            </button>
        `;
    }

    html += "</div>";

    leadersGrid.innerHTML = html;
}


/* =========================================
   PLAYER PROFILE LINKING
========================================= */

function normalizeName(name) {
    return String(name || "")
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]/g, "");
}

leadersGrid.addEventListener("click", async event => {
    const button = event.target.closest("[data-player]");

    if (!button || button.disabled) return;

    const name = button.dataset.player;

    button.disabled = true;

    try {
        const data = await fetchJSON(
            `/api/players?search=${encodeURIComponent(name)}`
        );

        const players = Array.isArray(data)
            ? data
            : data.data || data.players || [];

        const matches = players.filter(player => {
            const fullName = player.full_name ||
                `${player.first_name || ""} ${player.last_name || ""}`;

            return normalizeName(fullName) === normalizeName(name);
        });

        if (matches.length !== 1 || !matches[0].id) {
            throw new Error("Player profile could not be matched.");
        }

        window.location.href =
            `/player/${encodeURIComponent(matches[0].id)}`;

    } catch (error) {
        alert(
            "Unable to open this player profile automatically. " +
            "Please search for " + name + " on the Search page."
        );
    } finally {
        button.disabled = false;
    }
});


/* =========================================
   DATA LOADING
========================================= */

async function loadSelectedGames(showLoading = false) {
    const version = ++requestVersion;
    const requestedDate = selectedDate;

    if (showLoading) {
        gamesGrid.innerHTML = message("Loading NBA games...");
    }

    try {
        const data = await fetchJSON(
            `/api/home/scoreboard?date=${requestedDate}`
        );

        if (version !== requestVersion) return;

        renderGames(data.games);

    } catch (error) {
        if (version !== requestVersion) return;

        gamesGrid.innerHTML = message(error.message);
    }
}


async function loadLeaders(showLoading = false) {
    const version = ++leaderVersion;
    const requestedDate = selectedDate;

    if (showLoading) {
        leadersGrid.innerHTML = message(
            "Loading daily stat leaders..."
        );
    }

    try {
        let data = await fetchJSON(
            `/api/home/leaders?date=${requestedDate}`
        );

        if (version !== leaderVersion) return;

        let previousDay = false;

        // Show yesterday's leaders if today's
        // games have not started yet.

        if (
            requestedDate === today &&
            data.games_started === 0
        ) {
            const yesterday = shiftDate(today, -1);

            const previousData = await fetchJSON(
                `/api/home/leaders?date=${yesterday}`
            );

            if (version !== leaderVersion) return;

            if (previousData.games_loaded > 0) {
                data = previousData;
                previousDay = true;
            }
        }

        renderLeaders(data);

        if (previousDay) {
            leadersDate.textContent =
                shortDate(data.date) + " · Previous Day";
        } else {
            leadersDate.textContent =
                shortDate(data.date);
        }

    } catch (error) {
        if (version !== leaderVersion) return;

        leadersGrid.innerHTML = message(error.message);
    }
}


async function refreshHomepage() {
    if (refreshing) return;

    refreshing = true;

    try {
        const newToday = nbaToday();

        if (newToday !== today) {
            const wasToday = selectedDate === today;

            today = newToday;

            if (wasToday) {
                selectedDate = today;
            }

            renderDates();
        }

        const version = requestVersion;

        const data = await fetchJSON(
            `/api/home/scoreboard?date=${today}`
        );

        renderTicker(data.games);
        renderFeatured(data.featured);

        if (
            selectedDate === today &&
            version === requestVersion
        ) {
            renderGames(data.games);
        }

        tickerStatus.textContent =
            "Updated " +
            new Date().toLocaleTimeString("en-US", {
                hour: "numeric",
                minute: "2-digit"
            });

    } catch (error) {
        tickerStatus.textContent =
            "Scores temporarily unavailable";

        if (!tickerGames.querySelector(".home-ticker-card")) {
            tickerGames.innerHTML = message(error.message);
        }

        if (!featured.querySelector(".home-featured-info")) {
            featured.innerHTML = message(
                "Featured matchup unavailable."
            );
        }

        if (!gamesGrid.querySelector(".home-game-card")) {
            gamesGrid.innerHTML = message(error.message);
        }

    } finally {
        refreshing = false;
    }
}


/* =========================================
   INITIALIZATION
========================================= */

const SCOREBOARD_REFRESH_INTERVAL = 15000;
const LEADERS_REFRESH_INTERVAL = 60000;

renderDates();
refreshHomepage();
loadLeaders(true);


// ========================================
// LIVE SCOREBOARD AUTO REFRESH
// ========================================

setInterval(() => {

    if (!document.hidden) {

        refreshHomepage();

    }

}, SCOREBOARD_REFRESH_INTERVAL);


// ========================================
// DAILY STAT LEADERS AUTO REFRESH
// ========================================

setInterval(() => {

    if (
        !document.hidden &&
        selectedDate === today
    ) {

        loadLeaders();

    }

}, LEADERS_REFRESH_INTERVAL);


// ========================================
// REFRESH WHEN RETURNING TO WEBSITE
// ========================================

document.addEventListener("visibilitychange", () => {

    if (!document.hidden) {

        refreshHomepage();

        if (selectedDate === today) {

            loadLeaders();

        }

    }

});
