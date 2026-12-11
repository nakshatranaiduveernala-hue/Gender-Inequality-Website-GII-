
'use strict';

/* ==========================================
   BEYOND THE DIVIDE
   Complete website functionality
========================================== */

const $ = id => document.getElementById(id);
const $$ = selector => [...document.querySelectorAll(selector)];

const WORLD_BANK = 'https://api.worldbank.org/v2';

const GEOJSON_URL =
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson';

const OSM_TILES =
  'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';

const INDICATORS = {
  'SG.GEN.PARL.ZS': {
    name: 'Women in national parliaments (%)',
    unit: '%',
    description: 'Percentage of parliamentary seats held by women.',
    shortUnit: '%'
  },

  'SP.ADO.TFRT': {
    name: 'Adolescent fertility rate',
    unit: 'births per 1,000 women ages 15–19',
    description: 'Births per 1,000 women aged 15–19.',
    shortUnit: 'births per 1,000'
  },

  'SH.STA.MMRT': {
    name: 'Maternal mortality ratio',
    unit: 'deaths per 100,000 live births',
    description: 'Maternal deaths per 100,000 live births.',
    shortUnit: 'per 100,000'
  }
};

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

const YEARS = Array.from(
  { length: 26 },
  (_, index) => 2025 - index
);

const formatNumber = value =>
  Number(value).toLocaleString(undefined, {
    maximumFractionDigits: 2
  });

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function setText(id, value) {
  const element = $(id);
  if (element) element.textContent = value;
}

async function fetchJSON(url) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Request failed: ${response.status}`);
  }

  return response.json();
}

/* ==========================================
   1. NAVIGATION
========================================== */

const navButtons = $$('.nav-button');
const pages = $$('.page');

let mapStarted = false;
let trendStarted = false;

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
      setTimeout(() => map.invalidateSize(), 250);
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

$$('[data-goto]').forEach(button => {
  button.addEventListener('click', () => {
    showPage(button.dataset.goto);
  });
});

$('mobileMenu')?.addEventListener('click', () => {
  $('sidebar')?.classList.toggle('open');
});

/* ==========================================
   2. YEAR SELECTORS
========================================== */

function fillYears(id, selectedYear, minimum = 2000) {
  const select = $(id);
  if (!select) return;

  const availableYears = YEARS.filter(
    year => year >= minimum
  );

  select.innerHTML = availableYears.map(year =>
    `<option value="${year}">${year}</option>`
  ).join('');

  select.value = String(selectedYear);

  if (select.value !== String(selectedYear)) {
    select.value = String(availableYears[0]);
  }
}

fillYears('mapYear', 2023);
fillYears('compareYear', 2023);
fillYears('trendStart', 2000);
fillYears('trendEnd', 2023);

/* ==========================================
   3. WORLD BANK DATA
========================================== */

async function fetchCountryValues(indicator, year) {
  const startYear = Math.max(1960, year - 5);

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
    const value = row.value === null ? null : Number(row.value);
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
    .filter(row =>
      Number.isFinite(row.year) &&
      Number.isFinite(row.value)
    )
    .sort((a, b) => a.year - b.year);
}

/* ==========================================
   4. IMAGE LOADING
========================================== */

function placeholderImage(img) {
  const label = escapeHTML(
    img.alt || 'Image unavailable'
  ).slice(0, 70);

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg"
      width="900" height="550" viewBox="0 0 900 550">
      <rect width="900" height="550" fill="#e8edf3"/>
      <path d="M0 420 L260 250 L430 370 L610 180 L900 410 L900 550 L0 550Z"
        fill="#d3dfeb"/>
      <circle cx="450" cy="190" r="55" fill="#b8c9d9"/>
      <text x="450" y="490" text-anchor="middle"
        font-family="Arial" font-size="25" fill="#526174">
        ${label}
      </text>
    </svg>
  `;

  return 'data:image/svg+xml;charset=UTF-8,' +
    encodeURIComponent(svg);
}

function setImageFallback(img) {
  if (!img || img.dataset.fallbackShown === 'true') return;

  img.dataset.fallbackShown = 'true';
  img.src = placeholderImage(img);
  img.classList.add('image-failed');
}

function scoreImage(title, query) {
  const cleanTitle = title.toLowerCase();

  const terms = query.toLowerCase()
    .split(/\s+/)
    .filter(term => term.length > 2);

  let score = 0;

  terms.forEach(term => {
    if (cleanTitle.includes(term)) score += 2;
  });

  if (cleanTitle.includes('portrait')) score += 3;
  if (cleanTitle.includes('photograph')) score += 1;
  if (cleanTitle.includes('logo')) score -= 10;
  if (cleanTitle.includes('map')) score -= 5;
  if (cleanTitle.includes('flag')) score -= 5;
  if (cleanTitle.includes('diagram')) score -= 5;

  return score;
}

async function resolveCommonsImage(img) {
  const query = img.dataset.commonsSearch;
  if (!query) return;

  img.loading = 'lazy';
  img.decoding = 'async';

  try {
    const params = new URLSearchParams({
      action: 'query',
      generator: 'search',
      gsrsearch: query,
      gsrnamespace: '6',
      gsrlimit: '8',
      prop: 'imageinfo',
      iiprop: 'url',
      iiurlwidth: '1100',
      format: 'json',
      origin: '*'
    });

    const url =
      `https://commons.wikimedia.org/w/api.php?${params}`;

    const payload = await fetchJSON(url);

    const results = Object.values(
      payload?.query?.pages || {}
    );

    const candidates = results
      .filter(page => page.imageinfo?.[0])
      .sort((a, b) =>
        scoreImage(b.title || '', query) -
        scoreImage(a.title || '', query)
      );

    if (!candidates.length) {
      setImageFallback(img);
      return;
    }

    let index = 0;

    function tryNextImage() {
      if (index >= candidates.length) {
        setImageFallback(img);
        return;
      }

      const imageInfo =
        candidates[index++].imageinfo[0];

      const imageURL =
        imageInfo.thumburl || imageInfo.url;

      if (!imageURL) {
        tryNextImage();
        return;
      }

      img.onerror = tryNextImage;
      img.src = imageURL;
    }

    tryNextImage();

  } catch (error) {
    console.warn('Wikimedia image search failed:', query, error);
    setImageFallback(img);
  }
}

$$('img[data-commons-search]').forEach(img => {
  resolveCommonsImage(img);
});

$$('img:not([data-commons-search])').forEach(img => {
  img.addEventListener('error', () => {
    if (img.id !== 'aboutPhoto') {
      setImageFallback(img);
    }
  }, { once: true });
});

/* ==========================================
   5. CHART MANAGEMENT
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

function clearChartError(canvasId) {
  const canvas = $(canvasId);

  canvas?.parentElement
    ?.querySelector('.chart-error')
    ?.remove();
}

function drawBar(
  canvasId,
  labels,
  values,
  label,
  horizontal = false
) {
  const canvas = $(canvasId);
  if (!canvas) return;

  if (!window.Chart) {
    chartError(
      canvasId,
      'Chart.js could not load. Check your internet connection.'
    );
    return;
  }

  clearChartError(canvasId);
  destroyChart(canvasId);

  charts[canvasId] = new Chart(canvas, {
    type: 'bar',

    data: {
      labels,

      datasets: [{
        label,
        data: values,
        backgroundColor: '#326da6',
        hoverBackgroundColor: '#c6a45b',
        borderWidth: 0,
        borderRadius: 4,
        barPercentage: 0.72
      }]
    },

    options: {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: horizontal ? 'y' : 'x',

      plugins: {
        legend: {
          display: !horizontal,
          position: 'bottom'
        },

        tooltip: {
          callbacks: {
            label: context =>
              `${label}: ${formatNumber(context.raw)}`
          }
        }
      },

      scales: {
        x: {
          beginAtZero: true,
          grid: {
            color: 'rgba(7,26,53,.07)'
          }
        },

        y: {
          beginAtZero: !horizontal,
          grid: {
            color: 'rgba(7,26,53,.07)'
          }
        }
      }
    }
  });
}

/* ==========================================
   6. MAP SETUP
========================================== */

let map = null;
let geoLayer = null;
let mapRequestNumber = 0;

let selectedIndicator = 'SG.GEN.PARL.ZS';
let selectedYear = 2023;

function setMapStatus(message) {
  setText('mapStatus', message);
}

function startMap() {
  if (mapStarted) return;

  const mapElement = $('worldMap');

  if (!mapElement) {
    setMapStatus('The map container could not be found.');
    return;
  }

  if (!window.L) {
    setMapStatus(
      'Leaflet could not load. Check your internet connection and reload.'
    );
    return;
  }

  mapStarted = true;

  map = L.map(mapElement, {
    minZoom: 1,
    maxZoom: 6,
    scrollWheelZoom: false,
    worldCopyJump: true,
    zoomControl: true
  }).setView([20, 10], 2);

  L.tileLayer(OSM_TILES, {
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    noWrap: true,
    maxZoom: 6
  }).addTo(map);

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
  unitedstatesofamerica: 'unitedstates',
  unitedrepublicoftanzania: 'tanzania',
  democraticrepublicofthecongo: 'congodemocraticrepublic',
  republicofthecongo: 'congorepublic',
  russianfederation: 'russia',
  iranislamicrepublicof: 'iran',
  syrianarabrepublic: 'syria',
  vietnamsocialistrepublic: 'vietnam',
  laopeoplesdemocraticrepublic: 'laos',
  republicofkorea: 'southkorea',
  democraticpeoplesrepublicofkorea: 'northkorea',
  bolivarianrepublicofvenezuela: 'venezuela',
  plurinationalstateofbolivia: 'bolivia',
  bruneidarussalam: 'brunei',
  republicofmoldova: 'moldova',
  cotedivoire: 'ivorycoast',
  thebahamas: 'bahamas',
  thegambia: 'gambia',
  eswatini: 'swaziland',
  northmacedonia: 'macedonia',
  czechia: 'czechrepublic',
  stateofpalestine: 'westbankandgaza',
  palestine: 'westbankandgaza',
  caboVerde: 'capeverde'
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

function getFeatureCodes(feature) {
  const p = feature.properties || {};

  return [
    p.ISO_A3,
    p.ISO_A3_EH,
    p.ADM0_A3,
    p.SOV_A3,
    p.BRK_A3,
    p.WB_A3
  ].filter(code =>
    code &&
    code !== '-99' &&
    /^[A-Z]{3}$/.test(String(code))
  );
}

function findCountryData(feature, byCode, byName) {
  const codes = getFeatureCodes(feature);

  for (const code of codes) {
    if (byCode.has(code)) {
      return byCode.get(code);
    }
  }

  const name = normaliseName(getFeatureName(feature));
  const alias = COUNTRY_ALIASES[name] || name;

  return byName.get(name) ||
    byName.get(alias) ||
    null;
}

/* ==========================================
   8. MAP COLOURS AND LEGEND
========================================== */

function getQuantileBreaks(values) {
  const sorted = [...values]
    .filter(Number.isFinite)
    .sort((a, b) => a - b);

  if (!sorted.length) {
    return [0, 0, 0, 0];
  }

  const percentile = p => {
    const index = Math.min(
      sorted.length - 1,
      Math.floor((sorted.length - 1) * p)
    );

    return sorted[index];
  };

  return [
    percentile(0.2),
    percentile(0.4),
    percentile(0.6),
    percentile(0.8)
  ];
}

function getMapColour(value, breaks) {
  if (!Number.isFinite(value)) {
    return '#e5e9ee';
  }

  if (value <= breaks[0]) return '#edf3f8';
  if (value <= breaks[1]) return '#b8cce0';
  if (value <= breaks[2]) return '#648db6';
  if (value <= breaks[3]) return '#326da6';

  return '#071a35';
}

function updateMapLegend(breaks, unit) {
  const legend = $('mapLegend');
  if (!legend) return;

  legend.innerHTML = `
    <span>Lower</span>
    <span class="legend-gradient"></span>
    <span>Higher</span>
    <span class="legend-no-data"><i></i> No data</span>
    <span class="chart-foot">
      Breaks: ${breaks.map(formatNumber).join(' · ')}
      ${escapeHTML(unit)}
    </span>
  `;
}

/* ==========================================
   9. LOAD MAP DATA
========================================== */

async function loadMapData() {
  if (!map) return;

  const requestNumber = ++mapRequestNumber;

  selectedIndicator =
    $('mapIndicator')?.value || selectedIndicator;

  selectedYear =
    Number($('mapYear')?.value || selectedYear);

  const info = INDICATORS[selectedIndicator];

  if (!info) {
    setMapStatus('Please select a valid indicator.');
    return;
  }

  setMapStatus(
    `Loading ${info.name} for ${selectedYear}...`
  );

  setText('indicatorHeading', info.name);
  setText('indicatorDescription', info.description);

  try {
    const [countryRows, geoJSON] = await Promise.all([
      fetchCountryValues(selectedIndicator, selectedYear),
      fetchJSON(GEOJSON_URL)
    ]);

    if (requestNumber !== mapRequestNumber) return;

    if (!Array.isArray(geoJSON?.features)) {
      throw new Error('Country boundary data is invalid.');
    }

    if (!countryRows.length) {
      throw new Error('No country data was returned.');
    }

    const byCode = new Map();
    const byName = new Map();

    countryRows.forEach(row => {
      byCode.set(row.code, row);
      byName.set(normaliseName(row.name), row);
    });

    const values = countryRows.map(row => row.value);
    const breaks = getQuantileBreaks(values);

    const matched = new Set();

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

        if (row) matched.add(row.code);

        return {
          fillColor: getMapColour(
            row ? row.value : NaN,
            breaks
          ),
          fillOpacity: row ? 0.9 : 0.55,
          color: '#ffffff',
          opacity: 1,
          weight: 0.7
        };
      },

      onEachFeature: (feature, layer) => {
        const name = getFeatureName(feature);

        const row = findCountryData(
          feature,
          byCode,
          byName
        );

        const tooltip = row
          ? `${name}: ${formatNumber(row.value)} ${info.unit} (${row.year})`
          : `${name}: No data available`;

        layer.bindTooltip(tooltip, {
          sticky: true
        });

        layer.bindPopup(`
          <strong>${escapeHTML(name)}</strong><br>
          ${row
            ? `${formatNumber(row.value)} ${escapeHTML(info.unit)}<br>Data year: ${row.year}`
            : 'No data available for the selected period.'}
        `);

        layer.on('click', () => {
          showCountry(name, row);
        });

        layer.on('mouseover', event => {
          event.target.setStyle({
            weight: 1.8,
            color: '#c6a45b',
            fillOpacity: 1
          });

          event.target.bringToFront();
        });

        layer.on('mouseout', event => {
          geoLayer.resetStyle(event.target);
        });
      }
    }).addTo(map);

    updateMapLegend(breaks, info.shortUnit);

    const bounds = geoLayer.getBounds();

    if (bounds.isValid()) {
      map.fitBounds(bounds, {
        padding: [8, 8]
      });
    }

    setTimeout(() => {
      map?.invalidateSize();
    }, 200);

    setMapStatus(
      `${info.name} · Selected year: ${selectedYear}. ` +
      `${matched.size} countries matched with available data. ` +
      `Some countries may show earlier reporting years.`
    );

    setText('countryTitle', 'Select a country');
    setText('countryDescription', info.description);
    setText('countryValue', '—');
    setText('countryYear', '');

    renderIndicatorChart(countryRows);
    renderIndicatorTable(countryRows);

  } catch (error) {
    if (requestNumber !== mapRequestNumber) return;

    console.error('Map loading error:', error);

    setMapStatus(
      'The map data could not load. Check your connection and try Update map again. No data has been invented.'
    );
  }
}

/* ==========================================
   10. COUNTRY INFORMATION PANEL
========================================== */

function showCountry(name, row) {
  const info = INDICATORS[selectedIndicator];

  setText('countryTitle', name);
  setText('countryDescription', info.description);

  setText(
    'countryValue',
    row
      ? `${formatNumber(row.value)} ${info.unit}`
      : 'No data'
  );

  setText(
    'countryYear',
    row
      ? `Reported year: ${row.year} · Country code: ${row.code}`
      : 'No reported value is available for this country in the selected period.'
  );
}

/* ==========================================
   11. INDICATOR CHART AND TABLE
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

  const selected = [...highest, ...lowest].filter(
    (row, index, array) =>
      array.findIndex(item => item.code === row.code) === index
  );

  const container = $('indicatorTable');
  if (!container) return;

  container.innerHTML = `
    <table class="data-table">
      <thead>
        <tr>
          <th>Country</th>
          <th>Code</th>
          <th>Data year</th>
          <th>${escapeHTML(INDICATORS[selectedIndicator].shortUnit)}</th>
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
  if (!mapStarted) {
    startMap();
  } else {
    loadMapData();
  }
});

$('mapIndicator')?.addEventListener('change', () => {
  selectedIndicator = $('mapIndicator').value;

  const info = INDICATORS[selectedIndicator];

  setText('indicatorHeading', info.name);
  setText('indicatorDescription', info.description);
});

$('mapYear')?.addEventListener('change', () => {
  selectedYear = Number($('mapYear').value);
});

/* ==========================================
   13. WORLD TREND CHART
========================================== */

async function loadTrend() {
  const startYear = Number(
    $('trendStart')?.value || 2000
  );

  const endYear = Number(
    $('trendEnd')?.value || 2023
  );

  if (startYear > endYear) {
    chartError(
      'trendChart',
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

    if (!series.length) {
      throw new Error('No world trend values returned.');
    }

    if (!window.Chart) {
      throw new Error('Chart.js could not load.');
    }

    clearChartError('trendChart');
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
            pointRadius: 3,
            pointHoverRadius: 6
          }]
        },

        options: {
          responsive: true,
          maintainAspectRatio: false,

          plugins: {
            legend: {
              position: 'bottom'
            },

            tooltip: {
              callbacks: {
                label: context =>
                  `Women in parliament: ${formatNumber(context.raw)}%`
              }
            }
          },

          scales: {
            y: {
              beginAtZero: true,

              title: {
                display: true,
                text: 'Women in parliamentary seats (%)'
              }
            },

            x: {
              title: {
                display: true,
                text: 'Year'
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
      'Trend data could not load. Check your connection and try again.'
    );
  }
}

$('trendLoad')?.addEventListener('click', loadTrend);

/* ==========================================
   14. COUNTRY COMPARISON
========================================== */

async function loadComparison() {
  const year = Number(
    $('compareYear')?.value || 2023
  );

  const container = $('compareTable');

  if (container) {
    container.textContent = 'Loading country comparison...';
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

    if (!selected.length) {
      throw new Error('No comparison values available.');
    }

    drawBar(
      'compareChart',
      selected.map(row => row.name),
      selected.map(row => row.value),
      `Women in parliament (%) · up to ${year}`,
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
          Values are the latest available observations up to ${year}.
          Countries without available data are omitted.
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
   15. LIBRARY AVAILABILITY
========================================== */

if (!window.Chart) {
  $$('.chart-container').forEach(container => {
    const note = document.createElement('p');

    note.className = 'chart-foot';
    note.textContent =
      'Charts require Chart.js and an internet connection.';

    container.appendChild(note);
  });
}

if (!window.L) {
  setMapStatus(
    'The Leaflet map library did not load. Check your internet connection.'
  );
}

/* ==========================================
   16. START WEBSITE
========================================== */

showPage('home');
