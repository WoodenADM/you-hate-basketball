
function initializePlayerCharts() {

    const dataElement = document.getElementById("careerChartData");
    const dashboard = document.getElementById("careerDashboard");

    if (!dataElement || !dashboard) return;

    if (typeof Chart === "undefined") {
        dashboard.textContent = "Charts are temporarily unavailable.";
        return;
    }

    const careerData = JSON.parse(dataElement.textContent);

    if (!careerData.length) return;

    const metrics = [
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

    const seasons = careerData.map(row => row.season);

    const cards = document.getElementById("dashboardStatCards");
    const slider = document.getElementById("careerSeasonSlider");

    let activeMetric = metrics[0];
    let selectedSeason = 0;
    let graphType = "line";
    let mainChart = null;

    const orange = "#FF751F";

    slider.max = careerData.length - 1;

    // FORMAT STATISTICS

    function formatValue(value, key) {

        if (value === null || value === undefined ||
            !Number.isFinite(value)) {
            return "—";
        }

        return value.toFixed(1) +
            (key.endsWith("PCT") ? "%" : "");
    }

    function getValues(key) {

        return careerData.map(row =>
            Number.isFinite(row[key]) ? row[key] : null
        );
    }

    // FIND PEAK SEASON

    function getPeak(key) {

        const values = getValues(key);

        let bestIndex = -1;

        values.forEach((value, index) => {

            if (value === null) return;

            if (bestIndex === -1 ||
                value > values[bestIndex]) {
                bestIndex = index;
            }
        });

        return {
            index: bestIndex,
            value: bestIndex === -1
                ? null
                : values[bestIndex]
        };
    }

    // GRAPH GRADIENT

    function createGradient(context) {

        const chart = context.chart;
        const area = chart.chartArea;

        if (!area) {
            return "rgba(232, 93, 4, 0.15)";
        }

        const gradient = chart.ctx.createLinearGradient(
            0, area.top, 0, area.bottom
        );

        gradient.addColorStop(
            0, "rgba(232, 93, 4, 0.40)"
        );

        gradient.addColorStop(
            1, "rgba(232, 93, 4, 0.01)"
        );

        return gradient;
    }

    // CREATE STATISTIC CARDS

    function createCards() {

        cards.innerHTML = "";

        metrics.forEach((metric, index) => {

            const peak = getPeak(metric.key);

            const button = document.createElement("button");

            button.type = "button";
            button.className = "dashboard-stat-card";
            button.dataset.metric = metric.key;

            button.style.animationDelay =
                `${index * 40}ms`;

            button.innerHTML = `
                <div class="dashboard-card-header">
                    <span class="dashboard-card-label">
                        ${metric.label}
                    </span>

                    <span class="dashboard-card-arrow">
                        ↗
                    </span>
                </div>

                <strong class="dashboard-card-value">
                    ${formatValue(peak.value, metric.key)}
                </strong>

                <span class="dashboard-card-caption">
                    Season High
                </span>

                <div class="dashboard-mini-chart">
                    <canvas></canvas>
                </div>

                <span class="dashboard-card-footer">
                    View Breakdown
                </span>
            `;

            cards.appendChild(button);

            const canvas = button.querySelector("canvas");

            new Chart(canvas, {

                type: "line",

                data: {
                    labels: seasons,

                    datasets: [{
                        data: getValues(metric.key),
                        borderColor: orange,
                        backgroundColor: createGradient,
                        borderWidth: 2,
                        pointRadius: 0,
                        pointHoverRadius: 0,
                        tension: 0.25,
                        fill: true,
                        spanGaps: false
                    }]
                },

                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    events: [],

                    animation: {
                        duration: 700
                    },

                    plugins: {
                        legend: {
                            display: false
                        },
                        tooltip: {
                            enabled: false
                        }
                    },

                    scales: {
                        x: {
                            display: false
                        },
                        y: {
                            display: false,
                            beginAtZero: true
                        }
                    }
                }
            });

            button.addEventListener("click", () => {

    selectMetric(metric);

});
});
    }

    // SELECT STATISTIC

    function selectMetric(metric) {

        activeMetric = metric;

        const peak = getPeak(metric.key);

        selectedSeason = peak.index >= 0
            ? peak.index
            : 0;

        slider.value = selectedSeason;

        document.querySelectorAll(
            ".dashboard-stat-card"
        ).forEach(card => {

            const active =
                card.dataset.metric === metric.key;

            card.classList.toggle("active", active);

            card.setAttribute(
                "aria-pressed",
                String(active)
            );
        });

        document.getElementById(
            "breakdownTitle"
        ).textContent = metric.label + " Breakdown";

        renderMainChart();
        updateSeasonDetails();
    }

    // MAIN GRAPH

    function renderMainChart() {

        const canvas = document.getElementById(
            "careerMainChart"
        );

        if (mainChart) {
            mainChart.destroy();
        }

        mainChart = new Chart(canvas, {

            type: graphType,

            data: {

                labels: seasons,

                datasets: [{

                    label: activeMetric.label,

                    data: getValues(activeMetric.key),

                    borderColor: orange,

                    backgroundColor: graphType === "line"
                        ? createGradient
                        : careerData.map((row, index) =>
                            index === selectedSeason
                                ? orange
                                : "rgba(232, 93, 4, 0.40)"
                        ),

                    borderWidth: graphType === "line" ? 3 : 0,

                    borderRadius: 5,

                    tension: 0.25,

                    fill: graphType === "line",

                    spanGaps: false,

                    pointRadius: careerData.map(
                        (row, index) =>
                            index === selectedSeason ? 6 : 3
                    ),

                    pointBackgroundColor: careerData.map(
                        (row, index) =>
                            index === selectedSeason
                                ? "#FFFFFF"
                                : orange
                    ),

                    pointBorderColor: orange,

                    pointHoverRadius: 7

                }]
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

                onClick: function (event, elements) {

                    if (!elements.length) return;

                    selectedSeason = elements[0].index;

                    slider.value = selectedSeason;

                    updateChartSelection();
                    updateSeasonDetails();
                },

                plugins: {

                    legend: {
                        display: false
                    },

                    tooltip: {

                        backgroundColor: "#FFFFFF",

                        titleColor: "#171717",

                        bodyColor: "#171717",

                        padding: 14,

                        cornerRadius: 8,

                        displayColors: false,

                        callbacks: {

                            label: function (context) {

                                return activeMetric.label +
                                    ": " +
                                    formatValue(
                                        context.raw,
                                        activeMetric.key
                                    );
                            },

                            afterLabel: function (context) {

                                const row =
                                    careerData[context.dataIndex];

                                return row.team_name || row.team;
                            }
                        }
                    }
                },

                scales: {

                    x: {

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

                            callback: function (value) {

                                return value +
                                    (activeMetric.key.endsWith("PCT")
                                        ? "%"
                                        : "");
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

    // HIGHLIGHT SELECTED SEASON

    function updateChartSelection() {

        if (!mainChart) return;

        const dataset = mainChart.data.datasets[0];

        if (graphType === "line") {

            dataset.pointRadius = careerData.map(
                (row, index) =>
                    index === selectedSeason ? 6 : 3
            );

            dataset.pointBackgroundColor = careerData.map(
                (row, index) =>
                    index === selectedSeason
                        ? "#FFFFFF"
                        : orange
            );

        } else {

            dataset.backgroundColor = careerData.map(
                (row, index) =>
                    index === selectedSeason
                        ? orange
                        : "rgba(232, 93, 4, 0.40)"
            );
        }

        mainChart.update("none");
    }

    // UPDATE SEASON BREAKDOWN

    function updateSeasonDetails() {

        const row = careerData[selectedSeason];

        const key = activeMetric.key;

        const peak = getPeak(key);

        document.getElementById(
            "peakValue"
        ).textContent = formatValue(peak.value, key);

        document.getElementById(
            "peakSeason"
        ).textContent = peak.index >= 0
            ? seasons[peak.index]
            : "Unavailable";

        document.getElementById(
            "selectedValue"
        ).textContent = formatValue(row[key], key);

        document.getElementById(
            "selectedSeason"
        ).textContent = row.season;

        document.getElementById(
            "explorerSeason"
        ).textContent = row.season;

        document.getElementById(
            "detailsSeason"
        ).textContent = row.season;

        document.getElementById(
            "detailsTeam"
        ).textContent = row.team_name || row.team;

        // CHANGE FROM PREVIOUS SEASON

        const changeElement = document.getElementById(
            "seasonChange"
        );

        changeElement.classList.remove(
            "positive", "negative"
        );

        const previous = careerData[selectedSeason - 1];

        if (
            previous &&
            Number.isFinite(row[key]) &&
            Number.isFinite(previous[key])
        ) {

            const change = row[key] - previous[key];

            changeElement.textContent =
                (change > 0 ? "+" : "") +
                change.toFixed(1) +
                (key.endsWith("PCT") ? " pp" : "");

            if (change > 0) {
                changeElement.classList.add("positive");
            }

            if (change < 0) {
                changeElement.classList.add("negative");
            }

        } else {

            changeElement.textContent = "—";
        }

        // INDIVIDUAL SEASON STATISTICS

        const detailsGrid = document.getElementById(
            "seasonDetailsGrid"
        );

        detailsGrid.innerHTML = "";

        const detailMetrics = [
            { key: "GP", label: "Games Played" },
            ...metrics
        ];

        detailMetrics.forEach(metric => {

            const item = document.createElement("div");

            item.className = "season-detail-item";

            if (metric.key === key) {
                item.classList.add("active");
            }

            const label = document.createElement("span");

            label.textContent = metric.label;

            const value = document.createElement("strong");

            value.textContent =
                metric.key === "GP" &&
                Number.isFinite(row.GP)
                    ? row.GP.toFixed(0)
                    : formatValue(
                        row[metric.key],
                        metric.key
                    );

            item.appendChild(label);
            item.appendChild(value);

            detailsGrid.appendChild(item);

        });
    }

    // SEASON SLIDER

    slider.addEventListener("input", function () {

        selectedSeason = Number(this.value);

        updateChartSelection();
        updateSeasonDetails();
    });

    // LINE / BAR GRAPH BUTTONS

    const lineButton = document.getElementById(
        "lineGraphButton"
    );

    const barButton = document.getElementById(
        "barGraphButton"
    );

    lineButton.addEventListener("click", function () {

        if (graphType === "line") return;

        graphType = "line";

        lineButton.classList.add("active");
        barButton.classList.remove("active");

        renderMainChart();
    });

    barButton.addEventListener("click", function () {

        if (graphType === "bar") return;

        graphType = "bar";

        barButton.classList.add("active");
        lineButton.classList.remove("active");

        renderMainChart();
    });

    // INITIALIZE DASHBOARD

    createCards();

    selectMetric(metrics[0]);

}

document.addEventListener(
    "DOMContentLoaded",
    initializePlayerCharts
);
