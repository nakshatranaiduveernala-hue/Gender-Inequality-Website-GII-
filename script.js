'use strict';

/* ==========================================
   1. PAGE NAVIGATION
========================================== */

const $ = id => document.getElementById(id);

const navButtons = [...document.querySelectorAll('.nav-button')];
const pages = [...document.querySelectorAll('.page')];

function showPage(id) {
  const target = $(id);

  if (!target || !target.classList.contains('page')) {
    return;
  }

  pages.forEach(page => {
    page.classList.toggle('active', page.id === id);
  });

  navButtons.forEach(button => {
    button.classList.toggle(
      'active',
      button.dataset.page === id
    );
  });

  window.scrollTo({
    top: 0,
    behavior: 'smooth'
  });

  $('sidebar')?.classList.remove('open');

  if (id === 'indicator') {
    if (!mapStarted) {
      startMap();
    } else if (map) {
      setTimeout(() => map.invalidateSize(), 200);
    }
  }

  if (id === 'trends' && !trendStarted) {
    trendStarted = true;
    loadTrend();
    loadComparison();
  }
}

navButtons.forEach(button => {
  button.addEventListener('click', () => {
    showPage(button.dataset.page);
  });
});

document.querySelectorAll('[data-goto]').forEach(button => {
  button.addEventListener('click', () => {
    showPage(button.dataset.goto);
  });
});

$('mobileMenu')?.addEventListener('click', () => {
  $('sidebar')?.classList.toggle('open');
});


/* ==========================================
   2. YEARS AND INDICATORS
========================================== */

const YEARS = Array.from(
  { length: 25 },
  (_, index) => 2024 - index
);

function fillYears(id, selectedYear) {
  const select = $(id);

  if (!select) return;

  select.innerHTML = YEARS.map(year => {
    return `<option value="${year}">${year}</option>`;
  }).join('');

  select.value = String(selectedYear);
}

fillYears('mapYear', 2023);
fillYears('compareYear', 2023);
fillYears('trendStart', 2000);
fillYears('trendEnd', 2023);

const INDICATORS = {
  'SG.GEN.PARL.ZS': {
    name: 'Women in national parliaments (%)',
    unit: '%',
    description:
      'Percentage of parliamentary seats held by women.'
  },

  'SP.ADO.TFRT': {
    name: 'Adolescent fertility rate',
    unit: 'births per 1,000 women ages 15–19',
    description:
      'Births per 1,000 women ages 15–19.'
  },

  'SH.STA.MMRT': {
    name: 'Maternal mortality ratio',
    unit: 'deaths per 100,000 live births',
    description:
      'Maternal deaths per 100,000 live births.'
  }
};

const WORLD_BANK =
  'https://api.worldbank.org/v2';

const AGGREGATES = new Set([
  'WLD','EUU','ARB','EAS','ECS','LCN','MEA','NAC',
  'SAS','SSA','SSF','HIC','LIC','LMC','UMC','MIC',
  'OED','EAP','ECA','EMU','FCS','HPC','IBD','IBT',
  'IDA','IDB','IDX','LDC','LTE','MNA','PSS','PST',
  'PRE','SST','TEA','TEC','TLA','TMN','TSA','TSS'
]);

const COMPARE_CODES = [
  'IND','RWA','SWE','USA','JPN',
  'CAN','GBR','FRA','DEU','BRA',
  'AUS','ZAF','NPL','BGD','PAK',
  'MEX','ARG','CHN','IDN','NOR'
];

const formatNumber = value => {
  return Number(value).toLocaleString(undefined, {
    maximumFractionDigits: 2
  });
};

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, character => {
    return {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[character];
  });
}

async function fetchJSON(url) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(
      `Request failed: ${response.status}`
    );
  }

  return response.json();
}


/* ==========================================
   3. WORLD BANK COUNTRY DATA
========================================== */

async function fetchCountryValues(indicator, year) {
  const startYear = Math.max(1960, year - 4);

  const url =
    `${WORLD_BANK}/country/all/indicator/${encodeURIComponent(indicator)}` +
    `?date=${startYear}:${year}&format=json&per_page=2000`;

  const payload = await fetchJSON(url);

  const rows = Array.isArray(payload?.[1])
    ? payload[1]
    : [];

  const latestByCountry = new Map();

  rows.forEach(row => {
    const code = row.countryiso3code;
    const value = row.value === null
      ? null
      : Number(row.value);

    const dataYear = Number(row.date);

    if (!code || code.length !== 3) return;
    if (AGGREGATES.has(code)) return;
    if (!Number.isFinite(value)) return;
    if (!Number.isFinite(dataYear)) return;
    if (dataYear > year) return;

    const previous = latestByCountry.get(code);

    if (!previous || dataYear > previous.year) {
      latestByCountry.set(code, {
        code,
        name: row.country?.value || code,
        value,
        year: dataYear
      });
    }
  });

  return [...latestByCountry.values()];
}


async function fetchSeries(
  country,
  indicator,
  startYear,
  endYear
) {
  const url =
    `${WORLD_BANK}/country/${country}/indicator/${encodeURIComponent(indicator)}` +
    `?date=${startYear}:${endYear}&format=json&per_page=2000`;

  const payload = await fetchJSON(url);

  return (payload?.[1] || [])
    .filter(row => row.value !== null)
    .map(row => ({
      year: Number(row.date),
      value: Number(row.value)
    }))
    .sort((a, b) => a.year - b.year);
}


/* ==========================================
   4. IMAGE LOADING
========================================== */

function showImageFallback(img) {
  if (!img || !img.parentNode) return;

  const fallback = document.createElement('div');

  fallback.className =
    `image-fallback-panel ${img.className || ''}`.trim();

  fallback.textContent =
    img.alt || 'Image unavailable';

  const computed = window.getComputedStyle(img);

  if (computed.height && computed.height !== 'auto') {
    fallback.style.height = computed.height;
  }

  if (computed.width && computed.width !== 'auto') {
    fallback.style.width = computed.width;
  }

  img.replaceWith(fallback);
}

async function resolveCommonsImage(img) {
  const query = img.dataset.commonsSearch;

  if (!query) return;

  const searchURL =
    'https://commons.wikimedia.org/w/api.php?' +
    new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrsearch: query,
      gsrnamespace: '6',
      gsrlimit: '1',
      prop: 'imageinfo',
      iiprop: 'url',
      iiurlwidth: '1000',
      format: 'json',
      origin: '*'
    });

  try {
    const payload = await fetchJSON(searchURL);

    const results = Object.values(
      payload?.query?.pages || {}
    );

    const imageURL =
      results[0]?.imageinfo?.[0]?.thumburl ||
      results[0]?.imageinfo?.[0]?.url;

    if (!imageURL) {
      showImageFallback(img);
      return;
    }

    img.addEventListener(
      'error',
      () => showImageFallback(img),
      { once: true }
    );

    img.src = imageURL;

  } catch (error) {
    console.warn('Image search failed:', query, error);
    showImageFallback(img);
  }
}

document.querySelectorAll(
  'img[data-commons-search]'
).forEach(img => {
  resolveCommonsImage(img);
});

document.querySelectorAll(
  'img:not([data-commons-search])'
).forEach(img => {
  img.addEventListener(
    'error',
    () => showImageFallback(img),
    { once: true }
  );
});


/* ==========================================
   5. CHARTS
========================================== */

const charts = {};

function destroyChart(id) {
  if (charts[id]) {
    charts[id].destroy();
    delete charts[id];
  }
}

function chartError(canvasId, message) {
  const canvas = $(canvasId);

  if (!canvas) return;

  const parent = canvas.parentElement;

  let note = parent.querySelector('.chart-error');

  if (!note) {
    note = document.createElement('p');
    note.className = 'chart-error chart-foot';
    parent.appendChild(note);
  }

  note.textContent = message;
}

function drawBar(
  canvasId,
  labels,
  values,
  label,
  horizontal = false
) {
  const canvas = $(canvasId);

  if (!canvas || !window.Chart) {
    chartError(
      canvasId,
      'Chart library could not load. Check your internet connection.'
    );

    return;
  }

  destroyChart(canvasId);

  charts[canvasId] = new Chart(canvas, {
    type: 'bar',

    data: {
      labels,

      datasets: [{
        label,
        data: values,
        backgroundColor: '#326da6',
        borderWidth: 0,
        borderRadius: 4
      }]
    },

    options: {
      responsive: true,
      maintainAspectRatio: false,

      indexAxis: horizontal ? 'y' : 'x',

      plugins: {
        legend: {
          display: !horizontal
        },

        tooltip: {
          callbacks: {
            label: context => {
              return `${label}: ${formatNumber(context.raw)}`;
            }
          }
        }
      },

      scales: {
        x: {
          beginAtZero: true
        },

        y: {
          beginAtZero: !horizontal
        }
      }
    }
  });
}


/* ==========================================
   6. MAP INITIALISATION
========================================== */

let map = null;
let geoLayer = null;
let mapStarted = false;
let mapLoading = false;

let selectedIndicator = 'SG.GEN.PARL.ZS';
let selectedYear = 2023;

const GEOJSON_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson';

function setMapStatus(message) {
  if ($('mapStatus')) {
    $('mapStatus').textContent = message;
  }
}

function startMap() {
  if (mapStarted) return;

  const mapElement = $('worldMap');

  if (!mapElement || !window.L) {
    setMapStatus(
      'Map library unavailable. Reload the page with an internet connection.'
    );

    return;
  }

  mapStarted = true;

  map = L.map(mapElement, {
    minZoom: 1,
    maxZoom: 5,
    scrollWheelZoom: false,
    worldCopyJump: true,
    zoomControl: true
  }).setView([18, 10], 2);

  map.setMaxBounds([
    [-85, -190],
    [85, 190]
  ]);

  loadMapData();
}


/* ==========================================
   7. COUNTRY MATCHING
========================================== */

function normaliseName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]/g, '');
}

const COUNTRY_ALIASES = {
  'unitedstatesofamerica': 'unitedstates',
  'unitedrepublicoftanzania': 'tanzania',
  'democraticrepublicofthecongo': 'congodemocraticrepublic',
  'republicofthecongo': 'congorepublic',
  'russianfederation': 'russia',
  'iranislamicrepublicof': 'iran',
  'syrianarabrepublic': 'syria',
  'vietnamsocialistrepublic': 'vietnam',
  'laopeoplesdemocraticrepublic': 'laos',
  'republicofkorea': 'southkorea',
  'democraticpeoplesrepublicofkorea': 'northkorea',
  'bolivarianrepublicofvenezuela': 'venezuela',
  'plurinationalstateofbolivia': 'bolivia',
  'bruneidarussalam': 'brunei',
  'czechia': 'czechrepublic',
  'republicofmoldova': 'moldova',
  'cotedivoire': 'ivorycoast',
  'thebahamas': 'bahamas',
  'thegambia': 'gambia',
  'eswatini': 'swaziland',
  'northmacedonia': 'macedonia',
  'türkiye': 'turkey'
};

function getFeatureName(feature) {
  const p = feature.properties || {};

  return (
    p.ADMIN ||
    p.NAME ||
    p.name ||
    p.SOVEREIGNT ||
    'Unknown country'
  );
}

function getFeatureCode(feature) {
  const p = feature.properties || {};

  const candidates = [
    p.ADM0_A3,
    p.ISO_A3,
    p.ISO_A3_EH,
    p.SOV_A3,
    p.BRK_A3,
    p.WB_A3
  ];

  return candidates.find(code => {
    return (
      code &&
      code !== '-99' &&
      /^[A-Z]{3}$/.test(String(code))
    );
  }) || null;
}

function findCountryData(feature, byCode, byName) {
  const code = getFeatureCode(feature);
  const name = normaliseName(getFeatureName(feature));

  if (code && byCode.has(code)) {
    return byCode.get(code);
  }

  const alias = COUNTRY_ALIASES[name] || name;

  return (
    byName.get(name) ||
    byName.get(alias) ||
    null
  );
}


/* ==========================================
   8. MAP COLOUR SCALE
========================================== */

function getMapColour(value, min, max) {
  if (!Number.isFinite(value)) {
    return '#e5e9ee';
  }

  const stops = [
    [237, 243, 248],
    [184, 204, 224],
    [100, 141, 182],
    [23, 63, 112],
    [7, 26, 53]
  ];

  const ratio = max === min
    ? 0.5
    : Math.max(
        0,
        Math.min(1, (value - min) / (max - min))
      );

  const position = ratio * (stops.length - 1);

  const index = Math.min(
    stops.length - 2,
    Math.floor(position)
  );

  const mix = position - index;

  const rgb = stops[index].map((value, i) => {
    return Math.round(
      value +
      (stops[index + 1][i] - value) * mix
    );
  });

  return `rgb(${rgb.join(',')})`;
}


/* ==========================================
   9. LOAD AND COLOUR THE MAP
========================================== */

async function loadMapData() {
  if (!map || mapLoading) return;

  mapLoading = true;

  selectedIndicator =
    $('mapIndicator')?.value || selectedIndicator;

  selectedYear =
    Number($('mapYear')?.value || selectedYear);

  const indicatorInfo = INDICATORS[selectedIndicator];

  setMapStatus(
    `Loading ${indicatorInfo.name} for ${selectedYear}...`
  );

  try {
    const [countryRows, geoJSON] = await Promise.all([
      fetchCountryValues(
        selectedIndicator,
        selectedYear
      ),

      fetchJSON(GEOJSON_URL)
    ]);

    if (!geoJSON || !Array.isArray(geoJSON.features)) {
      throw new Error('Invalid country boundary data.');
    }

    const byCode = new Map();
    const byName = new Map();

    countryRows.forEach(row => {
      byCode.set(row.code, row);
      byName.set(normaliseName(row.name), row);
    });

    const matchedCountries = new Set();

    const values = countryRows
      .map(row => row.value)
      .filter(Number.isFinite);

    if (values.length === 0) {
      throw new Error('No country values were returned.');
    }

    const min = Math.min(...values);
    const max = Math.max(...values);

    if (geoLayer) {
      geoLayer.remove();
    }

    geoLayer = L.geoJSON(geoJSON, {
      style: feature => {
        const row = findCountryData(
          feature,
          byCode,
          byName
        );

        if (row) {
          matchedCountries.add(row.code);
        }

        return {
          fillColor: getMapColour(
            row ? row.value : NaN,
            min,
            max
          ),

          fillOpacity: row ? 0.88 : 0.55,

          color: '#ffffff',
          opacity: 1,
          weight: 0.65
        };
      },

      onEachFeature: (feature, layer) => {
        const name = getFeatureName(feature);

        const row = findCountryData(
          feature,
          byCode,
          byName
        );

        const tooltipText = row
          ? `${name}: ${formatNumber(row.value)} ${indicatorInfo.unit} (${row.year})`
          : `${name}: No data available`;

        layer.bindTooltip(tooltipText, {
          sticky: true
        });

        layer.on('click', () => {
          showCountry(name, row);
        });

        layer.on('mouseover', event => {
          event.target.setStyle({
            weight: 1.8,
            color: '#c6a45b',
            fillOpacity: 1
          });
        });

        layer.on('mouseout', event => {
          geoLayer.resetStyle(event.target);
        });
      }
    }).addTo(map);

    const bounds = geoLayer.getBounds();

    if (bounds.isValid()) {
      map.fitBounds(bounds, {
        padding: [8, 8]
      });
    }

    setTimeout(() => {
      map.invalidateSize();
    }, 150);

    setMapStatus(
      `${indicatorInfo.name} · ${selectedYear}. ` +
      `${matchedCountries.size} countries matched with data. ` +
      `The displayed value is the latest available year up to ${selectedYear}.`
    );

    if ($('countryTitle')) {
      $('countryTitle').textContent = 'Select a country';
    }

    if ($('countryDescription')) {
      $('countryDescription').textContent =
        indicatorInfo.description;
    }

    if ($('countryValue')) {
      $('countryValue').textContent = '—';
    }

    if ($('countryYear')) {
      $('countryYear').textContent = '';
    }

    renderIndicatorChart(countryRows);
    renderIndicatorTable(countryRows);

  } catch (error) {
    console.error('Map loading error:', error);

    setMapStatus(
      'Map data could not load. Check your internet connection and press Update map. No values have been invented.'
    );

  } finally {
    mapLoading = false;
  }
}


/* ==========================================
   10. COUNTRY INFORMATION PANEL
========================================== */

function showCountry(name, row) {
  const info = INDICATORS[selectedIndicator];

  if ($('countryTitle')) {
    $('countryTitle').textContent = name;
  }

  if ($('countryDescription')) {
    $('countryDescription').textContent =
      info.description;
  }

  if ($('countryValue')) {
    $('countryValue').textContent = row
      ? `${formatNumber(row.value)} ${info.unit}`
      : 'No data';
  }

  if ($('countryYear')) {
    $('countryYear').textContent = row
      ? `Reported year: ${row.year} · Country code: ${row.code}`
      : `No reported value available for the selected period.`;
  }
}


/* ==========================================
   11. MAP CHART AND DATA TABLE
========================================== */

function renderIndicatorChart(rows) {
  const highest = [...rows]
    .sort((a, b) => b.value - a.value)
    .slice(0, 10);

  drawBar(
    'indicatorChart',
    highest.map(row => row.name),
    highest.map(row => row.value),
    INDICATORS[selectedIndicator].name,
    true
  );
}

function renderIndicatorTable(rows) {
  const sorted = [...rows].sort(
    (a, b) => b.value - a.value
  );

  const highest = sorted.slice(0, 10);
  const lowest = sorted.slice(-10).reverse();

  const selected = [
    ...highest,
    ...lowest
  ].filter((row, index, array) => {
    return array.findIndex(
      item => item.code === row.code
    ) === index;
  });

  const container = $('indicatorTable');

  if (!container) return;

  container.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Country</th>
          <th>Code</th>
          <th>Data year</th>
          <th>${escapeHTML(INDICATORS[selectedIndicator].unit)}</th>
        </tr>
      </thead>

      <tbody>
        ${selected.map(row => `
          <tr>
            <td>${escapeHTML(row.name)}</td>
            <td>${escapeHTML(row.code)}</td>
            <td>${row.year}</td>
            <td>${formatNumber(row.value)}</td>
          </tr>
        `).join('')}
      </tbody>
    </table>

    <p class="chart-foot">
      Showing the ten highest and ten lowest available country values.
      Missing values are not treated as zero.
    </p>
  `;
}


/* ==========================================
   12. MAP CONTROLS
========================================== */

$('mapLoad')?.addEventListener('click', () => {
  if (!map && window.L) {
    startMap();
  } else {
    loadMapData();
  }
});

$('mapIndicator')?.addEventListener('change', () => {
  selectedIndicator = $('mapIndicator').value;
});

$('mapYear')?.addEventListener('change', () => {
  selectedYear = Number($('mapYear').value);
});


/* ==========================================
   13. WORLD TREND CHART
========================================== */

let trendStarted = false;

async function loadTrend() {
  const startYear = Number(
    $('trendStart')?.value || 2000
  );

  const endYear = Number(
    $('trendEnd')?.value || 2023
  );

  if (startYear > endYear) {
    alert(
      'The start year must be earlier than or equal to the end year.'
    );

    return;
  }

  try {
    const series = await fetchSeries(
      'WLD',
      'SG.GEN.PARL.ZS',
      startYear,
      endYear
    );

    if (!window.Chart || !$('trendChart')) {
      throw new Error('Chart library unavailable.');
    }

    if (series.length === 0) {
      throw new Error('No trend values returned.');
    }

    destroyChart('trendChart');

    charts.trendChart = new Chart(
      $('trendChart'),
      {
        type: 'line',

        data: {
          labels: series.map(item => item.year),

          datasets: [{
            label: 'World aggregate (%)',

            data: series.map(item => item.value),

            borderColor: '#326da6',
            backgroundColor: 'rgba(50,109,166,.12)',

            fill: true,
            tension: 0.22,
            pointRadius: 3
          }]
        },

        options: {
          responsive: true,
          maintainAspectRatio: false,

          plugins: {
            legend: {
              position: 'bottom'
            }
          },

          scales: {
            y: {
              beginAtZero: true,

              title: {
                display: true,
                text: 'Women in parliamentary seats (%)'
              }
            }
          }
        }
      }
    );

  } catch (error) {
    console.error('Trend chart error:', error);

    chartError(
      'trendChart',
      'Trend data could not load. Check your connection and press Update chart.'
    );
  }
}

$('trendLoad')?.addEventListener(
  'click',
  loadTrend
);


/* ==========================================
   14. COUNTRY COMPARISON
========================================== */

async function loadComparison() {
  const year = Number(
    $('compareYear')?.value || 2023
  );

  const container = $('compareTable');

  if (container) {
    container.textContent =
      'Loading country comparison...';
  }

  try {
    const rows = await fetchCountryValues(
      'SG.GEN.PARL.ZS',
      year
    );

    const byCode = new Map(
      rows.map(row => [row.code, row])
    );

    const selected = COMPARE_CODES
      .map(code => byCode.get(code))
      .filter(Boolean)
      .sort((a, b) => b.value - a.value);

    if (selected.length === 0) {
      throw new Error('No comparison values available.');
    }

    drawBar(
      'compareChart',
      selected.map(row => row.name),
      selected.map(row => row.value),
      `Women in parliament (%) · data up to ${year}`,
      true
    );

    if (container) {
      container.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              <th>Country</th>
              <th>Data year</th>
              <th>Women in parliament (%)</th>
            </tr>
          </thead>

          <tbody>
            ${selected.map(row => `
              <tr>
                <td>${escapeHTML(row.name)}</td>
                <td>${row.year}</td>
                <td>${formatNumber(row.value)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>

        <p class="chart-foot">
          Countries are compared using the latest available value
          up to ${year}. Countries without data are omitted.
        </p>
      `;
    }

  } catch (error) {
    console.error('Comparison error:', error);

    if (container) {
      container.textContent =
        'Comparison data could not load. Check your connection and try again.';
    }
  }
}

$('compareLoad')?.addEventListener(
  'click',
  loadComparison
);


/* ==========================================
   15. LIBRARY AVAILABILITY CHECKS
========================================== */

if (!window.Chart) {
  document.querySelectorAll('.chart-container').forEach(container => {
    const note = document.createElement('p');

    note.className = 'chart-foot';

    note.textContent =
      'Charts need an internet connection to load Chart.js.';

    container.appendChild(note);
  });
}

if (!window.L) {
  setMapStatus(
    'The Leaflet map library did not load. Check your internet connection.'
  );
}


/* ==========================================
   16. INITIAL PAGE SETUP
========================================== */

document.addEventListener('DOMContentLoaded', () => {
  const firstPage = $('home');

  if (firstPage) {
    showPage('home');
  }
});
