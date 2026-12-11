"use strict";

/* =========================================================
   BEYOND THE DIVIDE
   Interactive website script
   ========================================================= */

const WB_BASE = "https://api.worldbank.org/v2";
const WORLD_GEOJSON =
  "https://raw.githubusercontent.com/datasets/geo-countries/master/data/countries.geojson";

const MAIN_INDICATOR = "SG.GEN.PARL.ZS";

const INDICATORS = {
  "SG.GEN.PARL.ZS": {
    name: "Women in national parliaments",
    unit: "%",
    description: "Percentage of national parliamentary seats held by women."
  },
  "SP.ADO.TFRT": {
    name: "Adolescent fertility rate",
    unit: "births per 1,000",
    description: "Births per 1,000 women aged 15–19."
  },
  "SH.STA.MMRT": {
    name: "Maternal mortality ratio",
    unit: "deaths per 100,000",
    description: "Maternal deaths per 100,000 live births."
  }
};

const COUNTRY_CODES = {
  "United States": "USA",
  "United States of America": "USA",
  "Russian Federation": "RUS",
  "South Korea": "KOR",
  "Korea, Rep.": "KOR",
  "North Korea": "PRK",
  "Korea, Dem. People's Rep.": "PRK",
  "Iran": "IRN",
  "Iran, Islamic Rep.": "IRN",
  "Venezuela": "VEN",
  "Venezuela, RB": "VEN",
  "Vietnam": "VNM",
  "Viet Nam": "VNM",
  "Bolivia": "BOL",
  "Bolivia (Plurinational State of)": "BOL",
  "Tanzania": "TZA",
  "Egypt": "EGY",
  "Egypt, Arab Rep.": "EGY",
  "Syria": "SYR",
  "Syrian Arab Republic": "SYR",
  "Brunei": "BRN",
  "Brunei Darussalam": "BRN",
  "Laos": "LAO",
  "Lao PDR": "LAO",
  "Moldova": "MDA",
  "Moldova, Rep.": "MDA",
  "Czech Republic": "CZE",
  "Czechia": "CZE",
  "Slovakia": "SVK",
  "Slovak Republic": "SVK",
  "Cape Verde": "CPV",
  "Cabo Verde": "CPV",
  "Ivory Coast": "CIV",
  "Cote d'Ivoire": "CIV",
  "Côte d'Ivoire": "CIV",
  "Democratic Republic of the Congo": "COD",
  "Congo, Dem. Rep.": "COD",
  "Republic of the Congo": "COG",
  "Congo, Rep.": "COG",
  "Eswatini": "SWZ",
  "Swaziland": "SWZ",
  "The Gambia": "GMB",
  "Gambia": "GMB",
  "North Macedonia": "MKD",
  "Macedonia": "MKD",
  "Türkiye": "TUR",
  "Turkey": "TUR",
  "Türkiye": "TUR",
  "Bahamas": "BHS",
  "The Bahamas": "BHS",
  "Micronesia": "FSM",
  "Micronesia (Federated States of)": "FSM",
  "Palestine": "PSE",
  "West Bank and Gaza": "PSE",
  "Taiwan": "TWN"
};

const TREND_COUNTRIES = [
  { code: "IND", name: "India" },
  { code: "RWA", name: "Rwanda" },
  { code: "SWE", name: "Sweden" },
  { code: "USA", name: "United States" },
  { code: "JPN", name: "Japan" }
];

const COMPARISON_COUNTRIES = [
  { code: "RWA", name: "Rwanda" },
  { code: "SWE", name: "Sweden" },
  { code: "MEX", name: "Mexico" },
  { code: "IND", name: "India" },
  { code: "USA", name: "United States" },
  { code: "JPN", name: "Japan" },
  { code: "BRA", name: "Brazil" },
  { code: "ZAF", name: "South Africa" },
  { code: "GBR", name: "United Kingdom" },
  { code: "PAK", name: "Pakistan" }
];

const DATA_CACHE = new Map();

let trendChart = null;
let compareChart = null;
let indicatorChart = null;
let worldMap = null;
let countryLayer = null;
let currentMapData = {};
let currentGeoJSON = null;
let selectedCountry = null;
let currentMapIndicator = MAIN_INDICATOR;

/* =========================================================
   SMALL HELPERS
   ========================================================= */

function byId(id) {
  return document.getElementById(id);
}

function safeNumber(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function formatValue(value, indicatorCode) {
  const number = safeNumber(value);

  if (number === null) {
    return "No data";
  }

  const digits = indicatorCode === "SG.GEN.PARL.ZS" ? 1 : 1;
  return number.toFixed(digits) +
    (indicatorCode === "SG.GEN.PARL.ZS" ? "%" : "");
}

function getYearOptions(select, startYear = 2000, endYear = 2025, selectedYear = 2023) {
  if (!select) return;

  select.innerHTML = "";

  for (let year = endYear; year >= startYear; year--) {
    const option = document.createElement("option");
    option.value = String(year);
    option.textContent = String(year);

    if (year === selectedYear) {
      option.selected = true;
    }

    select.appendChild(option);
  }
}

function setStatus(id, message) {
  const element = byId(id);
  if (element) element.textContent = message;
}

function getCountryCode(feature) {
  const props = feature && feature.properties ? feature.properties : {};

  const possibleCodes = [
    props["ISO3166-1-Alpha-3"],
    props.ISO_A3,
    props.ISO_A3_EH,
    props.ADM0_A3,
    props.iso_a3,
    props.ISO3,
    props.iso3,
    props.SOV_A3
  ];

  for (const code of possibleCodes) {
    if (
      typeof code === "string" &&
      /^[A-Z]{3}$/.test(code) &&
      code !== "-99"
    ) {
      return code;
    }
  }

  const name = getCountryName(feature);
  return COUNTRY_CODES[name] || null;
}

function getCountryName(feature) {
  const props = feature && feature.properties ? feature.properties : {};

  return (
    props.ADMIN ||
    props.name ||
    props.NAME ||
    props.name_en ||
    props.formal_en ||
    "Unknown country"
  );
}

function getMapColor(value, breaks) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return "#e6e9ec";
  }

  if (!breaks || breaks.length === 0) return "#416b8d";

  if (value <= breaks[0]) return "#e6edf2";
  if (value <= breaks[1]) return "#b9cbd8";
  if (value <= breaks[2]) return "#7f9eb5";
  if (value <= breaks[3]) return "#416b8d";
  return "#173f70";
}

function calculateBreaks(values) {
  const sorted = values
    .filter(value => Number.isFinite(value))
    .sort((a, b) => a - b);

  if (!sorted.length) return [];

  function percentile(percent) {
    const index = Math.min(
      sorted.length - 1,
      Math.floor((sorted.length - 1) * percent)
    );
    return sorted[index];
  }

  return [
    percentile(0.2),
    percentile(0.4),
    percentile(0.6),
    percentile(0.8)
  ];
}

function updateCountryTable(rows, tableId, indicatorCode) {
  const table = byId(tableId);
  if (!table) return;

  const tbody = table.querySelector("tbody");
  if (!tbody) return;

  tbody.innerHTML = "";

  if (!rows.length) {
    tbody.innerHTML =
      '<tr><td colspan="3">No data available for this selection.</td></tr>';
    return;
  }

  rows.forEach(row => {
    const tr = document.createElement("tr");

    const countryCell = document.createElement("td");
    countryCell.textContent = row.name;

    const valueCell = document.createElement("td");
    valueCell.textContent = formatValue(row.value, indicatorCode);

    const yearCell = document.createElement("td");
    yearCell.textContent = row.year || "—";

    tr.append(countryCell, valueCell, yearCell);
    tbody.appendChild(tr);
  });
}

/* =========================================================
   WORLD BANK DATA
   ========================================================= */

async function getWorldBankData(indicatorCode, dateRange = "2000:2025") {
  const cacheKey = indicatorCode + "|" + dateRange;

  if (DATA_CACHE.has(cacheKey)) {
    return DATA_CACHE.get(cacheKey);
  }

  const url =
    `${WB_BASE}/country/all/indicator/${encodeURIComponent(indicatorCode)}` +
    `?date=${encodeURIComponent(dateRange)}&format=json&per_page=20000`;

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`World Bank request failed: ${response.status}`);
  }

  const json = await response.json();

  if (!Array.isArray(json) || !Array.isArray(json[1])) {
    throw new Error("The World Bank returned an unexpected data format.");
  }

  const records = json[1]
    .filter(item => item && item.countryiso3code && item.country)
    .map(item => ({
      code: item.countryiso3code,
      name: item.country.value,
      year: Number(item.date),
      value: safeNumber(item.value)
    }))
    .filter(item => /^[A-Z]{3}$/.test(item.code));

  DATA_CACHE.set(cacheKey, records);
  return records;
}

async function getCountryIndicator(code, indicatorCode, dateRange = "2000:2025") {
  const records = await getWorldBankData(indicatorCode, dateRange);
  return records.filter(item => item.code === code);
}

function latestAvailable(records) {
  const available = records
    .filter(item => item.value !== null)
    .sort((a, b) => b.year - a.year);

  return available.length ? available[0] : null;
}

function getValueForYear(records, year) {
  const match = records.find(item => item.year === Number(year));
  return match ? match.value : null;
}

/* =========================================================
   NAVIGATION
   ========================================================= */

const PAGE_TITLES = {
  home: "Home",
  issue: "The Issue",
  india: "India",
  trends: "Trends",
  indicator: "Development Indicator",
  "criterion-b": "Criterion B",
  "criterion-c": "Criterion C",
  "criterion-d": "Criterion D",
  sources: "Sources",
  about: "About Me"
};

function showPage(pageId) {
  const page = byId(pageId);

  if (!page || !page.classList.contains("page")) {
    return;
  }

  document.querySelectorAll(".page").forEach(section => {
    section.classList.toggle("active", section.id === pageId);
  });

  document.querySelectorAll(".nav-button").forEach(button => {
    button.classList.toggle("active", button.dataset.page === pageId);
  });

  const title = byId("currentPageTitle");
  if (title) {
    title.textContent = PAGE_TITLES[pageId] || "Beyond the Divide";
  }

  const sidebar = byId("sidebar");
  if (sidebar) sidebar.classList.remove("open");

  window.scrollTo({ top: 0, behavior: "smooth" });

  if (pageId === "indicator" && worldMap) {
    setTimeout(() => worldMap.invalidateSize(), 150);
  }

  if (pageId === "trends") {
    setTimeout(() => {
      if (trendChart) trendChart.resize();
      if (compareChart) compareChart.resize();
    }, 150);
  }
}

function setupNavigation() {
  document.querySelectorAll(".nav-button").forEach(button => {
    button.addEventListener("click", () => {
      showPage(button.dataset.page);
    });
  });

  document.querySelectorAll("[data-goto]").forEach(button => {
    button.addEventListener("click", () => {
      showPage(button.dataset.goto);
    });
  });

  const mobileMenu = byId("mobileMenu");
  if (mobileMenu) {
    mobileMenu.addEventListener("click", () => {
      byId("sidebar")?.classList.toggle("open");
    });
  }

  document.addEventListener("click", event => {
    const sidebar = byId("sidebar");
    const menu = byId("mobileMenu");

    if (
      window.innerWidth <= 760 &&
      sidebar &&
      menu &&
      !sidebar.contains(event.target) &&
      !menu.contains(event.target)
    ) {
      sidebar.classList.remove("open");
    }
  });
}

/* =========================================================
   WIKIMEDIA COMMONS IMAGES
   ========================================================= */

async function searchCommonsImage(query) {
  const url = new URL("https://commons.wikimedia.org/w/api.php");

  url.search = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: `filetype:bitmap ${query}`,
    gsrlimit: "8",
    gsrnamespace: "6",
    prop: "imageinfo",
    iiprop: "url",
    iiurlwidth: "1000",
    format: "json",
    origin: "*"
  }).toString();

  const response = await fetch(url.toString());

  if (!response.ok) {
    throw new Error("Could not retrieve image search results.");
  }

  const json = await response.json();
  const pages = json.query && json.query.pages
    ? Object.values(json.query.pages)
    : [];

  const candidates = pages
    .filter(page => page.imageinfo && page.imageinfo[0])
    .map(page => ({
      title: page.title || "",
      url: page.imageinfo[0].thumburl || page.imageinfo[0].url || ""
    }))
    .filter(item => item.url);

  if (!candidates.length) {
    throw new Error("No image results were found.");
  }

  return candidates[0].url;
}

function makeImageFallback(img) {
  img.classList.add("image-error");
  img.removeAttribute("src");

  const fallback = document.createElement("div");
  fallback.className = "image-fallback";
  fallback.textContent = img.alt || "Image unavailable";

  img.insertAdjacentElement("afterend", fallback);
  img.style.display = "none";
}

function loadCommonsImages() {
  const images = document.querySelectorAll("img[data-commons-search]");

  images.forEach(async img => {
    const query = img.dataset.commonsSearch;
    if (!query) return;

    try {
      const imageUrl = await searchCommonsImage(query);
      img.src = imageUrl;

      img.addEventListener("error", () => {
        makeImageFallback(img);
      }, { once: true });
    } catch (error) {
      console.warn("Image could not be loaded:", query, error);
      makeImageFallback(img);
    }
  });
}

/* =========================================================
   INDIA LIVE STATISTIC
   ========================================================= */

async function loadIndiaValue() {
  try {
    const records = await getCountryIndicator("IND", MAIN_INDICATOR);
    const latest = latestAvailable(records);

    if (!latest) {
      byId("indiaValue").textContent = "No data";
      byId("indiaYear").textContent = "No available observation";
      return;
    }

    byId("indiaValue").textContent = formatValue(latest.value, MAIN_INDICATOR);
    byId("indiaYear").textContent = `Latest available year: ${latest.year}`;
  } catch (error) {
    console.error(error);
    byId("indiaValue").textContent = "Unavailable";
    byId("indiaYear").textContent = "Could not load World Bank data";
  }
}

/* =========================================================
   CHART DEFAULTS
   ========================================================= */

function chartDefaults() {
  if (!window.Chart) return;

  Chart.defaults.font.family = "'DM Sans', sans-serif";
  Chart.defaults.font.size = 11;
  Chart.defaults.color = "#687789";
  Chart.defaults.plugins.legend.labels.usePointStyle = true;
  Chart.defaults.plugins.legend.labels.boxWidth = 8;
  Chart.defaults.plugins.tooltip.backgroundColor = "#071a35";
  Chart.defaults.plugins.tooltip.padding = 11;
  Chart.defaults.plugins.tooltip.titleFont = {
    family: "'DM Sans', sans-serif",
    weight: "700"
  };
}

function makeLineDataset(label, values) {
  return {
    label,
    data: values,
    borderWidth: 2.5,
    pointRadius: 2,
    pointHoverRadius: 5,
    tension: 0.28,
    fill: false,
    spanGaps: true
  };
}

/* =========================================================
   TRENDS CHART
   ========================================================= */

async function loadTrendChart() {
  const canvas = byId("trendChart");
  if (!canvas || !window.Chart) return;

  setStatus("trendStatus", "Retrieving country data from the World Bank…");

  try {
    const startYear = Number(byId("trendStart").value || 2000);
    const endYear = Number(byId("trendEnd").value || 2025);

    if (startYear > endYear) {
      setStatus("trendStatus", "The starting year must be earlier than the ending year.");
      return;
    }

    const allRecords = await getWorldBankData(
      MAIN_INDICATOR,
      `${startYear}:${endYear}`
    );

    const years = [];
    for (let year = startYear; year <= endYear; year++) {
      years.push(year);
    }

    const datasets = [];

    for (const country of TREND_COUNTRIES) {
      const countryRecords = allRecords.filter(
        record => record.code === country.code
      );

      const values = years.map(year => {
        return getValueForYear(countryRecords, year);
      });

      datasets.push(makeLineDataset(country.name, values));
    }

    if (trendChart) {
      trendChart.destroy();
    }

    trendChart = new Chart(canvas, {
      type: "line",
      data: {
        labels: years,
        datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: "index",
          intersect: false
        },
        plugins: {
          legend: {
            position: "bottom"
          },
          tooltip: {
            callbacks: {
              label: context => {
                const value = context.parsed.y;
                return `${context.dataset.label}: ${
                  value === null ? "No data" : value.toFixed(1) + "%"
                }`;
              }
            }
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            suggestedMax: 50,
            title: {
              display: true,
              text: "Seats held by women (%)"
            },
            grid: {
              color: "rgba(7,26,53,.07)"
            }
          },
          x: {
            title: {
              display: true,
              text: "Year"
            },
            grid: {
              display: false
            }
          }
        }
      }
    });

    setStatus(
      "trendStatus",
      "Source: World Bank, indicator SG.GEN.PARL.ZS. Missing values are shown as gaps rather than being treated as zero."
    );
  } catch (error) {
    console.error("Trend chart error:", error);
    setStatus(
      "trendStatus",
      "The trend data could not be loaded. Check your internet connection and try again."
    );
  }
}

/* =========================================================
   COUNTRY COMPARISON CHART
   ========================================================= */

async function loadComparisonChart() {
  const canvas = byId("compareChart");
  if (!canvas || !window.Chart) return;

  const year = Number(byId("compareYear").value || 2023);
  setStatus("compareStatus", "Loading country comparisons…");

  try {
    const records = await getWorldBankData(
      MAIN_INDICATOR,
      `${year}:${year}`
    );

    const countryRows = COMPARISON_COUNTRIES.map(country => {
      const record = records.find(item => item.code === country.code);

      return {
        name: country.name,
        code: country.code,
        value: record ? record.value : null,
        year: record ? record.year : year
      };
    });

    const availableRows = countryRows
      .filter(row => row.value !== null)
      .sort((a, b) => b.value - a.value);

    const missingRows = countryRows.filter(row => row.value === null);

    if (compareChart) {
      compareChart.destroy();
    }

    compareChart = new Chart(canvas, {
      type: "bar",
      data: {
        labels: availableRows.map(row => row.name),
        datasets: [{
          label: "Women in parliament (%)",
          data: availableRows.map(row => row.value),
          backgroundColor: "#416b8d",
          borderColor: "#173f70",
          borderWidth: 1,
          borderRadius: 3,
          maxBarThickness: 34
        }]
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: context => `${context.parsed.x.toFixed(1)}%`
            }
          }
        },
        scales: {
          x: {
            beginAtZero: true,
            title: {
              display: true,
              text: "Seats held by women (%)"
            },
            grid: {
              color: "rgba(7,26,53,.07)"
            }
          },
          y: {
            grid: { display: false }
          }
        }
      }
    });

    updateCountryTable(
      availableRows.map(row => ({
        name: row.name,
        value: row.value,
        year: row.year
      })).concat(
        missingRows.map(row => ({
          name: row.name,
          value: null,
          year: year
        }))
      ),
      "compareTable",
      MAIN_INDICATOR
    );

    setStatus(
      "compareStatus",
      `World Bank data for ${year}. Countries without a reported value for this year are listed as no data.`
    );
  } catch (error) {
    console.error("Comparison chart error:", error);
    setStatus(
      "compareStatus",
      "Country comparison data could not be loaded. Please try again."
    );
  }
}

/* =========================================================
   WORLD MAP
   ========================================================= */

function initialiseMap() {
  const mapElement = byId("worldMap");

  if (!mapElement || !window.L) {
    setStatus("mapStatus", "The map library could not be loaded.");
    return;
  }

  if (worldMap) {
    worldMap.remove();
    worldMap = null;
  }

  worldMap = L.map("worldMap", {
    zoomControl: true,
    minZoom: 1.5,
    maxZoom: 6,
    worldCopyJump: true
  }).setView([18, 10], 2);

  L.tileLayer(
    "https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png",
    {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
      subdomains: "abcd",
      maxZoom: 19
    }
  ).addTo(worldMap);

  setTimeout(() => worldMap.invalidateSize(), 250);
}

async function loadGeoJSON() {
  if (currentGeoJSON) return currentGeoJSON;

  const response = await fetch(WORLD_GEOJSON);

  if (!response.ok) {
    throw new Error("Could not load world country boundaries.");
  }

  currentGeoJSON = await response.json();

  if (!currentGeoJSON || !Array.isArray(currentGeoJSON.features)) {
    throw new Error("The world map boundary file is not valid GeoJSON.");
  }

  return currentGeoJSON;
}

function updateMapLegend(indicatorCode, breaks) {
  const legend = byId("mapLegend");
  if (!legend) return;

  const title = indicatorCode === MAIN_INDICATOR
    ? "LOWER REPRESENTATION"
    : "LOWER VALUE";

  const end = indicatorCode === MAIN_INDICATOR
    ? "HIGHER REPRESENTATION"
    : "HIGHER VALUE";

  legend.innerHTML = `
    <span class="legend-title">${title}</span>
    <span class="legend-swatch swatch-1"></span>
    <span class="legend-swatch swatch-2"></span>
    <span class="legend-swatch swatch-3"></span>
    <span class="legend-swatch swatch-4"></span>
    <span class="legend-swatch swatch-5"></span>
    <span class="legend-title">${end}</span>
  `;

  if (breaks.length) {
    const note = document.createElement("span");
    note.className = "legend-values";
    note.textContent =
      `Scale values: ${breaks.map(value => value.toFixed(1)).join(" · ")}`;
    legend.appendChild(note);
  }
}

function showCountryDetails(feature, value, year, indicatorCode) {
  const name = getCountryName(feature);
  selectedCountry = {
    name,
    value,
    year,
    indicatorCode
  };

  const title = byId("countryTitle");
  const description = byId("countryDescription");
  const valueElement = byId("countryValue");
  const yearElement = byId("countryYear");

  if (title) title.textContent = name;

  if (description) {
    description.textContent = value === null
      ? "There is no reported value for this country in the selected year."
      : INDICATORS[indicatorCode].description;
  }

  if (valueElement) {
    valueElement.textContent = formatValue(value, indicatorCode);
  }

  if (yearElement) {
    yearElement.textContent = value === null
      ? `No data for ${year}`
      : `Year: ${year}`;
  }
}

function mapFeatureStyle(feature, breaks) {
  const code = getCountryCode(feature);
  const value = code ? currentMapData[code] : null;

  return {
    fillColor: getMapColor(value, breaks),
    weight: 0.65,
    opacity: 1,
    color: "#ffffff",
    fillOpacity: value === null ? 0.45 : 0.88
  };
}

function mapFeatureEvents(feature, layer, year, indicatorCode) {
  const name = getCountryName(feature);
  const code = getCountryCode(feature);
  const value = code ? currentMapData[code] : null;

  layer.bindTooltip(
    value === null
      ? `${name}: No data`
      : `${name}: ${formatValue(value, indicatorCode)}`,
    { sticky: true }
  );

  layer.on("click", () => {
    showCountryDetails(feature, value, year, indicatorCode);
  });
}

async function loadWorldMap() {
  if (!worldMap) initialiseMap();
  if (!worldMap) return;

  const indicatorCode = byId("mapIndicator").value;
  const year = Number(byId("mapYear").value || 2023);

  currentMapIndicator = indicatorCode;
  setStatus("mapStatus", "Loading country data and map boundaries…");

  try {
    const [records, geojson] = await Promise.all([
      getWorldBankData(indicatorCode, `${year}:${year}`),
      loadGeoJSON()
    ]);

    currentMapData = {};

    records.forEach(record => {
      if (record.value !== null) {
        currentMapData[record.code] = record.value;
      }
    });

    const values = Object.values(currentMapData);
    const breaks = calculateBreaks(values);

    if (countryLayer) {
      worldMap.removeLayer(countryLayer);
      countryLayer = null;
    }

    countryLayer = L.geoJSON(geojson, {
      style: feature => mapFeatureStyle(feature, breaks),
      onEachFeature: (feature, layer) => {
        mapFeatureEvents(feature, layer, year, indicatorCode);
      }
    }).addTo(worldMap);

    updateMapLegend(indicatorCode, breaks);

    const count = values.length;
    setStatus(
      "mapStatus",
      `${INDICATORS[indicatorCode].name} · ${year}. Data available for ${count} countries or territories. Grey areas indicate missing data. Click a country to view its value. Source: World Bank.`
    );

    if (selectedCountry) {
      const matchingFeature = geojson.features.find(feature => {
        return getCountryCode(feature) === selectedCountry.code;
      });

      if (matchingFeature) {
        showCountryDetails(
          matchingFeature,
          currentMapData[selectedCountry.code] ?? null,
          year,
          indicatorCode
        );
      }
    }

    const rows = records
      .filter(record => record.value !== null)
      .sort((a, b) => b.value - a.value)
      .slice(0, 35)
      .map(record => ({
        name: record.name,
        value: record.value,
        year: record.year
      }));

    updateCountryTable(rows, "indicatorTable", indicatorCode);

    setTimeout(() => worldMap.invalidateSize(), 150);
  } catch (error) {
    console.error("Map loading error:", error);
    setStatus(
      "mapStatus",
      "The map or data could not be loaded. Check your internet connection and try again."
    );
  }
}

/* =========================================================
   MAP YEAR AND CHART SELECTORS
   ========================================================= */

function setupSelectors() {
  const trendStart = byId("trendStart");
  const trendEnd = byId("trendEnd");
  const compareYear = byId("compareYear");
  const mapYear = byId("mapYear");

  getYearOptions(trendStart, 2000, 2025, 2000);
  getYearOptions(trendEnd, 2000, 2025, 2024);
  getYearOptions(compareYear, 2000, 2025, 2023);
  getYearOptions(mapYear, 2000, 2025, 2023);

  if (trendStart && trendEnd) {
    trendStart.addEventListener("change", () => {
      if (Number(trendStart.value) > Number(trendEnd.value)) {
        trendEnd.value = trendStart.value;
      }
    });

    trendEnd.addEventListener("change", () => {
      if (Number(trendEnd.value) < Number(trendStart.value)) {
        trendStart.value = trendEnd.value;
      }
    });
  }

  byId("trendLoad")?.addEventListener("click", loadTrendChart);
  byId("compareLoad")?.addEventListener("click", loadComparisonChart);
  byId("mapLoad")?.addEventListener("click", loadWorldMap);

  byId("mapIndicator")?.addEventListener("change", () => {
    const selected = byId("mapIndicator").value;
    currentMapIndicator = selected;
    setStatus(
      "mapStatus",
      `Selected: ${INDICATORS[selected].name}. Press Update map to load this indicator.`
    );
  });
}

/* =========================================================
   IMAGE ERROR FALLBACK STYLING
   ========================================================= */

function addFallbackStyles() {
  if (document.getElementById("imageFallbackStyles")) return;

  const style = document.createElement("style");
  style.id = "imageFallbackStyles";
  style.textContent = `
    .image-fallback {
      min-height: 120px;
      display: grid;
      place-items: center;
      padding: 20px;
      background: #e8eff6;
      color: #173f70;
      text-align: center;
      font-family: 'DM Sans', sans-serif;
      font-size: 11px;
    }
    .legend-values {
      width: 100%;
      margin-top: 6px;
      color: #687789;
      text-align: center;
      font-size: 9px;
    }
  `;
  document.head.appendChild(style);
}

/* =========================================================
   INITIAL STARTUP
   ========================================================= */

async function initialiseWebsite() {
  setupNavigation();
  setupSelectors();
  chartDefaults();
  addFallbackStyles();

  loadCommonsImages();
  loadIndiaValue();

  initialiseMap();

  // Load the main indicator map when the page opens.
  await loadWorldMap();

  // Prepare the two trend visualisations.
  await Promise.allSettled([
    loadTrendChart(),
    loadComparisonChart()
  ]);
}

document.addEventListener("DOMContentLoaded", initialiseWebsite);
