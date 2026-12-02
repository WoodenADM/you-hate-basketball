// ========================================
// INTELLIGENT COMPARISON REQUEST CACHE
// ========================================

const comparisonRequestCache = new Map();
const comparisonPendingRequests = new Map();

const COMPARISON_CACHE_LIMIT = 200;

const COMPARISON_CACHE_TTL = {
    search: 5 * 60 * 1000,
    player: 15 * 60 * 1000,
    stats: 15 * 60 * 1000
};

const originalComparisonFetch = window.fetch.bind(window);

async function comparisonFetch(url, options = {}) {

    const requestUrl = new URL(
        url,
        window.location.origin
    );

    let category = null;

    if (requestUrl.origin === window.location.origin) {

        if (requestUrl.pathname === "/api/players") {
            category = "search";
        }

        if (requestUrl.pathname === "/api/compare/player") {
            category = "player";
        }

        if (requestUrl.pathname === "/api/compare/stats") {
            category = "stats";
        }

    }

    if (
        !category ||
        (options.method || "GET").toUpperCase() !== "GET"
    ) {
        return originalComparisonFetch(url, options);
    }

    const signal = options.signal;

    if (signal?.aborted) {
        throw new DOMException(
            "Request aborted",
            "AbortError"
        );
    }

    requestUrl.searchParams.sort();

    const key = requestUrl.toString();

    const cached = comparisonRequestCache.get(key);

    if (cached) {

        const age = Date.now() - cached.timestamp;

        if (age < COMPARISON_CACHE_TTL[category]) {

            console.log(
                "COMPARISON CACHE HIT:",
                category,
                requestUrl.search
            );

            return cached.response.clone();

        }

        comparisonRequestCache.delete(key);

    }

    // Keep cancelable searches independent.

    if (!signal && comparisonPendingRequests.has(key)) {

        console.log(
            "COMPARISON REQUEST REUSED:",
            category,
            requestUrl.search
        );

        const response =
            await comparisonPendingRequests.get(key);

        return response.clone();

    }

    const pendingRequest = (async () => {

        console.log(
            "COMPARISON FETCH:",
            category,
            requestUrl.search
        );

        
        let response = await originalComparisonFetch(
            url,
            options
        );

        const pollingStarted = Date.now();

        const MAX_POLLING_TIME = 10 * 60 * 1000;

        while (response.status === 202) {

            if (signal?.aborted) {

                throw new DOMException(
                    "Request aborted",
                    "AbortError"
                );

            }

            if (
                Date.now() - pollingStarted
                >= MAX_POLLING_TIME
            ) {

                throw new Error(
                    "Statistics are taking too long. Please try again."
                );

            }

            console.log(
                "WAITING FOR BACKGROUND STATISTICS:",
                requestUrl.search
            );

            await new Promise(resolve => {
                setTimeout(resolve, 3000);
            });

            if (signal?.aborted) {

                throw new DOMException(
                    "Request aborted",
                    "AbortError"
                );

            }

            response = await originalComparisonFetch(
                url,
                {
                    ...options,
                    cache: "no-store"
                }
            );

        }

        // Never cache failed API responses.


        // Never cache failed API responses.

                if (response.status === 200 && !signal?.aborted) {

            const cacheCopy = response.clone();

            await cacheCopy.arrayBuffer();

            if (!signal?.aborted) {

                comparisonRequestCache.delete(key);

                while (
                    comparisonRequestCache.size >=
                    COMPARISON_CACHE_LIMIT
                ) {

                    const oldestKey =
                        comparisonRequestCache.keys().next().value;

                    comparisonRequestCache.delete(oldestKey);

                }

                comparisonRequestCache.set(key, {
                    response: response.clone(),
                    timestamp: Date.now()
                });

                console.log(
                    "COMPARISON CACHE SAVED:",
                    category,
                    requestUrl.search
                );

            }

        }

        return response;

    })();

    if (!signal) {
        comparisonPendingRequests.set(
            key,
            pendingRequest
        );
    }

    try {

        const response = await pendingRequest;

        return response.clone();

    } finally {

        if (
            comparisonPendingRequests.get(key) ===
            pendingRequest
        ) {
            comparisonPendingRequests.delete(key);
        }

    }

}
// ========================================
// COMPARISON STATE
// ========================================

const selectedPlayers = {
    1: null,
    2: null
};

const searchTimers = {
    1: null,
    2: null
};

const searchControllers = {
    1: null,
    2: null
};

let comparisonStatMode = "averages";
let lastComparison = null;
let comparisonChart = null;
let comparisonGraphState = null;

const comparisonOrange = "#FF751F";
const comparisonBlue = "#69B7FF";

const comparisonTotalKeys = {
    MPG: "MIN_TOTAL",
    PPG: "PTS_TOTAL",
    RPG: "REB_TOTAL",
    APG: "AST_TOTAL",
    TPG: "TOV_TOTAL",
    ORPG: "OREB_TOTAL",
    DRPG: "DREB_TOTAL",
    SPG: "STL_TOTAL",
    BPG: "BLK_TOTAL",
    PFPG: "PF_TOTAL",
    FGM: "FGM_TOTAL",
    FGA: "FGA_TOTAL",
    FG3M: "FG3M_TOTAL",
    FG3A: "FG3A_TOTAL",
    FTM: "FTM_TOTAL",
    FTA: "FTA_TOTAL"
};

const comparisonMetrics = [
    { key: "PPG", label: "Points" },
    { key: "RPG", label: "Rebounds" },
    { key: "APG", label: "Assists" },
    { key: "SPG", label: "Steals" },
    { key: "BPG", label: "Blocks" },
    { key: "TPG", label: "Turnovers" },
    { key: "FG_PCT", label: "Field Goal %" },
    { key: "FG3_PCT", label: "Three-Point %" },
    { key: "FT_PCT", label: "Free Throw %" },
    { key: "TS_PCT", label: "True Shooting %" },
    { key: "EFG_PCT", label: "Effective Field Goal %" },
    { key: "MPG", label: "Minutes" }
];

const teamIds = {
    ATL: 1610612737,
    BOS: 1610612738,
    BKN: 1610612751,
    CHA: 1610612766,
    CHI: 1610612741,
    CLE: 1610612739,
    DAL: 1610612742,
    DEN: 1610612743,
    DET: 1610612765,
    GSW: 1610612744,
    HOU: 1610612745,
    IND: 1610612754,
    LAC: 1610612746,
    LAL: 1610612747,
    MEM: 1610612763,
    MIA: 1610612748,
    MIL: 1610612749,
    MIN: 1610612750,
    NOP: 1610612740,
    NYK: 1610612752,
    OKC: 1610612760,
    ORL: 1610612753,
    PHI: 1610612755,
    PHX: 1610612756,
    POR: 1610612757,
    SAC: 1610612758,
    SAS: 1610612759,
    TOR: 1610612761,
    UTA: 1610612762,
    WAS: 1610612764
};


// ========================================
// STATISTIC FORMATTING
// ========================================

function formatComparisonValue(value, key) {

    if (!Number.isFinite(value)) {
        return "—";
    }

    if (key.endsWith("PCT")) {
        return value.toFixed(1) + "%";
    }

    if (
        key === "GP" ||
        comparisonStatMode === "totals"
    ) {
        return value.toLocaleString("en-US", {
            maximumFractionDigits: 0
        });
    }

    return value.toFixed(1);
}


function getMetricLabel(metric) {

    if (metric.key.endsWith("PCT")) {
        return metric.label;
    }

    return comparisonStatMode === "totals"
        ? `Total ${metric.label}`
        : `${metric.label} Per Game`;
}


function getComparisonStat(row, key) {

    if (!row) return null;

    const actualKey =
        comparisonStatMode === "totals" &&
        comparisonTotalKeys[key]
            ? comparisonTotalKeys[key]
            : key;

    const value = row[actualKey];

    return Number.isFinite(value)
        ? value
        : null;
}


// ========================================
// AVERAGES / TOTALS TOGGLE
// ========================================

function setComparisonStatMode(mode) {

    comparisonStatMode = mode;

    const averagesButton = document.getElementById(
        "compareAveragesButton"
    );

    const totalsButton = document.getElementById(
        "compareTotalsButton"
    );

    if (averagesButton) {

        averagesButton.classList.toggle(
            "active",
            mode === "averages"
        );

        averagesButton.setAttribute(
            "aria-pressed",
            String(mode === "averages")
        );
    }

    if (totalsButton) {

        totalsButton.classList.toggle(
            "active",
            mode === "totals"
        );

        totalsButton.setAttribute(
            "aria-pressed",
            String(mode === "totals")
        );
    }

    if (!lastComparison) return;

    renderSavedComparison(true);
}


function renderSavedComparison(preserveState = false) {

    if (!lastComparison) return;

    const previousGraphState =
        preserveState && comparisonGraphState
            ? {
                metric: comparisonGraphState.metric,
                mode: comparisonGraphState.mode,
                graphType: comparisonGraphState.graphType
            }
            : null;

    const collapsedSections = new Set();

    if (preserveState) {

        document.querySelectorAll(
            ".comparison-section-toggle"
        ).forEach(button => {

            if (
                button.getAttribute("aria-expanded") === "false"
            ) {
                collapsedSections.add(
                    button.dataset.section
                );
            }

        });
    }

    const {
        player1,
        player2,
        stats1,
        stats2,
        season1,
        season2,
        type1,
        type2
    } = lastComparison;

    displayComparison(
        player1,
        player2,
        stats1,
        stats2,
        season1,
        season2,
        type1,
        type2,
        collapsedSections,
        previousGraphState
    );
}


// ========================================
// PLAYER SEARCH
// ========================================

function cancelPlayerSearch(slot) {

    clearTimeout(searchTimers[slot]);

    searchControllers[slot]?.abort();

    searchControllers[slot] = null;
}


async function searchComparePlayer(slot) {

    cancelPlayerSearch(slot);

    const input = document.getElementById(
        `player${slot}Input`
    );

    const results = document.getElementById(
        `player${slot}Results`
    );

    const playerName = input.value.trim();

    if (playerName.length < 2) {

        results.replaceChildren();
        return;

    }

    const controller = new AbortController();

    searchControllers[slot] = controller;

    results.innerHTML = `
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

        const response = await comparisonFetch(
            `/api/compare/search?search=${encodeURIComponent(playerName)}`,
            {
                signal: controller.signal
            }
        );

        const data = await response.json();

        if (
            controller.signal.aborted ||
            input.value.trim() !== playerName
        ) {
            return;
        }

        if (!response.ok) {

            throw new Error(
                "Unable to retrieve players."
            );

        }

        results.replaceChildren();

        if (!data.data || data.data.length === 0) {

            results.textContent = "No players found.";
            return;

        }

        data.data.forEach((player, index) => {

            const button = document.createElement(
                "button"
            );

            button.className = "compare-result-item";
            button.type = "button";

            button.style.animationDelay =
                `${Math.min(index, 8) * 50}ms`;

            const name = document.createElement(
                "strong"
            );

            name.textContent = player.full_name;

            const status = document.createElement(
                "span"
            );

            status.textContent = player.is_active
                ? "Active Player"
                : "Retired Player";

            button.append(name, status);

            button.addEventListener("click", () => {

                cancelPlayerSearch(slot);

                selectComparePlayer(slot, player);

            });

            results.appendChild(button);

        });

        console.log(
            "LOCAL PLAYER SEARCH:",
            playerName,
            data.data.length
        );

    } catch (error) {

        if (controller.signal.aborted) {
            return;
        }

        results.textContent =
            "Unable to retrieve players. Please try again.";

        console.error(error);

    } finally {

        if (searchControllers[slot] === controller) {

            searchControllers[slot] = null;

        }

    }

}

// ========================================
// INVALIDATE PREVIOUS COMPARISON
// ========================================

function invalidateComparison(
    message = "Selection updated. Compare again."
) {

    lastComparison = null;

    hideComparisonDashboard();

    const results = document.getElementById(
        "comparisonResults"
    );

    if (results) {

        results.replaceChildren();

        const heading = document.createElement("h2");

        heading.textContent = "Comparison Results";

        const description = document.createElement("p");

        description.textContent = message;

        results.append(heading, description);

    }

}

// ========================================
// SELECT PLAYER
// ========================================

async function selectComparePlayer(slot, player) {

    invalidateComparison(
        "Player selection updated."
    );

    selectedPlayers[slot] = player;

    const input = document.getElementById(
        `player${slot}Input`
    );

    const results = document.getElementById(
        `player${slot}Results`
    );

    const card = document.getElementById(
        `player${slot}Card`
    );

    const seasonSelect = document.getElementById(
        `player${slot}Season`
    );

    const playerName =
        `${player.first_name} ${player.last_name}`.trim();

    input.value = playerName;

    results.replaceChildren();

    card.replaceChildren();

    seasonSelect.replaceChildren(
        new Option("Career", "career")
    );

    const info = document.createElement("div");

    info.className = "compare-selected-info";

    const team = document.createElement("div");

    team.className = "compare-selected-team";

    team.textContent = "Career Overview";

    const name = document.createElement("h2");

    name.textContent = playerName;

    const position = document.createElement("div");

    position.className = "compare-selected-position";

    const positions = {
        "G": "Guard",
        "F": "Forward",
        "C": "Center",
        "G-F": "Guard / Forward",
        "F-G": "Forward / Guard",
        "F-C": "Forward / Center",
        "C-F": "Center / Forward"
    };

    position.textContent =
        positions[player.position] ||
        player.position ||
        "";

    info.append(team, name, position);

    card.appendChild(info);

    results.textContent = "Loading player details...";

    seasonSelect.disabled = true;

    try {

        // Use NBA ID when available.
        // Otherwise preserve normal name-based selection.

        const query = new URLSearchParams();

        if (player.nba_id) {

            query.set("nba_id", player.nba_id);

        } else {

            query.set("name", playerName);
        }

        const response = await comparisonFetch(
            `/api/compare/player?${query.toString()}`
        );

        const data = await response.json();

        if (selectedPlayers[slot] !== player) {
            return;
        }

        if (!response.ok) {

            throw new Error(
                data.error || "Player details unavailable."
            );
        }

        selectedPlayers[slot].nba_id = data.nba_id;

        selectedPlayers[slot].season_teams =
            data.season_teams || {};

        selectedPlayers[slot].is_active =
            data.is_active;

        if (data.full_name) {

            name.textContent = data.full_name;

            input.value = data.full_name;
        }

        updateComparePlayerTeam(slot);

        const headshot = document.createElement("img");

        headshot.className = "compare-headshot";

        headshot.src = data.headshot;

        headshot.alt = data.full_name || playerName;

        headshot.onerror = () => headshot.remove();

        card.appendChild(headshot);

        (data.seasons || []).forEach(season => {

            seasonSelect.add(
                new Option(season, season)
            );

        });

        results.textContent = data.seasons?.length
            ? ""
            : "Individual seasons unavailable.";

    } catch (error) {

        if (selectedPlayers[slot] === player) {

            selectedPlayers[slot] = null;

            results.textContent =
                "Player details unavailable. Please try again.";
        }

        console.error(error);

    } finally {

        if (
            selectedPlayers[slot] === player ||
            selectedPlayers[slot] === null
        ) {

            seasonSelect.disabled = false;
        }
    }
}


// ========================================
// LIVE SEARCH EVENTS
// ========================================

[1, 2].forEach(slot => {

    const input = document.getElementById(
        `player${slot}Input`
    );

    const results = document.getElementById(
        `player${slot}Results`
    );

    const searchButton = document.getElementById(
        `player${slot}Search`
    );

    input.addEventListener("input", () => {

        cancelPlayerSearch(slot);

        results.replaceChildren();

        if (input.value.trim().length < 2) {
            return;
        }

        searchTimers[slot] = setTimeout(() => {

            searchComparePlayer(slot);

        }, 500);

    });

    searchButton.addEventListener("click", () => {

        searchComparePlayer(slot);

    });

    input.addEventListener("keydown", event => {

        if (event.key === "Enter") {

            event.preventDefault();

            searchComparePlayer(slot);
        }

        if (event.key === "Escape") {

            cancelPlayerSearch(slot);

            results.replaceChildren();
        }

    });

});



// ========================================
// RETRIEVE COMPARISON STATISTICS
// ========================================

async function comparePlayers() {

    lastComparison = null;

    hideComparisonDashboard();

    const results = document.getElementById(
        "comparisonResults"
    );

    const player1 = selectedPlayers[1];

    const player2 = selectedPlayers[2];

    if (!player1?.nba_id || !player2?.nba_id) {

        results.innerHTML =
            "<h2>Comparison Results</h2>" +
            "<p>Please select two players and wait for their details to load.</p>";

        return;
    }

    const season1 = document.getElementById(
        "player1Season"
    ).value;

    const season2 = document.getElementById(
        "player2Season"
    ).value;

    const type1 = document.getElementById(
        "player1Type"
    ).value;

    const type2 = document.getElementById(
        "player2Type"
    ).value;

    const compareButton = document.getElementById(
        "compareButton"
    );

    compareButton.disabled = true;

    compareButton.textContent = "COMPARING...";

    results.innerHTML =
        "<h2>Comparison Results</h2>" +
        "<p>Retrieving player statistics...</p>";

    try {

        const [response1, response2] =
            await Promise.all([

                comparisonFetch(
                    `/api/compare/stats?nba_id=${player1.nba_id}` +
                    `&season=${encodeURIComponent(season1)}` +
                    `&season_type=${encodeURIComponent(type1)}`
                ),

                comparisonFetch(
                    `/api/compare/stats?nba_id=${player2.nba_id}` +
                    `&season=${encodeURIComponent(season2)}` +
                    `&season_type=${encodeURIComponent(type2)}`
                )

            ]);

        const stats1 = await response1.json();

        const stats2 = await response2.json();

        if (!response1.ok || !response2.ok) {

            throw new Error(
                "Statistics unavailable."
            );
        }

        if (
            selectedPlayers[1] !== player1 ||
            selectedPlayers[2] !== player2 ||
            document.getElementById("player1Season").value !== season1 ||
            document.getElementById("player2Season").value !== season2 ||
            document.getElementById("player1Type").value !== type1 ||
            document.getElementById("player2Type").value !== type2
        ) {

            results.textContent =
                "Selection changed. Please compare again.";

            return;
        }

        lastComparison = {
            player1,
            player2,
            stats1,
            stats2,
            season1,
            season2,
            type1,
            type2
        };

        renderSavedComparison();

    } catch (error) {

        results.innerHTML =
            "<h2>Comparison Results</h2>" +
            "<p>Statistics are unavailable. Try another season or competition.</p>";

        console.error(error);

    } finally {

        compareButton.disabled = false;

        compareButton.textContent =
            "COMPARE PLAYERS";
    }
}


// ========================================
// DISPLAY COMPARISON TABLE
// ========================================

function displayComparison(
    player1,
    player2,
    stats1,
    stats2,
    season1,
    season2,
    type1,
    type2,
    collapsedSections = new Set(),
    previousGraphState = null
) {

    const results = document.getElementById(
        "comparisonResults"
    );

    results.replaceChildren();

    const heading = document.createElement("h2");

    heading.textContent =
        comparisonStatMode === "totals"
            ? "Comparison Results — Totals"
            : "Comparison Results — Per Game Averages";

    results.appendChild(heading);

    const table = document.createElement("table");

    table.className = "comparison-table";

    const header = table.createTHead().insertRow();

    const headings = [

        `${player1.first_name} ${player1.last_name} — ${season1 === "career" ? "Career" : season1} (${type1})`,

        "Statistic",

        `${player2.first_name} ${player2.last_name} — ${season2 === "career" ? "Career" : season2} (${type2})`

    ];

    headings.forEach(label => {

        const th = document.createElement("th");

        th.textContent = label;

        header.appendChild(th);

    });

    const categories = [

        ["SECTION", "General"],

        ["GP", "Games Played"],
        ["MPG", "Minutes Per Game"],
        ["PPG", "Points Per Game"],
        ["RPG", "Rebounds Per Game"],
        ["APG", "Assists Per Game"],
        ["TPG", "Turnovers Per Game"],

        ["SECTION", "Shooting"],

        ["FGM", "Field Goals Made"],
        ["FGA", "Field Goals Attempted"],
        ["FG_PCT", "Field Goal %"],

        ["FG3M", "Three-Pointers Made"],
        ["FG3A", "Three-Pointers Attempted"],
        ["FG3_PCT", "Three-Point %"],

        ["FTM", "Free Throws Made"],
        ["FTA", "Free Throws Attempted"],
        ["FT_PCT", "Free Throw %"],

        ["TS_PCT", "True Shooting %"],
        ["EFG_PCT", "Effective Field Goal %"],

        ["SECTION", "Defense & Other"],

        ["ORPG", "Offensive Rebounds"],
        ["DRPG", "Defensive Rebounds"],
        ["SPG", "Steals Per Game"],
        ["BPG", "Blocks Per Game"],
        ["PFPG", "Personal Fouls Per Game"]

    ];

    const tbody = table.createTBody();

    let currentSection = "";

    categories.forEach(([key, label]) => {

        // ========================================
        // COLLAPSIBLE STATISTIC CATEGORIES
        // ========================================

        if (key === "SECTION") {

            currentSection = label;

            const sectionRow = tbody.insertRow();

            sectionRow.className =
                "comparison-section-row";

            const sectionCell = sectionRow.insertCell();

            sectionCell.colSpan = 3;

            const toggle = document.createElement("button");

            toggle.className =
                "comparison-section-toggle";

            toggle.type = "button";

            toggle.dataset.section = label;

            const initiallyExpanded =
                !collapsedSections.has(label);

            toggle.setAttribute(
                "aria-expanded",
                String(initiallyExpanded)
            );

            const sectionTitle =
                document.createElement("span");

            sectionTitle.textContent = label;

            const arrow = document.createElement("span");

            arrow.className = "section-arrow";

            arrow.textContent = "▾";

            arrow.setAttribute(
                "aria-hidden",
                "true"
            );

            toggle.append(sectionTitle, arrow);

            sectionCell.appendChild(toggle);

            toggle.addEventListener("click", () => {

                const isExpanded =
                    toggle.getAttribute("aria-expanded") === "true";

                toggle.setAttribute(
                    "aria-expanded",
                    String(!isExpanded)
                );

                let nextRow =
                    sectionRow.nextElementSibling;

                while (
                    nextRow &&
                    !nextRow.classList.contains(
                        "comparison-section-row"
                    )
                ) {

                    const row = nextRow;

                    row.hidden = false;

                    Array.from(row.cells).forEach(cell => {

                        let wrapper = cell.querySelector(
                            ".animated-cell"
                        );

                        if (!wrapper) {

                            wrapper =
                                document.createElement("div");

                            wrapper.className =
                                "animated-cell";

                            while (cell.firstChild) {

                                wrapper.appendChild(
                                    cell.firstChild
                                );
                            }

                            cell.appendChild(wrapper);
                        }

                        cell.classList.add(
                            "animated-stat-cell"
                        );

                        if (isExpanded) {

                            wrapper.style.maxHeight =
                                (wrapper.scrollHeight + 28) + "px";

                            wrapper.getBoundingClientRect();

                            wrapper.classList.add(
                                "collapsed"
                            );

                            wrapper.style.maxHeight = "0px";

                        } else {

                            wrapper.classList.remove(
                                "collapsed"
                            );

                            wrapper.style.maxHeight = "0px";

                            wrapper.getBoundingClientRect();

                            wrapper.style.maxHeight =
                                (wrapper.scrollHeight + 28) + "px";
                        }

                    });

                    nextRow =
                        nextRow.nextElementSibling;
                }

            });

            return;
        }

        // ========================================
        // AVERAGES / TOTALS LABELS
        // ========================================

        if (
            comparisonStatMode === "totals" &&
            comparisonTotalKeys[key]
        ) {

            label =
                "Total " +
                label.replace(" Per Game", "");
        }

        const value1 = getComparisonStat(
            stats1,
            key
        );

        const value2 = getComparisonStat(
            stats2,
            key
        );

        const row = tbody.insertRow();

        const left = row.insertCell();

        const middle = row.insertCell();

        const right = row.insertCell();

        const maximum = Math.max(
            value1 ?? 0,
            value2 ?? 0,
            0
        );

        // ========================================
        // COMPARISON BARS
        // ========================================

        function createStatBar(cell, value, side) {

            const number =
                document.createElement("div");

            number.className =
                "comparison-value";

            number.textContent =
                formatComparisonValue(value, key);

            const track =
                document.createElement("div");

            track.className =
                `comparison-bar-track ${side}`;

            const bar =
                document.createElement("div");

            bar.className =
                "comparison-bar";

            const percentage =
                maximum > 0 &&
                Number.isFinite(value)
                    ? Math.max(
                        0,
                        value / maximum * 100
                    )
                    : 0;

            bar.style.width =
                `${percentage}%`;

            track.appendChild(bar);

            cell.append(number, track);
        }

        createStatBar(
            left,
            value1,
            "left"
        );

        middle.textContent = label;

        middle.className =
            "comparison-stat-label";

        createStatBar(
            right,
            value2,
            "right"
        );

        // ========================================
        // STATISTIC HIGHLIGHTING
        // ========================================

        if (
            value1 != null &&
            value2 != null &&
            value1 !== value2
        ) {

            const lowerIsBetter =
    key === "TPG" || key === "PFPG";

            const playerOneLeads =
                lowerIsBetter
                    ? value1 < value2
                    : value1 > value2;

            if (playerOneLeads) {

                left.classList.add(
                    "comparison-winner"
                );

            } else {

                right.classList.add(
                    "comparison-winner"
                );
            }
        }

        // Preserve collapsed sections

        if (collapsedSections.has(currentSection)) {

            Array.from(row.cells).forEach(cell => {

                const wrapper =
                    document.createElement("div");

                wrapper.className =
                    "animated-cell collapsed";

                while (cell.firstChild) {

                    wrapper.appendChild(
                        cell.firstChild
                    );
                }

                wrapper.style.maxHeight = "0px";

                cell.classList.add(
                    "animated-stat-cell"
                );

                cell.appendChild(wrapper);

            });
        }

    });

    const container = document.createElement("div");

    container.className = "table-container";

    container.appendChild(table);

    results.appendChild(container);

    initializeComparisonDashboard(
        player1,
        player2,
        stats1,
        stats2,
        season1,
        season2,
        type1,
        type2,
        previousGraphState
    );
}


// ========================================
// HIDE COMPARISON DASHBOARD
// ========================================

function hideComparisonDashboard() {

    const dashboard = document.getElementById(
        "comparisonDashboard"
    );

    if (dashboard) {

        dashboard.hidden = true;
    }

    if (comparisonChart) {

        comparisonChart.destroy();

        comparisonChart = null;
    }

    comparisonGraphState = null;
}


// ========================================
// INITIALIZE INTERACTIVE DASHBOARD
// ========================================

function initializeComparisonDashboard(
    player1,
    player2,
    stats1,
    stats2,
    season1,
    season2,
    type1,
    type2,
    previousGraphState = null
) {

    const dashboard = document.getElementById(
        "comparisonDashboard"
    );

    if (!dashboard) return;

    if (typeof Chart === "undefined") {

        console.error(
            "Chart.js is unavailable."
        );

        return;
    }

    hideComparisonDashboard();

    const name1 =
        `${player1.first_name} ${player1.last_name}`;

    const name2 =
        `${player2.first_name} ${player2.last_name}`;

    comparisonGraphState = {

        player1,
        player2,

        name1,
        name2,

        stats1,
        stats2,

        season1,
        season2,

        type1,
        type2,

        data1: Array.isArray(stats1.chart_data)
            ? stats1.chart_data
            : [],

        data2: Array.isArray(stats2.chart_data)
            ? stats2.chart_data
            : [],

        metric:
            previousGraphState?.metric ||
            comparisonMetrics[0],

        mode:
            previousGraphState?.mode ||
            "career_year",

        graphType:
            previousGraphState?.graphType ||
            "line"

    };

    dashboard.hidden = false;

    document.getElementById(
        "graphPlayerOneName"
    ).textContent = name1;

    document.getElementById(
        "graphPlayerTwoName"
    ).textContent = name2;

    document.getElementById(
        "comparisonLegendOne"
    ).textContent = name1;

    document.getElementById(
        "comparisonLegendTwo"
    ).textContent = name2;

    const modeLabel =
        comparisonStatMode === "totals"
            ? "Totals"
            : "Per Game Averages";

    document.getElementById(
        "comparisonDashboardSubtitle"
    ).textContent =
        `${name1} · ${type1} | ${name2} · ${type2} | ${modeLabel}`;

    const image1 = document.getElementById(
        "graphPlayerOneImage"
    );

    const image2 = document.getElementById(
        "graphPlayerTwoImage"
    );

    image1.hidden = false;

    image2.hidden = false;

    image1.onerror = () => {

        image1.hidden = true;
    };

    image2.onerror = () => {

        image2.hidden = true;
    };

    image1.src =
        `https://cdn.nba.com/headshots/nba/latest/1040x760/${player1.nba_id}.png`;

    image2.src =
        `https://cdn.nba.com/headshots/nba/latest/1040x760/${player2.nba_id}.png`;

    image1.alt = name1;

    image2.alt = name2;

    createComparisonGraphCards();

    updateComparisonDashboard();
}


// ========================================
// CREATE CLICKABLE STAT CARDS
// ========================================

function createComparisonGraphCards() {

    const state = comparisonGraphState;

    if (!state) return;

    const container = document.getElementById(
        "comparisonGraphCards"
    );

    container.replaceChildren();

    comparisonMetrics.forEach((metric, index) => {

        const value1 = getComparisonStat(
            state.stats1,
            metric.key
        );

        const value2 = getComparisonStat(
            state.stats2,
            metric.key
        );

        const maximum = Math.max(
            value1 ?? 0,
            value2 ?? 0,
            0
        );

        const width1 =
            maximum > 0 &&
            Number.isFinite(value1)
                ? Math.max(
                    0,
                    value1 / maximum * 100
                )
                : 0;

        const width2 =
            maximum > 0 &&
            Number.isFinite(value2)
                ? Math.max(
                    0,
                    value2 / maximum * 100
                )
                : 0;

        const button = document.createElement("button");

        button.type = "button";

        button.className =
            "dashboard-stat-card";

        button.dataset.metric =
            metric.key;

        button.style.animationDelay =
            `${index * 40}ms`;

        button.innerHTML = `

            <div class="dashboard-card-header">

                <span class="dashboard-card-label">

                    ${getMetricLabel(metric)}

                </span>

                <span class="dashboard-card-arrow">

                    ↗

                </span>

            </div>

            <div class="comparison-card-values">

                <div class="comparison-card-stat">

                    <span>Player 1</span>

                    <strong class="comparison-value-one">

                        ${formatComparisonValue(
                            value1,
                            metric.key
                        )}

                    </strong>

                </div>

                <div class="comparison-bar-track">

                    <div
                        class="comparison-bar-fill comparison-bar-one"
                        style="width: ${width1}%">
                    </div>

                </div>

                <div class="comparison-card-stat">

                    <span>Player 2</span>

                    <strong class="comparison-value-two">

                        ${formatComparisonValue(
                            value2,
                            metric.key
                        )}

                    </strong>

                </div>

                <div class="comparison-bar-track">

                    <div
                        class="comparison-bar-fill comparison-bar-two"
                        style="width: ${width2}%">
                    </div>

                </div>

            </div>

            <span class="dashboard-card-footer">

                View Breakdown

            </span>

        `;

        button.addEventListener("click", () => {

            if (!comparisonGraphState) return;

            comparisonGraphState.metric =
                metric;

            updateComparisonDashboard();

        });

        container.appendChild(button);

    });
}


// ========================================
// PREPARE GRAPH DATA
// ========================================

function getComparisonGraphData() {

    const state = comparisonGraphState;

    const key = state.metric.key;

    if (state.mode === "averages") {

        return {

            labels: [

                comparisonStatMode === "totals"
                    ? "Selected Totals"
                    : "Selected Averages"

            ],

            values1: [

                getComparisonStat(
                    state.stats1,
                    key
                )

            ],

            values2: [

                getComparisonStat(
                    state.stats2,
                    key
                )

            ]

        };
    }

    const mode = state.mode;

    const map1 = new Map();

    const map2 = new Map();

    state.data1.forEach(row => {

        const label = row[mode];

        if (label != null) {

            map1.set(
                label,
                getComparisonStat(row, key)
            );
        }

    });

    state.data2.forEach(row => {

        const label = row[mode];

        if (label != null) {

            map2.set(
                label,
                getComparisonStat(row, key)
            );
        }

    });

    let labels = [

        ...new Set([

            ...map1.keys(),

            ...map2.keys()

        ])

    ];

    if (mode === "season") {

        labels.sort();

        if (labels.length) {

            const first =
                Number(labels[0].slice(0, 4));

            const last = Number(
                labels[labels.length - 1].slice(0, 4)
            );

            labels = [];

            for (
                let year = first;
                year <= last;
                year++
            ) {

                labels.push(
                    `${year}-${String(year + 1).slice(-2)}`
                );
            }
        }

    } else {

        labels.sort(
            (a, b) => a - b
        );

        if (labels.length) {

            const first = labels[0];

            const last =
                labels[labels.length - 1];

            labels = [];

            for (
                let n = first;
                n <= last;
                n++
            ) {

                labels.push(n);
            }
        }
    }

    return {

        labels,

        values1: labels.map(label =>

            map1.get(label) ?? null

        ),

        values2: labels.map(label =>

            map2.get(label) ?? null

        )

    };
}


// ========================================
// UPDATE COMPARISON DASHBOARD
// ========================================

function updateComparisonDashboard() {

    const state = comparisonGraphState;

    if (!state) return;

    const key = state.metric.key;

    const metricLabel = getMetricLabel(
        state.metric
    );

    const value1 = getComparisonStat(
        state.stats1,
        key
    );

    const value2 = getComparisonStat(
        state.stats2,
        key
    );

    document.getElementById(
        "graphPlayerOneValue"
    ).textContent =
        formatComparisonValue(value1, key);

    document.getElementById(
        "graphPlayerTwoValue"
    ).textContent =
        formatComparisonValue(value2, key);

    const selection1 =
        state.season1 === "career"
            ? "Career"
            : state.season1;

    const selection2 =
        state.season2 === "career"
            ? "Career"
            : state.season2;

    document.getElementById(
        "graphPlayerOneLabel"
    ).textContent =
        `${metricLabel} · ${selection1}`;

    document.getElementById(
        "graphPlayerTwoLabel"
    ).textContent =
        `${metricLabel} · ${selection2}`;

    document.getElementById(
        "comparisonGraphTitle"
    ).textContent =
        metricLabel + " Comparison";

    document.querySelectorAll(
        "#comparisonGraphCards .dashboard-stat-card"
    ).forEach(card => {

        const active =
            card.dataset.metric === key;

        card.classList.toggle(
            "active",
            active
        );

        card.setAttribute(
            "aria-pressed",
            String(active)
        );

    });

    document.querySelectorAll(
        ".comparison-mode-button"
    ).forEach(button => {

        const active =
            button.dataset.mode === state.mode;

        button.classList.toggle(
            "active",
            active
        );

        button.setAttribute(
            "aria-pressed",
            String(active)
        );

        if (button.dataset.mode === "averages") {

            const bothCareer =
                state.season1 === "career" &&
                state.season2 === "career";

            if (comparisonStatMode === "totals") {

                button.textContent = bothCareer
                    ? "Career Totals"
                    : "Selected Totals";

            } else {

                button.textContent = bothCareer
                    ? "Career Averages"
                    : "Selected Averages";
            }
        }

    });

    const isBar =
        state.graphType === "bar" ||
        state.mode === "averages";

    document.getElementById(
        "compareLineButton"
    ).classList.toggle(
        "active",
        !isBar
    );

    document.getElementById(
        "compareBarButton"
    ).classList.toggle(
        "active",
        isBar
    );

    document.getElementById(
        "compareLineButton"
    ).disabled =
        state.mode === "averages";

    updateComparisonDifference();

    renderComparisonGraph();
}


// ========================================
// RENDER MAIN COMPARISON GRAPH
// ========================================

function renderComparisonGraph() {

    const state = comparisonGraphState;

    if (!state) return;

    const graphData =
        getComparisonGraphData();

    const canvas = document.getElementById(
        "comparisonMainChart"
    );

    if (comparisonChart) {

        comparisonChart.destroy();

        comparisonChart = null;
    }

    const graphType =
        state.mode === "averages"
            ? "bar"
            : state.graphType;

    const axisLabels = {

        career_year: "Career Year",

        season: "NBA Season",

        age: "Player Age",

        averages:
            comparisonStatMode === "totals"
                ? "Selected Totals"
                : "Selected Averages"

    };

    function createDataset(
        name,
        values,
        color
    ) {

        return {

            label: name,

            data: values,

            borderColor: color,

            backgroundColor: color,

            borderWidth:
                graphType === "line"
                    ? 3
                    : 0,

            pointRadius: 3,

            pointHoverRadius: 7,

            pointBackgroundColor: color,

            tension: 0.25,

            borderRadius: 5,

            fill: false,

            spanGaps: false,

            maxBarThickness: 70

        };
    }

    comparisonChart = new Chart(canvas, {

        type: graphType,

        data: {

            labels: graphData.labels,

            datasets: [

                createDataset(
                    state.name1,
                    graphData.values1,
                    comparisonOrange
                ),

                createDataset(
                    state.name2,
                    graphData.values2,
                    comparisonBlue
                )

            ]

        },

        options: {

            responsive: true,

            maintainAspectRatio: false,

            animation: {

                duration: 500

            },

            interaction: {

                mode: "index",

                intersect: false

            },

            plugins: {

                legend: {

                    display: false

                },

                tooltip: {

                    backgroundColor: "#222222",

                    titleColor: "#FFFFFF",

                    bodyColor: "#FFFFFF",

                    padding: 14,

                    cornerRadius: 8,

                    callbacks: {

                        label: function(context) {

                            return context.dataset.label +
                                ": " +
                                formatComparisonValue(
                                    context.raw,
                                    state.metric.key
                                );
                        }

                    }

                }

            },

            scales: {

                x: {

                    title: {

                        display: true,

                        text: axisLabels[state.mode],

                        color: "#AAAAAA"

                    },

                    ticks: {

                        color: "#AAAAAA",

                        maxRotation: 45,

                        autoSkip: true

                    },

                    grid: {

                        display: false

                    },

                    border: {

                        color: "#454545"

                    }

                },

                y: {

                    beginAtZero: true,

                    ticks: {

                        color: "#AAAAAA",

                        callback: function(value) {

                            if (
                                state.metric.key.endsWith("PCT")
                            ) {

                                return value + "%";
                            }

                            if (
                                comparisonStatMode === "totals"
                            ) {

                                return Number(value)
                                    .toLocaleString("en-US");
                            }

                            return value;
                        }

                    },

                    grid: {

                        color: "#353535"

                    },

                    border: {

                        display: false

                    }

                }

            }

        }

    });
}


// ========================================
// STATISTICAL DIFFERENCE
// ========================================

function updateComparisonDifference() {

    const state = comparisonGraphState;

    if (!state) return;

    const key = state.metric.key;

    const value1 = getComparisonStat(
        state.stats1,
        key
    );

    const value2 = getComparisonStat(
        state.stats2,
        key
    );

    const differenceElement =
        document.getElementById(
            "comparisonDifference"
        );

    const descriptionElement =
        document.getElementById(
            "comparisonDifferenceDescription"
        );

    if (
        !Number.isFinite(value1) ||
        !Number.isFinite(value2)
    ) {

        differenceElement.textContent = "—";

        differenceElement.style.color =
            "#FFFFFF";

        descriptionElement.textContent =
            "Statistics unavailable for this selection.";

        return;
    }

    const difference =
        Math.abs(value1 - value2);

    const isPercentage =
        key.endsWith("PCT");

    if (isPercentage) {

        differenceElement.textContent =
            difference.toFixed(1) +
            " percentage points";

    } else {

        differenceElement.textContent =
            formatComparisonValue(
                difference,
                key
            );
    }

    const tolerance =
        comparisonStatMode === "totals" &&
        !isPercentage
            ? 0
            : 0.05;

    if (
        difference === 0 ||
        difference < tolerance
    ) {

        differenceElement.style.color =
            "#FFFFFF";

        descriptionElement.textContent =
            "Both players have approximately equal selected statistics.";

        return;
    }

    const playerOneHigher =
        value1 > value2;

    const higherPlayer =
        playerOneHigher
            ? state.name1
            : state.name2;

    differenceElement.style.color =
        playerOneHigher
            ? comparisonOrange
            : comparisonBlue;

    const statisticMode =
        isPercentage
            ? "percentage"
            : comparisonStatMode === "totals"
                ? "total"
                : "average";

    descriptionElement.textContent =
        `${higherPlayer} has the higher selected ${statisticMode} for ${state.metric.label.toLowerCase()}.`;
}


// ========================================
// COMPARE BUTTON
// ========================================

document.getElementById(
    "compareButton"
).addEventListener(
    "click",
    comparePlayers
);


// ========================================
// GRAPH MODE BUTTONS
// ========================================

document.querySelectorAll(
    ".comparison-mode-button"
).forEach(button => {

    button.addEventListener("click", () => {

        if (!comparisonGraphState) return;

        comparisonGraphState.mode =
            button.dataset.mode;

        updateComparisonDashboard();

    });

});


// ========================================
// LINE GRAPH BUTTON
// ========================================

document.getElementById(
    "compareLineButton"
)?.addEventListener("click", () => {

    if (!comparisonGraphState) return;

    if (
        comparisonGraphState.mode === "averages"
    ) {
        return;
    }

    comparisonGraphState.graphType =
        "line";

    updateComparisonDashboard();

});


// ========================================
// BAR GRAPH BUTTON
// ========================================

document.getElementById(
    "compareBarButton"
)?.addEventListener("click", () => {

    if (!comparisonGraphState) return;

    comparisonGraphState.graphType =
        "bar";

    updateComparisonDashboard();

});


// ========================================
// AVERAGES / TOTALS BUTTONS
// ========================================

document.getElementById(
    "compareAveragesButton"
)?.addEventListener("click", () => {

    setComparisonStatMode("averages");

});


document.getElementById(
    "compareTotalsButton"
)?.addEventListener("click", () => {

    setComparisonStatMode("totals");

});


// ========================================
// SEASON / COMPETITION CHANGE EVENTS
// ========================================

[
    "player1Season",
    "player2Season",
    "player1Type",
    "player2Type"

].forEach(id => {

    document.getElementById(id)
        ?.addEventListener("change", () => {

            invalidateComparison(
                "Selection updated. Compare again."
            );

        });

});


// ========================================
// DEFAULT COMPARISON MODE
// ========================================

setComparisonStatMode("averages");

// ========================================
// HISTORICAL TEAM INFORMATION
// ========================================

function updateComparePlayerTeam(slot) {

    const player = selectedPlayers[slot];

    if (!player) return;

    const card = document.getElementById(
        `player${slot}Card`
    );

    const seasonSelect = document.getElementById(
        `player${slot}Season`
    );

    if (!card || !seasonSelect) return;

    const teamLabel = card.querySelector(
        ".compare-selected-team"
    );

    if (!teamLabel) return;

    const season = seasonSelect.value;

    // Remove the previous team logo

    card.querySelectorAll(".compare-team-logo")
        .forEach(logo => logo.remove());

    // Career selection

    if (season === "career") {

        teamLabel.textContent = "Career Overview";

        return;
    }

    // Retrieve the teams for the selected season

    const seasonTeams =
        player.season_teams?.[season] || [];

    if (!seasonTeams.length) {

        teamLabel.textContent = "Team unavailable";

        return;
    }

    // Display all teams from the selected season

    teamLabel.textContent = seasonTeams
        .map(team => team.name)
        .join(" / ");

    // Display a logo for single-team seasons

    if (seasonTeams.length === 1) {

        const team = seasonTeams[0];

        if (team.logo) {

            const logo = document.createElement("img");

            logo.className = "compare-team-logo";

            logo.src = team.logo;

            logo.alt = "";

            logo.onerror = () => logo.remove();

            card.prepend(logo);
        }
    }
}


// ========================================
// AUTOMATIC TEAM UPDATES
// ========================================

[1, 2].forEach(slot => {

    document.getElementById(
        `player${slot}Season`
    )?.addEventListener("change", () => {

        updateComparePlayerTeam(slot);

    });

});
// ========================================
// DIRECTORY QUICK COMPARE
// ========================================

async function initializeDirectoryComparison() {

    const params = new URLSearchParams(
        window.location.search
    );

    const playerName = params.get("player1");

    const nbaId = Number(params.get("nba_id"));

    if (!playerName) return;

    const input = document.getElementById(
        "player1Input"
    );

    const results = document.getElementById(
        "player1Results"
    );

    if (!input || !results) return;

    cancelPlayerSearch(1);

    if (!Number.isSafeInteger(nbaId) || nbaId <= 0) {

        input.value = playerName;

        results.textContent =
            "Invalid player ID. Please search manually.";

        return;
    }

    const nameParts = playerName.trim().split(/\s+/);

    const player = {

        first_name: nameParts.shift(),

        last_name: nameParts.join(" "),

        nba_id: nbaId,

        position: ""

    };

    console.log(
        "QUICK COMPARE USING NBA ID:",
        playerName,
        nbaId
    );

    await selectComparePlayer(1, player);

}


// ========================================
// INITIALIZE QUICK COMPARE
// ========================================

if (document.readyState === "loading") {

    document.addEventListener(
        "DOMContentLoaded",
        initializeDirectoryComparison
    );

} else {

    initializeDirectoryComparison();
}