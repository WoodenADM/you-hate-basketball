
/* ========================================
   YOU HATE BASKETBALL
   SEAMLESS TEAM ROSTER CAROUSEL
======================================== */

const rosterProfileCache = new Map();
const rosterDataCache = new Map();

const PROFILE_CACHE_DURATION = 120000;
const ROSTER_CACHE_DURATION = 120000;
const MAX_CACHED_PROFILES = 6;

let rosterController = null;

const rosterReduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
);


/* ========================================
   CACHE HELPERS
======================================== */

function getRosterCached(cache, key, duration) {

    const entry = cache.get(key);

    if (!entry) return null;

    if (Date.now() - entry.timestamp > duration) {

        cache.delete(key);

        return null;

    }

    return entry.promise;

}


function saveRosterCached(cache, key, promise, limit) {

    cache.set(key, {

        timestamp: Date.now(),

        promise: promise

    });

    while (cache.size > limit) {

        cache.delete(cache.keys().next().value);

    }

    promise.catch(() => {

        if (cache.get(key)?.promise === promise) {

            cache.delete(key);

        }

    });

    return promise;

}


/* ========================================
   IMAGE PRELOADING
======================================== */

function preloadRosterImage(src) {

    if (!src) return Promise.resolve();

    return new Promise(resolve => {

        const image = new Image();

        let finished = false;

        function complete() {

            if (finished) return;

            finished = true;

            clearTimeout(timer);

            resolve();

        }

        const timer = setTimeout(complete, 2500);

        image.onload = complete;

        image.onerror = complete;

        image.src = src;

        if (image.complete) complete();

    });

}


/* ========================================
   FETCH TEAM ROSTER
======================================== */

function retrieveTeamRoster(teamId, season) {

    const params = new URLSearchParams({

        team_id: teamId,

        season: season

    });

    const key = params.toString();

    const cached = getRosterCached(

        rosterDataCache,

        key,

        ROSTER_CACHE_DURATION

    );

    if (cached) return cached;

    const promise = (async () => {

        const response = await fetch(

            `/api/team-roster?${params}`

        );

        const data = await response.json();

        if (!response.ok) {

            throw new Error(

                data.error || "Roster unavailable"

            );

        }

        return data;

    })();

    return saveRosterCached(

        rosterDataCache,

        key,

        promise,

        10

    );

}


/* ========================================
   FETCH COMPLETE PLAYER PROFILE
======================================== */

function retrieveRosterProfile(
    player,
    team,
    season,
    seasonType
) {

    const params = new URLSearchParams({

        season: season,

        season_type: seasonType,

        roster_team: team.team_id

    });

    const key = `${player.nba_id}?${params}`;

    const cached = getRosterCached(

        rosterProfileCache,

        key,

        PROFILE_CACHE_DURATION

    );

    if (cached) return cached;

    const promise = (async () => {

        // Resolve the player's profile URL.

        const lookup = await fetch(

            `/api/roster-player/${player.nba_id}?${params}`

        );

        const data = await lookup.json();

        if (!lookup.ok || !data.url) {

            throw new Error(

                data.error || "Player unavailable"

            );

        }

        const destination = new URL(

            data.url,

            window.location.origin

        );

        if (destination.origin !== window.location.origin) {

            throw new Error("Invalid player URL");

        }

        // Preserve the roster browsing context.

        destination.searchParams.set(

            "season", season

        );

        destination.searchParams.set(

            "season_type", seasonType

        );

        destination.searchParams.set(

            "roster_team", team.team_id

        );

        // Retrieve the page without navigating.

        const response = await fetch(destination.href);

        if (!response.ok) {

            throw new Error("Player profile unavailable");

        }

        const html = await response.text();

        const parsed = new DOMParser().parseFromString(

            html,

            "text/html"

        );

        const main = parsed.querySelector("main");

        const carousel = parsed.getElementById(

            "rosterCarousel"

        );

        if (!main || !carousel) {

            throw new Error("Invalid player profile");

        }

        // Confirm that the requested player was loaded.

        if (

            Number(carousel.dataset.playerId) !==

            Number(player.nba_id)

        ) {

            throw new Error("Player ID mismatch");

        }

        if (carousel.dataset.season !== season) {

            throw new Error("Player season mismatch");

        }

        // Confirm the selected roster is preserved.

        const teams = JSON.parse(

            parsed.getElementById(

                "rosterTeamData"

            ).textContent

        );

        const matchingTeam = teams.some(item =>

            Number(item.team_id) ===

            Number(team.team_id)

        );

        if (!matchingTeam) {

            throw new Error("Player roster mismatch");

        }

        // Preload the main profile images.

        const images = main.querySelectorAll(

            ".broadcast-header img"

        );

        await Promise.all(

            Array.from(images).map(image =>

                preloadRosterImage(image.getAttribute("src"))

            )

        );

        return {

            url: destination.href,

            title: parsed.title,

            main: main

        };

    })();

    return saveRosterCached(

        rosterProfileCache,

        key,

        promise,

        MAX_CACHED_PROFILES

    );

}


/* ========================================
   DESTROY OLD CHARTS
======================================== */

function destroyPlayerCharts() {

    if (typeof Chart === "undefined") return;

    document.querySelectorAll(

        "main canvas"

    ).forEach(canvas => {

        const chart = Chart.getChart(canvas);

        if (chart) {

            chart.destroy();

        }

    });

}


/* ========================================
   ANIMATION HELPER
======================================== */

async function animateRosterProfile(
    element,
    frames,
    duration
) {

    if (

        !element ||

        rosterReduceMotion.matches ||

        typeof element.animate !== "function"

    ) {

        return;

    }

    const animation = element.animate(

        frames,

        {

            duration: duration,

            easing: "cubic-bezier(0.22, 1, 0.36, 1)",

            fill: "forwards"

        }

    );

    try {

        await animation.finished;

    } catch (error) {

        animation.cancel();

    }

    return animation;

}


/* ========================================
   INITIALIZE CAROUSEL
======================================== */

function initializeRosterCarousel() {

    // Remove listeners belonging to the previous player.

    if (rosterController) {

        rosterController.abort();

    }

    rosterController = new AbortController();

    const signal = rosterController.signal;

    const carousel = document.getElementById(

        "rosterCarousel"

    );

    if (!carousel) return;

    const profile = document.getElementById(

        "rosterCurrentProfile"

    );

    const previousButton = document.getElementById(

        "rosterPrevious"

    );

    const nextButton = document.getElementById(

        "rosterNext"

    );

    const previousPhoto = document.getElementById(

        "rosterPreviousPhoto"

    );

    const nextPhoto = document.getElementById(

        "rosterNextPhoto"

    );

    const previousName = document.getElementById(

        "rosterPreviousName"

    );

    const nextName = document.getElementById(

        "rosterNextName"

    );

    const caption = document.getElementById(

        "rosterCaption"

    );

    const pagination = document.getElementById(

        "rosterPagination"

    );

    const status = document.getElementById(

        "rosterStatus"

    );

    const teamSelector = document.getElementById(

        "rosterTeamSelector"

    );

    const teamSelect = document.getElementById(

        "rosterTeam"

    );

    const currentPlayerId = Number(

        carousel.dataset.playerId

    );

    const season = carousel.dataset.season;

    const seasonType = carousel.dataset.seasonType;

    let roster = [];

    let currentIndex = -1;

    let selectedTeam = null;

    let isNavigating = false;

    let isLoading = false;

    let rosterRequest = 0;

    let preloadTimer = null;

    let touchStartX = 0;

    let touchStartY = 0;

    let touchActive = false;

    let seasonTeams = [];

    try {

        seasonTeams = JSON.parse(

            document.getElementById(

                "rosterTeamData"

            ).textContent

        );

        seasonTeams = seasonTeams.filter(

            team => Number(team.team_id) > 0

        );

    } catch (error) {

        console.error("Unable to read team data", error);

    }


    /* ========================================
       PREVIEW IMAGES
    ======================================== */

    function setPreview(photo, name, player) {

        const fallback = photo.nextElementSibling;

        photo.hidden = true;

        fallback.hidden = false;

        name.textContent = player.name;

        photo.onload = () => {

            photo.hidden = false;

            fallback.hidden = true;

        };

        photo.onerror = () => {

            photo.hidden = true;

            fallback.hidden = false;

        };

        photo.src = player.headshot;

        if (

            photo.complete &&

            photo.naturalWidth > 0

        ) {

            photo.hidden = false;

            fallback.hidden = true;

        }

    }


    /* ========================================
       UNAVAILABLE ROSTER
    ======================================== */

    function showUnavailable(message) {

        roster = [];

        currentIndex = -1;

        previousButton.disabled = true;

        nextButton.disabled = true;

        carousel.classList.add(

            "roster-unavailable"

        );

        pagination.replaceChildren();

        caption.textContent = selectedTeam

            ? `${season} ${selectedTeam.name}`

            : "TEAM ROSTER";

        status.textContent = message;

    }


    /* ========================================
       NEIGHBORING PLAYERS
    ======================================== */

    function getNeighbor(direction) {

        if (currentIndex < 0 || !roster.length) {

            return null;

        }

        const offset = direction === "next" ? 1 : -1;

        const index = (

            currentIndex + offset + roster.length

        ) % roster.length;

        return roster[index];

    }


       /* ========================================
       INTELLIGENT BACKGROUND PROFILE PRELOADING
    ======================================== */

    async function preloadNeighbor(direction) {

        if (
            signal.aborted ||
            isNavigating ||
            isLoading ||
            !selectedTeam ||
            roster.length < 2
        ) {
            return;
        }

        const player = getNeighbor(direction);

        if (!player) return;

        const team = selectedTeam;

        const params = new URLSearchParams({
            season: season,
            season_type: seasonType,
            roster_team: team.team_id
        });

        const key = `${player.nba_id}?${params}`;

        const cached = getRosterCached(
            rosterProfileCache,
            key,
            PROFILE_CACHE_DURATION
        );

        if (cached) {
            return;
        }

        // Prevent simultaneous background requests,
        // including requests from previous profiles.

        if (window.rosterBackgroundLoading) {
            return;
        }

        window.rosterBackgroundLoading = true;

        console.log(
            "BACKGROUND PRELOADING:",
            player.name,
            season,
            seasonType
        );

        try {

            await retrieveRosterProfile(
                player,
                team,
                season,
                seasonType
            );

            console.log(
                "BACKGROUND PROFILE READY:",
                player.name
            );

        } catch (error) {

            console.warn(
                "BACKGROUND PRELOAD SKIPPED:",
                player.name,
                error.message
            );

        } finally {

            window.rosterBackgroundLoading = false;

        }

    }


    function schedulePreloading() {

        clearTimeout(preloadTimer);

        preloadTimer = setTimeout(async () => {

            if (
                signal.aborted ||
                isNavigating ||
                isLoading
            ) {
                return;
            }

            const originalTeam = selectedTeam;
            const originalRequest = rosterRequest;

            // Preload the next teammate first.

            await preloadNeighbor("next");

            if (
                signal.aborted ||
                isNavigating ||
                isLoading ||
                selectedTeam !== originalTeam ||
                rosterRequest !== originalRequest
            ) {
                return;
            }

            // Allow a short delay before requesting
            // the previous teammate.

            preloadTimer = setTimeout(() => {

                if (
                    signal.aborted ||
                    isNavigating ||
                    isLoading ||
                    selectedTeam !== originalTeam ||
                    rosterRequest !== originalRequest
                ) {
                    return;
                }

                preloadNeighbor("previous");

            }, 1500);

        }, 2000);

    }


    signal.addEventListener("abort", () => {

        clearTimeout(preloadTimer);

    }, { once: true });
    /* ========================================
       PAGINATION DOTS
    ======================================== */

    function renderPagination() {

        pagination.replaceChildren();

        roster.forEach((player, index) => {

            const dot = document.createElement("span");

            dot.className = "roster-dot";

            dot.classList.toggle(

                "active",

                index === currentIndex

            );

            dot.title = player.name;

            dot.setAttribute("aria-hidden", "true");

            pagination.appendChild(dot);

        });

    }


    /* ========================================
       RENDER TEAMMATE PREVIEWS
    ======================================== */

    function renderRoster() {

        if (

            roster.length < 2 ||

            currentIndex < 0

        ) {

            showUnavailable(

                "Teammate navigation is unavailable."

            );

            return;

        }

        carousel.classList.remove(

            "roster-unavailable"

        );

        const previousPlayer = getNeighbor("previous");

        const nextPlayer = getNeighbor("next");

        setPreview(

            previousPhoto,

            previousName,

            previousPlayer

        );

        setPreview(

            nextPhoto,

            nextName,

            nextPlayer

        );

        previousButton.setAttribute(

            "aria-label",

            `Previous teammate: ${previousPlayer.name}`

        );

        nextButton.setAttribute(

            "aria-label",

            `Next teammate: ${nextPlayer.name}`

        );

        previousButton.disabled = false;

        nextButton.disabled = false;

        caption.textContent =

            `${season} ${selectedTeam.name} Roster`;

        status.textContent =

            `${currentIndex + 1} of ${roster.length} players`;

        renderPagination();

        schedulePreloading();

    }


    /* ========================================
       LOAD TEAM ROSTER
    ======================================== */

    async function loadRoster(team) {

        const requestId = ++rosterRequest;

        clearTimeout(preloadTimer);

        selectedTeam = team;

        isLoading = true;

        previousButton.disabled = true;

        nextButton.disabled = true;

        caption.textContent =

            `${season} ${team.name} Roster`;

        status.textContent = "Loading teammates...";

        pagination.replaceChildren();

        try {

            const data = await retrieveTeamRoster(

                team.team_id,

                season

            );

            if (

                signal.aborted ||

                requestId !== rosterRequest

            ) return;

            roster = Array.isArray(data.players)

                ? data.players

                : [];

            currentIndex = roster.findIndex(player =>

                Number(player.nba_id) === currentPlayerId

            );

            if (currentIndex === -1) {

                showUnavailable(

                    "This player was not found in the available roster."

                );

                return;

            }

            isLoading = false;

            renderRoster();

        } catch (error) {

            if (

                signal.aborted ||

                requestId !== rosterRequest

            ) return;

            console.error("ROSTER ERROR:", error);

            showUnavailable(

                "Team roster could not be retrieved."

            );

        } finally {

            if (requestId === rosterRequest) {

                isLoading = false;

            }

        }

    }


    /* ========================================
       SEAMLESS PLAYER NAVIGATION
    ======================================== */

    async function navigate(direction) {

        if (

            isNavigating ||

            isLoading ||

            currentIndex < 0 ||

            roster.length < 2

        ) return;

        const targetPlayer = getNeighbor(direction);

        if (!targetPlayer) return;

        isNavigating = true;

        clearTimeout(preloadTimer);

        previousButton.disabled = true;

        nextButton.disabled = true;

        teamSelect.disabled = true;

        carousel.classList.add("is-navigating");

        status.textContent =

            `Opening ${targetPlayer.name}...`;

        let exitAnimation = null;

        let pageReplaced = false;

        try {

            // Keep the existing player visible while loading.

            const destination = await retrieveRosterProfile(

                targetPlayer,

                selectedTeam,

                season,

                seasonType

            );

            if (signal.aborted) return;

            const outgoingMain = document.querySelector("main");

            const incomingMain = document.importNode(

                destination.main,

                true

            );

            const incomingProfile = incomingMain.querySelector(

                "#rosterCurrentProfile"

            );

            if (!outgoingMain || !incomingProfile) {

                throw new Error("Profile layout unavailable");

            }

            
            // ========================================
            // CONTINUOUS SLIDING TRANSITION
            // ========================================

            const bounds = profile.getBoundingClientRect();

            const directionMultiplier =
                direction === "next" ? 1 : -1;

            const transitionLayer =
                document.createElement("div");

            transitionLayer.className =
                "roster-transition-layer";

            Object.assign(transitionLayer.style, {

                top: `${bounds.top}px`,

                left: `${bounds.left}px`,

                width: `${bounds.width}px`,

                height: `${bounds.height}px`

            });

            transitionLayer.setAttribute(
                "aria-hidden", "true"
            );

            // Create visual copies of both players.

            const outgoingCard = profile.cloneNode(true);

            const incomingCard =
                incomingProfile.cloneNode(true);

            // Prevent duplicate element IDs.

            [outgoingCard, incomingCard].forEach(card => {

                card.removeAttribute("id");

                card.querySelectorAll("[id]").forEach(element => {

                    element.removeAttribute("id");

                });

                card.classList.remove(
                    "roster-enter-left",
                    "roster-enter-right",
                    "roster-exit-left",
                    "roster-exit-right"
                );

                card.classList.add(
                    "roster-transition-card"
                );

            });

            outgoingCard.style.transform =
                "translateX(0)";

            incomingCard.style.transform =
                `translateX(${directionMultiplier * 100}%)`;

            transitionLayer.appendChild(outgoingCard);

            transitionLayer.appendChild(incomingCard);

            try {

                if (!rosterReduceMotion.matches) {

                    document.body.appendChild(
                        transitionLayer
                    );

                    profile.style.visibility = "hidden";

                    // Both players move at the same time.

                    const animationOptions = {

                        duration: 420,

                        easing:
                            "cubic-bezier(0.22, 1, 0.36, 1)",

                        fill: "forwards"

                    };

                    const outgoingAnimation =
                        outgoingCard.animate(

                            [
                                {
                                    transform:
                                        "translateX(0)"
                                },
                                {
                                    transform:
                                        `translateX(${-directionMultiplier * 100}%)`
                                }
                            ],

                            animationOptions

                        );

                    const incomingAnimation =
                        incomingCard.animate(

                            [
                                {
                                    transform:
                                        `translateX(${directionMultiplier * 100}%)`
                                },
                                {
                                    transform:
                                        "translateX(0)"
                                }
                            ],

                            animationOptions

                        );

                    await Promise.all([

                        outgoingAnimation.finished,

                        incomingAnimation.finished

                    ]);

                }

                if (signal.aborted) return;

                // Replace the actual player content
                // after the sliding animation finishes.

                destroyPlayerCharts();

                outgoingMain.replaceWith(incomingMain);

                pageReplaced = true;

                history.pushState(

                    { rosterNavigation: true },

                    "",

                    destination.url

                );

                document.title = destination.title;

                incomingProfile.style.opacity = "";

                incomingProfile.style.transform = "";

                incomingProfile.style.visibility = "";

            } finally {

                transitionLayer.remove();

                profile.style.visibility = "";

            }

            // Restore carousel functionality.

            initializeRosterCarousel();

            // Initialize charts after the new card
            // has had an opportunity to render.

            requestAnimationFrame(() => {

                requestAnimationFrame(() => {

                    if (

                        typeof initializePlayerCharts ===
                        "function" &&

                        incomingMain.isConnected

                    ) {

                        try {

                            initializePlayerCharts();

                        } catch (chartError) {

                            console.error(

                                "CHART INITIALIZATION ERROR:",

                                chartError

                            );

                        }

                    }

                });

            });



        } catch (error) {

            console.error(

                "PLAYER NAVIGATION ERROR:", error

            );

            if (pageReplaced) {

                const newProfile = document.getElementById(

                    "rosterCurrentProfile"

                );

                if (newProfile) {

                    newProfile.style.opacity = "";

                    newProfile.style.transform = "";

                }

                return;

            }

            exitAnimation?.cancel();

            profile.style.opacity = "";

            profile.style.transform = "";

            status.textContent =

                `${targetPlayer.name}'s profile is unavailable. Try again.`;

            isNavigating = false;

            previousButton.disabled = false;

            nextButton.disabled = false;

            teamSelect.disabled = false;

            carousel.classList.remove(

                "is-navigating"

            );

        }

    }


    /* ========================================
       CLICK AND HOVER EVENTS
    ======================================== */

    previousButton.addEventListener(

        "click",

        () => navigate("previous"),

        { signal }

    );

    nextButton.addEventListener(

        "click",

        () => navigate("next"),

        { signal }

    );

    previousButton.addEventListener(

        "pointerenter",

        () => preloadNeighbor("previous"),

        { signal }

    );

    nextButton.addEventListener(

        "pointerenter",

        () => preloadNeighbor("next"),

        { signal }

    );


    /* ========================================
       KEYBOARD NAVIGATION
    ======================================== */

    document.addEventListener(

        "keydown",

        event => {

            if (

                event.altKey ||

                event.ctrlKey ||

                event.metaKey ||

                event.shiftKey ||

                event.repeat ||

                event.target.closest?.(

                    "input, select, textarea, button, a, canvas, [contenteditable='true']"

                )

            ) return;

            const bounds = profile.getBoundingClientRect();

            if (

                bounds.bottom <= 0 ||

                bounds.top >= window.innerHeight ||

                isLoading ||

                isNavigating ||

                roster.length < 2

            ) return;

            if (event.key === "ArrowLeft") {

                event.preventDefault();

                navigate("previous");

            }

            if (event.key === "ArrowRight") {

                event.preventDefault();

                navigate("next");

            }

        },

        { signal }

    );


    /* ========================================
       MOBILE SWIPE NAVIGATION
    ======================================== */

    profile.addEventListener(

        "touchstart",

        event => {

            touchActive = event.touches.length === 1;

            if (!touchActive) return;

            touchStartX = event.touches[0].clientX;

            touchStartY = event.touches[0].clientY;

        },

        { passive: true, signal }

    );

    profile.addEventListener(

        "touchcancel",

        () => {

            touchActive = false;

        },

        { signal }

    );

    profile.addEventListener(

        "touchend",

        event => {

            if (!touchActive) return;

            touchActive = false;

            const touch = event.changedTouches[0];

            const deltaX = touch.clientX - touchStartX;

            const deltaY = touch.clientY - touchStartY;

            if (

                Math.abs(deltaX) < 65 ||

                Math.abs(deltaX) < Math.abs(deltaY) * 1.5

            ) return;

            navigate(

                deltaX < 0 ? "next" : "previous"

            );

        },

        { passive: true, signal }

    );


    /* ========================================
       MULTIPLE TEAM SELECTOR
    ======================================== */

    function initializeTeamSelector() {

        if (seasonTeams.length < 2) {

            teamSelector.hidden = true;

            return;

        }

        teamSelector.hidden = false;

        teamSelect.replaceChildren();

        seasonTeams.forEach(team => {

            const option = document.createElement("option");

            option.value = team.team_id;

            option.textContent = team.name;

            teamSelect.appendChild(option);

        });

        teamSelect.addEventListener(

            "change",

            () => {

                if (isNavigating) return;

                const team = seasonTeams.find(item =>

                    String(item.team_id) === teamSelect.value

                );

                if (team) {

                    const url = new URL(window.location.href);

                    url.searchParams.set(

                        "roster_team",

                        team.team_id

                    );

                    history.replaceState(

                        history.state,

                        "",

                        url.href

                    );

                    loadRoster(team);

                }

            },

            { signal }

        );

    }


    /* ========================================
       START CAROUSEL
    ======================================== */

    function initialize() {

        if (

            !currentPlayerId ||

            seasonTeams.length === 0

        ) {

            showUnavailable(

                "Historical roster information is unavailable."

            );

            return;

        }

        initializeTeamSelector();

        const requestedTeam = new URLSearchParams(

            window.location.search

        ).get("roster_team");

        const requestedSeasonTeam = seasonTeams.find(

            team => String(team.team_id) === requestedTeam

        );

        // Never silently switch to a different roster.

        if (requestedTeam && !requestedSeasonTeam) {

            showUnavailable(

                "Player team information does not match the selected roster."

            );

            return;

        }

        const initialTeam =

            requestedSeasonTeam || seasonTeams[0];

        teamSelect.value = initialTeam.team_id;

        loadRoster(initialTeam);

    }

    initialize();

}


/* ========================================
   BROWSER BACK AND FORWARD
======================================== */

window.addEventListener("popstate", () => {

    window.location.reload();

});


/* ========================================
   INITIAL PAGE LOAD
======================================== */

document.addEventListener(

    "DOMContentLoaded",

    initializeRosterCarousel

);
