
document.addEventListener("DOMContentLoaded", () => {

    const input = document.getElementById("playerInput");
    const form = document.getElementById("playerSearchForm");
    const clearButton = document.getElementById("clearPlayerSearch");

    const discovery = document.getElementById("searchDiscovery");
    const eraGrid = document.getElementById("searchEraGrid");

    const liveSection = document.getElementById("liveSearchSection");
    const results = document.getElementById("liveSearchResults");
    const resultCount = document.getElementById("liveSearchCount");
    const pagination = document.getElementById("searchResultPagination");

    const recentList = document.getElementById("recentSearchList");
    const clearHistory = document.getElementById("clearRecentSearches");

    const STORAGE_KEY = "yhb_recent_searches";

    let searchTimer = null;
    let controller = null;
    let requestVersion = 0;
    let openingProfile = false;

    const state = {
        query: "",
        status: "all",
        page: 1
    };

    const profileCache = new Map();

    const eras = [

        {
            key: "1940s-1950s",
            decade: "1940s–1950s",
            title: "The Early Years",
            players: "George Mikan · Bob Cousy",
            image: 77449
        },

        {
            key: "1960s",
            decade: "1960s",
            title: "The Big Men",
            players: "Wilt Chamberlain · Bill Russell",
            image: 76375
        },

        {
            key: "1970s",
            decade: "1970s",
            title: "A Changing League",
            players: "Kareem Abdul-Jabbar · Julius Erving",
            image: 76003
        },

        {
            key: "1980s",
            decade: "1980s",
            title: "Bird & Magic",
            players: "Larry Bird · Magic Johnson",
            image: 77142
        },

        {
            key: "1990s",
            decade: "1990s",
            title: "The Jordan Era",
            players: "Michael Jordan · Hakeem Olajuwon",
            image: 893
        },

        {
            key: "2000s",
            decade: "2000s",
            title: "A New Generation",
            players: "Kobe Bryant · Shaq · Tim Duncan",
            image: 977
        },

        {
            key: "2010s",
            decade: "2010s",
            title: "The Modern Revolution",
            players: "LeBron James · Curry · Durant",
            image: 2544
        },

        {
            key: "2020s",
            decade: "2020s",
            title: "Today's NBA",
            players: "Nikola Jokić · Luka · Shai",
            image: 203999
        }

    ];


    function escapeHTML(value) {

        return String(value ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#039;");
    }


    function normalizeName(value) {

        return String(value || "")
            .normalize("NFKD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9]/g, "");
    }


    function headshot(nbaId) {

        return "https://cdn.nba.com/headshots/" +
            `nba/latest/1040x760/${nbaId}.png`;
    }


    function formatNumber(value) {

        return Number(value || 0).toLocaleString();
    }


    // ========================================
    // HISTORICAL ERA CARDS
    // ========================================

    function renderEraCards(counts = {}) {

        eraGrid.innerHTML = eras.map(era => {

            const count = counts[era.key];

            return `
                <a
                    class="search-era-card"
                    href="/players?era=${era.key}"
                >

                    <div class="search-era-content">

                        <div class="search-era-decade">
                            ${escapeHTML(era.decade)}
                        </div>

                        <div class="search-era-title">
                            ${escapeHTML(era.title)}
                        </div>

                        <div class="search-era-players">
                            ${escapeHTML(era.players)}
                        </div>

                        <div class="search-era-bottom">

                            <span class="search-era-count">

                                ${count == null
                                    ? "Explore Players"
                                    : `${formatNumber(count)} players`
                                }

                            </span>

                            <span class="search-era-link">
                                Browse Era ↗
                            </span>

                        </div>

                    </div>

                    <div class="search-era-image">

                        <img
                            src="${headshot(era.image)}"
                            alt=""
                            loading="lazy"
                        >

                    </div>

                </a>
            `;

        }).join("");

        eraGrid.querySelectorAll("img").forEach(image => {

            const fallback = () => {

                image.hidden = true;

                image.parentElement.classList.add(
                    "image-unavailable"
                );
            };

            image.addEventListener("error", fallback);

            if (image.complete && image.naturalWidth === 0) {
                fallback();
            }
        });
    }


    async function loadEraCounts() {

        renderEraCards();

        try {

            const response = await fetch("/api/eras");

            if (!response.ok) {
                throw new Error("Era data unavailable.");
            }

            const data = await response.json();

            const counts = {};

            data.eras.forEach(era => {

                counts[era.era] = era.count;
            });

            document.getElementById(
                "searchPlayerCount"
            ).textContent = formatNumber(data.total_players);

            renderEraCards(counts);

        } catch (error) {

            console.error("Era data error:", error);
        }
    }


    // ========================================
    // RECENT SEARCHES
    // ========================================

    function getRecentSearches() {

        try {

            const history = JSON.parse(
                localStorage.getItem(STORAGE_KEY) || "[]"
            );

            return Array.isArray(history)

                ? history.filter(item => typeof item === "string")

                : [];

        } catch {

            return [];
        }
    }


    function saveRecentSearch(name) {

        const cleanName = name.trim();

        if (!cleanName) return;

        let history = getRecentSearches();

        history = history.filter(item =>

            normalizeName(item) !== normalizeName(cleanName)
        );

        history.unshift(cleanName);

        history = history.slice(0, 6);

        try {

            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify(history)
            );

        } catch (error) {

            console.error("Unable to save search history:", error);
        }

        renderRecentSearches();
    }


    function renderRecentSearches() {

        const history = getRecentSearches();

        clearHistory.hidden = history.length === 0;

        if (!history.length) {

            recentList.innerHTML = `
                <div class="recent-search-empty">
                    Your recent player searches will appear here.
                </div>
            `;

            return;
        }

        recentList.innerHTML = history.map(name => `
            <button
                type="button"
                class="recent-search-row"
                data-name="${escapeHTML(name)}"
            >

                <span class="recent-search-icon">↶</span>

                <span class="recent-search-name">
                    ${escapeHTML(name)}
                </span>

                <span class="recent-search-arrow">↗</span>

            </button>
        `).join("");

        recentList.querySelectorAll("[data-name]")
            .forEach(button => {

                button.addEventListener("click", () => {

                    input.value = button.dataset.name;

                    state.page = 1;
                    state.status = "all";

                    updateFilters();

                    performSearch();
                });
            });
    }


    clearHistory.addEventListener("click", () => {

        try {

            localStorage.removeItem(STORAGE_KEY);

        } catch (error) {

            console.error(error);
        }

        renderRecentSearches();
    });


    // ========================================
    // SEARCH VIEW
    // ========================================

    function showDiscovery() {

        if (controller) {
            controller.abort();
        }

        requestVersion++;

        state.query = "";
        state.page = 1;

        discovery.hidden = false;
        liveSection.hidden = true;
        clearButton.hidden = true;

        results.innerHTML = "";
        pagination.innerHTML = "";
        resultCount.textContent = "";
    }


    function showSearchResults() {

        discovery.hidden = true;
        liveSection.hidden = false;
        clearButton.hidden = false;
    }


    function updateFilters() {

        document.querySelectorAll(".search-filter")
            .forEach(button => {

                button.classList.toggle(
                    "active",
                    button.dataset.status === state.status
                );
            });
    }


    // ========================================
    // LIVE PLAYER SEARCH
    // ========================================

    async function performSearch() {

        clearTimeout(searchTimer);

        const query = input.value.trim();

        if (!query) {

            showDiscovery();
            return;
        }

        if (query !== state.query) {

            state.page = 1;
        }

        state.query = query;

        showSearchResults();

        if (controller) {

            controller.abort();
        }

        controller = new AbortController();

        const version = ++requestVersion;

        resultCount.textContent = "";
        pagination.innerHTML = "";

        results.innerHTML = `
            <div class="search-loading">

                <div class="search-basketball"></div>

                <p>Searching NBA players...</p>

            </div>
        `;

        const params = new URLSearchParams({

            search: query,
            status: state.status,
            sort: "asc",
            page: String(state.page)

        });

        try {

            const response = await fetch(
                `/api/directory?${params.toString()}`,
                { signal: controller.signal }
            );

            if (!response.ok) {

                throw new Error("Unable to retrieve players.");
            }

            const data = await response.json();

            if (version !== requestVersion) return;

            state.page = data.page;

            resultCount.textContent =
                `${formatNumber(data.total)} players found`;

            renderPlayers(data.players);
            renderPagination(data);

        } catch (error) {

            if (error.name === "AbortError") return;

            if (version !== requestVersion) return;

            results.innerHTML = `
                <div class="search-empty">

                    <h3>Unable to search players</h3>

                    <p>Please try again.</p>

                </div>
            `;
        }
    }


    // ========================================
    // PLAYER SEARCH RESULTS
    // ========================================

    function renderPlayers(playerList) {

        if (!playerList.length) {

            results.innerHTML = `
                <div class="search-empty">

                    <h3>No players found</h3>

                    <p>Try another name or change your filters.</p>

                </div>
            `;

            return;
        }

        results.innerHTML = playerList.map(player => {

            const name = escapeHTML(player.full_name);

            const years =
                player.from_year != null &&
                player.to_year != null

                    ? `${player.from_year}–${player.to_year + 1}`

                    : "";

            return `
                <button
                    type="button"
                    class="live-player-row"
                    data-name="${name}"
                    data-nba-id="${player.nba_id}"
                >

                    <div class="live-player-image">

                        <img
                            src="${escapeHTML(player.headshot)}"
                            alt="${name}"
                            loading="lazy"
                        >

                    </div>

                    <div class="live-player-info">

                        <h3>${name}</h3>

                        <div class="live-player-meta">

                            <span class="live-player-dot
                                ${player.is_active ? "active" : ""}">
                            </span>

                            <span>
                                ${player.is_active ? "Active" : "Retired"}
                            </span>

                            ${years ? `<span>· ${years}</span>` : ""}

                        </div>

                    </div>

                    <div class="live-player-link">
                        View Profile ↗
                    </div>

                </button>
            `;

        }).join("");

        results.querySelectorAll("img").forEach(image => {

            const fallback = () => {

                image.parentElement.innerHTML = `
                    <svg viewBox="0 0 200 160">

                        <circle
                            cx="100"
                            cy="52"
                            r="32"
                            fill="#777"
                        />

                        <path
                            d="M30 160 Q30 95 100 95
                               Q170 95 170 160"
                            fill="#777"
                        />

                    </svg>
                `;
            };

            image.addEventListener("error", fallback);

            if (image.complete && image.naturalWidth === 0) {
                fallback();
            }
        });

        results.querySelectorAll(".live-player-row")
            .forEach(row => {

                row.addEventListener("click", () => {

                    openProfile(
                        row.dataset.name,
                        row.dataset.nbaId,
                        row
                    );
                });
            });
    }


        // ========================================
    // OPEN PLAYER PROFILE
    // ========================================

    window.addEventListener("pageshow", () => {

        openingProfile = false;

        document.querySelectorAll(".live-player-row")
            .forEach(row => {

                row.disabled = false;

                const link = row.querySelector(
                    ".live-player-link"
                );

                if (link) {

                    link.textContent = "View Profile ↗";

                }

            });

    });


    function openProfile(name, nbaId, row) {

        if (openingProfile) return;

        const id = Number(nbaId);

        if (!Number.isSafeInteger(id) || id <= 0) {

            alert(`Unable to identify ${name}.`);

            return;

        }

        openingProfile = true;

        row.disabled = true;

        const link = row.querySelector(
            ".live-player-link"
        );

        if (link) {

            link.textContent = "Opening...";

        }

        saveRecentSearch(name);

        console.log(
            "SEARCH DIRECT NBA PROFILE:",
            name,
            id
        );

        window.location.href = `/player/nba/${id}`;

    }
    // ========================================
    // PAGINATION
    // ========================================

    function renderPagination(data) {

        if (data.total_pages <= 1) {

            pagination.innerHTML = "";
            return;
        }

        pagination.innerHTML = `

            <button
                class="search-page-button"
                id="searchPreviousPage"
                ${data.page === 1 ? "disabled" : ""}
            >
                ‹ Previous
            </button>

            <span class="search-page-number">
                Page ${data.page} of ${data.total_pages}
            </span>

            <button
                class="search-page-button"
                id="searchNextPage"
                ${data.page === data.total_pages ? "disabled" : ""}
            >
                Next ›
            </button>

        `;

        document.getElementById("searchPreviousPage")
            .addEventListener("click", () => {

                state.page--;

                performSearch();
            });

        document.getElementById("searchNextPage")
            .addEventListener("click", () => {

                state.page++;

                performSearch();
            });
    }


    // ========================================
    // SEARCH EVENTS
    // ========================================

    input.addEventListener("input", () => {

        clearTimeout(searchTimer);

        if (controller) {

            controller.abort();
        }

        requestVersion++;

        state.page = 1;

        if (!input.value.trim()) {

            showDiscovery();
            return;
        }

        showSearchResults();

        searchTimer = setTimeout(performSearch, 350);
    });


    form.addEventListener("submit", event => {

        event.preventDefault();

        clearTimeout(searchTimer);

        state.page = 1;

        performSearch();
    });


    clearButton.addEventListener("click", () => {

        clearTimeout(searchTimer);

        input.value = "";

        showDiscovery();

        input.focus();
    });


    document.querySelectorAll(".search-filter")
        .forEach(button => {

            button.addEventListener("click", () => {

                state.status = button.dataset.status;

                state.page = 1;

                updateFilters();

                performSearch();
            });
        });


    // ========================================
    // INITIALIZE PAGE
    // ========================================

    loadEraCounts();

    renderRecentSearches();

});
