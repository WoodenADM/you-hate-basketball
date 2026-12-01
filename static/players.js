
document.addEventListener("DOMContentLoaded", () => {

    const params = new URLSearchParams(window.location.search);

    const eraNames = {
        "1940s-1950s": "1940s–1950s",
        "1960s": "1960s",
        "1970s": "1970s",
        "1980s": "1980s",
        "1990s": "1990s",
        "2000s": "2000s",
        "2010s": "2010s",
        "2020s": "2020s"
    };

    const eraDescriptions = {
        "1940s-1950s": "The Early Years",
        "1960s": "The Big Men",
        "1970s": "A Changing League",
        "1980s": "Bird & Magic",
        "1990s": "The Jordan Era",
        "2000s": "A New Generation",
        "2010s": "The Modern Revolution",
        "2020s": "Today's NBA"
    };

    const selectedEra = params.get("era");

    const state = {
        era: eraNames[selectedEra] ? selectedEra : "all",
        letter: "ALL",
        status: "all",
        sort: "asc",
        search: "",
        page: 1
    };

    const grid = document.getElementById("directoryGrid");
    const alphabet = document.getElementById("directoryAlphabet");
    const pagination = document.getElementById("directoryPagination");
    const heading = document.getElementById("directoryHeading");
    const resultsCount = document.getElementById("directoryResultsCount");
    const pageInfo = document.getElementById("directoryPageInfo");
    const notice = document.getElementById("directoryNotice");
    const sortSelect = document.getElementById("directorySort");

    let controller = null;
    let requestVersion = 0;
    let searchTimer = null;
    let openingProfile = false;

    const profileCache = new Map();

    const placeholder = `
        <svg viewBox="0 0 200 160"
             xmlns="http://www.w3.org/2000/svg">
            <circle cx="100" cy="52" r="32" fill="#777"/>
            <path d="M30 160 Q30 95 100 95
                     Q170 95 170 160"
                  fill="#777"/>
        </svg>
    `;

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

    function formatNumber(value) {

        return Number(value || 0).toLocaleString();
    }

    function setText(id, value) {

        const element = document.getElementById(id);

        if (element) {
            element.textContent = value;
        }
    }

    function showNotice(message = "") {

        if (!notice) return;

        notice.textContent = message;
        notice.hidden = !message;
    }

    // Configure the historical era header.

    function configureEraPage() {

        if (state.era === "all") return;

        const hero = document.querySelector(".directory-hero");

        if (hero) {

            const title = hero.querySelector("h1");

            if (title) {
                title.textContent =
                    `${eraNames[state.era]} NBA Players`;
            }

            const description = hero.querySelector("p");

            if (description) {
                description.textContent =
                    eraDescriptions[state.era] +
                    " — Explore players from this era.";
            }

            hero.classList.add("era-directory-hero");

            const back = document.createElement("a");

            back.href = "/search";
            back.className = "era-back-link";
            back.textContent = "← Back to Search";

            hero.before(back);

            const eraLabel = document.createElement("div");

            eraLabel.className = "era-directory-label";
            eraLabel.textContent = "EXPLORE NBA HISTORY";

            hero.prepend(eraLabel);
        }

        document.title =
            `${eraNames[state.era]} Players | You Hate Basketball`;

        const searchContainer = document.createElement("div");

        searchContainer.className = "era-search-container";

        searchContainer.innerHTML = `
            <div class="era-search-field">
                <span class="era-search-icon">⌕</span>

                <input
                    type="search"
                    id="eraSearchInput"
                    placeholder="Search players within this era..."
                    autocomplete="off"
                    aria-label="Search players within this era"
                >

                <button
                    type="button"
                    id="eraClearSearch"
                    class="era-clear-search"
                    hidden
                >
                    Clear
                </button>
            </div>

            <a href="/players" class="era-all-players">
                View All Players →
            </a>
        `;

        const filters = document.querySelector(".directory-filter");

        if (alphabet) {
            alphabet.before(searchContainer);
        } else if (grid) {
            grid.before(searchContainer);
        }

        const input = document.getElementById("eraSearchInput");
        const clearButton = document.getElementById("eraClearSearch");

        input.addEventListener("input", () => {

            clearTimeout(searchTimer);

            state.search = input.value.trim();
            state.page = 1;
            state.letter = "ALL";

            clearButton.hidden = !state.search;

            searchTimer = setTimeout(loadDirectory, 300);
        });

        clearButton.addEventListener("click", () => {

            clearTimeout(searchTimer);

            input.value = "";
            state.search = "";
            state.page = 1;
            state.letter = "ALL";

            clearButton.hidden = true;

            loadDirectory();
            input.focus();
        });
    }

    // Alphabetical navigation.

    function renderAlphabet(counts = {}) {

        if (!alphabet) return;

        const letters = ["ALL", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

        alphabet.innerHTML = letters.map(letter => {

            const active = state.letter === letter;
            const count = counts[letter] ?? 0;

            return `
                <button
                    type="button"
                    class="alphabet-button ${active ? "active" : ""}"
                    data-letter="${letter}"
                    aria-pressed="${active}"
                    title="${count} players"
                    ${count === 0 && letter !== "ALL" ? "disabled" : ""}
                >
                    ${letter === "ALL" ? "All" : letter}
                </button>
            `;

        }).join("");

        alphabet.querySelectorAll("[data-letter]")
            .forEach(button => {

                button.addEventListener("click", () => {

                    state.letter = button.dataset.letter;
                    state.page = 1;

                    loadDirectory();
                });
            });
    }

        // Player cards.

        // Smooth player directory rendering.

    let lastPlayerSignature = null;

    function renderPlayers(playerList) {

        if (!grid) return;

        const signature = JSON.stringify(playerList);

        if (signature === lastPlayerSignature) return;

        lastPlayerSignature = signature;

        if (!playerList.length) {

            grid.innerHTML = `
                <div class="directory-empty">
                    <h2>No players found</h2>
                    <p>Try another name or alphabetical filter.</p>
                </div>
            `;

            return;
        }

        const fragment = document.createElement("template");

        fragment.innerHTML = playerList.map(player => {

            const name = escapeHTML(player.full_name);

            const careerYears =
                player.from_year != null &&
                player.to_year != null
                    ? `${player.from_year}–${player.to_year + 1}`
                    : "";

            return `
                <article
                    class="directory-card directory-player-card"
                    data-player="${name}"
                    data-nba-id="${escapeHTML(player.nba_id)}"
                >

                    <div class="directory-card-image directory-player-image">

                        <div class="directory-placeholder">
                            ${placeholder}
                        </div>

                        <img
                            data-src="${escapeHTML(player.headshot)}"
                            alt="${name}"
                            loading="lazy"
                            decoding="async"
                        >

                    </div>

                    <div class="directory-card-info directory-player-info">

                        <h3>${name}</h3>

                        <div class="directory-player-status">

                            <span class="status-dot
                                ${player.is_active ? "active" : "retired"}">
                            </span>

                            ${player.is_active ? "Active" : "Retired"}

                        </div>

                        ${careerYears ? `
                            <div class="directory-career-years">
                                NBA Career: ${careerYears}
                            </div>
                        ` : ""}

                        <div class="directory-card-actions">

                            <button
                                type="button"
                                class="directory-view-button"
                            >
                                View Profile ↗
                            </button>

                            <button
                                type="button"
                                class="directory-compare-button"
                            >
                                Compare
                            </button>

                        </div>

                    </div>

                </article>
            `;

        }).join("");

        fragment.content.querySelectorAll("img")
            .forEach(image => {

                const fallback = image.parentElement
                    .querySelector(".directory-placeholder");

                const showImage = async () => {

                    try {

                        await image.decode();

                        if (!image.naturalWidth) return;

                        image.classList.add("headshot-ready");

                        if (fallback) {
                            fallback.classList.add("placeholder-faded");
                        }

                    } catch {

                        image.hidden = true;

                    }
                };

                const showPlaceholder = () => {

                    image.hidden = true;

                    if (fallback) {
                        fallback.classList.remove("placeholder-faded");
                    }
                };

                image.addEventListener("load", showImage);
                image.addEventListener("error", showPlaceholder);

                const source = image.dataset.src;

                if (source) {

                    image.src = source;

                    if (image.complete && image.naturalWidth > 0) {
                        showImage();
                    }

                } else {

                    showPlaceholder();

                }
            });

        fragment.content.querySelectorAll("[data-player]")
            .forEach(card => {

                const profileButton = card.querySelector(
                    ".directory-view-button"
                );

                const compareButton = card.querySelector(
                    ".directory-compare-button"
                );

                profileButton.addEventListener("click", () => {

                    openProfile(
                        card.dataset.player,
                        card.dataset.nbaId,
                        card
                    );

                });

                compareButton.addEventListener("click", () => {

                    const query = new URLSearchParams({
                        player1: card.dataset.player,
                        nba_id: card.dataset.nbaId
                    });

                    window.location.href =
                        `/compare?${query.toString()}`;

                });

            });

        grid.replaceChildren(fragment.content);

    }

            // Reset navigation when returning to the directory.

    window.addEventListener("pageshow", () => {

        openingProfile = false;

        document.querySelectorAll(
            ".directory-view-button"
        ).forEach(button => {

            button.disabled = false;
            button.textContent = "View Profile ↗";

        });

    });


    // Open player profiles directly using NBA IDs.

    function openProfile(name, nbaId, card) {

        if (openingProfile) return;

        const id = Number(nbaId);

        if (!Number.isSafeInteger(id) || id <= 0) {

            showNotice(
                `Unable to identify ${name}.`
            );

            return;
        }

        openingProfile = true;

        const button = card.querySelector(
            ".directory-view-button"
        );

        if (button) {

            button.textContent = "Opening profile...";
            button.disabled = true;

        }

        console.log(
            "OPENING DIRECT NBA PROFILE:",
            name,
            id
        );

        window.location.href = `/player/nba/${id}`;

    }

    // Update counts and headings.

    function renderCounts(data) {

        setText(
            "directoryTotalCount",
            formatNumber(data.counts.all)
        );

        setText(
            "directoryAllCount",
            formatNumber(data.counts.all)
        );

        setText(
            "directoryActiveCount",
            formatNumber(data.counts.active)
        );

        setText(
            "directoryRetiredCount",
            formatNumber(data.counts.retired)
        );

        if (heading) {

            let title = state.era === "all"

                ? "All Players"

                : `${eraNames[state.era]} Players`;

            if (state.letter !== "ALL") {
                title += ` — ${state.letter}`;
            }

            if (state.search) {
                title = `Results for "${state.search}"`;
            }

            heading.textContent = title;
        }

        if (resultsCount) {

            resultsCount.textContent =
                `${formatNumber(data.total)} players found`;
        }

        if (pageInfo) {

            const first = data.total

                ? (data.page - 1) * data.per_page + 1

                : 0;

            const last = Math.min(
                data.page * data.per_page,
                data.total
            );

            pageInfo.textContent =
                `Showing ${first}–${last} of ` +
                `${formatNumber(data.total)} players`;
        }
    }

    // Pagination.

    function renderPagination(data) {

        if (!pagination) return;

        const current = data.page;
        const total = data.total_pages;

        if (total <= 1) {

            pagination.innerHTML = "";
            return;
        }

        const pages = new Set([1, total]);

        for (
            let page = Math.max(1, current - 2);
            page <= Math.min(total, current + 2);
            page++
        ) {

            pages.add(page);
        }

        const orderedPages = [...pages].sort((a, b) => a - b);

        let html = `
            <button
                class="pagination-button"
                data-page="${current - 1}"
                ${current === 1 ? "disabled" : ""}
            >
                ‹ Previous
            </button>
        `;

        let previous = 0;

        orderedPages.forEach(page => {

            if (previous && page - previous > 1) {

                html += `<span class="pagination-ellipsis">…</span>`;
            }

            html += `
                <button
                    class="pagination-button
                        ${page === current ? "active" : ""}"
                    data-page="${page}"
                >
                    ${page}
                </button>
            `;

            previous = page;
        });

        html += `
            <button
                class="pagination-button"
                data-page="${current + 1}"
                ${current === total ? "disabled" : ""}
            >
                Next ›
            </button>
        `;

        pagination.innerHTML = html;

        pagination.querySelectorAll("[data-page]")
            .forEach(button => {

                button.addEventListener("click", () => {

                    if (button.disabled) return;

                    state.page = Number(button.dataset.page);

                    loadDirectory();

                    if (heading) {

                        heading.scrollIntoView({
                            behavior: "smooth",
                            block: "start"
                        });
                    }
                });
            });
    }

    // Retrieve directory results.

        // Retrieve directory results without flashing.

    async function loadDirectory() {

    if (!grid) return;

    clearTimeout(searchTimer);

    if (controller) {
        controller.abort();
    }

    controller = new AbortController();

    const version = ++requestVersion;

    const query = new URLSearchParams({

        era: state.era,
        letter: state.letter,
        status: state.status,
        sort: state.sort,
        search: state.search,
        page: String(state.page)

    });

    // Preserve the existing loading screen and cards.

    grid.setAttribute("aria-busy", "true");

    showNotice("");

    try {

        const response = await fetch(
            `/api/directory?${query.toString()}`,
            { signal: controller.signal }
        );

        if (!response.ok) {

            throw new Error(
                "Unable to retrieve player directory."
            );

        }

        const data = await response.json();

        if (version !== requestVersion) return;

        state.page = data.page;

        renderAlphabet(data.letter_counts);
        renderPlayers(data.players);
        renderCounts(data);
        renderPagination(data);

    } catch (error) {

        if (error.name === "AbortError") return;

        if (version !== requestVersion) return;

        if (lastPlayerSignature === null) {

            grid.innerHTML = `
                <div class="directory-empty">
                    <h2>Unable to load players</h2>
                    <p>Please refresh the page and try again.</p>
                </div>
            `;

        }

        showNotice(error.message);

    } finally {

        if (version === requestVersion) {

            grid.removeAttribute("aria-busy");

        }

    }

}

    // Active and retired filters.

    document.querySelectorAll(".directory-filter")
        .forEach(button => {

            button.addEventListener("click", () => {

                state.status = button.dataset.status;
                state.letter = "ALL";
                state.page = 1;

                document.querySelectorAll(".directory-filter")
                    .forEach(filter => {

                        filter.classList.toggle(
                            "active",
                            filter === button
                        );
                    });

                loadDirectory();
            });
        });

    // Sorting.

    if (sortSelect) {

        sortSelect.addEventListener("change", () => {

            state.sort = sortSelect.value;
            state.page = 1;

            loadDirectory();
        });
    }

    // ========================================
// INITIAL DIRECTORY RENDERING
// ========================================

configureEraPage();

function initializeDirectory() {

    const initialData = document.getElementById(
        "initialDirectoryData"
    );

    if (initialData) {

        try {

            const data = JSON.parse(
                initialData.textContent
            );

            if (
                data &&
                Array.isArray(data.players) &&
                data.era === state.era &&
                data.letter === state.letter &&
                data.status === state.status &&
                data.sort === state.sort &&
                data.search === state.search &&
                data.page === state.page
            ) {

                state.page = data.page;

                renderAlphabet(data.letter_counts);

                renderPlayers(data.players);

                renderCounts(data);

                renderPagination(data);

                grid.removeAttribute("aria-busy");

                console.log(
                    "DIRECTORY INITIAL DATA LOADED"
                );

                return;

            }

        } catch (error) {

            console.error(
                "INITIAL DIRECTORY ERROR:",
                error
            );

        }

    }

    // Fall back to the normal API request.

    loadDirectory();

}

initializeDirectory();

});
