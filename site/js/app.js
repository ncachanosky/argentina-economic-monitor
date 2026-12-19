/* Argentina Economic Monitor — front end
 *
 * Reads data/manifest.json and data/<indicator>.json (written by
 * pipeline/export.py) and renders one card per indicator. All
 * transformations (y/y, m/m) are computed here, in the browser.
 */
(function () {
  "use strict";

  // Each page is rendered from one template (pipeline/build.py): the body
  // carries the page id ("home" or a topic id) and the path back to the root.
  const ROOT = (document.body && document.body.dataset.root) || "";
  const PAGE = (document.body && document.body.dataset.page) || "home";
  // Spanish pages live under /es/ and read the same data; body data-data points at it.
  const DATA = (document.body && document.body.dataset.data) || ROOT + "data/";
  const LANG = document.documentElement.lang === "es" ? "es" : "en";
  const LOCALE = LANG === "es" ? "es-AR" : "en-US";
  const fx = (v, d) => (LANG === "es" ? Number(v).toFixed(d).replace(".", ",") : Number(v).toFixed(d));   // fixed decimals, local separator
  // Translations (Spanish pages): data/i18n/es.json, loaded in main(). `ui` maps English
  // interface strings to Spanish; `patterns` are [regex, replacement] for strings with values.
  let I18N = null;
  const tr = (s) => {
    if (!I18N || typeof s !== "string") return s;
    const k = s.trim();
    if (!k) return s;
    const hit = I18N.ui[k] !== undefined ? I18N.ui[k] : I18N.content[k];
    if (hit !== undefined) return s.replace(k, hit);
    for (const [re, out] of I18N._patterns) if (re.test(k)) return s.replace(k, k.replace(re, out));
    return s;
  };
  const MAX_PANEL_SERIES = 4;              // fixed palette has four distinguishable slots
  const SERIES_VARS = ["--series-1", "--series-2", "--series-3", "--series-4", "--series-5", "--series-6", "--series-7", "--series-8"];
  const EXPORT = { width: 1200, height: 800 }; // EO figure standard
  const EO_LOGO = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNjUwIDE2NTAiPgogIDxjaXJjbGUgY3g9IjgyNSIgY3k9IjgyNSIgcj0iODI1IiBmaWxsPSIjMzY0NTRGIi8+CiAgPGcgZmlsbD0iI2ZmZiI+CiAgICA8cGF0aCBkPSJNMzMzIDQ4NyA0NTEgMzY5IDU3MCA0ODdINDg3VjExNjFIMTE2MVYxMDc5TDEyODAgMTE5NyAxMTYxIDEzMTVWMTIzM0g0MTVWNDg3WiIvPgogIDwvZz4KICA8ZyBmaWxsPSJub25lIiBzdHJva2U9IiNmZmYiIHN0cm9rZS13aWR0aD0iNzIiPgogICAgPHBhdGggZD0iTTU4NCA1NjBDNjgwIDc5NSA3OTAgOTgwIDExMTMgMTA1OCIvPgogICAgPHBhdGggZD0iTTExMDEgNTcyQzEwMTAgODMwIDgyMCAxMDUwIDU2MCAxMDY1Ii8+CiAgPC9nPgo8L3N2Zz4K";   // site/img/logo.svg, for exported images

  // Transformations by measure. Indices change in percent; rates (e.g. capacity
  // utilization, already in %) change in percentage points.
  //   suffix: appended to values; signed: show +/-; change: is a change, not a level
  const INDEX_TRANSFORMS = {
    level: { label: "Level", short: null, suffix: "", signed: false, change: false },
    yoy:   { label: "y/y %", short: "Year-over-year change, %", suffix: "%", signed: true, change: true },
    mom:   { label: "m/m %", short: "Month-over-month change, %", suffix: "%", signed: true, change: true },
    ytd:   { label: "YTD %", short: "Year to date: change since December of the previous year, %", suffix: "%", signed: true, change: true },
    share: { label: "Composition", short: "Share of each component in the total, %", suffix: "%", signed: false, change: false },
    acc:   { label: "Accum. y/y %", short: "Accumulated: year to date vs. the same months a year earlier, %", suffix: "%", signed: true, change: true },
  };
  const RATE_TRANSFORMS = {
    level: { label: "Level", short: null, suffix: "%", signed: false, change: false },
    yoy:   { label: "y/y (pp)", short: "Year-over-year change, percentage points", suffix: " pp", signed: true, change: true },
    mom:   { label: "m/m (pp)", short: "Month-over-month change, percentage points", suffix: " pp", signed: true, change: true },
    share: { label: "Composition", short: "Share of each component in the total, %", suffix: "%", signed: false, change: false },
  };
  const TRANSFORMS = INDEX_TRANSFORMS;
  function tfs(ind) {
    const all = ind.measure === "rate" ? RATE_TRANSFORMS : INDEX_TRANSFORMS;
    const keys = ind.transforms && ind.transforms.length ? ind.transforms : ["level", "yoy", "mom"];
    const out = Object.fromEntries(keys.map((k) => [k, { ...all[k] }]));
    // A rate measured in percentage points (inflation surprises): levels too, signed.
    if ((ind._units_en || ind.units) === "Percentage points" && out.level) Object.assign(out.level, { suffix: " pp", signed: true });
    if (ind.frequency === "Q" && out.mom) {
      out.mom.label = out.mom.label.replace("m/m", "q/q");
      out.mom.short = out.mom.short.replace("Month-over-month", "Quarter-over-quarter");
    }
    return out;
  }
  const RANGES = { "2Y": 2, "5Y": 5, "10Y": 10, "25Y": 25, "50Y": 50, "Max": null };
  const rangeKeys = (ind) => (ind.ranges && ind.ranges.length ? ind.ranges : ["2Y", "5Y", "10Y", "Max"]);

  // ---------- small helpers ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined) el.append(kid);
    return el;
  };
  const appendAll = (el, ...kids) => el.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  // Cards merged into another (old id -> the card that replaced it), so shared links and embeds keep working.
  const RETIRED = { fiscal_interest_consolidated: "fiscal_interest" };
  const cssVar = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const isDark = () => {
    const t = document.documentElement.dataset.theme;
    return t ? t === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  };
  const fmtMonth = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString(LOCALE, { month: "long", year: "numeric", timeZone: "UTC" });
  const fmtShortMonth = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString(LOCALE, { month: "short", year: "numeric", timeZone: "UTC" });
  // Period label: "Jul 2026" for monthly data, "Q3 2026" for quarterly.
  const fmtDay = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  // A six-month window starting in the month of `iso`: "Apr–Sep 2026", "Nov 2025–Apr 2026".
  const fmtWindow6 = (iso) => {
    const a = new Date(iso + "T00:00:00Z"), b = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth() + 5, 1));
    const m = (d) => d.toLocaleDateString(LOCALE, { month: "short", timeZone: "UTC" }).replace(".", "");
    return a.getUTCFullYear() === b.getUTCFullYear() ? `${m(a)}–${m(b)} ${b.getUTCFullYear()}` : `${m(a)} ${a.getUTCFullYear()}–${m(b)} ${b.getUTCFullYear()}`;
  };
  const fmtPeriod = (iso, freq) => {
    if (freq === "Y") return iso.length > 4 ? iso.slice(0, 4) : iso;
    if (freq === "S") return `${Number(iso.slice(5, 7)) < 7 ? (LANG === "es" ? "S1" : "H1") : (LANG === "es" ? "S2" : "H2")} ${iso.slice(0, 4)}`;
    if (freq === "D") return fmtDay(iso);
    if (freq !== "Q") return fmtShortMonth(iso);
    const [y, m] = iso.split("-").map(Number);
    return `${LANG === "es" ? "T" : "Q"}${Math.floor((m - 1) / 3) + 1} ${y}`;
  };
  const specOf = (p) => (p && typeof p === "object" ? p : p ? INDEX_TRANSFORMS.yoy : INDEX_TRANSFORMS.level);
  const fmtNum = (v, p) => {
    if (v === null || v === undefined || Number.isNaN(v)) return "–";
    const s = specOf(p);
    return s.signed ? (v > 0 ? "+" : "") + (LANG === "es" ? v.toFixed(1).replace(".", ",") : v.toFixed(1)) + s.suffix
      : v.toLocaleString(LOCALE, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + s.suffix;
  };
  // Category axis of years: label every k-th year when there are many, unrotated.
  // Year labels: at most about 12 on a wide chart, 6 on a phone.
  const yearAxis = (n) => { const max = window.innerWidth < 600 ? 6 : 12; return { type: "category", tickangle: 0, ...(n > max + 4 ? { tickmode: "linear", tick0: 0, dtick: Math.ceil(n / max) } : {}) }; };
  // Daily lines: a gap of more than a month in the data breaks the line instead of bridging it.
  function breakGaps(x, y, days = 31) {
    const X = [], Y = [];
    x.forEach((d, i) => {
      if (X.length && Date.parse(d) - Date.parse(X[X.length - 1]) > days * 864e5) { X.push(d); Y.push(null); }
      X.push(d); Y.push(y[i]);
    });
    return [X, Y];
  }
  const monthIndex = (iso) => { const [y, m] = iso.split("-").map(Number); return y * 12 + (m - 1); };

  async function getJSON(path) {
    const r = await fetch(path, { cache: "no-cache" });
    if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
    return r.json();
  }

  // ---------- transformations ----------
  // Months back to the comparison point: a year is 12 months for both monthly
  // and quarterly dates; one period is 1 month, or 3 for quarters; year to date
  // compares with December of the previous year (so December is Dec/Dec).
  function lagOf(kind, iso, freq) {
    if (kind === "yoy") return 12;
    if (kind === "ytd") return Number(iso.slice(5, 7));
    if (kind === "acc") return 12;
    return freq === "Q" ? 3 : 1;
  }
  // Running sum of the months of each calendar year so far (null if a month is
  // missing). INDEC's "accumulated" change is the y/y change of this sum.
  function yearToDateSum(dates, values) {
    let year = null, acc = 0, ok = true;
    return values.map((v, i) => {
      const y = dates[i].slice(0, 4);
      if (y !== year) { year = y; acc = 0; ok = dates[i].slice(5, 7) === "01"; }
      if (v === null) ok = false;
      acc += v || 0;
      return ok ? acc : null;
    });
  }
  // Daily data: compare with the last observation on or before the same day a
  // month or a year earlier (or the last day of the previous year, for YTD),
  // if one exists within a week of it.
  const dayMs = 864e5;
  const isoMs = (iso) => Date.parse(iso + "T00:00:00Z");
  function shiftedTarget(iso, kind) {
    const [y, m, d] = iso.split("-").map(Number);
    if (kind === "ytd") return Date.UTC(y - 1, 11, 31);
    const ty = kind === "yoy" ? y - 1 : (m === 1 ? y - 1 : y);
    const tm = kind === "yoy" ? m - 1 : (m === 1 ? 11 : m - 2);
    const dim = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
    return Date.UTC(ty, tm, Math.min(d, dim));
  }
  function lastOnOrBefore(ms, target) {
    let lo = 0, hi = ms.length - 1, ans = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (ms[mid] <= target) { ans = mid; lo = mid + 1; } else hi = mid - 1; }
    return ans;
  }
  function transformDaily(dates, values, kind, measure) {
    const ms = dates.map(isoMs);
    const diff = measure === "rate";
    return values.map((v, i) => {
      if (v === null) return null;
      const target = shiftedTarget(dates[i], kind);
      let j = lastOnOrBefore(ms, target);
      while (j >= 0 && values[j] === null) j--;
      if (j < 0 || target - ms[j] > 7 * dayMs) return null;
      const prev = values[j];
      if (diff) return v - prev;
      return prev === 0 ? null : (v / prev - 1) * 100;
    });
  }
  function transform(dates, values, kind, measure, freq) {
    if (kind === "level" || kind === "share") return values.slice();
    if (freq === "D") return transformDaily(dates, values, kind, measure);
    if (kind === "acc") return transform(dates, yearToDateSum(dates, values), "yoy", measure, freq);
    const diff = measure === "rate";
    const mi = dates.map(monthIndex);
    const pos = new Map(mi.map((m, i) => [m, i]));
    return values.map((v, i) => {
      const j = pos.get(mi[i] - lagOf(kind, dates[i], freq));
      const prev = j === undefined ? null : values[j];
      if (v === null || prev === null) return null;
      if (diff) return v - prev;
      return prev === 0 ? null : (v / prev - 1) * 100;
    });
  }

  function lastValid(dates, values) {
    for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null && !Number.isNaN(values[i])) return { date: dates[i], value: values[i], i };
    return null;
  }

  // First month to show: the card's fixed start, or the range back from the latest.
  function viewStart(ind, rangeKey) {
    if (ind.view_start) return ind.view_start;
    const since = /^Since (\d{4})$/.exec(rangeKey || "");
    if (since) return `${since[1]}-01-01`;
    return startDate(ind.last_obs, RANGES[rangeKey]);
  }
  function startDate(lastIso, years) {
    if (!years) return null;
    const [y, m] = lastIso.split("-").map(Number);
    return `${y - years}-${String(m).padStart(2, "0")}-01`;
  }

  function rangeFromDefault(ind) {
    if (ind.default && ind.default.range) return ind.default.range;
    const s = ind.default && ind.default.start;
    if (!s) return "10Y";
    const yrs = (monthIndex(ind.last_obs) - monthIndex(s + (s.length === 7 ? "-01" : ""))) / 12;
    return yrs <= 2.5 ? "2Y" : yrs <= 6 ? "5Y" : yrs <= 12 ? "10Y" : "Max";
  }

  // ---------- chart theming ----------
  function baseLayout(opts = {}) {
    const ink = cssVar("--ink"), ink2 = cssVar("--ink-2"), grid = cssVar("--grid"), rule = cssVar("--rule");
    const font = cssVar("--font-ui");
    return {
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: font, size: 13, color: ink2 },
      margin: { l: 52, r: 16, t: 10, b: 36 },
      hovermode: "x unified",
      hoverlabel: { bgcolor: cssVar("--surface"), bordercolor: rule, font: { family: font, color: ink } },
      showlegend: false,
      xaxis: { type: "date", gridcolor: grid, linecolor: rule, tickcolor: rule, zeroline: false, showspikes: false, ...opts.xaxis },
      yaxis: { gridcolor: grid, linecolor: rule, zerolinecolor: ink2, zerolinewidth: 1, automargin: true, ticksuffix: specOf(opts.pct).suffix, ...opts.yaxis },
      ...opts.extra,
    };
  }

  const PLOT_CONFIG = {
    responsive: true,
    displaylogo: false,
    displayModeBar: "hover",
    modeBarButtonsToRemove: ["select2d", "lasso2d", "autoScale2d", "toImage", "zoomIn2d", "zoomOut2d"],
  };

  // Phones: a legend that would wrap past one line pushes the plot down to a sliver, so
  // it starts hidden behind a "Series" button above the chart; the button shows and hides
  // it (the choice sticks through redraws). Every chart goes through Plotly.react, so the
  // rule lives here. Exports build their own layout and keep the full legend.
  const PHONE = window.matchMedia("(max-width: 600px)");
  const legendItems = (data) => {
    const seen = new Set();
    return (data || []).filter((t) => t && t.showlegend !== false && t.name && t.visible !== false)
      .filter((t) => { const k = t.legendgroup || t.name; if (seen.has(k)) return false; seen.add(k); return true; })
      .map((t) => String(t.name).replace(/<[^>]+>/g, ""));
  };
  function phoneLegend(el, data, layout) {
    const old = el.previousElementSibling && el.previousElementSibling.classList.contains("legend-toggle") ? el.previousElementSibling : null;
    const names = layout && layout.showlegend ? legendItems(data) : [];
    const width = el.clientWidth || window.innerWidth;
    const span = names.reduce((w, n) => w + n.length * 6.6 + 40, 0);   // 13 px labels plus the swatch
    if (!PHONE.matches || names.length < 3 || span <= width) { if (old) old.remove(); return layout; }
    const open = !!el._legendOpen;
    let btn = old;
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn legend-toggle";
      btn.addEventListener("click", () => {
        el._legendOpen = !el._legendOpen;
        btn.setAttribute("aria-expanded", String(el._legendOpen));
        btn.textContent = btn._label();
        Plotly.relayout(el, { showlegend: el._legendOpen, "legend.font.size": 11 });
      });
      el.parentNode.insertBefore(btn, el);
    }
    btn._label = () => `${tr("Series")} (${names.length}) ${el._legendOpen ? "▴" : "▾"}`;
    btn.setAttribute("aria-expanded", String(open));
    btn.textContent = btn._label();
    const legend = { ...(layout.legend || {}), font: { ...((layout.legend || {}).font || {}), size: 11 } };
    return open ? { ...layout, legend } : { ...layout, legend, showlegend: false };
  }
  const plotlyReact = Plotly.react.bind(Plotly);
  Plotly.react = (el, data, layout, config) => {
    const node = typeof el === "string" ? document.getElementById(el) : el;
    return plotlyReact(el, data, node && node.parentNode ? phoneLegend(node, data, layout) : layout, config);
  };

  // ---------- downloads ----------
  // A color with transparency, from "#rrggbb" or "rgb(r, g, b)".
  function alpha(color, a) {
    const c = String(color).trim();
    let m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c);
    if (m) return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${a})`;
    m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/i.exec(c);
    return m ? `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${a})` : c;
  }
  function downloadBlob(text, filename, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h("a", { href: url, download: filename });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function toCSV(header, rows) {
    const esc = (s) => /[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : s;
    return [header.map(esc).join(","), ...rows.map((r) => r.map((v) => (v === null || v === undefined ? "" : esc(v))).join(","))].join("\n") + "\n";
  }

  // Render the current view as a branded 1200x800 PNG (always light theme).
  // Greedy word wrap into lines of at most `width` characters.
  function wrapText(text, width) {
    const lines = [""];
    text.split(" ").forEach((w) => {
      const cur = lines[lines.length - 1];
      if (cur && (cur + " " + w).length > width) lines.push(w);
      else lines[lines.length - 1] = cur ? cur + " " + w : w;
    });
    return lines;
  }

  async function exportPNG(ind, traces, subtitle, pct, filename, extras = {}) {
    const light = { ink: "#36454F", ink2: "#5A6872", ink3: "#85909A", grid: "#ECE9E3", rule: "#E3E0D9" };
    const lightSeries = ["#B87333", "#5B9BD5", "#87A96B", "#8E7AB5", "#C9A227", "#C96B7E", "#3E9C9A", "#6C7A89"];
    const font = '"AEM Sans", "Calibri", "Carlito", "Segoe UI", Arial, sans-serif';
    const data = traces.map((t, i) => {
      const c = { ...t };
      const color = t._light || (t._slot !== undefined ? lightSeries[t._slot] : lightSeries[0]);
      if (c.type === "bar") {
        const mc = t._lightColors || (Array.isArray(c.marker && c.marker.color) ? c.marker.color.map((x) => x === "__muted__" ? "#C9CED3" : x) : color);
        c.marker = { ...(c.marker || {}), color: mc };
      }
      if (c.line) c.line = { ...c.line, color, width: c.line.width === 0 ? 0 : c.line.dash ? 1.5 : 2.5 };
      if (t._lightFill) c.fillcolor = t._lightFill;
      return c;
    });
    // One series of bars: the latest bar in the series color, the rest in a quiet grey; with 24
    // bars or fewer, each bar's value written on it.
    const bars = data.filter((t) => t.type === "bar" && t.yaxis !== "y2" && t.visible !== false);
    if (bars.length === 1 && !extras.barmode?.startsWith("stack") && !bars[0]._lightColors && !Array.isArray(bars[0].marker.color) && !extras.xcategory) {
      const b = bars[0], n = b.y.length;
      let last = n - 1; while (last >= 0 && (b.y[last] === null || b.y[last] === undefined)) last--;
      const base = b.marker.color;
      b.marker = { ...b.marker, color: b.y.map((v, i) => (i === last ? base : "#B9C2C9")) };
      if (b.y.filter((v) => v !== null && v !== undefined).length <= 25) {
        const d = Math.max(...b.y.filter((v) => v !== null).map((v) => Math.abs(v))) >= 100 ? 0 : 1;
        Object.assign(b, { text: b.y.map((v) => (v === null || v === undefined ? "" : nf(v, d))), textposition: "outside", cliponaxis: false,
          textfont: { size: 13, family: font, color: b.y.map((v, i) => (i === last ? base : light.ink2)) } });
      }
    }
    // Lines: a dot on each labelled line's last point.
    (extras.annotations || []).filter((a) => a._endLabel).forEach((a) => {
      data.push({ type: "scatter", mode: "markers", x: [a.x], y: [a._v],
        marker: { size: 9, color: a._lightColor || light.ink }, showlegend: false, hoverinfo: "skip" });
    });
    // The source note shares the bottom line with the brand on the right, so a long note is
    // wrapped to the width left of it (about 112 characters at 15 px), and the bottom margin
    // grows by one line for each extra line.
    const srcText = `Source: ${ind.source_label}. Latest observation: ${ind.frequency === "Q" ? fmtPeriod(ind.last_obs, "Q") : ind.frequency === "Y" ? ind.last_obs.slice(0, 4) : fmtMonth(ind.last_obs)}.${ind.source_units ? ` Source data in ${ind.source_units}.` : ""}`;
    const srcLines = wrapText(tr(srcText), LANG === "es" ? 104 : 112);   // translated before wrapping; the Spanish brand is longer
    const yVals = data.filter((t) => t.yaxis !== "y2").flatMap((t) => (Array.isArray(t.y) ? t.y : []));
    const layout = {
      width: EXPORT.width, height: EXPORT.height,
      paper_bgcolor: "#FFFFFF", plot_bgcolor: "#FFFFFF",
      font: { family: font, size: 18, color: light.ink2 },
      margin: { l: 90, r: 50, t: 130, b: 120 },
      title: {
        text: `<b>${ind.title}</b><br><span style="font-size:18px;color:${light.ink2}">${subtitle}</span>`,
        x: 0.035, xanchor: "left", y: 0.95, yanchor: "top", font: { size: 28, color: light.ink, family: font },
      },
      showlegend: data.filter((t) => t.showlegend !== false).length > 1,
      legend: { orientation: "h", x: 0, y: 1.02, xanchor: "left", yanchor: "bottom", font: { size: 16, color: light.ink } },
      xaxis: { type: data[0] && data[0].orientation === "h" ? "linear" : "date", gridcolor: light.grid, linecolor: light.rule, ticks: "outside", tickcolor: light.rule },
      yaxis: { gridcolor: light.grid, linecolor: light.rule, zerolinecolor: light.ink2, ticksuffix: specOf(pct).suffix, automargin: true, ...(extras.ylog ? { type: "log", ticksuffix: "", exponentformat: "none", tickformat: ",~r", ...logTicks(yVals) } : {}) },
      shapes: (extras.shapes || []).map((sh) => ({ ...sh, ...(sh._lightFill ? { fillcolor: sh._lightFill } : {}), line: { ...(sh.line || {}), color: (sh.line && sh.line._light) || light.ink3 } })),
      annotations: [
        ...(extras.annotations || []).map((a) => (a._endLabel ? { ...a, xshift: 9, font: { ...(a.font || {}), size: 16, color: a._lightColor || light.ink } }
          : { ...a, font: { ...(a.font || {}), size: 15, color: ((a._latestLine || a._termLabel) && a._lightColor) || light.ink2 } })),
        { text: srcLines.join("<br>"), xref: "paper", yref: "paper", x: 0, y: -0.13, xanchor: "left", yanchor: "top", align: "left", showarrow: false, font: { size: 15, color: light.ink3 } },
        { text: "<b>Argentina Economic Monitor</b> · Economic Order", xref: "paper", yref: "paper", x: 1, y: -0.13, xanchor: "right", yanchor: "top", showarrow: false, font: { size: 15, color: "#B87333" } },
      ],
      bargap: 0.25,
    };
    if (extras.uniformtext) layout.uniformtext = extras.uniformtext;
    if (extras.barmode) layout.barmode = extras.barmode;
    if (extras.xcategory) layout.xaxis.type = "category";
    if (extras.xaxis) Object.assign(layout.xaxis, extras.xaxis);
    if (extras.yaxis) Object.assign(layout.yaxis, extras.yaxis);
    if (extras.yaxis2) {
      // Right axis: keep the subtitle clear by moving the (long) legend under the plot.
      layout.yaxis2 = extras.yaxis2; layout.margin.r = 110; layout.margin.b = 200;
      layout.legend = { ...layout.legend, y: -0.09, yanchor: "top" };
      layout.annotations.slice(-2).forEach((a) => { a.y = -0.36; });
    }
    if (extras.margin) Object.assign(layout.margin, extras.margin);
    layout.margin.b += 20 * (srcLines.length - 1);
    // A legend too long for one line above the plot would run into the subtitle (presidency
    // colors, many countries): it goes under the plot instead, one 26 px row per line, and the
    // source line moves down with it.
    if (data[0] && data[0].orientation === "h") { layout.xaxis.ticksuffix = (extras.xsuffix !== undefined ? extras.xsuffix : specOf(pct).suffix); if (extras.xrange) layout.xaxis.range = extras.xrange; layout.yaxis.ticksuffix = ""; layout.margin.l = extras.rankBars ? 170 : 260; }
    const ends = (extras.annotations || []).filter((a) => a._endLabel);
    if (ends.length) layout.margin.r = Math.max(layout.margin.r, 24 + 9.5 * Math.max(...ends.map((a) => a.text.replace(/<[^>]+>/g, "").length)));
    let legendRows = 0;
    if (layout.showlegend && extras.sourceY === undefined) {
      const plotW = EXPORT.width - layout.margin.l - layout.margin.r;
      const items = data.filter((t) => t.showlegend !== false && t.name).map((t) => String(t.name).replace(/<[^>]+>/g, "").length * 8.6 + 48);
      let rows = 1, w = 0;
      for (const iw of items) { if (w && w + iw > plotW) { rows += 1; w = 0; } w += iw; }
      if (rows > 1 || extras.yaxis2) legendRows = rows;   // with a right axis the legend always goes under the plot
    }
    const tiles = (extras.tiles || []).slice(0, 3);
    if ((legendRows || tiles.length) && extras.sourceY === undefined) {
      // Under the plot, in pixels from its bottom edge: axis labels, the legend (when moved), the
      // tiles, then the source line.
      let off = extras.xcategory ? 40 : 48;
      const legendAt = off;
      if (legendRows) { off += legendRows * 26 + 6; if (!extras.yaxis2) layout.margin.t -= 30; }
      const tileAt = off + (tiles.length ? 10 : 0), TH = 92;
      if (tiles.length) off = tileAt + TH;
      const srcAt = off + 18;
      layout.margin.b = srcAt + srcLines.length * 20 + 26;
      const plotH = EXPORT.height - layout.margin.t - layout.margin.b;
      const py = (px) => -px / plotH;
      if (legendRows) layout.legend = { ...layout.legend, y: py(legendAt), yanchor: "top" };
      layout.annotations.slice(-2).forEach((a) => { a.y = py(srcAt); });
      if (tiles.length) {
        const gap = 0.02, w = (1 - gap * (tiles.length - 1)) / tiles.length;
        const chars = Math.floor((w * (EXPORT.width - layout.margin.l - layout.margin.r) - 28) / 7.3);
        const two = (t) => { const ls = wrapText(t, chars); return ls.length > 2 ? [ls[0], ls[1] + "…"] : ls; };
        tiles.forEach((t, i) => {
          const x0 = i * (w + gap);
          layout.shapes.push({ type: "rect", xref: "paper", yref: "paper", x0, x1: x0 + w, y0: py(tileAt + TH), y1: py(tileAt), fillcolor: "#F6F3EE", line: { width: 0 }, layer: "below" });
          layout.annotations.unshift(
            { xref: "paper", yref: "paper", x: x0 + 0.018, y: py(tileAt + 12), xanchor: "left", yanchor: "top", showarrow: false, align: "left",
              text: `<b>${t.big}</b>`, font: { size: 27, color: "#B87333", family: font } },
            { xref: "paper", yref: "paper", x: x0 + 0.018, y: py(tileAt + 52), xanchor: "left", yanchor: "top", showarrow: false, align: "left",
              text: two(t.small).join("<br>"),
              font: { size: 14.5, color: light.ink2, family: font } });
        });
      }
    }
    if (extras.sourceY !== undefined) layout.annotations.slice(-2).forEach((a) => { a.y = extras.sourceY; });
    // Economic Order's logo at the right of the credit line, 34 px square, aligned with it.
    {
      const credit = layout.annotations[layout.annotations.length - 1];
      const LOGO = 34, plotW = EXPORT.width - layout.margin.l - layout.margin.r, plotH = EXPORT.height - layout.margin.t - layout.margin.b;
      credit.xshift = -(LOGO + 10); credit.yshift = -(LOGO - 20) / 2;
      layout.images = [...(layout.images || []), { source: EO_LOGO, xref: "paper", yref: "paper", x: 1, y: credit.y, xanchor: "right", yanchor: "top",
        sizex: LOGO / plotW, sizey: LOGO / plotH, sizing: "contain", layer: "above" }];
    }
    // Dark site theme: the PNG comes out dark too, every light-theme color swapped for its dark counterpart.
    const dark = isDark();
    if (dark) darkExport(data, layout);
    const url = await Plotly.toImage({ data, layout }, { format: "png", width: EXPORT.width, height: EXPORT.height });
    const a = h("a", { href: url, download: dark ? filename.replace(/\.png$/, "_dark.png") : filename });
    document.body.append(a); a.click(); a.remove();
  }


  // Light-theme export colors and their dark-theme counterparts (site/css/theme.css).
  const DARK_EXPORT = {
    "#FFFFFF": "#1E262C", "#36454F": "#EEF1F3", "#5A6872": "#B9C2C9", "#85909A": "#8A959E", "#ECE9E3": "#2C3841", "#E3E0D9": "#34414B",
    "#B87333": "#C98A4F", "#5B9BD5": "#6FA9DD", "#87A96B": "#93B477", "#8E7AB5": "#A08DC4", "#C9A227": "#D4B24A", "#C96B7E": "#D8899A",
    "#3E9C9A": "#5BB5B2", "#6C7A89": "#8E9BA8", "#C9CED3": "#4A5763", "#B9C2C9": "#4A5763", "#F6F3EE": "#26313A", "#B0B7BD": "#5C6A74",
    "#D4745E": "#E58C77",
  };
  function darkExport(data, layout) {
    const M = { ...DARK_EXPORT };
    Object.values(PARTY_COLORS).forEach((c) => { if (c.light && c.dark) M[c.light.toUpperCase()] = c.dark; });
    const hex = (r, g, b) => "#" + [r, g, b].map((v) => Number(v).toString(16).padStart(2, "0")).join("").toUpperCase();
    const rgb = (hx) => [1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16)).join(", ");
    const fix = (x) => x.replace(/#[0-9a-fA-F]{6}\b/g, (m) => M[m.toUpperCase()] || m)
      .replace(/rgba?\((\d+),\s*(\d+),\s*(\d+)/g, (m, r, g, b) => {
        if (+r === 54 && +g === 69 && +b === 79) return m.replace(/\(\d+,\s*\d+,\s*\d+/, "(238, 241, 243");   // shaded bands
        const d = M[hex(r, g, b)]; return d ? m.replace(/\(\d+,\s*\d+,\s*\d+/, `(${rgb(d)}`) : m; });
    const walk = (o) => {
      if (Array.isArray(o)) { o.forEach((v, i) => { if (typeof v === "string") o[i] = fix(v); else if (v && typeof v === "object") walk(v); }); return; }
      for (const k of Object.keys(o)) {
        if (k === "source" || k === "x" || k === "y") continue;   // the logo, and data
        const v = o[k];
        if (typeof v === "string") o[k] = fix(v); else if (v && typeof v === "object") walk(v);
      }
    };
    data.forEach(walk); walk(layout);
  }

  // ---------- presidential terms ----------
  // Filled from manifest.presidencies. Convention (registry/series.yaml): the
  // handover month belongs to the outgoing president; a term's first month is
  // the first full month after inauguration and its base month the one before.
  let PRESIDENCIES = [];
  let PARTY_COLORS = {};
  // Party color for the current theme, and the light-theme color used in PNG exports.
  const termColor = (p) => { const c = PARTY_COLORS[p.party]; return c ? (isDark() ? c.dark : c.light) : cssVar("--ink-3"); };
  const termLight = (p) => { const c = PARTY_COLORS[p.party]; return c ? c.light : "#85909A"; };

  const addMonths = (iso, k) => { const m = monthIndex(iso) + k; return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, "0")}-01`; };
  const monthOf = (isoDay) => isoDay.slice(0, 7) + "-01";

  // For quarterly data the same rule applies to quarters: the handover
  // quarter belongs to the outgoing president (Milei: base Q4 2023 = 100).
  const quarterOf = (iso) => { const [y, m] = iso.split("-").map(Number); return `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, "0")}-01`; };
  const isoAddDays = (iso, k) => new Date(isoMs(iso) + k * dayMs).toISOString().slice(0, 10);
  // The handover month belongs to the outgoing president, except where a card's registry
  // `handover_incoming` lists it (or says "all"): surveys fielded after the inauguration, such as
  // UTDT's in December 2023 (fieldwork Dec 11-15) or the BCRA's REM (last days of the month).
  // Registry `timing` (every monthly chart declares one): "stock" (end-of-month balance) and "survey_end"
  // (fielded at month end) give every handover month to the incoming president; "flow", "average" and
  // "survey" (with explicit `handover_incoming` months) keep the general rule except where listed.
  const handoverOf = (ind) => (!ind ? null : ind.handover_incoming ? [].concat(ind.handover_incoming).map(String)
    : ind.timing === "stock" || ind.timing === "survey_end" ? ["all"] : null);
  const toIncoming = (ho, iso) => !!ho && (ho.includes("all") || ho.includes(iso.slice(0, 7)));
  function termWindow(p, freq, ho) {
    // Daily data: the inauguration day starts the term; the day before is its base.
    if (freq === "D") return { first: p.start, base: isoAddDays(p.start, -1), last: p.end ? isoAddDays(p.end, -1) : null };
    if (freq === "Q") {
      const q0 = quarterOf(p.start);
      const first = p.start === q0 ? q0 : addMonths(q0, 3);
      return { first, base: addMonths(first, -3), last: p.end ? quarterOf(p.end) : null };
    }
    const startDay = Number(p.start.slice(8, 10));
    const first = startDay === 1 || (freq === "M" && toIncoming(ho, p.start)) ? monthOf(p.start) : addMonths(monthOf(p.start), 1);
    const last = !p.end ? null : freq === "M" && Number(p.end.slice(8, 10)) !== 1 && toIncoming(ho, p.end) ? addMonths(monthOf(p.end), -1) : monthOf(p.end);
    return { first, base: addMonths(first, -1), last };
  }

  function termOf(iso, freq, ho) {
    for (const p of PRESIDENCIES) {
      const w = termWindow(p, freq, ho);
      if (iso >= w.first && (!w.last || iso <= w.last)) return p;
    }
    return null;
  }

  // Per-term statistics on a full (not range-clipped) series.
  // The average of a compounding rate (m/m, q/q) is geometric:
  // (prod(1 + r/100))^(1/n) - 1, the constant rate giving the same cumulative change.
  const isGeometric = (kind, measure) => kind === "mom" && measure !== "rate";
  // For y/y views of an index, the term's "average" is its annualized change:
  // (level_end / level_base)^(12 / months) - 1, which needs the levels.
  const isAnnualized = (kind, measure) => kind === "yoy" && measure !== "rate";
  function termStats(dates, y, isLevel, measure, freq, kind, levels, ho) {
    const idx = new Map(dates.map((d, i) => [d, i]));
    const out = [];
    for (const p of PRESIDENCIES) {
      const w = termWindow(p, freq, ho);
      const pts = [];
      for (let i = 0; i < dates.length; i++) {
        const d = dates[i];
        if (d >= w.first && (!w.last || d <= w.last) && y[i] !== null) pts.push([d, y[i]]);
      }
      if (!pts.length) continue;
      const vals = pts.map((q) => q[1]);
      const iMin = vals.indexOf(Math.min(...vals)), iMax = vals.indexOf(Math.max(...vals));
      // Base: the base period, or the last observation before the term (daily data).
      let bi = idx.get(w.base);
      if (bi === undefined) { const j = dates.findIndex((d) => d >= w.first) - 1; bi = j >= 0 ? j : undefined; }
      const start = isLevel && bi !== undefined ? y[bi] : null;
      const end = vals[vals.length - 1];
      out.push({
        p, first: pts[0][0], last: pts[pts.length - 1][0], n: pts.length,
        partial: freq === "D" ? isoMs(pts[0][0]) - isoMs(w.first) > 7 * dayMs : pts[0][0] > w.first, ongoing: !w.last,
        start, end, change: start === null || start === undefined ? null : measure === "rate" ? end - start : start ? (end / start - 1) * 100 : null,
        avg: isAnnualized(kind, measure) && levels
          ? (() => {
              // Series starting mid-term: annualize from its first level in the term.
              let b = idx.get(w.base);
              if (b === undefined && freq === "D") { const j = dates.findIndex((d) => d >= w.first) - 1; b = j >= 0 && levels[j] ? j : undefined; }
              if (b === undefined || !levels[b]) b = dates.findIndex((d, i) => d >= w.base && levels[i]);
              const e = idx.get(pts[pts.length - 1][0]);
              const months = b < 0 ? 0 : (isoMs(pts[pts.length - 1][0]) - isoMs(dates[b])) / (30.4375 * dayMs);
              return b === undefined || !levels[b] || levels[e] === null || months <= 0 ? null
                : (Math.pow(levels[e] / levels[b], 12 / months) - 1) * 100;
            })()
          : isGeometric(kind, measure)
          ? (Math.exp(vals.reduce((a, b) => a + Math.log(1 + b / 100), 0) / vals.length) - 1) * 100
          : vals.reduce((a, b) => a + b, 0) / vals.length,
        min: vals[iMin], minAt: pts[iMin][0], max: vals[iMax], maxAt: pts[iMax][0],
      });
    }
    return out;
  }

  // ---------- shared UI pieces ----------
  function segmented(options, current, onChange, label) {
    const wrap = h("div", { class: "seg", role: "group", "aria-label": label });
    const buttons = {};
    for (const [key, text] of options) {
      buttons[key] = h("button", { type: "button", "aria-pressed": String(key === current), onclick: () => onChange(key) }, text);
      wrap.append(buttons[key]);
    }
    wrap.update = (cur, disabled = {}) => {
      for (const [k, b] of Object.entries(buttons)) { b.setAttribute("aria-pressed", String(k === cur)); b.disabled = !!disabled[k]; }
    };
    return wrap;
  }

  function cardFrame(ind, wide) {
    const badge = ind.status === "error" ? h("span", { class: "status-badge", title: "The last update attempt failed; showing the last validated data." }, "Update failed — showing last good data")
      : ind.status === "stale" ? h("span", { class: "status-badge", title: "No new observation for longer than usual." }, "Stale") : null;
    const card = h("article", { class: "card" + (wide ? " wide" : ""), id: `ind-${ind.id}` },
      h("h3", {}, ind.title, badge),
      h("p", { class: "desc" }, ind.description));
    return card;
  }

  // "Next release" from the official calendar, judged in Buenos Aires time.
  function nextReleaseNote(ind) {
    const nr = ind.next_release;
    if (!nr) return null;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
    const day = new Date(nr.date + "T12:00:00Z").toLocaleDateString(LOCALE, { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
    const period = fmtPeriod(nr.period + "-01", nr.frequency || ind.frequency);
    const text = nr.date > today ? `Next release: ${day} (${period} data)`
      : nr.date === today ? `Next release: today (${period} data)`
      : (Date.parse(today) - Date.parse(nr.date)) / 864e5 >= 1 ? `${period} data was due ${day}; not yet published in the source files`
      : `${period} data was due ${day}; updating`;
    return h("span", { class: "next-release" }, nr.calendar_url
      ? h("a", { href: nr.calendar_url, target: "_blank", rel: "noopener", title: `INDEC release calendar: ${nr.name || ""}` }, text) : text);
  }

  // The upper chart of a two-chart card: the same buttons as the card's footer, under that chart.
  function chartActions(ind, onPNG, onCSV) {
    return h("div", { class: "card-foot chart-actions" }, h("span", {}),
      h("div", { class: "actions" },
        h("button", { class: "btn", type: "button", onclick: onPNG, title: "Download this chart as a 1200×800 PNG (dark when the site is in dark mode)" }, "PNG"),
        onCSV ? h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the data in this chart as CSV" }, "CSV") : null,
        h("a", { class: "btn", href: `${DATA}${ind.id}${LANG === "es" ? ".es" : ""}.csv`, download: `${ind.id}_all.csv`, title: "All variants, levels, as published" }, "All data")));
  }

  // Up to date / late, from the official calendar (Buenos Aires time). A release counts as late
  // from the day after its date, when the twice-daily update should have picked it up.
  function freshnessTag(ind) {
    if (ind.status === "error" || ind.status === "stale") return null;   // the title badge says it
    const nr = ind.next_release;
    // No release calendar (market data, the BCRA's daily series, annual indices): "up to date" when
    // the latest update read the series and its latest figure is within its usual lag (else "stale").
    if (!nr) return ind.status === "ok"
      ? h("span", { class: "fresh-tag ok", title: "The latest update (twice a day) read this series without errors, and its latest figure is as recent as its usual publication lag allows." }, "Up to date")
      : null;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
    const late = nr.date < today && (Date.parse(today) - Date.parse(nr.date)) / 864e5 >= 1;
    return late
      ? h("span", { class: "fresh-tag late", title: "The official release date has passed and the new figure is not on the Monitor yet: the source has not published it in its files, or it failed our checks." }, "Late")
      : h("span", { class: "fresh-tag ok", title: "The latest official figure is on the Monitor." }, "Up to date");
  }

  // "Source file: indice_ipim.csv · checked 17 Oct, 06:10": the publisher's own file the data was read from.
  function sourceFilesNote(ind) {
    const files = ind.source_files;
    if (!files || !files.length) return null;
    const es = LANG === "es";
    const when = (iso) => iso ? new Date(iso).toLocaleString(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
      timeZone: "America/Argentina/Buenos_Aires" }) : null;
    const links = [];
    files.forEach((f, i) => {
      if (i) links.push(", ");
      links.push(h("a", { href: f.url, target: "_blank", rel: "noopener", title: f.publisher },
        f.name || (es ? "página de la fuente" : "source page")));
    });
    const checked = when(files.map((f) => f.checked).filter(Boolean).sort().pop());
    // Files only: "Source file(s)". With an API or a page among them: "Read from".
    const allFiles = files.every((f) => (f.kind || "file") === "file" && f.name && /\.(xlsx?|csv|7z|zip)$/i.test(f.name));
    const label = allFiles
      ? (es ? (files.length > 1 ? "Archivos de origen: " : "Archivo de origen: ") : (files.length > 1 ? "Source files: " : "Source file: "))
      : (es ? "Leído de: " : "Read from: ");
    return h("span", { class: "src-files", title: es
        ? "Archivo o servicio del que el Monitor leyó estos datos, y la última vez que se revisó. Se revisa dos veces por día y se compara con la historia guardada antes de publicarse."
        : "The file or service the Monitor read these data from, and when it was last checked. Checked twice a day and compared with the stored history before publication." },
      label,
      ...links, checked ? ` · ${es ? "revisado" : "checked"} ${checked} (${es ? "hora de Buenos Aires" : "Buenos Aires time"})` : null);
  }

  // Log axes spanning under three decades: ticks at 1, 2 and 5 times powers of ten, so the
  // labels do not crowd (Plotly's default labels every unit within a decade).
  function logTicks(values) {
    const v = values.filter((q) => q > 0 && isFinite(q));
    if (!v.length) return {};
    const lo = Math.min(...v), hi = Math.max(...v);
    if (Math.log10(hi / lo) > 3) return {};
    // Finer steps for narrow windows (e.g. two years of the exchange rate): the first set that
    // puts at least four ticks inside the data.
    const sets = [[1, 2, 5], [1, 1.5, 2, 3, 5, 7], [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8],
      [1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2, 2.2, 2.4, 2.6, 2.8, 3, 3.5, 4, 4.5, 5, 6, 7, 8, 9]];
    for (const ms of sets) {
      const vals = [];
      for (let e = Math.floor(Math.log10(lo)) - 1; e <= Math.ceil(Math.log10(hi)); e++)
        ms.forEach((m) => { const x = +(m * 10 ** e).toPrecision(6); if (x >= lo / 1.5 && x <= hi * 1.5) vals.push(x); });
      if (vals.filter((x) => x >= lo && x <= hi).length >= 4 || ms === sets[sets.length - 1]) return { tickmode: "array", tickvals: vals };
    }
    return {};
  }

  // The source line for cards with their own footer: a line break and the note, if any.
  function srcTail(ind) {
    const f = sourceFilesNote(ind), fresh = freshnessTag(ind);
    return [...(fresh ? [" ", fresh] : []), ...(f ? [h("br"), f] : [])];
  }

  function footer(ind, onPNG, onCSV) {
    const src = Object.values(ind.variants)[0].source_url;
    const nr = nextReleaseNote(ind);
    const fresh = freshnessTag(ind);
    const files = sourceFilesNote(ind);
    return h("div", { class: "card-foot" },
      h("span", {}, "Source: ", src ? h("a", { href: src, target: "_blank", rel: "noopener" }, ind.source_label) : ind.source_label,
        ` · Latest: ${fmtPeriod(ind.last_obs, ind.frequency)}`, fresh ? " " : null, fresh, nr ? " · " : null, nr,
        files ? h("br") : null, files),
      h("div", { class: "actions" },
        h("button", { class: "btn", type: "button", onclick: onPNG, title: "Download this chart as a 1200×800 PNG (dark when the site is in dark mode)" }, "PNG"),
        h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the data in this view as CSV" }, "CSV"),
        h("a", { class: "btn", href: `${DATA}${ind.id}${LANG === "es" ? ".es" : ""}.csv`, download: `${ind.id}_all.csv`, title: "All variants, levels, as published" }, "All data")));
  }

  // opts: { asc: oldest first, yearMarks: a rule above each year's first period }.
  function tableView(dates, cols, pct, freq, opts = {}) {
    const details = h("details", { class: "table-view" }, h("summary", {}, "Show data table"));
    const fill = () => {
      if (details.dataset.filled) return;
      const n = dates.length, start = Math.max(0, n - 36);
      const tbody = h("tbody");
      const idx = [];
      for (let i = start; i < n; i++) idx.push(i);
      if (!opts.asc) idx.reverse();
      idx.forEach((i, k) => {
        const newYear = opts.yearMarks && k > 0 && dates[i].slice(0, 4) !== dates[idx[k - 1]].slice(0, 4);
        tbody.append(h("tr", { class: newYear ? "year-start" : null }, h("td", {}, fmtPeriod(dates[i], freq)),
          ...cols.map((c) => h("td", {}, fmtNum(c.values[i], c.pct || pct)))));
      });
      const scroll = h("div", { class: "table-scroll" }, h("table", { class: "data" },
        h("thead", {}, h("tr", {}, h("th", {}, freq === "Q" ? "Quarter" : freq === "Y" ? "Year" : "Month"), ...cols.map((c) => h("th", {}, c.label)))), tbody));
      details.append(scroll);
      // Oldest first: open at the latest rows.
      if (opts.asc) requestAnimationFrame(() => { scroll.scrollTop = scroll.scrollHeight; });
      details.dataset.filled = "1";
    };
    details.addEventListener("toggle", fill);
    details.refresh = (d, c, p, f) => { dates = d; cols = c; pct = p; if (f) freq = f; details.querySelector(".table-scroll")?.remove(); delete details.dataset.filled; if (details.open) fill(); };
    return details;
  }

  // Yearly summary for monthly activity indices: the year-to-date change vs.
  // the same months a year earlier (average of Jan..m over average of the same
  // months of the previous year, original series, as INDEC reports it), and the
  // change within the year (December, or the latest month, vs. the previous
  // December, seasonally adjusted).
  function annualTable(ind) {
    const at = ind.annual_table;
    if (!at) return null;
    const Q = ind.frequency === "Q";
    const per = Q ? [1, 4, 7, 10] : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
    const last = per[per.length - 1];
    const acc = ind.variants[at.accumulated], wy = ind.variants[at.within_year];
    const pos = new Map(ind.dates.map((d, i) => [d, i]));
    const val = (v, y, m) => { const i = pos.get(`${y}-${String(m).padStart(2, "0")}-01`); return i === undefined ? null : v.values[i]; };
    const pName = (m) => (Q ? `${LANG === "es" ? "T" : "Q"}${(m - 1) / 3 + 1}` : new Date(Date.UTC(2000, m - 1, 1)).toLocaleDateString(LOCALE, { month: "short", timeZone: "UTC" }));
    const sumYear = (v, y, upto) => { let s = 0; for (const m of per) { if (m > upto) break; const x = val(v, y, m); if (x === null) return null; s += x; } return s; };
    const years = [...new Set(ind.dates.map((d) => +d.slice(0, 4)))].sort((a, b) => b - a);
    const f = (v) => (v === null ? "–" : fmtNum(v, INDEX_TRANSFORMS.yoy));
    const rows = [];
    for (const y of years) {
      const have = per.filter((m) => val(acc, y, m) !== null);
      if (!have.length || have[0] !== per[0]) continue;
      const m = have[have.length - 1];
      const cur = sumYear(acc, y, m), prev = sumYear(acc, y - 1, m);
      const accum = cur !== null && prev ? (cur / prev - 1) * 100 : null;
      const haveW = per.filter((mm) => val(wy, y, mm) !== null);
      const mw = haveW.length ? haveW[haveW.length - 1] : null;
      const d0 = val(wy, y - 1, last), d1 = mw ? val(wy, y, mw) : null;
      const within = d0 && d1 !== null ? (d1 / d0 - 1) * 100 : null;
      // Carryover (seasonally adjusted): growth next year if activity stays at
      // this year's last level. For a year still in progress: the growth this
      // year would show if the remaining periods stayed at the latest level.
      let carry = null, carryNote = null;
      if (at.carryover) {
        const n = per.length;
        if (mw === last) {
          const s = sumYear(wy, y, last);
          carry = s ? (val(wy, y, last) / (s / n) - 1) * 100 : null;
        } else if (mw) {
          const s = sumYear(wy, y, mw), sp = sumYear(wy, y - 1, last), k = per.indexOf(mw) + 1;
          carry = s !== null && sp ? ((s + val(wy, y, mw) * (n - k)) / sp - 1) * 100 : null;
          carryNote = "this year, if flat";
        }
      }
      if (accum === null && within === null) continue;
      const cells = [h("td", {}, String(y)),
        h("td", {}, f(accum), m !== last ? h("span", { class: "at" }, ` ${pName(per[0])}–${pName(m)}`) : null),
        h("td", {}, f(within), mw && mw !== last ? h("span", { class: "at" }, ` to ${pName(mw)}`) : null)];
      if (at.carryover) cells.push(h("td", {}, f(carry), carryNote ? h("span", { class: "at" }, ` ${carryNote}`) : null));
      rows.push(h("tr", {}, cells));
    }
    if (!rows.length) return null;
    const lastName = Q ? "Q4/Q4" : "Dec/Dec";
    const head = [h("th", {}, "Year"),
      h("th", {}, `${Q ? "Annual growth" : "Accumulated y/y"} (${acc.label.toLowerCase()})`),
      h("th", {}, `Within year, ${lastName} (${wy.label.toLowerCase()})`)];
    if (at.carryover) head.push(h("th", {}, `Carryover (${wy.label.toLowerCase()})`));
    const unit = Q ? "quarters" : "months";
    return h("details", { class: "table-view" }, h("summary", {}, "Show yearly change"),
      h("div", { class: "table-scroll" }, h("table", { class: "data" }, h("thead", {}, h("tr", {}, head)), h("tbody", {}, rows))),
      h("p", { class: "chips-note" },
        `${Q ? "Annual growth" : "Accumulated y/y"}: the ${unit} published so far in the year over the same ${unit} a year earlier (${acc.label.toLowerCase()} series), as INDEC reports it. `,
        `Within year: the year's last ${Q ? "quarter" : "month"} vs. the previous ${Q ? "Q4" : "December"} (${wy.label.toLowerCase()}).`,
        at.carryover ? ` Carryover (statistical carry-over): next year's growth if the level stayed at the year's last ${Q ? "quarter" : "month"}; for the current year, this year's growth if the remaining ${unit} stayed at the latest level.` : ""));
  }

  // Old vs. new basket weights for a reweighted index.
  function weightsTable(ind) {
    const w = ind.derived && ind.derived.weights;
    if (!w) return null;
    const keys = Object.keys(w.labels).sort((a, b) => w.new[b] - w.new[a]);
    const f = (v) => fx(v, 1) + "%";
    const tbody = h("tbody", {}, keys.map((k) => {
      const d = Math.round((w.new[k] - w.old_at_link[k]) * 10) / 10 || 0;
      return h("tr", {}, h("td", { class: "pres" }, w.labels[k]), h("td", {}, f(w.old_at_link[k])), h("td", {}, f(w.new[k])), h("td", {}, (d > 0 ? "+" : "") + d.toFixed(1) + " pp"));
    }));
    return h("details", { class: "table-view" }, h("summary", {}, "Show basket weights"),
      h("div", { class: "table-scroll" }, h("table", { class: "data" },
        h("thead", {}, h("tr", {}, h("th", {}, "Division"), h("th", {}, `2004/05 basket, at ${fmtShortMonth(ind.derived.link)} prices`), h("th", {}, "2017/18 basket"), h("th", {}, "Change"))), tbody)),
      h("p", { class: "chips-note" }, `2004/05 weights recovered from the published indices (they reproduce the official index within ${ind.derived.replication_max_error_pct.toFixed(2)}% since ${fmtShortMonth(ind.derived.link)}).`));
  }

  // Net reserves: how each convention is built at the latest balance, line by
  // line, one column per convention ("–" where a convention does not deduct it).
  function breakdownTable(ind) {
    const b = ind.derived && ind.derived.breakdown;
    if (!b) return null;
    const f = (v) => (v === null || v === undefined ? "–" : (v < 0 ? "−" : "") + Math.abs(Math.round(v)).toLocaleString(LOCALE));
    const neg = (v) => (v === null || v === undefined ? "–" : Math.round(v) === 0 ? "0" : f(-v));
    const head = h("tr", {}, h("th", {}, "USD millions"), b.columns.map((c) => h("th", {}, c.label)));
    const body = b.rows.map((r) => h("tr", {}, h("td", { class: "pres" }, r.sign < 0 ? `less: ${r.label}` : r.label),
      b.columns.map((c) => h("td", {}, r.sign < 0 ? neg(r.values[c.key]) : f(r.values[c.key])))));
    const total = h("tr", { class: "total" }, h("td", { class: "pres" }, h("b", {}, "Net reserves")),
      b.columns.map((c) => h("td", {}, h("b", {}, f(b.total[c.key])))));
    const notes = [`BCRA weekly balance of ${fmtDay(b.date)}, at that balance's exchange rates.`];
    if (b.swap_cny_bn && b.cny_usd) notes.push(` China swap: CNY ${fx(b.swap_cny_bn, 0)} bn at ${fx((1 / b.cny_usd), 2)} yuan per dollar.`);
    if (b.treasury_as_of) notes.push(` Treasury deposits: monthly balance sheet, end of ${fmtMonth(b.treasury_as_of.slice(0, 7) + "-01")}.`);
    if (b.notes && b.notes.imf_repos) notes.push(` ${b.notes.imf_repos}`);
    return h("div", { class: "breakdown" },
      h("h3", { class: "breakdown-title" }, `How each estimate is built (${fmtDay(b.date)})`),
      h("div", { class: "table-scroll" }, h("table", { class: "data" }, h("thead", {}, head), h("tbody", {}, body, total))),
      h("p", { class: "chips-note" }, notes));
  }

  // Nominal / real switch for peso amounts: real = nominal / CPI x CPI of the
  // latest month with data (pesos of that month). Swaps the values in place.
  function realSwitch(ind, onChange) {
    const D = ind.deflator;
    if (!D || !D.latest_value) return null;
    const nominal = Object.fromEntries(Object.entries(ind.variants).map(([k, v]) => [k, v.values]));
    const real = Object.fromEntries(Object.entries(nominal).map(([k, vals]) =>
      [k, vals.map((x, i) => (x === null || !D.values[i] ? null : (x / D.values[i]) * D.latest_value))]));
    ind._realUnits = `${ind.units}, ${fmtShortMonth(D.latest)} prices`;
    const apply = (k) => { for (const kk of Object.keys(ind.variants)) ind.variants[kk].values = k === "real" ? real[kk] : nominal[kk]; ind._real = k === "real"; };
    const start = ind.default && ind.default.real ? "real" : "nominal";
    if (start === "real") apply("real");
    const seg = segmented([["nominal", "Nominal"], ["real", "Real"]], start, (k) => { apply(k); seg.update(k); onChange(); }, "Nominal or real terms");
    seg.title = `Real: deflated by the ${D.label}, in pesos of ${fmtMonth(D.latest)}`;
    return seg;
  }
  const unitsOf = (ind) => (ind._real ? ind._realUnits : ind.units);
  // The latest month of a monthly average built from daily data may be partial.
  const partialNote = (ind) => (ind.derived && ind.derived.partial_month
    ? `${fmtMonth(ind.derived.partial_month.slice(0, 7) + "-01")} is partial: data through ${fmtDay(ind.derived.partial_month)}.` : "");

  // ---------- yearly view of monthly data ----------
  // how = "december": the December value of each year (for twelve-month sums and
  // ratios, the calendar year); "sum": the sum of the year's months. The year in
  // progress takes its latest month (december) or the months so far (sum), and
  // is labelled with an asterisk.
  function yearlyAgg(dates, values, how) {
    const by = new Map();
    dates.forEach((d, i) => { const v = values[i]; if (v === null || v === undefined) return; const y = d.slice(0, 4); if (!by.has(y)) by.set(y, []); by.get(y).push([Number(d.slice(5, 7)), v, d]); });
    const years = [], vals = []; let partial = null;
    const ys = [...by.keys()].sort();
    // Quarterly data (quarter-start dates): a year is complete with four quarters, its last being Q4.
    const quarterly = dates.length > 1 && dates.every((d) => [1, 4, 7, 10].includes(Number(d.slice(5, 7))));
    const lastM = quarterly ? 10 : 12, full = quarterly ? 4 : 12;
    ys.forEach((y, n) => {
      const ms = by.get(y), last = ms[ms.length - 1];
      const nMonths = new Set(ms.map((m) => m[0])).size;
      const complete = how === "sum" || how === "mean" ? nMonths === full : last[0] === lastM;
      if (!complete && n < ys.length - 1) return;           // incomplete early years are skipped
      if (!complete && (how === "sum" || how === "mean") && n === 0) return;
      const dec = ms.filter((m) => m[0] === lastM);
      const v = how === "sum" ? ms.reduce((a, m) => a + m[1], 0) : how === "mean" ? ms.reduce((a, m) => a + m[1], 0) / ms.length : (dec.length ? dec[dec.length - 1] : last)[1];
      years.push(complete ? y : `${y}*`); vals.push(v);
      if (!complete) partial = { year: y, first: ms[0][2], last: last[2], quarterly };
    });
    return { years, values: vals, partial };
  }
  // Annual growth of the yearly average; the year in progress compares its periods so far
  // with the same periods a year earlier (marked with an asterisk).
  function annualGrowth(dates, values) {
    const by = new Map();
    dates.forEach((d, i) => { const v = values[i]; if (v === null || v === undefined) return; const y = d.slice(0, 4); if (!by.has(y)) by.set(y, new Map()); by.get(y).set(d.slice(5, 7), v); });
    const quarterly = dates.length > 1 && dates.every((d) => [1, 4, 7, 10].includes(Number(d.slice(5, 7))));
    const full = quarterly ? 4 : 12, ys = [...by.keys()].sort();
    const years = [], vals = []; let partial = null;
    ys.forEach((y, n) => {
      const cur = by.get(y), prev = by.get(String(+y - 1));
      if (!prev) return;
      const ms = [...cur.keys()].filter((m) => prev.has(m));
      if (!ms.length || (cur.size < full && n < ys.length - 1)) return;
      const a = ms.reduce((s, m) => s + cur.get(m), 0), b = ms.reduce((s, m) => s + prev.get(m), 0);
      const complete = cur.size === full && ms.length === full;
      years.push(complete ? y : `${y}*`); vals.push(b ? (a / b - 1) * 100 : null);
      if (!complete) partial = { year: y, quarterly };
    });
    return { years, values: vals, partial };
  }
  // note: "ytd" (a year-to-date figure, e.g. flows so far) or "latest" (a stock at its latest date) for the year in progress.
  const yearlyNote = (how, partial, note) => (!partial ? "" : note === "ytd"
    ? (partial.quarterly ? `*${partial.year}: ${fmtPeriod(partial.first, "Q").split(" ")[0]}–${fmtPeriod(partial.last, "Q")}, year to date.` : `*${partial.year}: ${fmtShortMonth(partial.first).split(" ")[0]}–${fmtShortMonth(partial.last)}, year to date.`)
    : note === "latest" ? `*${partial.year}: latest, ${partial.quarterly ? fmtPeriod(partial.last, "Q") : fmtShortMonth(partial.last)}.`
    : how === "mean" ? `*${partial.year}: average of the ${partial.quarterly ? "quarters" : "months"} so far.` : how === "sum"
    ? (partial.quarterly ? `*${partial.year}: ${fmtPeriod(partial.first, "Q").split(" ")[0]}–${fmtPeriod(partial.last, "Q")}, year to date.`
      : `*${partial.year}: ${fmtShortMonth(partial.first).split(" ")[0]}–${fmtShortMonth(partial.last)}, year to date.`)
    : `*${partial.year}: twelve months to ${fmtShortMonth(partial.last)}.`);

  // Where GDP comes from in ratios to GDP, and links to the methodology.
  function methodLine(ind) {
    const d = ind.derived || {};
    const links = [...(d.gdp_through ? [{ anchor: "gdp-ratios", label: "How ratios to GDP are calculated" }] : []), ...(ind.method_links || [])];
    if (!d.gdp_through && !links.length) return null;
    const parts = [];
    if (d.gdp_through) {
      const next = addMonths(d.gdp_through, 1);
      parts.push(d.gdp_estimated
        ? `GDP: INDEC through ${fmtShortMonth(d.gdp_through)}; from ${fmtShortMonth(next)} to ${fmtShortMonth(ind.last_obs)}, estimated by extending it with the CPI until INDEC publishes the quarter. `
        : `GDP: INDEC through ${fmtShortMonth(d.gdp_through)}. `);
    }
    links.forEach((l, i) => { if (i) parts.push(" · "); parts.push(h("a", { href: `${ROOT}methodology/#${l.anchor}` }, l.label)); });
    return h("p", { class: "hint method-line" }, ...parts);
  }

  // ---------- card: one series with variants ----------
  function variantsCard(ind, wide) {
    const variantKeys = Object.keys(ind.variants);
    const T = tfs(ind);
    const isRate = ind.measure === "rate";
    const DF = ind.frequency === "Q" ? "Q%q %Y" : ind.frequency === "D" ? "%d %b %Y" : ind.frequency === "Y" ? "%Y" : "%b %Y";   // hover date format
    const fP = (iso) => fmtPeriod(iso, ind.frequency);
    const state = {
      variant: ind.default.variant,
      transform: ind.default.transform || "level",
      range: rangeFromDefault(ind),
      base: ind.default.base ? "custom" : "published",   // "published" | "term:<id>" | "custom"
      customBase: ind.default.base || null,               // "YYYY-MM-01"
      byPres: false,
      episodes: false,            // mark dated shocks (registry `episodes`)
      yearly: false,              // yearly view (registry `yearly`)
      shown: new Set(ind.overlay_default || variantKeys),   // overlay series drawn (chips toggle the rest)
      rem: true,                  // REM expectations drawn (registry `forecast`)
    };
    // A secondary series drawn as bars on a right axis (e.g. a rank), not one of the overlay lines.
    const SB = ind.secondary_bar || null;
    const lineKeys = SB && !SB.ratio ? variantKeys.filter((k) => k !== SB.variant && k !== SB.of) : variantKeys;
    // Bars on the right axis: a variant, or the cumulative gap of one variant over another since a base date.
    function sbValues() {
      if (!SB) return null;
      if (!SB.ratio) return ind.variants[SB.variant] ? ind.variants[SB.variant].values : null;
      const [a, b] = SB.ratio.map((k) => ind.variants[k].values), bi = ind.dates.indexOf(SB.base);
      if (bi < 0 || !a[bi] || !b[bi]) return null;
      return ind.dates.map((d, i) => (d < SB.base || a[i] === null || b[i] === null ? null : ((a[i] / a[bi]) / (b[i] / b[bi]) - 1) * 100));
    }
    const card = cardFrame(ind, !!wide);
    const Y = ind.yearly;
    const ySeg = Y ? segmented([["monthly", ind.frequency === "D" ? "Daily" : ind.frequency === "Q" ? "Quarterly" : "Monthly"], ["yearly", "Yearly"]], "monthly", (k) => { state.yearly = k === "yearly"; ySeg.update(k); draw(); }, "Frequency") : null;
    // Radar view (registry `radar`): the components of an index on one web, for one date against
    // another, instead of a line per component over time.
    const RD = ind.radar && ind.radar.axes ? ind.radar : null;
    state.radar = false;
    const rdSeg = RD ? segmented([["lines", "Lines"], ["radar", "Radar"]], "lines", (k) => { state.radar = k === "radar"; rdSeg.update(k); draw(); }, "Chart") : null;
    const rdOk = RD ? ind.dates.map((d, i) => i).filter((i) => RD.axes.every((k) => ind.variants[k] && ind.variants[k].values[i] !== null && ind.variants[k].values[i] !== undefined)) : [];
    const rdLab = (i) => fmtPeriod(ind.dates[i], ind.frequency);
    const rdOpts = rdOk.slice().reverse().map((i) => [String(i), rdLab(i)]);
    // Default comparison: the last date of the previous presidency (or ten years earlier without terms).
    const rdDefaultCmp = () => {
      const L = rdOk[rdOk.length - 1], cur = termOf(ind.dates[L], ind.frequency, handoverOf(ind));
      if (cur) { const j = rdOk.filter((i) => { const p = termOf(ind.dates[i], ind.frequency, handoverOf(ind)); return p && p.id !== cur.id; }).pop(); if (j !== undefined) return j; }
      const back = ind.frequency === "Y" ? 10 : ind.frequency === "Q" ? 40 : 120;
      return rdOk[Math.max(0, rdOk.length - 1 - back)];
    };
    // Other countries on the same axes, same year (registry `radar.peers`; export.py `radar_peers`).
    const PEERS = (ind.radar_peers || []);
    const peerOf = (b) => (typeof b === "string" ? PEERS.find((q) => `peer:${q.key}` === b) : null);
    if (RD && rdOk.length) { state.rdA = rdOk[rdOk.length - 1]; state.rdB = RD.default_compare && peerOf(`peer:${RD.default_compare}`) ? `peer:${RD.default_compare}` : rdDefaultCmp(); }
    const rdSelect = (key, label, none) => {
      const sel = h("select", { "aria-label": label, onchange: () => { state[key] = sel.value === "" ? null : sel.value.startsWith("peer:") ? sel.value : +sel.value; draw(); } },
        ...(none ? [h("option", { value: "" }, "None")] : []),
        ...(none && PEERS.length ? [h("optgroup", { label: L_("Same year", "Mismo año") }, ...PEERS.map((q) => h("option", { value: `peer:${q.key}` }, tr(q.label)))),
          h("optgroup", { label: L_(`${RD.name || ""} in another year`.trim(), `${RD.name || ""} en otro año`.trim()) }, ...rdOpts.map(([v, l]) => h("option", { value: v }, l)))]
          : rdOpts.map(([v, l]) => h("option", { value: v }, l))));
      return sel;
    };
    const rdSelA = RD ? rdSelect("rdA", "Date shown") : null, rdSelB = RD ? rdSelect("rdB", "Compared with", true) : null;
    const rdWrap = RD ? h("div", { class: "controls rd-controls", hidden: true },
      h("label", { class: "base-pick" }, h("span", { class: "no-tr" }, LANG === "es" ? "Mostrar " : "Show "), rdSelA), h("label", { class: "base-pick" }, h("span", { class: "no-tr" }, LANG === "es" ? "frente a " : "against "), rdSelB)) : null;
    const inv = (k, v) => (v === null || v === undefined ? null : (RD.invert || []).includes(k) ? (RD.max || 1) - v : v);
    const rdVal = (k, i) => inv(k, ind.variants[k].values[i]);
    // The comparison: an earlier date (index) or another country in the year shown ("peer:key").
    const hasCmp = () => state.rdB !== null && state.rdB !== undefined && state.rdB !== state.rdA;
    const cmpVal = (k) => { const q = peerOf(state.rdB); return q ? inv(k, (q.values[k] || [])[state.rdA]) : rdVal(k, state.rdB); };
    const cmpOk = () => hasCmp() && RD.axes.every((k) => cmpVal(k) !== null);
    const mainLab = () => `${RD.name ? tr(RD.name) + " " : ""}${rdLab(state.rdA)}`;
    const cmpLab = () => { const q = peerOf(state.rdB); return q ? `${tr(q.label)} ${rdLab(state.rdA)}` : `${RD.name ? tr(RD.name) + " " : ""}${rdLab(state.rdB)}`; };
    const sumOf = (which) => { if (!RD.summary) return null; const q = which === "cmp" ? peerOf(state.rdB) : null;
      const v = which === "cmp" ? (q ? (q.values[RD.summary] || [])[state.rdA] : ind.variants[RD.summary].values[state.rdB]) : ind.variants[RD.summary].values[state.rdA];
      return v === null || v === undefined ? null : v; };
    const rdAxis = (k) => tr((RD.labels || {})[k] || ind.variants[k].label) + ((RD.invert || []).includes(k) ? (LANG === "es" ? " (invertido)" : " (inverted)") : "");
    // The site loads Plotly's basic bundle, which has no polar charts: the web is drawn on plain
    // x/y axes (one spoke per component, clockwise from the top; rings as shapes, labels as annotations).
    const rdAng = (j) => Math.PI / 2 - (2 * Math.PI * j) / RD.axes.length;
    const rdXY = (r, j) => [r * Math.cos(rdAng(j)), r * Math.sin(rdAng(j))];
    function radarTraces(light) {
      const names = RD.axes.map(rdAxis);
      const one = (main) => {
        const r = RD.axes.map((k) => (main ? rdVal(k, state.rdA) : cmpVal(k))), c = main ? (light ? "#B87333" : cssVar("--accent")) : (light ? "#5A6872" : cssVar("--ink-2"));
        const lab = main ? mainLab() : cmpLab(), sv = sumOf(main ? "main" : "cmp");
        const pts = [...r.map((v, j) => rdXY(v, j)), rdXY(r[0], 0)];
        return { type: "scatter", x: pts.map((q) => q[0]), y: pts.map((q) => q[1]), name: lab + (sv !== null ? ` (${L_("summary", "general")} ${fx(sv, 2)})` : ""), mode: "lines+markers",
          line: { color: c, width: main ? 2.6 : 1.8, dash: main ? "solid" : "dash" }, marker: { size: main ? 7 : 6, color: c },
          fill: main ? "toself" : "none", fillcolor: main ? alpha(light ? "#B87333" : cssVar("--accent"), 0.15) : undefined,
          customdata: [...r, r[0]].map((v, j) => [names[j % names.length], v]),
          hovertemplate: `%{customdata[0]}: <b>%{customdata[1]:.2f}</b><extra>${lab}</extra>` };
      };
      return [...(cmpOk() ? [one(false)] : []), one(true)];
    }
    function radarLayout(light) {
      const ink = light ? "#36454F" : cssVar("--ink"), grid = light ? "#E3E1DA" : cssVar("--grid"), ink2 = light ? "#5A6872" : cssVar("--ink-2");
      const M = RD.max || 1, N = RD.axes.length, step = M / 5;
      const rings = [1, 2, 3, 4, 5].map((q) => q * step);
      const shapes = [
        ...rings.map((rr) => ({ type: "circle", xref: "x", yref: "y", x0: -rr, y0: -rr, x1: rr, y1: rr, line: { color: grid, width: 1 }, layer: "below" })),
        ...RD.axes.map((k, j) => { const [x, y] = rdXY(M, j); return { type: "line", xref: "x", yref: "y", x0: 0, y0: 0, x1: x, y1: y, line: { color: grid, width: 1 }, layer: "below" }; }),
      ];
      const ticks = [0, ...rings].map((rr) => ({ x: 0, y: rr, text: fx(rr, M >= 5 ? 0 : 1), showarrow: false, xanchor: "left", xshift: 4, font: { size: 10, color: ink2 } }));
      const labels = RD.axes.map((k, j) => {
        const [x, y] = rdXY(M * 1.08, j), c = Math.cos(rdAng(j)), sn = Math.sin(rdAng(j));
        return { x, y, text: rdAxis(k), showarrow: false, font: { size: 12, color: ink },
          xanchor: Math.abs(c) < 0.2 ? "center" : c > 0 ? "left" : "right", yanchor: Math.abs(sn) < 0.2 ? "middle" : sn > 0 ? "bottom" : "top" };
      });
      const R = M * 1.2;
      return { xaxis: { visible: false, range: [-R * 1.45, R * 1.45], fixedrange: true }, yaxis: { visible: false, range: [-R * 1.12, R], scaleanchor: "x", scaleratio: 1, fixedrange: true },
        shapes, annotations: [...ticks, ...labels], hovermode: "closest",
        hoverlabel: { bgcolor: light ? "#FFFFFF" : cssVar("--surface"), font: { color: ink } },
        showlegend: true, legend: { orientation: "h", x: 0, xanchor: "left", y: 1.06, font: { color: ink } },
        margin: { l: 10, r: 10, t: 40, b: 10 }, paper_bgcolor: "rgba(0,0,0,0)", plot_bgcolor: "rgba(0,0,0,0)",
        font: { family: cssVar("--font-ui"), color: ink }, height: 480 };
    }
    function radarItems() {
      // The summary rating, and the rank where the source has one (registry `radar.rank`).
      const RK = ind.radar_rank || {};
      const rk = RK.rank && RK.rank[state.rdA], cnt = RK.count && RK.count[state.rdA];
      const sv = sumOf("main"), sc = hasCmp() ? sumOf("cmp") : null;
      const head = sv === null ? [] : [{ big: fx(sv, 2), small: `${L_("summary rating", "calificación general")}, ${mainLab()}` + (rk ? ` · ${L_("rank", "puesto")} ${rk} ${L_("of", "de")} ${cnt}` : "") + (sc !== null ? ` · ${cmpLab()}: ${fx(sc, 2)}` : "") }];
      if (!hasCmp()) return [...head, { big: rdLab(state.rdA), small: L_("the date shown", "la fecha que se muestra") }];
      if (!cmpOk()) return [...head, { big: "–", small: L_(`no ratings for ${cmpLab()}`, `sin calificaciones para ${cmpLab()}`) }];
      const q = peerOf(state.rdB);
      // Changes that round to zero at the display precision count as unchanged.
      const eps = (RD.max || 1) > 1 ? 0.05 : 0.005;
      const d = RD.axes.map((k) => ({ k, d: rdVal(k, state.rdA) - cmpVal(k) })).sort((a, b) => b.d - a.d);
      const f = (x) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${fx(Math.abs(x), (RD.max || 1) > 1 ? 1 : 2)}`;
      const span = q ? "" : `${rdLab(state.rdB)}–${rdLab(state.rdA)}`;
      const up = d.filter((x) => x.d >= eps), dn = d.filter((x) => x.d <= -eps).reverse();
      if (q) return [...head,
        ...(up.length ? [{ big: f(up[0].d), small: `${rdAxis(up[0].k)}, ${L_(`the widest lead over ${tr(q.label)}`, `la mayor ventaja sobre ${tr(q.label)}`)}` }] : []),
        ...(dn.length ? [{ big: f(dn[0].d), small: `${rdAxis(dn[0].k)}, ${L_(`the widest gap behind ${tr(q.label)}`, `la mayor distancia detrás de ${tr(q.label)}`)}` }] : []),
        { big: `${up.length} ${L_("ahead", "arriba")}, ${dn.length} ${L_("behind", "abajo")}`, small: L_(`of ${d.length} areas`, `de ${d.length} áreas`) }];
      return [...head,
        ...(up.length ? [{ big: f(up[0].d), small: `${rdAxis(up[0].k)}, ${L_("the largest gain", "la mayor mejora")} (${span})` }] : []),
        ...(dn.length ? [{ big: f(dn[0].d), small: `${rdAxis(dn[0].k)}, ${L_("the largest loss", "la mayor caída")}` }] : []),
        { big: `${up.length} ${L_("up", "arriba")}, ${dn.length} ${L_("down", "abajo")}`, small: L_(`of ${d.length} components${d.length - up.length - dn.length ? ` (${d.length - up.length - dn.length} unchanged)` : ""}`, `de ${d.length} componentes${d.length - up.length - dn.length ? ` (${d.length - up.length - dn.length} sin cambios)` : ""}`) },
      ];
    }
    function drawRadar() {
      rdSelA.value = String(state.rdA); rdSelB.value = state.rdB === null || state.rdB === undefined ? "" : String(state.rdB);
      if (hasCmp() && !cmpOk()) hint.textContent = "";
      hint.textContent = tr(RD.note || "") || "";
      statsEl.hidden = true;
      Plotly.react(chartEl, radarTraces(false), radarLayout(false), PLOT_CONFIG);
    }
    const chartEl = h("div", { class: "chart" + (wide ? " tall-ish" : ""), role: "img", "aria-label": `${ind.title} chart` });
    const hint = h("p", { class: "hint" });
    const statsEl = h("div", { class: "term-stats", hidden: true });
    const sumEl = h("p", { class: "summary-line stats-line no-tr", hidden: true });
    let sumItems = [];
    // Summary statistics of the series on screen (see summaryStats).
    function drawSumStats(main, t) {
      if (state.yearly || state.transform === "share") { sumItems = []; statsLine(sumEl, sumItems); return; }
      const mk = (ind.muted || []).find((k) => overlayKeys().includes(k) && k !== state.variant && /median|mediana/i.test(ind.variants[k].label));
      sumItems = summaryStats({ ind, dates: ind.dates, y: main.y, levels: main.v.values, t, tkey: state.transform, units: main.rebased ? "Index" : (ind._units_en || ind.units) + (ind._real ? ", real prices" : ""),
        start: viewStart(ind, state.range), compare: mk ? { label: ind.variants[mk].label, y: series(mk).y } : null });
      // Several equal lines (no emphasized one): say which line the numbers describe.
      statsLine(sumEl, sumItems, ind.overlay && !ind.emphasis && overlayKeys().length > 1 ? ind.variants[state.variant].label : null);
    }

    // Overlay cards draw every variant at once; the default one leads and is the
    // series used by the presidency view.
    const vSeg = variantKeys.length > 1 && !ind.overlay ? segmented(variantKeys.map((k) => [k, ind.variants[k].label]), state.variant, (k) => { state.variant = k; if (k === "original" && state.transform === "mom") state.transform = "yoy"; draw(); }, "Series") : null;
    const tSeg = Object.keys(T).length > 1 ? segmented(Object.entries(T).map(([k, t]) => [k, t.label]), state.transform, (k) => { state.transform = k; draw(); }, "Transformation") : null;
    const rSeg = segmented(rangeKeys(ind).map((k) => [k, k]), state.range, (k) => { state.range = k; draw(); }, "Time range");

    // Index base: as published, start of a presidential term, or a custom month.
    const firstDate = ind.dates[0];
    const baseSel = h("select", { class: "select", "aria-label": "Index base (month = 100)" },
      h("option", { value: "published" }, `As published (${ind.units.replace(/^Index,?\s*/i, "") || "source base"})`),
      PRESIDENCIES.length ? h("optgroup", { label: "Start of presidential term" },
        PRESIDENCIES.slice().reverse().map((p) => {
          const w = termWindow(p, ind.frequency, handoverOf(ind));
          return h("option", { value: `term:${p.id}`, disabled: w.base < firstDate ? true : null }, `${p.short} (${fmtPeriod(w.base, ind.frequency)} = 100)`);
        })) : null,
      h("option", { value: "custom" }, "Custom month…"));
    const customIn = h("input", { type: "month", class: "select", "aria-label": "Custom base month", min: firstDate.slice(0, 7), max: ind.last_obs.slice(0, 7), hidden: true });
    if (state.base === "custom") { baseSel.value = "custom"; customIn.hidden = false; customIn.value = state.customBase.slice(0, 7); }
    baseSel.addEventListener("change", () => {
      state.base = baseSel.value;
      customIn.hidden = state.base !== "custom";
      if (state.base === "custom" && !state.customBase) { customIn.value = ind.last_obs.slice(0, 7); state.customBase = ind.last_obs; }
      draw();
    });
    customIn.addEventListener("change", () => { if (customIn.value) { state.customBase = customIn.value + "-01"; draw(); } });
    const baseWrap = isRate || ind.plain_level || ind.default.rebase === false ? null : h("label", { class: "base-pick" }, h("span", {}, "Base = 100:"), baseSel, customIn);

    const EP = ind.episodes || [];
    const epBtn = EP.length ? h("button", { class: "btn toggle", type: "button", "aria-pressed": "false", title: "Mark dated shocks on the chart and show presidency averages without them",
      onclick: () => { state.episodes = !state.episodes; draw(); } }, "Episodes") : null;
    const epKey = EP.length ? h("ol", { class: "episode-key", hidden: true }, EP.map((e) =>
      h("li", {}, h("b", {}, e.label), ` (${fmtShortMonth(e.start)}${e.end !== e.start ? "–" + fmtShortMonth(e.end) : ""})`, e.description ? `: ${e.description}.` : ""))) : null;
    // Months inside any episode (for averages that leave them out).
    const inEpisode = (iso) => EP.some((e) => iso >= e.start && iso <= e.end);
    // Two-quarter rule (registry `recession_rule`): shade spells of two or more consecutive quarters
    // of falling activity, on calendar quarters (as GDP is published) or on rolling three-month
    // averages (each month against the three before). A rule of thumb, not a dating committee.
    // Earlier versions of the series (registry `revisions`; pipeline/revisions.py): faint lines, and
    // how first prints were revised.
    const RV = ind.revisions && ind.revisions.versions ? ind.revisions : null;
    const RVK = RV ? ((ind.display_revisions || {}).variant || "sa") : null;
    state.revisions = false;
    const revBtn = RV ? h("button", { class: "btn toggle", type: "button", "aria-pressed": "false",
      title: "Show earlier published versions of the seasonally adjusted series and the two-quarter rule in real time",
      onclick: () => { state.revisions = !state.revisions; draw(); } }, "Revisions") : null;
    const revEl = RV ? h("div", { class: "rr-stats rev-stats", hidden: true }) : null;
    function drawRevisions() {
      if (!RV) return;
      revBtn.setAttribute("aria-pressed", String(state.revisions));
      revEl.hidden = !state.revisions;
      if (!state.revisions) return;
      const ES = LANG === "es", Q = ind.frequency === "Q";
      const per = (iso) => fmtPeriod(iso, ind.frequency);
      const vlab = (v) => (/^\d{4}-\d{2}$/.test(v) ? fmtShortMonth(`${v}-01`) : fmtDay(v));
      // Sign from the rounded value, so that −0.04 prints as 0.0, not −0.0.
      const sgn = (x) => { const r = Math.round(x * 10) / 10; return `${r > 0 ? "+" : r < 0 ? "−" : ""}${fx(Math.abs(r), 1)}`; };
      const sg = (x) => (x === null || x === undefined ? "–" : `${sgn(x)}%`);
      const tracker = ind.id === "gdp" ? ["gdp_revisions", ES ? "Cuánto se revisa el PIB" : "How Much GDP Gets Revised"] : ["emae_revisions", ES ? "Cuánto se revisa el EMAE" : "How Much EMAE Gets Revised"];
      const lead = h("p", { class: "summary-line stats-line no-tr" },
        h("span", { class: "stat" }, h("b", {}, String(RV.n_versions)), ES ? ` versiones desde ${vlab(RV.first_version)}` : ` versions since ${vlab(RV.first_version)}`),
        h("span", { class: "sep" }, " · "),
        h("span", { class: "stat" }, ES ? "primeras estimaciones contra hoy: " : "first estimates against today: ", h("a", { href: `#ind-${tracker[0]}` }, tracker[1])));
      const sig = RV.signals || [];
      const sigRows = sig.slice().reverse().map((x) => h("tr", {}, h("td", { class: "pres" }, `${fmtPeriod(x.quarters[0], "Q")}–${fmtPeriod(x.quarters[1], "Q")}`), h("td", {}, vlab(x.first_in)),
        h("td", {}, `${sg(x.then[0])}, ${sg(x.then[1])}`), h("td", {}, `${sg(x.now[0])}, ${sg(x.now[1])}`),
        h("td", {}, x.survived === null ? (ES ? "sin dato posterior" : "not yet tested") : x.survived ? (ES ? "sí" : "yes") : (ES ? "no" : "no"))));
      const surv = sig.filter((x) => x.survived === true).length, done = sig.filter((x) => x.survived !== null).length;
      const sigBlock = sig.length ? [h("p", { class: "summary-line stats-line no-tr" }, h("span", { class: "stat" },
          ES ? "Dos trimestres de caída en tiempo real: " : "Two quarters of decline in real time: ", h("b", {}, `${surv} ${ES ? "de" : "of"} ${done}`),
          ES ? " señales siguen mostrando dos caídas con los datos actuales" : " signals still show two declines in today's data")),
        h("div", { class: "table-scroll" }, h("table", { class: "data" },
          h("thead", {}, h("tr", {}, ...(ES ? ["Trimestres", "Primera vez en", "Variación entonces", "Variación ahora", "¿Siguen cayendo?"] : ["Quarters", "First shown in", "Growth then", "Growth now", "Still both down?"]).map((x) => h("th", {}, x)))),
          h("tbody", {}, sigRows)))] : [];
      const note = h("p", { class: "chips-note" }, ES
        ? `Líneas grises (puntos en los gráficos de variación): versiones anteriores de la serie desestacionalizada, más claras cuanto más viejas. ${Q ? "Versiones: cada publicación trimestral del PIB desde septiembre de 2016." : "Versiones: el cuadro 2 de cada informe del EMAE desde agosto de 2016 (unos tres años de la serie en cada uno)."} Señal en tiempo real: una publicación cuyos dos últimos trimestres completos caen${Q ? "" : " (promedios trimestrales del índice desestacionalizado)"}. La desestacionalización se reestima en cada publicación, así que una versión nueva cambia también períodos viejos.`
        : `Grey lines (dots on growth charts): earlier versions of the seasonally adjusted series, lighter the older. ${Q ? "Versions: every quarterly GDP release since September 2016." : "Versions: Table 2 of every EMAE report since August 2016 (about three years of the series in each)."} Real-time signal: a release whose last two complete quarters both fall${Q ? "" : " (quarterly averages of the seasonally adjusted index)"}. The seasonal adjustment is re-estimated with each release, so a new version also changes older periods.`);
      const open = revEl.querySelector("details") && revEl.querySelector("details").open;
      const det = h("details", { class: "rr-table term-stats" }, h("summary", {}, ES ? "Ver las señales en tiempo real" : "Show the real-time signals"), ...sigBlock, note);
      if (open) det.open = true;
      revEl.replaceChildren(lead, det);
    }
    function revisionTraces(bars) {
      if (!RV || !state.revisions || state.variant !== RVK || state.transform === "share") return [];
      const vs = RV.versions.slice(0, -1), n = vs.length;
      const start = viewStart(ind, state.range);
      return vs.map((ver, k) => {
        let y = transform(ind.dates, ver.values, state.transform, ind.measure, ind.frequency);
        const bm = baseMonth();
        if (bm) { const bi = ind.dates.indexOf(bm), b = bi >= 0 ? ver.values[bi] : null; if (b) y = y.map((q) => (q === null ? null : (q / b) * 100)); }
        const ii = ind.dates.map((d, i) => i).filter((i) => (!start || ind.dates[i] >= start) && y[i] !== null);
        return { type: "scatter", mode: "lines", x: ii.map((i) => ind.dates[i]), y: ii.map((i) => y[i]), name: k === n - 1 ? (LANG === "es" ? "Versiones anteriores" : "Earlier versions") : ver.label,
          showlegend: k === n - 1, legendgroup: "versions", hoverinfo: "skip", line: { color: cssVar("--ink-3"), width: 1 }, opacity: 0.15 + 0.5 * (k + 1) / n, _light: "#85909A",
          // Over bars (growth rates), each version's values as small dots: lines would hide the bars.
          ...(bars ? { mode: "markers", marker: { color: cssVar("--ink-2"), size: 4 }, opacity: 0.35 } : {}) };
      });
    }
    // Shift some lines forward in time (registry `lag_shift`), e.g. money growth k months earlier against inflation now.
    const LSH = ind.lag_shift || null;
    state.lag = 0;
    const lagSeg = LSH ? segmented((LSH.options || [0, 6, 12]).map((k) => [String(k), k ? (LANG === "es" ? `${k} meses antes` : `${k} months earlier`) : (LANG === "es" ? "Mismo mes" : "Same month")]), "0",
      (k) => { state.lag = Number(k); lagSeg.update(k); draw(); }, "Shift") : null;
    const lagWrap = LSH ? h("div", { class: "controls" }, h("div", { class: "base-pick rr-pick" }, h("span", {}, LANG === "es" ? "Crecimiento del dinero:" : "Money growth:"), lagSeg)) : null;
    const RR = ind.recession_rule || null;
    state.rr = "off";
    const RQ = ind.frequency === "Q";   // quarterly data (GDP): quarters as published, no rolling version
    const rrSeg = RR ? segmented(RQ ? [["off", "Off"], ["calendar", "On"]] : [["off", "Off"], ["calendar", "Calendar quarters"], ["rolling", "Monthly rolling"]], "off",
      (k) => { state.rr = k; rrSeg.update(k); draw(); }, "Two quarters of decline") : null;
    const rrWrap = RR ? h("div", { class: "base-pick rr-pick" }, h("span", {}, "Two-quarter declines:"), rrSeg) : null;
    const rrKey = RR ? h("p", { class: "band-key rr-key", hidden: true }) : null;
    const rrStatsEl = RR ? h("div", { class: "rr-stats", hidden: true }) : null;
    // Each spell's length and depth: the fall of the quarterly average (months t-2..t) from the quarter
    // just before the spell to the lowest quarter inside it (calendar: quarters; rolling: every month).
    function spellStats(mode, spells) {
      const v = ind.variants[RR.variant || "sa"].values, D = ind.dates;
      const at = new Map(D.map((d, i) => [d, v[i]]));
      const A = RQ ? (m) => { const x = at.get(quarterOf(m)); return x === null || x === undefined ? null : x; }
        : (m) => { const xs = [0, 1, 2].map((k) => at.get(addMonths(m, -k))); return xs.some((x) => x === null || x === undefined) ? null : (xs[0] + xs[1] + xs[2]) / 3; };
      let lastFull = null;
      if (RQ) { for (let i = D.length - 1; i >= 0; i--) if (v[i] !== null && v[i] !== undefined) { lastFull = addMonths(D[i], 2); break; } }
      else for (let i = D.length - 1; i >= 0; i--) if (A(D[i]) !== null && (mode !== "calendar" || Number(D[i].slice(5, 7)) % 3 === 0)) { lastFull = D[i]; break; }
      return spells.map((sp, n) => {
        const months = monthIndex(sp.end) - monthIndex(sp.start) + 1;
        const next = spells[n + 1] || null;
        const base = A(addMonths(sp.start, -1));
        let trough = null, troughAt = null;
        for (let m = addMonths(sp.start, 2); m <= sp.end; m = addMonths(m, mode === "calendar" ? 3 : 1)) {
          const a = A(m);
          if (a !== null && (trough === null || a < trough)) { trough = a; troughAt = m; }
        }
        // Recovery: the first quarter after the trough (calendar quarters; rolling: any month's quarter) whose
        // average is back at the quarter before the spell; cut off by the next spell or the end of the data.
        let back = null, cut = null;
        if (troughAt && base) {
          for (let m = addMonths(troughAt, mode === "calendar" ? 3 : 1); lastFull && m <= lastFull; m = addMonths(m, mode === "calendar" ? 3 : 1)) {
            if (next && addMonths(next.start, 2) <= m && A(m) < base) { cut = next.start; break; }
            const a = A(m);
            if (a !== null && a >= base) { back = m; break; }
          }
        }
        const recMonths = back ? monthIndex(back) - monthIndex(troughAt) : null;
        return { ...sp, months, quarters: months / 3, depth: base && trough !== null ? (trough / base - 1) * 100 : null, troughAt, ongoing: sp.end === lastFull,
          back, recMonths, cut };
      });
    }
    function drawSpellStats(mode, spells) {
      const ES = LANG === "es", cal = mode === "calendar";
      const st = spellStats(mode, spells);
      const done = st.filter((x) => !x.ongoing), cur = st.find((x) => x.ongoing);
      const len = (x) => (cal ? `${x.quarters} ${ES ? (x.quarters === 1 ? "trimestre" : "trimestres") : (x.quarters === 1 ? "quarter" : "quarters")}` : `${x.months} ${ES ? (x.months === 1 ? "mes" : "meses") : (x.months === 1 ? "month" : "months")}`);
      const per = (x) => (cal ? `${fmtPeriod(x.start, "Q")}–${fmtPeriod(x.end, "Q")}` : x.start === x.end ? fmtShortMonth(x.start) : `${fmtShortMonth(x.start)}–${fmtShortMonth(x.end)}`);
      const dep = (x) => (x.depth === null ? "–" : `${x.depth < 0 ? "−" : "+"}${fx(Math.abs(x.depth), 1)}%`);
      if (!st.length) { rrStatsEl.replaceChildren(); rrStatsEl.hidden = true; return; }
      const first = ind.dates.find((d, i) => ind.variants[RR.variant || "sa"].values[i] !== null);
      const total = monthIndex(ind.dates[ind.dates.length - 1]) - monthIndex(first) + 1;
      const inRec = st.reduce((a, x) => a + x.months, 0);
      // The extreme spells; a tie lists every spell sharing the extreme value.
      const by = (f, sgn) => { const xs = done.filter((x) => f(x) !== null).sort((p, q) => sgn * (f(p) - f(q))); return xs.length ? xs.filter((x) => Math.abs(f(x) - f(xs[0])) < 1e-9) : []; };
      const longest = by((x) => x.months, -1), shortest = by((x) => x.months, 1), deepest = by((x) => x.depth, 1), mildest = by((x) => x.depth, -1);
      const med = (() => { const m = done.map((x) => x.months).sort((p, q) => p - q); if (!m.length) return null; const k = m.length >> 1; return m.length % 2 ? m[k] : (m[k - 1] + m[k]) / 2; })();
      const medTxt = med === null ? "–" : cal ? `${fx(med / 3, med % 3 ? 1 : 0)} ${ES ? "trimestres" : "quarters"}` : `${fx(med, med % 1 ? 1 : 0)} ${ES ? "meses" : "months"}`;
      const qm = (k) => (cal ? `${k / 3} ${ES ? (k === 3 ? "trimestre" : "trimestres") : (k === 3 ? "quarter" : "quarters")}` : `${k} ${ES ? (k === 1 ? "mes" : "meses") : (k === 1 ? "month" : "months")}`);
      const pq = (iso) => (cal ? fmtPeriod(addMonths(iso, -2), "Q") : `${fmtShortMonth(addMonths(iso, -2))}–${fmtShortMonth(iso)}`);
      const recTxt = (x) => (x.ongoing ? "–" : x.back ? (ES ? `${pq(x.back)}, ${qm(x.recMonths)} después del piso` : `${pq(x.back)}, ${qm(x.recMonths)} after the low`)
        : x.cut ? (ES ? `no antes del episodio siguiente (${cal ? fmtPeriod(x.cut, "Q") : fmtShortMonth(x.cut)})` : `not before the next spell (${cal ? fmtPeriod(x.cut, "Q") : fmtShortMonth(x.cut)})`)
        : (ES ? "todavía no" : "not yet"));
      const recs = done.filter((x) => x.back).map((x) => x.recMonths).sort((p, q) => p - q);
      const recMed = recs.length ? (recs.length % 2 ? recs[recs.length >> 1] : (recs[(recs.length >> 1) - 1] + recs[recs.length >> 1]) / 2) : null;
      const notBack = done.filter((x) => !x.back).length;
      const item = (label, xs) => (!xs.length ? null : xs.length === 1 ? h("span", { class: "stat" }, `${label}: `, h("b", {}, per(xs[0])), ` (${len(xs[0])}, ${dep(xs[0])})`)
        : h("span", { class: "stat" }, `${label}: `, h("b", {}, label.match(/prof|leve|deep|mild/) ? dep(xs[0]) : len(xs[0])), ` (${xs.length} ${ES ? "episodios" : "spells"}: ${xs.map(per).join(", ")})`));
      const parts = [
        h("span", { class: "stat" }, h("b", {}, String(st.length)), ES ? ` episodios desde ${fmtShortMonth(first)}` : ` spells since ${fmtShortMonth(first)}`,
          ES ? `; ${fx(inRec / total * 100, 0)}% de los meses` : `; ${fx(inRec / total * 100, 0)}% of the months`),
        h("span", { class: "stat" }, ES ? "duración mediana: " : "median length: ", h("b", {}, medTxt)),
        item(ES ? "el más largo" : "longest", longest), item(ES ? "el más corto" : "shortest", shortest),
        item(ES ? "el más profundo" : "deepest", deepest), item(ES ? "el más leve" : "mildest", mildest),
        h("span", { class: "stat" }, ES ? "vuelta al nivel previo: " : "back to the pre-spell level: ", h("b", {}, `${done.length - notBack} ${ES ? "de" : "of"} ${done.length}`),
          recMed !== null ? (ES ? `, en una mediana de ${cal ? fx(recMed / 3, recMed % 3 ? 1 : 0) + " trimestres" : fx(recMed, recMed % 1 ? 1 : 0) + " meses"} desde el piso` : `, a median ${cal ? fx(recMed / 3, recMed % 3 ? 1 : 0) + " quarters" : fx(recMed, recMed % 1 ? 1 : 0) + " months"} after the low`) : "",
          notBack ? (ES ? `; ${notBack} no se recuperaron antes del episodio siguiente o todavía no` : `; ${notBack} not before the next spell or not yet`) : ""),
        cur ? h("span", { class: "stat" }, ES ? "en curso: " : "under way: ", h("b", {}, `${ES ? "desde" : "since"} ${cal ? fmtPeriod(cur.start, "Q") : fmtShortMonth(cur.start)}`), ` (${len(cur)} ${ES ? "hasta ahora" : "so far"}, ${dep(cur)})`) : null,
      ].filter(Boolean);
      const line = h("p", { class: "summary-line stats-line no-tr" }, ...parts.flatMap((p, i) => (i ? [h("span", { class: "sep" }, " · "), p] : [p])));
      const rows = st.slice().reverse().map((x) => h("tr", {}, h("td", {}, per(x) + (x.ongoing ? (ES ? " (en curso)" : " (under way)") : "")), h("td", {}, len(x)), h("td", {}, dep(x)),
        h("td", {}, x.troughAt ? (cal ? fmtPeriod(addMonths(x.troughAt, -2), "Q") : `${fmtShortMonth(addMonths(x.troughAt, -2))}–${fmtShortMonth(x.troughAt)}`) : "–"),
        h("td", {}, recTxt(x))));
      const tbl = h("details", { class: "rr-table" }, h("summary", {}, ES ? "Ver todos los episodios" : "Show every spell"),
        h("div", { class: "table-scroll" }, h("table", { class: "data" },
          h("thead", {}, h("tr", {}, ...(ES ? ["Episodio", "Duración", "Caída", "Trimestre más bajo", "Vuelta al nivel previo"] : ["Spell", "Length", "Fall", "Lowest quarter", "Back to the pre-spell level"]).map((x) => h("th", {}, x)))),
          h("tbody", {}, rows))),
        h("p", { class: "chips-note no-tr" }, ES
          ? (RQ ? "Caída: del PIB desestacionalizado en el trimestre anterior al episodio al trimestre más bajo dentro de él. Vuelta al nivel previo: el primer trimestre después del piso que vuelve al nivel del trimestre anterior al episodio (o no, si antes empieza el episodio siguiente). Todos los episodios desde el comienzo de la serie; el episodio en curso no entra en los extremos." : "") || "Caída: del promedio trimestral del EMAE desestacionalizado en el trimestre anterior al episodio al trimestre más bajo dentro de él. Vuelta al nivel previo: el primer trimestre después del piso cuyo promedio vuelve al del trimestre anterior al episodio (o no, si antes empieza el episodio siguiente). Todos los episodios desde el comienzo de la serie, cualquiera sea el período que muestre el gráfico; el episodio en curso no entra en los extremos."
          : RQ ? "Fall: from seasonally adjusted GDP in the quarter before the spell to the lowest quarter inside it. Back to the pre-spell level: the first quarter after the low back at the level of the quarter before the spell (or not, if the next spell starts first). Every spell since the series begins; the spell under way is left out of the extremes."
          : "Fall: from the seasonally adjusted EMAE's quarterly average in the quarter before the spell to the lowest quarter inside it. Back to the pre-spell level: the first quarter after the low whose average is back at the quarter before the spell (or not, if the next spell starts first). Every spell since the series begins, whatever range the chart shows; the spell under way is left out of the extremes."));
      const open = rrStatsEl.querySelector("details") && rrStatsEl.querySelector("details").open;
      if (open) tbl.open = true;
      rrStatsEl.replaceChildren(line, tbl);
      rrStatsEl.hidden = false;
    }
    function recessionSpells(mode) {
      const v = ind.variants[RR.variant || "sa"].values, D = ind.dates;
      const at = new Map(D.map((d, i) => [d, v[i]]));
      const spells = [];   // [{start, end (last month), q: [growth...]}]
      if (mode === "calendar") {
        const Q = [];
        if (RQ) D.forEach((d, i) => { if (v[i] !== null && v[i] !== undefined) Q.push({ start: d, avg: v[i] }); });
        else for (let i = 0; i < D.length; i++) {
          const m = Number(D[i].slice(5, 7));
          if (m % 3 !== 1) continue;
          const xs = [0, 1, 2].map((k) => at.get(addMonths(D[i], k)));
          if (xs.some((x) => x === null || x === undefined)) continue;
          Q.push({ start: D[i], avg: (xs[0] + xs[1] + xs[2]) / 3 });
        }
        let run = [];
        const close = () => { if (run.length >= 2) spells.push({ start: run[0].start, end: addMonths(run[run.length - 1].start, 2), g: run.map((r) => r.g), n: run.length }); run = []; };
        for (let k = 1; k < Q.length; k++) {
          if (addMonths(Q[k - 1].start, 3) !== Q[k].start) { close(); continue; }
          const g = (Q[k].avg / Q[k - 1].avg - 1) * 100;
          if (g < 0) run.push({ start: Q[k].start, g }); else close();
        }
        close();
        return { spells, lastQ: Q.length ? Q[Q.length - 1].start : null };
      }
      // Rolling: at each month t, the quarter ending in t (t-2..t) against the quarter before (t-5..t-3),
      // and that quarter against the one before it; when both fall, the six months t-5..t are shaded.
      const A = D.map((d, i) => { const xs = [0, 1, 2].map((k) => at.get(addMonths(d, -k))); return xs.some((x) => x === null || x === undefined) ? null : (xs[0] + xs[1] + xs[2]) / 3; });
      const g = D.map((d, i) => { const j = D.indexOf(addMonths(d, -3)); return j < 0 || A[i] === null || A[j] === null ? null : (A[i] / A[j] - 1) * 100; });
      const on = new Set();
      D.forEach((d, i) => { const j = D.indexOf(addMonths(d, -3)); if (j >= 0 && g[i] !== null && g[j] !== null && g[i] < 0 && g[j] < 0) for (let k = 0; k < 6; k++) on.add(addMonths(d, -k)); });
      const months = [...on].sort();
      months.forEach((m) => { const last = spells[spells.length - 1]; if (last && addMonths(last.end, 1) === m) last.end = m; else spells.push({ start: m, end: m }); });
      return { spells };
    }
    const realSeg = realSwitch(ind, () => draw());
    const remBtn = ind.forecast && ind.forecast.items && ind.forecast.items.length ? h("button", { class: "btn toggle", type: "button", "aria-pressed": "true",
      title: "Show or hide the expectations of the BCRA's survey of analysts (REM)", onclick: () => { state.rem = !state.rem; draw(); } }, "REM expectations") : null;
    // Presidential handovers as dotted lines, names in the party's color (term_marks), off by default.
    const marksBtn = PRESIDENCIES.length && ind.term_marks ? h("button", { class: "btn toggle", type: "button", "aria-pressed": "false",
      title: "Mark each change of president on the chart", onclick: () => { state.marks = !state.marks; draw(); } }, "Presidential terms") : null;
    const presBtn = PRESIDENCIES.length && !ind.plain_level && !ind.no_presidency ? h("button", { class: "btn toggle", type: "button", "aria-pressed": "false", onclick: () => { state.byPres = !state.byPres; draw(); } }, "By presidency") : null;
    let table;
    // Presidency colors on the emphasized line: always on, or (term_toggle) off by default with a button.
    let termOn = ind.term_colored && !ind.term_toggle;
    const TC = () => ind.term_colored && termOn;
    const termBtn = ind.term_colored && ind.term_toggle ? h("button", { class: "btn toggle", type: "button", "aria-pressed": "false",
      title: "Color Argentina's line by presidency", onclick: () => setTerm(!termOn) }, "Color by president") : null;
    const setTerm = (on) => { termOn = on; if (termBtn) termBtn.setAttribute("aria-pressed", String(on)); termKeyEl.replaceChildren(...[termKey()].filter(Boolean)); draw(); };
    // Party key for a line colored by presidency.
    function termKey() {
      if (!TC()) return null;
      const seen = new Map(); PRESIDENCIES.forEach((p) => { if (!seen.has(p.party)) seen.set(p.party, p); });
      return h("p", { class: "band-key term-key" },
        h("span", {}, h("span", { class: "band-sw", style: `background:${cssVar("--ink")}` }), "Before December 1983"),
        [...seen.values()].map((p) => h("span", {}, h("span", { class: "band-sw", style: `background:${termColor(p)}` }), (PARTY_COLORS[p.party] || {}).label || p.party)));
    }
    const termKeyEl = h("div", { class: "term-key-wrap" }, termKey());
    // Chips: add or remove overlay series (e.g. comparison countries); the default series always stays.
    const chipButtons = {};
    const chipRow = ind.overlay && ind.overlay_default ? h("div", { class: "chip-row", role: "group", "aria-label": "Series shown" },
      h("span", { class: "chip-label" }, "Show:"),
      lineKeys.filter((k) => k !== ind.default.variant).map((k) => (chipButtons[k] = h("button", { type: "button", class: "chip", "aria-pressed": String(state.shown.has(k)),
        onclick: () => { state.shown.has(k) ? state.shown.delete(k) : state.shown.add(k); chipButtons[k].setAttribute("aria-pressed", String(state.shown.has(k))); draw(); } }, ind.variants[k].label)))) : null;

    function baseMonth() {
      if (state.transform !== "level" || state.base === "published") return null;
      if (state.base === "custom") return state.customBase;
      const p = PRESIDENCIES.find((q) => `term:${q.id}` === state.base);
      return p ? termWindow(p, ind.frequency, handoverOf(ind)).base : null;
    }

    // Full transformed (and rebased) series for a variant, plus its label/units.
    function series(variantKey) {
      const v = ind.variants[variantKey];
      let y = transform(ind.dates, v.values, state.transform, ind.measure, ind.frequency);
      // A derived series bridged over a gap has no meaningful change across it.
      const gaps = ind.derived && ind.derived.gaps && ind.derived.gaps[variantKey];
      if (gaps && state.transform !== "level") {
        const spans = gaps.map(([a, b]) => [monthIndex(a), monthIndex(b)]);
        y = y.map((q, i) => { const m = monthIndex(ind.dates[i]), lag = lagOf(state.transform, ind.dates[i], ind.frequency); return spans.some(([a, b]) => a <= m && b > m - lag) ? null : q; });
      }
      const bm = isRate ? null : baseMonth();
      let units = unitsOf(ind), rebased = false;
      if (bm) {
        let bi = ind.dates.indexOf(bm);
        // Daily data: the last observation on or before the base date.
        if (bi < 0 && ind.frequency === "D") bi = lastOnOrBefore(ind.dates.map(isoMs), isoMs(bm));
        const b = bi >= 0 ? v.values[bi] : null;
        if (b) { y = y.map((q) => (q === null ? null : (q / b) * 100)); units = `Index, ${fmtPeriod(bm, ind.frequency)} = 100`; rebased = true; }
      }
      return { v, y, units, rebased };
    }

    function visibleIdx(y) {
      const start = viewStart(ind, state.range);
      return ind.dates.map((d, i) => i).filter((i) => (!start || ind.dates[i] >= start) && y[i] !== null);
    }
    const isLog = () => ind.log_level && state.transform === "level";
    const yFmt = () => (isLog() ? ".4~g" : ",.1f");
    // Annotations on a log axis are placed in log10 units (shapes take data values).
    const annY = (v) => (isLog() ? Math.log10(v) : v);

    // Shaded periods (e.g. the INDEC intervention), clipped to the visible range.
    function bandShapes(x) {
      const shapes = [], annotations = [];
      if ((ind.term_shading ? !state.byPres : shadedPres()) && x.length) {
        // Presidential terms behind annual series: a light band in the party's color, labelled at the top.
        const x0 = x[0], x1 = addMonths(x[x.length - 1], ind.frequency === "Y" ? 12 : ind.frequency === "Q" ? 3 : 1);
        PRESIDENCIES.forEach((p, n) => {
          const a = p.start, b = p.end || x1;
          if (b <= x0 || a >= x1) return;
          shapes.push({ type: "rect", xref: "x", yref: "paper", x0: a < x0 ? x0 : a, x1: b > x1 ? x1 : b, y0: 0, y1: 1, layer: "below",
            fillcolor: termColor(p), opacity: 0.13, line: { width: 0 }, _lightFill: termLight(p) });
          annotations.push({ xref: "x", yref: "paper", x: a < x0 ? x0 : a, y: 1, xanchor: "left", yanchor: "top", showarrow: false, textangle: -90,
            text: p.short, font: { size: 9, color: cssVar("--ink-3") } });
        });
      }
      if (ind.term_marks && state.marks && x.length) {
        // A dotted line at each handover inside the range; each name at the top, in its party's color.
        const x0 = x[0], x1 = x[x.length - 1];
        PRESIDENCIES.forEach((p) => {
          const b = p.end || "9999";
          if (b <= x0 || p.start > x1) return;
          const at = p.start < x0 ? x0 : p.start;
          if (p.start > x0) shapes.push({ type: "line", xref: "x", yref: "paper", x0: p.start, x1: p.start, y0: 0, y1: 1, layer: "below",
            line: { color: termColor(p), width: 1.4, dash: "dot", _light: termLight(p) } });
          annotations.push({ xref: "x", yref: "paper", x: at, y: 1, xanchor: "left", yanchor: "top", xshift: 4, showarrow: false,
            text: `<b>${p.short}</b>`, font: { size: 11, color: termColor(p) }, _termLabel: true, _lightColor: termLight(p) });
        });
      }
      const BANDS = curBands();
      if (!BANDS || !x.length) return { shapes, annotations };
      const x0 = x[0], x1 = x[x.length - 1];
      for (const b of BANDS) {
        const end = addMonths(b.end || x1, 1);
        if (end <= x0 || b.start > x1) continue;
        const s0 = b.start < x0 ? x0 : b.start;
        shapes.push(b.style === "outline"
          ? { type: "rect", xref: "x", yref: "paper", x0: s0, x1: end, y0: 0, y1: 1, layer: "below",
              fillcolor: "rgba(0,0,0,0)", line: { width: 1.2, dash: "dot", color: cssVar("--ink-3"), _light: "#85909A" } }
          : { type: "rect", xref: "x", yref: "paper", x0: s0, x1: end, y0: 0, y1: 1, layer: "below",
              fillcolor: cssVar("--band"), _lightFill: "rgba(54, 69, 79, 0.07)", line: { width: 0 } });
        if (b.label) annotations.push({ xref: "x", yref: "paper", x: s0, y: 1, xanchor: "left", yanchor: "top", showarrow: false,
          text: b.label, font: { size: 11, color: cssVar("--ink-3") } });
      }
      return { shapes, annotations };
    }

    // Key for shaded periods: shaded = one kind of period, dotted outline = another.
    // Recession measures (registry: the recession card): which one shades the chart, and how they compare.
    const MT = ind.methods || null;
    state.meth = "bb";
    function curBands() {
      if (!MT || state.meth === "bb") return ind.bands;
      return MT.spells[state.meth].map((sp, k) => ({ start: sp.start, end: sp.end, ...(k === 0 ? { key: tr(MT.labels[state.meth]) } : {}) }));
    }
    const keyOf = () => { const B = curBands(); return B && B.some((b) => b.key) ? B.filter((b) => b.key).map((b) =>
      h("span", {}, h("span", { class: "band-sw" + (b.style === "outline" ? " outline" : "") }), b.key)) : []; };
    const bandKey = ind.bands && ind.bands.some((b) => b.key) ? h("p", { class: "band-key" }, keyOf()) : null;
    const methSeg = MT ? segmented([["bb", "Turning points"], ["calendar", "Two quarters (calendar)"], ["rolling", "Two quarters (monthly rolling)"], ["markov", "Probability > 50%"]], "bb",
      (k) => { state.meth = k; methSeg.update(k); if (bandKey) bandKey.replaceChildren(...keyOf()); draw(); }, "Recession shading") : null;
    const methWrap = MT ? h("div", { class: "controls" }, h("div", { class: "base-pick rr-pick" }, h("span", {}, "Shade:"), methSeg)) : null;
    function methTable() {
      if (!MT || !MT.table) return null;
      const ES = LANG === "es", f1 = (v) => (v === null || v === undefined ? "–" : `${fx(v, 0)}%`);
      const lead = (v) => (v === null || v === undefined ? "–" : v === 0 ? (ES ? "mismo mes" : "same month") : `${v > 0 ? "+" : "−"}${fx(Math.abs(v), v % 1 ? 1 : 0)} ${ES ? "meses" : "months"}`);
      const rows = MT.table.map((r) => h("tr", {}, h("td", { class: "pres" }, tr(r.label)), h("td", {}, String(r.spells)), h("td", {}, f1(r.share)),
        h("td", {}, r.key === "bb" ? "–" : f1(r.agree)), h("td", {}, r.key === "bb" ? "–" : `${r.dated_found} ${ES ? "de" : "of"} ${r.dated_total}`),
        h("td", {}, r.key === "bb" ? "–" : lead(r.median_start)), h("td", {}, r.key === "bb" ? "–" : String(r.other_spells)),
        h("td", {}, r.now ? `${ES ? "sí, desde" : "yes, since"} ${fmtShortMonth(r.now)}` : (ES ? "no" : "no"))));
      const head = ES ? ["Medida", "Episodios", "Meses en recesión", "Coincide", "Detecta fechadas", "Inicio (mediana)", "Otros episodios", "¿Ahora?"]
        : ["Measure", "Spells", "Months in recession", "Agrees", "Finds dated", "Starts (median)", "Other spells", "Now?"];
      return h("details", { class: "rr-table term-stats" }, h("summary", {}, ES ? "Cómo se comparan las cuatro medidas" : "How the four measures compare"),
        h("div", { class: "table-scroll" }, h("table", { class: "data" }, h("thead", {}, h("tr", {}, head.map((x) => h("th", {}, x)))), h("tbody", {}, rows))),
        h("p", { class: "chips-note" }, ES
          ? `Meses de ${fmtShortMonth(MT.sample[0])} a ${fmtShortMonth(MT.sample[1])} (los puntos de giro necesitan seis meses después de un giro para fecharlo). Coincide: proporción de meses clasificados igual que con los puntos de giro. Detecta fechadas: recesiones fechadas con las que se superpone. Inicio: meses desde el inicio fechado hasta el propio (+ después, − antes). Otros episodios: los que no se superponen con ninguna recesión fechada. La probabilidad es la estimación con toda la muestra, que usa datos posteriores a cada mes: su inicio frente al fechado es retrospectivo, no una señal en tiempo real (la versión en tiempo real está en el gráfico). "Episodios" no incluye uno en curso.`
          : `Months from ${fmtShortMonth(MT.sample[0])} to ${fmtShortMonth(MT.sample[1])} (turning points need six months after a turn to date it). Agrees: share of months classified the same way as by the turning points. Finds dated: dated recessions it overlaps. Starts: months from the dated start to its own (+ later, − earlier). Other spells: spells that overlap no dated recession. The probability is the full-sample estimate, which uses data after each month: its start against the dated start is hindsight, not a real-time signal (the real-time version is on the chart). "Spells" leaves out one under way.`));
    }

    // Quarter tracker: where the quarter in progress stands.
    function trackerLine() {
      const tk = ind.derived && ind.derived.tracker;
      if (!tk) return null;
      const mName = (iso) => fmtShortMonth(iso).split(" ")[0];
      const span = tk.months.length > 1 ? `${mName(tk.months[0])}–${mName(tk.months[tk.months.length - 1])}` : mName(tk.months[0]);
      const sp = INDEX_TRANSFORMS.yoy;
      const ES = LANG === "es";
      const parts = [h("b", {}, `${fmtPeriod(tk.quarter, "Q")}${tk.complete ? "" : ES ? ` hasta ahora (${span})` : ` so far (${span})`}: `)];
      if (tk.qoq !== undefined) parts.push(ES ? `EMAE ${fmtNum(tk.qoq, sp)} t/t, desestacionalizado` : `EMAE ${fmtNum(tk.qoq, sp)} q/q, seasonally adjusted`);
      if (!tk.complete && tk.qoq_if_flat !== undefined && tk.months.length > 1) parts.push(ES
        ? ` (${fmtNum(tk.qoq_if_flat, sp)} si el resto del trimestre se mantiene en el nivel de ${mName(tk.months[tk.months.length - 1])})`
        : ` (${fmtNum(tk.qoq_if_flat, sp)} if the rest of the quarter stays at ${mName(tk.months[tk.months.length - 1])}'s level)`);
      if (tk.yoy_original !== undefined) parts.push(ES ? ` · ${fmtNum(tk.yoy_original, sp)} i.a., serie original` : ` · ${fmtNum(tk.yoy_original, sp)} y/y, original series`);
      parts.push(tk.gdp_published ? (ES ? " · El PIB del trimestre ya se publicó." : " · GDP for the quarter is published.") : (ES ? " · El PIB todavía no se publicó." : " · GDP not yet published."));
      const line = h("p", { class: "summary-line no-tr" }, ...parts);
      const B = tk.band;
      if (!B || tk.gdp_published) return line;
      const nm = tk.months.length, es = LANG === "es";
      const band = h("p", { class: "summary-line band-line no-tr" }, es
        ? `Con ${nm} ${nm === 1 ? "mes publicado" : "meses publicados"} del EMAE, la primera estimación del PIB (t/t, desestacionalizado) quedó a menos de ±${fx(B.p68, 1)} pp de la barra del EMAE en dos de cada tres trimestres desde 2016, y a menos de ±${fx(B.p90, 1)} pp en nueve de cada diez (${B.n} trimestres, con el EMAE tal como se publicaba; sin 2020). La barra de error marca el primer rango.`
        : `With ${nm} EMAE ${nm === 1 ? "month" : "months"} published, INDEC's first GDP print (q/q, seasonally adjusted) has landed within ±${fx(B.p68, 1)} pp of the EMAE bar in two quarters out of three since 2016, and within ±${fx(B.p90, 1)} pp in nine out of ten (${B.n} quarters, EMAE as published at the time; 2020 excluded). The error bar shows the first range.`);
      return h("div", {}, line, band);
    }

    // Cumulative change of each variant over fixed windows, on the levels.
    const summaryEl = h("p", { class: "summary-line", hidden: true });
    function drawSummary() {
      if (!ind.summary_windows || !ind.summary_windows.length) return;
      const keys = [ind.default.variant, ...variantKeys.filter((k) => k !== ind.default.variant)];
      const parts = ind.summary_windows.map((w) => {
        const bi = ind.dates.indexOf(w.base);
        const res = keys.map((k) => {
          const vals = ind.variants[k].values;
          let ei = w.end ? ind.dates.indexOf(w.end) : lastValid(ind.dates, vals)?.i;
          if (bi < 0 || ei === undefined || ei < 0 || !vals[bi] || vals[ei] === null) return null;
          return { k, ratio: vals[ei] / vals[bi], end: ind.dates[ei] };
        });
        if (res.some((r) => r === null)) return null;
        const label = w.end ? w.label : `${w.label} (to ${fP(res[0].end)})`;
        const items = res.map((r, i) => {
          const sw = h("span", { class: "sw" + (i ? " dashed" : "") }); sw.style.background = cssVar(SERIES_VARS[i]); sw.style.color = cssVar(SERIES_VARS[i]);
          return h("span", {}, sw, `${ind.variants[r.k].label} `, h("b", {}, fmtNum((r.ratio - 1) * 100, INDEX_TRANSFORMS.yoy)));
        });
        const gap = res.length === 2 ? (res[0].ratio / res[1].ratio - 1) * 100 : null;
        return h("span", {}, `Cumulative change, ${label}: `, ...items.flatMap((it, i) => (i ? [" · ", it] : [it])),
          gap === null ? null : h("span", { title: `${ind.variants[res[0].k].label} price level relative to ${ind.variants[res[1].k].label} at the end of the window` }, ` · price-level gap `, h("b", {}, fmtNum(gap, INDEX_TRANSFORMS.yoy))));
      }).filter(Boolean);
      summaryEl.replaceChildren(...parts.flatMap((p, i) => (i ? [h("br"), p] : [p])));
      summaryEl.hidden = !parts.length;
    }

    // Build traces; each carries _light (export color) so the PNG matches.
    function build() {
      const t = T[state.transform];
      const main = series(state.variant);
      const idx = visibleIdx(main.y);
      const x = idx.map((i) => ind.dates[i]), y = idx.map((i) => main.y[i]);
      const sfx = t.suffix;
      const traces = [], shapes = [], annotations = [];

      if (state.transform === "share" && ind.composition) {
        // Composition: each component's share of their sum, stacked to 100.
        const parts = ind.composition;
        const start = viewStart(ind, state.range);
        const ii = ind.dates.map((d, i) => i).filter((i) => (!start || ind.dates[i] >= start) && parts.every((k) => ind.variants[k].values[i] !== null));
        const xs = ii.map((i) => ind.dates[i]);
        const tot = ii.map((i) => parts.reduce((a, k) => a + ind.variants[k].values[i], 0));
        parts.forEach((k, n) => {
          const slot = Math.min(n + 1, SERIES_VARS.length - 1);
          traces.push({ type: "bar", x: xs, y: ii.map((i, j) => (tot[j] ? (ind.variants[k].values[i] / tot[j]) * 100 : null)),
            name: ind.variants[k].label, marker: { color: cssVar(SERIES_VARS[slot]) }, _slot: slot,
            hovertemplate: `%{x|${DF}}: <b>%{y:,.1f}%</b><extra>${ind.variants[k].label}</extra>` });
        });
        return { traces, shapes: [], annotations: [], main, t, x: xs, y: traces.length ? traces[0].y : [] };
      }
      // The latest REM survey's expected path, after the last observation: dashed median and a
      // 25th-75th percentile band. Drawn in every view, the presidency views included.
      const addForecast = (keys, FAN) => {
        const FC = ind.forecast;
        if (FC && state.rem && !state.yearly && !ind._real) FC.items.forEach((f) => {
          if ((f.transform || "level") !== state.transform || !keys.includes(f.variant)) return;
          const sv = f.variant === state.variant ? main : series(f.variant);
          if (sv.rebased) return;
          let li = sv.y.length - 1;
          while (li >= 0 && (sv.y[li] === null || sv.y[li] === undefined)) li--;
          if (li < 0) return;
          const d0 = ind.dates[li];
          const at = (iso) => (ind.frequency === "D" ? iso.slice(0, 8) + "15" : iso);
          const pts = f.points.filter((q) => at(q.date) > d0 && q.med !== null);
          if (!pts.length) return;
          const xs = [d0, ...pts.map((q) => at(q.date))];
          const pos = keys.filter((q) => !(FAN && (q === FAN.lo || q === FAN.hi))).indexOf(f.variant);
          const color = ind.emphasis === f.variant ? cssVar("--ink") : cssVar(SERIES_VARS[Math.max(0, pos) % SERIES_VARS.length]);
          const light = ind.emphasis === f.variant ? "#36454F" : undefined;
          const vl = ind.variants[f.variant].label;
          const lab = keys.length > 1 && !f.label.toLowerCase().includes(vl.toLowerCase()) ? `${f.label}, ${vl.toLowerCase()}` : f.label;
          if (pts.some((q) => q.p25 !== null && q.p75 !== null)) {
            traces.push(
              { type: "scatter", mode: "lines", x: xs, y: [sv.y[li], ...pts.map((q) => q.p25)], line: { width: 0 }, showlegend: false, hoverinfo: "skip", legendgroup: `rem-${f.variant}` },
              { type: "scatter", mode: "lines", x: xs, y: [sv.y[li], ...pts.map((q) => q.p75)], fill: "tonexty", fillcolor: alpha(color, 0.2), line: { width: 0 },
                showlegend: false, hoverinfo: "skip", legendgroup: `rem-${f.variant}`, _lightFill: alpha(light || ["#B87333", "#5B9BD5", "#87A96B", "#8E7AB5", "#C9A227", "#C96B7E", "#3E9C9A", "#6C7A89"][Math.max(0, pos) % 8], 0.2) });
          }
          traces.push({ type: "scatter", mode: "lines+markers", x: xs, y: [sv.y[li], ...pts.map((q) => q.med)], name: lab, legendgroup: `rem-${f.variant}`,
            line: { color, width: 2, dash: "dash" }, marker: { size: [0, ...pts.map(() => 5)], color }, _light: light, _slot: light ? undefined : Math.max(0, pos) % SERIES_VARS.length,
            customdata: [null, ...pts.map((q) => [q.p25, q.p75])],
            hovertemplate: `%{x|${ind.frequency === "Q" ? "Q%q %Y" : "%b %Y"}}: <b>%{y:${yFmt()}}${sfx}</b> expected (middle half %{customdata[0]:.1f}–%{customdata[1]:.1f})<extra>REM</extra>` });
          state._fcNote = `Dashed: expected in the BCRA's REM survey of ${fmtMonth(FC.survey)} (median; band: middle half of forecasters).`;
        });
      };
      if (ind.level_bars && state.transform === "level") {
        // Bars on the level, coloured by sign (registry `level_bars`; e.g. inflation surprises).
        traces.push({ type: "bar", x, y, name: main.v.label,
          marker: { color: y.map((q) => (q > 0 ? cssVar("--accent") : cssVar("--ink-2"))) }, _lightColors: y.map((q) => (q > 0 ? "#B87333" : "#36454F")),
          hovertemplate: `%{x|${DF}}: <b>%{y:+,.1f} pp</b><extra>${main.v.label}</extra>` });
      } else if (!colorPres()) {
        const keys = overlayKeys();
        const start = viewStart(ind, state.range);
        const FAN = ind.fan || null;
        // Faint dashed original series behind a seasonally adjusted / trend view, as context (as in the presidency view).
        if (!ind.overlay && state.variant !== "original" && ind.variants.original && state.transform !== "mom") {
          const o = series("original");
          traces.push({ type: "scatter", mode: "lines", x: idx.map((i) => ind.dates[i]), y: idx.map((i) => o.y[i]), name: `${o.v.label} (not seasonally adjusted)`,
            line: { color: cssVar("--ink-3"), width: 1.2, dash: "dash" }, opacity: 0.6, _light: "#85909A", connectgaps: false,
            hovertemplate: `%{x|${DF}}: %{y:${yFmt()}}${sfx}<extra>${o.v.label}</extra>` });
        }
        // Overlays run to the latest observation among the shown series, not only the main one's
        // (e.g. the UCA's poverty survey, out before INDEC's semester).
        const xEnd = ind.overlay ? keys.reduce((e, k) => {
          const yk = (k === state.variant ? main : series(k)).y;
          for (let i = yk.length - 1; i >= 0; i--) if (yk[i] !== null && yk[i] !== undefined) return ind.dates[i] > e ? ind.dates[i] : e;
          return e;
        }, x.length ? x[x.length - 1] : "") : null;
        keys.forEach((k, slot) => {
          if (FAN && (k === FAN.lo || k === FAN.hi)) return;   // drawn as a band below
          const s = k === state.variant ? main : series(k);
          // Overlays keep empty months in range so a gap in one series shows as a gap.
          // (Daily overlays drop each series' empty days, since sources keep different calendars.)
          const ii = ind.overlay ? ind.dates.map((d, i) => i).filter((i) => (!start || ind.dates[i] >= start) && (!xEnd || ind.dates[i] <= xEnd) && (!["D", "S", "Y"].includes(ind.frequency) || s.y[i] !== null)) : idx;
          let xx = ii.map((i) => ind.dates[i]), yy = ii.map((i) => s.y[i]);
          const shifted = LSH && state.lag && LSH.variants.includes(k);
          if (shifted) xx = xx.map((d) => addMonths(d, state.lag));
          if (ind.frequency === "D") [xx, yy] = breakGaps(xx, yy);
          if (ind.frequency === "S") [xx, yy] = breakGaps(xx, yy, 400);
          if (ind.frequency === "Y" && ind.break_gaps) [xx, yy] = breakGaps(xx, yy, 400);   // e.g. no legislature under military rule
          // With chips, each series keeps the color of its place in the full list, so adding one does not recolor the rest.
          const cslot = ind.overlay_default ? lineKeys.filter((q) => q !== ind.emphasis && !(ind.muted || []).includes(q)).indexOf(k) : slot;
          const LS = (ind.line_styles || {})[k];
          const color = cssVar(SERIES_VARS[Math.max(0, LS && LS.slot !== undefined ? LS.slot : cslot) % SERIES_VARS.length]);
          const vlabel = shifted ? `${s.v.label} (${LANG === "es" ? `${state.lag} meses antes` : `${state.lag} months earlier`})` : s.v.label;
          const hover = `${ind.frequency === "S" ? "%{customdata}" : `%{x|${DF}}`}: <b>%{y:${yFmt()}}${sfx}</b><extra>${vlabel}</extra>`;
          // On a half-yearly card, a series observed in other months is a rolling six-month window
          // dated at its first month (the poverty nowcast): a line, labelled with its six months.
          const rolling = ind.frequency === "S" && yy.some((q, j) => q !== null && !/-0[17]-01$/.test(xx[j]));
          const emph = ind.emphasis === k;   // e.g. a total: thick and dark
          const muted = (ind.muted || []).includes(k);   // e.g. a regional median: grey reference
          // Markers for yearly and half-yearly data, and for a series with many gaps (e.g. auction
          // breakevens, observed only in some months), whose isolated points a line would not show.
          const span = (() => { const i0 = yy.findIndex((q) => q !== null); if (i0 < 0) return [0, 0]; let i1 = yy.length - 1; while (yy[i1] === null) i1--; return [i0, i1]; })();
          const nIn = span[1] - span[0] + 1, nObs = yy.filter((q) => q !== null).length;
          const marks = !rolling && (ind.frequency === "S" || ind.frequency === "Y" || (nIn > 6 && nObs / nIn < 0.7));
          if (emph && TC() && state.transform !== "mom") {
            // The emphasized series (e.g. Argentina) colored by presidency; before December 1983 in ink.
            const at = (d) => termOf(ind.frequency === "Y" ? d.slice(0, 4) + "-07-01" : d, ind.frequency === "Y" ? "M" : ind.frequency, handoverOf(ind));
            const segs = [];
            let brk = false;   // a missing stretch (break_gaps): no connector across it
            xx.forEach((d, j) => { if (yy[j] === null) { brk = true; return; } const p = at(d); const last = segs[segs.length - 1];
              if (last && last.p === p && !brk) { last.x.push(d); last.y.push(yy[j]); } else segs.push({ p, x: [d], y: [yy[j]], gap: brk }); brk = false; });
            const ink = cssVar("--ink");
            traces.push({ type: "scatter", mode: "lines", x: [null], y: [null], name: `${s.v.label} (colored by presidency)`, line: { color: ink, width: 3.2 }, _light: "#36454F", hoverinfo: "skip" });
            segs.forEach((g, n) => {
              const c = g.p ? termColor(g.p) : ink, cl = g.p ? termLight(g.p) : "#36454F";
              if (n && !g.gap) { const pv = segs[n - 1]; traces.push({ type: "scatter", mode: "lines", x: [pv.x[pv.x.length - 1], g.x[0]], y: [pv.y[pv.y.length - 1], g.y[0]], line: { color: c, width: 3.2 }, _light: cl, showlegend: false, hoverinfo: "skip" }); }
              traces.push({ type: "scatter", mode: marks ? "lines+markers" : "lines", x: g.x, y: g.y, name: s.v.label, showlegend: false,
                line: { color: c, width: 3.2 }, marker: { size: 5, color: c }, _light: cl,
                hovertemplate: `%{x|${DF}}: <b>%{y:${yFmt()}}${sfx}</b><extra>${s.v.label}${g.p ? " · " + g.p.short : ""}</extra>` });
            });
            return;
          }
          const lighter = TC() && !emph && !muted;   // comparison lines recede behind the emphasized one
          traces.push(state.transform === "mom"
            ? { type: "bar", x: xx, y: yy, name: s.v.label, marker: { color }, hovertemplate: hover, _slot: slot }
            : { type: "scatter", mode: marks ? "lines+markers" : "lines", x: xx, y: yy, name: vlabel, connectgaps: false,
                ...(ind.frequency === "S" ? { customdata: xx.map((d) => (rolling ? fmtWindow6(d) : fmtPeriod(d, "S"))) } : {}),
                ...(marks ? { marker: { size: ind.frequency === "Y" ? 4 : 6, color: emph ? cssVar("--ink") : muted ? cssVar("--ink-3") : color } } : {}),
                ...(emph ? { legendrank: 1 } : {}),
                line: emph ? { color: cssVar("--ink"), width: 3.2 } : muted ? { color: cssVar("--ink-3"), width: 2, dash: "dot" }
                  : LS ? { color, width: LS.width || 2, dash: LS.dash || "solid" }
                  : cslot >= SERIES_VARS.length ? { color, width: lighter ? 1.4 : 1.8, dash: "dashdot" } : slot && !ind.emphasis && !ind.overlay_default ? { color, width: 1.8, dash: "dash" } : { color, width: lighter ? 1.5 : 2 },
                ...(lighter ? { opacity: 0.65 } : {}),
                ...(emph ? { _light: "#36454F" } : muted ? { _light: "#85909A" } : {}), hovertemplate: hover, _slot: emph || muted ? undefined : Math.max(0, LS && LS.slot !== undefined ? LS.slot : cslot) % SERIES_VARS.length });
        });
        // Shaded band between two variants (e.g. the 25th and 75th percentiles of a survey).
        if (FAN && ind.variants[FAN.lo] && ind.variants[FAN.hi]) {
          const lo = series(FAN.lo).y, hi = series(FAN.hi).y;
          const ii = ind.dates.map((d, i) => i).filter((i) => (!start || ind.dates[i] >= start) && lo[i] !== null && hi[i] !== null);
          const xs = ii.map((i) => ind.dates[i]);
          traces.unshift(
            { type: "scatter", mode: "lines", x: xs, y: ii.map((i) => lo[i]), line: { width: 0 }, showlegend: false, name: ind.variants[FAN.lo].label,
              hovertemplate: `%{x|${DF}}: <b>%{y:${yFmt()}}${sfx}</b><extra>${ind.variants[FAN.lo].label}</extra>` },
            { type: "scatter", mode: "lines", x: xs, y: ii.map((i) => hi[i]), fill: "tonexty", fillcolor: alpha(cssVar("--ink-3"), 0.3), line: { width: 0 },
              name: FAN.label, _lightFill: "rgba(133, 144, 154, 0.3)", hovertemplate: `%{x|${DF}}: <b>%{y:${yFmt()}}${sfx}</b><extra>${ind.variants[FAN.hi].label}</extra>` });
        }
        addForecast(keys, FAN);
        const sbv = sbValues();
        if (sbv) {
          const vo = SB.of ? ind.variants[SB.of] : null, sbName = SB.label || ind.variants[SB.variant].label;
          const ii = ind.dates.map((d, i) => i).filter((i) => (!start || ind.dates[i] >= start) && (!x.length || ind.dates[i] <= x[x.length - 1]) && sbv[i] !== null);
          traces.unshift({ ...(SB.line ? { type: "scatter", mode: "lines+markers", line: { color: cssVar("--ink-2"), width: 1.6, dash: "dot" }, marker: { size: 5, color: cssVar("--ink-2") }, _light: "#5A6872" }
              : { type: "bar", marker: { color: cssVar("--ink-3"), opacity: 0.28 }, _light: "#C9CED3" }),
            x: ii.map((i) => ind.dates[i]), y: ii.map((i) => sbv[i]), yaxis: "y2", name: sbName,
            customdata: ii.map((i) => (vo ? vo.values[i] : null)),
            hovertemplate: `%{x|${DF}}: <b>%{y:${SB.fmt || ",.0f"}}${SB.suffix || ""}</b>${vo ? " of %{customdata:,.0f}" : ""}<extra>${sbName}</extra>` });
        }
      } else if (state.transform === "mom") {
        const terms = x.map((d) => termOf(d, ind.frequency, handoverOf(ind)));
        traces.push({
          type: "bar", x, y, name: main.v.label,
          marker: { color: terms.map((p) => (p ? termColor(p) : cssVar("--ink-3"))) },
          _lightColors: terms.map((p) => (p ? termLight(p) : "#85909A")),
          customdata: terms.map((p) => (p ? p.short : "")),
          hovertemplate: `%{x|${DF}}: <b>%{y:,.1f}${sfx}</b><extra>%{customdata}</extra>`,
        });
      } else {
        const stats = new Map(termStats(ind.dates, main.y, state.transform === "level", ind.measure, ind.frequency, state.transform, main.v.values, handoverOf(ind)).map((s) => [s.p.id, s]));
        const visible = new Set(x);
        // Faint dashed original series behind a seasonally adjusted / trend view, as context.
        const bg = state.variant !== "original" && ind.variants.original ? series("original") : null;
        const segments = (yy, faint) => {
          for (const p of PRESIDENCIES) {
            const w = termWindow(p, ind.frequency, handoverOf(ind));
            const ii = idx.filter((i) => ind.dates[i] >= w.first && (!w.last || ind.dates[i] <= w.last) && yy[i] !== null);
            if (!ii.length) continue;
            const color = termColor(p);
            const st = stats.get(p.id);
            const stat = st && st.avg !== null ? (t.change ? `${isAnnualized(state.transform, ind.measure) ? "annualized" : "avg"} ${fmtNum(st.avg, t)}` : `max ${(state.transform === "level" && ind.headline && ind.headline.digits !== undefined ? Number(st.max).toLocaleString(LOCALE, { minimumFractionDigits: ind.headline.digits, maximumFractionDigits: ind.headline.digits }) : fmtNum(st.max, t))}`) : "";
            const common = { type: "scatter", mode: "lines", _light: termLight(p), legendgroup: p.id };
            if (faint) {
              traces.push({ ...common, x: ii.map((i) => ind.dates[i]), y: ii.map((i) => yy[i]), line: { color, width: 1.2, dash: "dash" }, opacity: 0.35, showlegend: false, hoverinfo: "skip", name: `${p.short} (original)` });
              continue;
            }
            // Connector from the base month so consecutive terms join up (not hoverable).
            const bi = ind.dates.indexOf(w.base);
            if (bi >= 0 && visible.has(w.base) && yy[bi] !== null) {
              traces.push({ ...common, x: [w.base, ind.dates[ii[0]]], y: [yy[bi], yy[ii[0]]], line: { color, width: 2 }, showlegend: false, hoverinfo: "skip" });
            }
            traces.push({
              ...common, x: ii.map((i) => ind.dates[i]), y: ii.map((i) => yy[i]),
              name: `${p.short}${stat ? ` (${stat})` : ""}`, line: { color, width: 2 },
              hovertemplate: `%{x|${DF}}: <b>%{y:${yFmt()}}${sfx}</b><extra>${p.short}</extra>`,
            });
          }
        };
        if (bg) segments(bg.y, true);
        segments(main.y, false);

        // Term boundaries and labels.
        for (const p of PRESIDENCIES) {
          const w = termWindow(p, ind.frequency, handoverOf(ind));
          if (x.length && w.base > x[0] && w.base <= x[x.length - 1]) {
            shapes.push({ type: "line", xref: "x", yref: "paper", x0: w.base, x1: w.base, y0: 0, y1: 1, line: { color: cssVar("--rule"), width: 1, dash: "dot", _light: "#C9CED3" } });
          }
        }
        // Latest value reference line (levels only).
        if (state.transform === "level" && y.length) {
          const lastV = y[y.length - 1];
          shapes.push({ type: "line", xref: "paper", yref: "y", x0: 0, x1: 1, y0: lastV, y1: lastV, line: { color: cssVar("--ink-3"), width: 1, dash: "dash", _light: "#85909A" } });
          annotations.push({ _latestLine: true, xref: "paper", yref: "y", x: 0.005, y: annY(lastV), xanchor: "left", yanchor: "bottom", showarrow: false, text: `${LANG === "es" ? "Último" : "Latest"}: ${(state.transform === "level" && ind.headline && ind.headline.digits !== undefined ? Number(lastV).toLocaleString(LOCALE, { minimumFractionDigits: ind.headline.digits, maximumFractionDigits: ind.headline.digits }) : fmtNum(lastV, t))}`, font: { size: 12, color: cssVar("--ink-2") } });
        }
      }
      if (main.rebased && state.transform === "level") {
        shapes.push({ type: "line", xref: "paper", yref: "y", x0: 0, x1: 1, y0: 100, y1: 100, line: { color: cssVar("--ink-2"), width: 1, _light: "#5A6872" } });
      }
      if (ind.ref_line !== null && ind.ref_line !== undefined && state.transform === "level") {
        shapes.push({ type: "line", xref: "paper", yref: "y", x0: 0, x1: 1, y0: ind.ref_line, y1: ind.ref_line, line: { color: cssVar("--ink-2"), width: 1.2, dash: "dash", _light: "#5A6872" } });
      }
      // Quarter tracker: the quarter in progress is drawn lighter.
      const tk = ind.derived && ind.derived.tracker;
      if (tk && !tk.complete) traces.forEach((tr) => {
        if (tr.type === "bar" && tr.name === ind.variants.emae.label) tr.marker = { ...tr.marker, opacity: tr.x.map((d) => (d === tk.quarter ? 0.45 : 1)) };
      });
      // Error bar on the quarter in progress: where the first GDP print has usually landed (q/q view only).
      if (tk && tk.band && !tk.gdp_published && state.transform === "mom") traces.forEach((tr) => {
        if (tr.name !== ind.variants.emae.label) return;
        const arr = tr.x.map((d) => (d === tk.quarter ? tk.band.p68 : NaN));
        tr.error_y = { type: "data", array: arr, visible: true, color: cssVar("--ink-2"), thickness: 1.5, width: 6 };
      });
      const bs = bandShapes(x);
      if (RV && state.revisions) traces.unshift(...revisionTraces(traces.some((q) => q.type === "bar")));
      if (RR && state.rr !== "off" && x.length) {
        const { spells } = recessionSpells(state.rr);
        const x0 = x[0], x1 = x[x.length - 1];
        spells.forEach((sp) => {
          const a = sp.start, b = addMonths(sp.end, 1);
          if (b <= x0 || a > x1) return;
          bs.shapes.push({ type: "rect", xref: "x", yref: "paper", x0: a < x0 ? x0 : a, x1: b, y0: 0, y1: 1, layer: "below",
            fillcolor: isDark() ? "rgba(238, 241, 243, 0.12)" : "rgba(54, 69, 79, 0.13)", _lightFill: "rgba(54, 69, 79, 0.13)", line: { width: 0 } });
        });
      }
      if (state.episodes && x.length) {
        EP.forEach((e, n) => {
          if (addMonths(e.end, 1) <= x[0] || e.start > x[x.length - 1]) return;
          bs.shapes.push({ type: "rect", xref: "x", yref: "paper", x0: addMonths(e.start, 0), x1: addMonths(e.end, 1), y0: 0, y1: 1, layer: "below",
            fillcolor: isDark() ? "rgba(212, 116, 94, 0.22)" : "rgba(212, 116, 94, 0.16)", _lightFill: "rgba(212, 116, 94, 0.16)", line: { width: 0 } });
          bs.annotations.push({ xref: "x", yref: "paper", x: e.start, y: 1, xanchor: "left", yanchor: "top", showarrow: false,
            text: `<b>${n + 1}</b>`, font: { size: 12, color: cssVar("--highlight") } });
        });
      }
      if (colorPres()) addForecast([state.variant], null);
      return { traces, shapes: [...bs.shapes, ...shapes], annotations: [...bs.annotations, ...annotations], main, t, x, y };
    }

    // Yearly view: grouped bars of each variant's yearly value.
    function buildYearly() {
      const t = Y.growth ? (T.yoy || INDEX_TRANSFORMS.yoy) : T.level || Object.values(T)[0];
      const keys = Y.variants || (ind.overlay ? [state.variant, ...variantKeys.filter((k) => k !== state.variant && state.shown.has(k))] : [state.variant]);
      const start = viewStart(ind, state.range);
      let partial = null, labels = null;
      const traces = keys.map((k, slot) => {
        const v = ind.variants[k];
        const a = Y.growth ? annualGrowth(ind.dates, v.values) : yearlyAgg(ind.dates, v.values, Y.how);
        const ii = a.years.map((y, i) => i).filter((i) => !start || `${a.years[i].slice(0, 4)}-12-31` >= start);
        partial = partial || a.partial; labels = labels || ii.map((i) => a.years[i]);
        return { type: "bar", name: v.label, x: ii.map((i) => a.years[i]), y: ii.map((i) => a.values[i]), _slot: slot,
          marker: { color: cssVar(SERIES_VARS[slot % SERIES_VARS.length]) },
          hovertemplate: `%{x}: <b>%{y:,.1f}${t.suffix}</b><extra>${v.label}</extra>` };
      });
      const shapes = ind.ref_line !== null && ind.ref_line !== undefined
        ? [{ type: "line", xref: "paper", yref: "y", x0: 0, x1: 1, y0: ind.ref_line, y1: ind.ref_line, line: { color: cssVar("--ink-2"), width: 1.2, dash: "dash", _light: "#5A6872" } }] : [];
      return { traces, shapes, t, keys, labels: labels || [], partial };
    }

    function drawYearly() {
      const { traces, shapes, t, keys, labels, partial } = buildYearly();
      const msgs = [Y.growth ? `Annual growth: the year's average over the previous year's, %.${partial ? ` *${partial.year}: the ${partial.quarterly ? "quarters" : "months"} published so far against the same ${partial.quarterly ? "quarters" : "months"} of ${+partial.year - 1}.` : ""}`
        : Y.how === "sum" ? "Calendar-year totals." : Y.how === "mean" ? "Calendar-year averages." : "Calendar years: the December value of the twelve-month series."];
      if (partial && !Y.growth) msgs.push(yearlyNote(Y.how, partial));
      if (ind._real) msgs.push(`Real terms: pesos of ${fmtMonth(ind.deflator.latest)}.`);
      hint.textContent = msgs.join(" ");
      statsEl.hidden = true;
      Plotly.react(chartEl, traces, baseLayout({
        pct: t, xaxis: yearAxis(labels.length),
        extra: { bargap: 0.25, barmode: "group", shapes, showlegend: traces.length > 1,
          legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: cssVar("--ink") } }, margin: { l: 52, r: 16, t: 10, b: 36 } },
      }), PLOT_CONFIG);
      table && table.refresh(labels, traces.map((tr) => ({ label: tr.name, values: labels.map((l) => { const j = tr.x.indexOf(l); return j < 0 ? null : tr.y[j]; }) })), t, "Y");
    }

    function drawStats(main, t) {
      if (!presBtn) { statsEl.hidden = true; return; }   // the table by presidency shows in every view, not only "By presidency"
      if (ind.pres_view === "shaded" && ind.overlay) {
        // Several lines: one column per line, its average over each term.
        const ks = overlayKeys();
        const per = ks.map((k) => new Map(termStats(ind.dates, (k === state.variant ? main : series(k)).y, state.transform === "level", ind.measure, ind.frequency, state.transform, ind.variants[k].values, handoverOf(ind)).map((r) => [r.p.id, r])));
        const terms = termStats(ind.dates, main.y, state.transform === "level", ind.measure, ind.frequency, state.transform, main.v.values, handoverOf(ind)).filter((r) => r.first !== r.last).slice().reverse();   // skip a term the data barely touch
        const f = (v) => (v === null || v === undefined ? "–" : fmtNum(v, t));
        const tbody = h("tbody", {}, terms.map((r) => {
          const sw = h("span", { class: "sw" }); sw.style.background = termColor(r.p);
          return h("tr", {}, h("td", { class: "pres" }, sw, r.p.short), h("td", {}, `${fP(r.first)} – ${r.ongoing ? (LANG === "es" ? "presente" : "present") : fP(r.last)}${r.partial ? "*" : ""}`),
            ...per.map((m) => h("td", {}, f(m.has(r.p.id) ? m.get(r.p.id).avg : null))));
        }));
        statsEl.replaceChildren(
          h("div", { class: "table-scroll" }, h("table", { class: "data" }, h("thead", {}, h("tr", {}, ["Presidency", "Period", ...ks.map((k) => ind.variants[k].label)].map((x) => h("th", {}, x)))), tbody)),
          h("p", { class: "chips-note" }, LANG === "es" ? "Promedio de cada línea en cada mandato completo, sin importar el período que muestra el gráfico." : "Average of each line over each full term, regardless of the time range shown."));
        statsEl.hidden = false;
        return;
      }
      const isLevel = state.transform === "level";
      const rows = termStats(ind.dates, main.y, isLevel, ind.measure, ind.frequency, state.transform, main.v.values, handoverOf(ind));
      // With episodes on, m/m averages also shown without the episode months.
      const exEp = state.episodes && EP.length && state.transform === "mom";
      const exRows = exEp ? new Map(termStats(ind.dates, main.y.map((v, i) => (inEpisode(ind.dates[i]) ? null : v)), false, ind.measure, ind.frequency, state.transform, undefined, handoverOf(ind)).map((r) => [r.p.id, r])) : null;
      const geo = isGeometric(state.transform, ind.measure), ann = isAnnualized(state.transform, ind.measure);
      const f = (v) => fmtNum(v, t);
      const fc = (v) => fmtNum(v, isRate ? RATE_TRANSFORMS.yoy : INDEX_TRANSFORMS.yoy);
      const head = isLevel
        ? ["Presidency", "Period", "Start", "Latest / end", "Change", "Average", "Min", "Max"]
        : ["Presidency", "Period", geo ? "Average (geometric)" : ann ? "Annualized over term" : "Average", ...(exEp ? ["Excl. episodes"] : []), "Min", "Max", "Latest / end"];
      const tbody = h("tbody", {}, rows.slice().reverse().map((r) => {
        const sw = h("span", { class: "sw" }); sw.style.background = termColor(r.p);
        const period = `${fP(r.first)} – ${r.ongoing ? (LANG === "es" ? "presente" : "present") : fP(r.last)}${r.partial ? "*" : ""}`;
        const mm = (v, at) => h("span", {}, f(v), h("span", { class: "at" }, ` ${fP(at)}`));
        const cells = isLevel
          ? [r.start === null ? "–" : f(r.start), f(r.end), r.change === null ? "–" : fc(r.change), f(r.avg), mm(r.min, r.minAt), mm(r.max, r.maxAt)]
          : [f(r.avg), ...(exEp ? [exRows.has(r.p.id) ? f(exRows.get(r.p.id).avg) : "–"] : []), mm(r.min, r.minAt), mm(r.max, r.maxAt), f(r.end)];
        return h("tr", {}, h("td", { class: "pres" }, sw, r.p.short), h("td", {}, period), ...cells.map((c) => h("td", {}, c)));
      }));
      const ES = LANG === "es", q = ind.frequency === "Q";
      const note = (ES ? [
        `Las estadísticas usan cada mandato completo, sin importar el período que muestra el gráfico. ${isLevel ? `El inicio es ${q ? "el trimestre" : "el mes"} base (el último antes del mandato); la variación es último/final contra inicio.` : ""}`,
        geo ? ` La tasa ${T.mom.label.split(" ")[0]} promedio es geométrica: la tasa constante que acumula la variación del mandato.` : "",
        exEp ? ` Sin episodios: el mismo promedio sin los meses marcados como episodios (${EP.map((e, n) => n + 1).join(", ")}).` : "",
        state.episodes && EP.length && state.transform !== "mom" ? " Los promedios sin los episodios se muestran en la vista mensual." : "",
        ann ? " Anualizada en el mandato: la tasa anual constante que acumula la variación del mandato, del mes base al último/final." : "",
        rows.some((r) => r.partial) ? " *La serie empieza después del inicio del mandato." : "",
      ] : [
        `Statistics use each full term regardless of the time range shown. ${isLevel ? `Start is the base ${q ? "quarter" : "month"} (the last one before the term); change is latest/end vs. start.` : ""}`,
        geo ? ` The average ${T.mom.label.split(" ")[0]} rate is geometric: the constant rate that compounds to the term's cumulative change.` : "",
        exEp ? ` Excl. episodes: the same average without the months marked as episodes (${EP.map((e, n) => n + 1).join(", ")}).` : "",
        state.episodes && EP.length && state.transform !== "mom" ? " Averages without the episodes are shown in the m/m view." : "",
        ann ? " Annualized over term: the constant annual rate that compounds to the term's cumulative change, from the base month to the latest/end month." : "",
        rows.some((r) => r.partial) ? " *Series begins after the term started." : "",
      ]).join("");
      statsEl.replaceChildren(
        h("div", { class: "table-scroll" }, h("table", { class: "data" }, h("thead", {}, h("tr", {}, head.map((x) => h("th", {}, x)))), tbody)),
        h("p", { class: "chips-note" }, note));
      statsEl.hidden = false;
    }

    function draw() {
      vSeg && vSeg.update(state.variant);
      tSeg && tSeg.update(state.transform, { mom: state.variant === "original" });
      rSeg.update(state.range);
      presBtn && presBtn.setAttribute("aria-pressed", String(state.byPres));
      epBtn && epBtn.setAttribute("aria-pressed", String(state.episodes));
      marksBtn && marksBtn.setAttribute("aria-pressed", String(!!state.marks));
      remBtn && remBtn.setAttribute("aria-pressed", String(state.rem));
      if (epKey) epKey.hidden = !state.episodes;
      baseSel.disabled = state.transform !== "level";
      customIn.disabled = state.transform !== "level";
      if (state.yearly) {
        const hide = (el, on) => { if (el) el.style.display = on ? "none" : ""; };
        hide(tSeg, true); hide(presBtn, true); hide(baseWrap, true); hide(vSeg, !!Y.variants);
        drawYearly(); statsLine(sumEl, []); return;
      }
      if (rdWrap) rdWrap.hidden = !state.radar;
      if (state.radar) {
        // Line controls do not apply to the web.
        for (const el of [tSeg, presBtn, baseWrap, vSeg, rSeg, chipRow, termBtn, epBtn, marksBtn]) if (el) el.style.display = "none";
        drawRadar(); statsLine(sumEl, radarItems()); return;
      }
      for (const el of [tSeg, presBtn, baseWrap, vSeg, rSeg, chipRow, termBtn, epBtn, marksBtn]) if (el) el.style.display = "";

      const { traces, shapes, annotations, main, t, x, y } = build();
      // One latest-value marker per chart: where the dashed line to the axis is drawn, no label at the line's end.
      const ends = annotations.some((a) => a._latestLine) ? [] : endLabels(traces, t, isLog());
      // Kept so a click on the legend (hiding or showing a line) can redo the latest-value marks.
      chartEl._endBase = annotations.some((a) => a._latestLine) ? null
        : { annotations: [...annotations], shapes: [...shapes], t, log: isLog(), r: SB ? 56 : 16 };
      annotations.push(...ends);
      shapes.push(...ends.filter((a) => a._shape).map((a) => a._shape));
      const msgs = [];
      if (isRate && T[state.transform] && T[state.transform].change) msgs.push("Changes in a rate are shown in percentage points.");
      if (!state.byPres && !ind.overlay && state.variant !== "original" && ind.variants.original && state.transform !== "mom") msgs.push("Dashed line: the series not seasonally adjusted.");
      if (state.variant === "original" && T.mom) msgs.push(`${T.mom.label.split(" ")[0]} changes are only meaningful on seasonally adjusted data.`);
      const defaultBase = ind.default.base && state.base === "custom" && state.customBase === ind.default.base;
      if (state.transform !== "level" && state.base !== "published" && !defaultBase) msgs.push("Rebasing applies to levels only; percent changes are unaffected.");
      if (state.transform === "level" && state.base !== "published" && !main.rebased) msgs.push("No data for that base month; showing the series as published.");
      if (ind.overlay && colorPres()) msgs.push(`By presidency shows the ${main.v.label.toLowerCase()} series.`);
      if (isLog()) msgs.push("Log scale: equal distances are equal percentage changes.");
      if (ind._real) msgs.push(`Real terms: deflated by the ${ind.deflator.label}, in pesos of ${fmtMonth(ind.deflator.latest)}; months after that have no CPI yet.`);
      if (state._fcNote) { msgs.push(state._fcNote); state._fcNote = null; }
      if (ind.variant_notes && ind.variant_notes[state.variant]) msgs.push(tr(ind.variant_notes[state.variant]));
      if (partialNote(ind)) msgs.push(partialNote(ind));
      hint.textContent = (msgs.length > 1 ? msgs.map(tr) : msgs).join(" ");   // several notes: translate each one

      Plotly.react(chartEl, traces, baseLayout({
        pct: t,
        // Plain numbers on log axes unless the values are tiny (long-run price indices).
        yaxis: isLog() ? { type: "log", ticksuffix: "", exponentformat: Math.min(...y.filter((q) => q > 0)) < 0.01 ? "power" : "none", tickformat: Math.min(...y.filter((q) => q > 0)) < 0.01 ? undefined : ",~r",
            ...logTicks(traces.flatMap((tr) => (tr.yaxis === "y2" ? [] : tr.y || []))) }
          : { type: "linear", ...(ind.y_tickformat ? { tickformat: ind.y_tickformat } : {}) },
        extra: {
          bargap: 0.2, shapes, annotations, barmode: state.transform === "share" ? "stack" : "group",
          showlegend: (colorPres() && state.transform !== "mom") || (ind.overlay && !colorPres()),
          legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: cssVar("--ink") } },
          margin: { l: 52, r: (SB ? 56 : 16) + (ends.some((a) => a._endLabel) ? endLabelWidth(ends) : 0), t: colorPres() ? 30 : 10, b: 36 },
          ...(SB ? { yaxis2: y2Axis(false) } : {}),
        },
      }), PLOT_CONFIG);
      if (!chartEl._restyleHook) {
        chartEl._restyleHook = true;
        chartEl.on("plotly_restyle", (ev) => {
          const b = chartEl._endBase;
          if (!b || !ev || !ev[0] || !("visible" in ev[0])) return;
          const e2 = endLabels(chartEl.data, b.t, b.log);
          Plotly.relayout(chartEl, {
            annotations: [...b.annotations, ...e2],
            shapes: [...b.shapes, ...e2.filter((a) => a._shape).map((a) => a._shape)],
            "margin.r": b.r + (e2.some((a) => a._endLabel) ? endLabelWidth(e2) : 0),
          });
        });
      }
            if (chipRow && !chartEl._legendHook) {
        chartEl._legendHook = true;
        chartEl.on("plotly_legendclick", (e) => {
          const name = e.data[e.curveNumber] && e.data[e.curveNumber].name;
          const k = Object.keys(chipButtons).find((q) => ind.variants[q].label === name);
          if (!k) return true;
          chipButtons[k].click();
          return false;
        });
        chartEl.on("plotly_legenddoubleclick", () => false);
      }
      drawStats(main, t);
      drawSumStats(main, t);
      drawRevisions();
      if (rrKey) {
        rrKey.hidden = state.rr === "off";
        rrStatsEl.hidden = state.rr === "off";
        if (state.rr !== "off") drawSpellStats(state.rr, recessionSpells(state.rr).spells);
        if (state.rr !== "off") {
          const { spells, lastQ } = recessionSpells(state.rr);
          const ES = LANG === "es";
          const fq = (iso) => fmtPeriod(iso, "Q"), fm = (iso) => fmtShortMonth(iso);
          const list = spells.map((sp) => (state.rr === "calendar" ? `${fq(sp.start)}–${fq(sp.end)}` : (sp.start === sp.end ? fm(sp.start) : `${fm(sp.start)}–${fm(sp.end)}`))).join(", ");
          rrKey.replaceChildren(h("span", {}, h("span", { class: "band-sw" }),
            state.rr === "calendar"
              ? (RQ ? (ES ? `Sombreado: dos o más trimestres seguidos en que el PIB desestacionalizado cayó frente al trimestre anterior (último trimestre: ${fq(lastQ)}). ` : `Shaded: two or more quarters in a row in which seasonally adjusted GDP fell from the quarter before (latest quarter: ${fq(lastQ)}). `)
                : ES ? `Sombreado: dos o más trimestres calendario seguidos en que el promedio trimestral del EMAE desestacionalizado cayó frente al trimestre anterior (último trimestre completo: ${fq(lastQ)}). ` : `Shaded: two or more calendar quarters in a row in which the quarterly average of the seasonally adjusted EMAE fell from the quarter before (last complete quarter: ${fq(lastQ)}). `)
              : (ES ? "Sombreado: cuando el trimestre que termina en el mes t (promedio de t-2 a t del EMAE desestacionalizado) cayó frente al trimestre anterior (t-5 a t-3), y ese trimestre también había caído frente al previo, se sombrean los seis meses de esos dos trimestres (t-5 a t). " : "Shaded: when the quarter ending in month t (the average of months t-2 to t of the seasonally adjusted EMAE) fell from the quarter before (t-5 to t-3), and that quarter had also fallen from the one before it, the six months of those two quarters (t-5 to t) are shaded. "),
            ES ? `Es la regla práctica de los dos trimestres, no una datación oficial; los últimos meses pueden cambiar con las revisiones del INDEC. Episodios: ${list || "ninguno"}.` : `This is the two-quarter rule of thumb, not an official dating; the latest months can change with INDEC's revisions. Spells: ${list || "none"}.`));
        }
      }
      const suffix = t.change ? " (" + t.label + ")" : main.rebased ? ` (${main.units})` : "";
      const cols = overlayKeys().map((k) => {
        const s = k === state.variant ? main : series(k);
        return { label: `${s.v.label}${suffix}`, values: x.map((d) => s.y[ind.dates.indexOf(d)]) };
      });
      // A fixed table (data_table.columns): the same rates of the card's default line whatever the chart shows.
      const DT = ind.data_table || {};
      if (DT.columns) {
        if (!table.dataset.fixed) {
          const v = ind.variants[ind.default.variant];
          const fixed = DT.columns.map((k) => {
            const spec = (ind.measure === "rate" ? RATE_TRANSFORMS : INDEX_TRANSFORMS)[k];
            return { label: `${v.label} (${tr(spec.label)})`, values: transform(ind.dates, v.values, k, ind.measure, ind.frequency), pct: spec };
          });
          table.refresh(ind.dates, fixed, null, ind.frequency);
          table.dataset.fixed = "1";
        }
      } else {
        table && table.refresh(x, cols, t, ind.frequency);
      }
    }

    const y2Axis = (light) => ({ overlaying: "y", side: "right", showgrid: false, zeroline: false, rangemode: "tozero", ticksuffix: SB.suffix || "",
      title: { text: SB.axis || SB.label, font: { size: light ? 15 : 11, color: light ? "#85909A" : cssVar("--ink-3") } },
      tickfont: { color: light ? "#85909A" : cssVar("--ink-3") } });
    // By presidency: lines colored by term, or (pres_view: shaded) every line kept and the terms shaded behind.
    function shadedPres() { return state.byPres && ind.pres_view === "shaded"; }
    function colorPres() { return state.byPres && ind.pres_view !== "shaded"; }
    function overlayKeys() { return ind.overlay && !colorPres() ? [state.variant, ...lineKeys.filter((k) => k !== state.variant && state.shown.has(k))] : [state.variant]; }
    const subtitle = (main, t) => `${overlayKeys().map((k) => ind.variants[k].label).join(" vs. ")} · ${t.change ? t.short : main.units}`
      + (RR && state.rr !== "off" ? (LANG === "es" ? ` · sombreado: dos o más trimestres de caída (${RQ ? "PIB trimestral" : state.rr === "calendar" ? "trimestres calendario" : "trimestres móviles mensuales"})` : ` · shaded: two or more quarters of decline (${RQ ? "quarterly GDP" : state.rr === "calendar" ? "calendar quarters" : "monthly rolling quarters"})`) : "");
    const fileTag = () => `${ind.id}_${state.variant}_${state.transform}${baseMonth() ? "_base" + baseMonth().slice(0, 7) : ""}${state.byPres ? "_presidencies" : ""}`;
    const onPNG = () => {
      if (state.radar) {
        const RK = ind.radar_rank || {}, rk = RK.rank && RK.rank[state.rdA];
        const lay = { ...radarLayout(true), paper_bgcolor: "#FFFFFF", width: 900, height: 660, margin: { l: 120, r: 120, t: 90, b: 110 },
          legend: { orientation: "h", x: 0.5, xanchor: "center", y: -0.06, yanchor: "top", font: { color: "#36454F" } },
          title: { text: `<b>${tr(ind.title)}</b><br><span style="font-size:12px">${tr(ind.units)}${rk ? ` · ${mainLab()}: ${L_("rank", "puesto")} ${rk} ${L_("of", "de")} ${RK.count[state.rdA]}` : ""}</span>`, x: 0.02, xanchor: "left", font: { size: 18, color: "#36454F" } },
          annotations: [...radarLayout(true).annotations, { text: `${L_("Source", "Fuente")}: ${tr(ind.source_label || "")} · ${L_("Argentina Economic Monitor", "Monitor de la Economía Argentina")}`, xref: "paper", yref: "paper", x: 0, y: -0.17, showarrow: false, xanchor: "left", font: { size: 10, color: "#5A6872" } }] };
        return Plotly.toImage({ data: radarTraces(true), layout: lay }, { format: "png", width: 900, height: 660, scale: 2 })
          .then((url) => { const a = h("a", { href: url, download: `${ind.id}_radar_${ind.dates[state.rdA].slice(0, 7)}.png` }); document.body.append(a); a.click(); a.remove(); });
      }
      if (state.yearly) {
        const yb = buildYearly();
        return exportPNG(ind, yb.traces, `${yb.traces.map((tr) => tr.name).join(" vs. ")} · yearly${yb.partial ? " · " + yearlyNote(Y.how, yb.partial) : ""}`, yb.t, `${ind.id}_yearly.png`, { shapes: yb.shapes, barmode: "group", xcategory: true });
      }
      const { traces, shapes, annotations, main, t } = build();
      const ends = annotations.some((a) => a._latestLine) ? [] : endLabels(traces, t, isLog());
      exportPNG(ind, traces, subtitle(main, t), t, `${fileTag()}.png`, { shapes: [...shapes, ...ends.filter((a) => a._shape).map((a) => a._shape)], annotations: [...annotations, ...ends], tiles: state.transform === "share" ? [] : sumItems, ylog: isLog(), barmode: state.transform === "share" ? "stack" : "group", ...(SB ? { yaxis2: y2Axis(true) } : {}) });
    };
    const onCSV = () => {
      if (state.radar) {
        const ks = [...RD.axes, ...(RD.summary ? [RD.summary] : [])], two = cmpOk();
        const raw = (k, main) => { const q = peerOf(state.rdB); const v = main ? ind.variants[k].values[state.rdA] : q ? (q.values[k] || [])[state.rdA] : ind.variants[k].values[state.rdB]; return v === null || v === undefined ? "" : +v.toPrecision(8); };
        const rows = ks.map((k) => [ind.variants[k].label, raw(k, true), ...(two ? [raw(k, false)] : [])]);
        return downloadBlob(toCSV(["component", `${mainLab()} — ${unitsOf(ind)}`, ...(two ? [`${cmpLab()} — ${unitsOf(ind)}`] : [])], rows), `${ind.id}_radar.csv`, "text/csv");
      }
      if (state.yearly) {
        const yb = buildYearly();
        const rows = yb.labels.map((l) => [l, ...yb.traces.map((tr) => { const j = tr.x.indexOf(l); return j < 0 ? "" : +tr.y[j].toPrecision(8); })]);
        return downloadBlob(toCSV(["year", ...yb.traces.map((tr) => `${ind.short_title} — ${tr.name} — ${unitsOf(ind)}`)], rows), `${ind.id}_yearly.csv`, "text/csv");
      }
      const { main, t, x, y } = build();
      const ks = [...overlayKeys(), ...(SB && !SB.ratio && !state.byPres ? [SB.variant, SB.of].filter(Boolean) : [])];
      const ys = ks.map((k) => (k === state.variant ? main.y : series(k).y));
      const header = ["date", ...ks.map((k) => `${ind.short_title} — ${ind.variants[k].label} — ${t.change ? t.short : main.units}`)];
      if (state.byPres) header.push("presidency");
      const rows = x.map((d, i) => {
        const j = ind.dates.indexOf(d);
        const r = [d, ...ys.map((yy) => (yy[j] === null || yy[j] === undefined ? "" : +yy[j].toPrecision(8)))];
        if (state.byPres) { const p = termOf(d, ind.frequency, handoverOf(ind)); r.push(p ? p.name : ""); }
        return r;
      });
      downloadBlob(toCSV(header, rows), `${fileTag()}.csv`, "text/csv");
    };

    appendAll(card, 
      h("div", { class: "controls" }, ySeg, rdSeg, vSeg, tSeg, h("span", { class: "spacer" }), ind.view_start ? null : rSeg), rdWrap,
      // A short fixed window (view_start) has no use for rebasing or presidencies.
      ind.view_start ? (remBtn ? h("div", { class: "controls" }, remBtn) : null) : h("div", { class: "controls" }, realSeg, baseWrap, presBtn, marksBtn, epBtn, remBtn, termBtn, revBtn),
      rrWrap ? h("div", { class: "controls" }, rrWrap) : null, methWrap, lagWrap,
      ind.caveat ? h("p", { class: "caveat" }, ind.caveat) : null,
      trackerLine(), sumEl, summaryEl, hint, methodLine(ind), bandKey, termKeyEl, epKey, rrKey, rrStatsEl, revEl, chartEl, methTable(), chipRow, statsEl);
    drawSummary();
    table = tableView([], [], false, ind.frequency, { asc: (ind.data_table || {}).order === "asc", yearMarks: !!(ind.data_table || {}).year_marks });
    appendAll(card, breakdownTable(ind), table, annualTable(ind), weightsTable(ind), ind.note ? h("p", { class: "chips-note" }, ind.note) : null,
      ind.recession ? recessionNote(ind.recession) : null, footer(ind, onPNG, onCSV));
    card.draw = draw;
    // Switch groups (e.g. one V-Dem index after another): the time range and the countries shown carry over.
    card.getView = () => ({ range: state.range, shown: chipRow ? [...state.shown] : null, termOn: termBtn ? termOn : undefined });
    card.setView = (v) => {
      if (v.range && rangeKeys(ind).includes(v.range)) state.range = v.range;
      if (termBtn && v.termOn !== undefined && v.termOn !== termOn) { termOn = v.termOn; termBtn.setAttribute("aria-pressed", String(termOn)); termKeyEl.replaceChildren(...[termKey()].filter(Boolean)); }
      if (chipRow && v.shown) {
        const keep = v.shown.filter((k) => lineKeys.includes(k));
        if (keep.length) {
          state.shown = new Set([ind.default.variant, ...keep]);
          for (const [k, b] of Object.entries(chipButtons)) b.setAttribute("aria-pressed", String(state.shown.has(k)));
        }
      }
    };
    return card;
  }

  // ---------- card: BCRA balance sheet (one weekly balance, optionally compared with another) ----------
  const ACRONYMS = ["BCRA", "IMF", "SDR", "SDRS", "USD", "LEBAC", "NOBAC", "LELIQ", "NOTALIQ", "A.L.A.D.I", "I.F.M.", "BIS", "BOPREAL", "Argentine", "Argentina", "Treasury"];
  function niceLabel(s) {
    const letters = s.replace(/[^A-Za-z]/g, "");
    if (!letters || letters.replace(/[^A-Z]/g, "").length / letters.length < 0.8) return s;
    const low = s.toLowerCase();
    let out = low.charAt(0).toUpperCase() + low.slice(1);
    for (const a of ACRONYMS) out = out.replace(new RegExp(`\\b${a.replace(/\./g, "\\.")}`, "gi"), a);
    return out;
  }

  function balanceCard(ind) {
    const T = ind.table;
    const years = Object.keys(ind.years).sort();
    const groups = ind.groups ? Object.keys(ind.groups) : null;
    const cache = new Map();
    const fD = (d) => (T.monthly ? fmtShortMonth(d) : fmtDay(d));
    const load = (y) => {
      const key = `${state.group || ""}/${y}`;
      if (!cache.has(key)) cache.set(key, getJSON(`${DATA}${T.path}${state.group ? state.group + "/" : ""}${y}.json`));
      return cache.get(key);
    };
    const lastYear = years[years.length - 1];
    const state = { year: lastYear, date: ind.years[lastYear].slice(-1)[0], cyear: "", cdate: "", units: "ars", group: groups ? groups[0] : null };
    const card = cardFrame(ind, true);

    const sel = (opts, value, label, onChange) => {
      const el = h("select", { class: "select", "aria-label": label }, opts.map(([v, t]) => h("option", { value: v }, t)));
      el.value = value; el.addEventListener("change", () => onChange(el.value)); return el;
    };
    const dateOpts = (y) => ind.years[y].slice().reverse().map((d) => [d, fD(d)]);
    const gSel = groups ? sel(groups.map((g) => [g, (ind.group_labels || {})[g] || g]), state.group, "Group", (g) => { state.group = g; render(); }) : null;
    const ySel = sel(years.slice().reverse().map((y) => [y, y]), state.year, "Year", (y) => { state.year = y; state.date = ind.years[y].slice(-1)[0]; dSel.replaceChildren(...dateOpts(y).map(([v, t]) => h("option", { value: v }, t))); dSel.value = state.date; render(); });
    const dSel = sel(dateOpts(state.year), state.date, "Weekly balance", (d) => { state.date = d; render(); });
    const setCompare = (y) => {
      state.cyear = y; state.cdate = y ? ind.years[y].slice(-1)[0] : "";
      cySel.value = y;
      cdSel.replaceChildren(...(y ? dateOpts(y) : []).map(([v, t]) => h("option", { value: v }, t))); cdSel.value = state.cdate;
      cdSel.hidden = !y; clearBtn.hidden = !y; render();
    };
    const cySel = sel([["", "No comparison"], ...years.slice().reverse().map((y) => [y, y])], "", "Compare with: year", (y) => setCompare(y));
    const clearBtn = h("button", { class: "btn", type: "button", hidden: true, title: "Show only the selected balance", onclick: () => setCompare("") }, "✕ Remove comparison");
    const cdSel = sel([], "", "Compare with: weekly balance", (d) => { state.cdate = d; render(); });
    cdSel.hidden = true;
    const unitOpts = [["ars", "Pesos"], ["usd", "US dollars"], ["pct", "% of assets"]].filter(([k]) => !T.units || T.units.includes(k));
    const uSeg = segmented(unitOpts, state.units, (k) => { state.units = k; uSeg.update(k); render(); }, "Units");

    const guide = h("details", { class: "bs-guide", open: true }, h("summary", {}, "How to read this balance sheet"),
      h("ul", {}, (T.guide || []).map((g) => { const li = h("li"); li.innerHTML = g; return li; })));
    const unitsNote = h("p", { class: "hint" });
    const grid = h("div", { class: "bs-grid" });
    const notesEl = h("div", { class: "bs-notes" });

    const keyed = (t) => {
      const seen = new Map();
      return t.rows.map((r) => { const k = `${r.side}|${r.label.toLowerCase()}`; const n = (seen.get(k) || 0) + 1; seen.set(k, n); return `${k}|${n}`; });
    };
    const valuationAt = (d) => (T.valuation_notes || []).find((n) => d >= n.from && (!n.to || d <= n.to));
    let view = null;   // for CSV

    async function render() {
      const t = await load(state.year);
      const ct = state.cyear && state.cdate ? await load(state.cyear) : null;
      const i = t.dates.indexOf(state.date), ci = ct ? ct.dates.indexOf(state.cdate) : -1;
      const fx = t.fx ? t.fx[i] : null, cfx = ct && ct.fx ? ct.fx[ci] : null;
      const totalOf = (tt, j) => {
        const r = tt.rows.find((x) => x.kind === "total" && /^total assets/i.test(x.label) && x.values[j] !== null)
          || tt.rows.find((x) => x.kind === "total" && /liabilities \+ net equity/i.test(x.label));
        return r ? r.values[j] : null;
      };
      const tot = totalOf(t, i), ctot = ct ? totalOf(ct, ci) : null;
      const conv = (v, rate, total) => {
        if (v === null || v === undefined) return null;
        if (state.units === "usd") return rate ? v / rate : null;           // millions of pesos / (pesos per dollar) = millions of dollars
        if (state.units === "pct") return total ? (v / total) * 100 : null;
        return v / 1000;                                                    // billions of pesos
      };
      const fmt = (v) => (v === null ? "–" : (v = +v.toFixed(state.units === "usd" ? 0 : 1), state.units === "pct") ? (v < 0 ? "−" : "") + Math.abs(v).toFixed(1) + "%"
        : (v < 0 ? "−" : "") + Math.abs(v).toLocaleString(LOCALE, { maximumFractionDigits: state.units === "usd" ? 0 : 1, minimumFractionDigits: state.units === "usd" ? 0 : 1 }));
      const fmtChg = (v) => (v === null ? "–" : (v = +v.toFixed(state.units === "usd" ? 0 : 1), v > 0 ? "+" : v < 0 ? "−" : "") + (state.units === "pct" ? Math.abs(v).toFixed(1) + " pp"
        : Math.abs(v).toLocaleString(LOCALE, { maximumFractionDigits: state.units === "usd" ? 0 : 1, minimumFractionDigits: state.units === "usd" ? 0 : 1 })));
      const cmap = new Map();
      if (ct) { const ks = keyed(ct); ct.rows.forEach((r, j) => cmap.set(ks[j], r)); }
      const ks = keyed(t);
      const valLabel = (T.valuation_label || "").toLowerCase();
      const csv = [];
      const side = (code, title) => {
        const head = [h("th", {}, title), h("th", {}, fD(state.date))];
        if (ct) head.push(h("th", {}, fD(state.cdate)), h("th", {}, "Change"));
        const body = t.rows.map((r, j) => {
          if (r.side !== code) return null;
          const a = r.values ? conv(r.values[i], fx, tot) : null;
          const cr = ct ? cmap.get(ks[j]) : null;
          const b = cr && cr.values ? conv(cr.values[ci], cfx, ctot) : null;
          const mark = valLabel && r.label.toLowerCase().startsWith(valLabel) ? " †" : "";
          const cls = r.kind === "total" ? "total" : r.kind === "less" ? "less" : r.kind === "computed" ? "computed" : r.level === 0 ? "main" : "";
          const cells = [h("td", { class: "pres", style: `padding-left:${10 + r.level * 16}px` }, niceLabel(r.label) + mark),
            h("td", {}, r.kind === "less" || r.kind === "header" ? "" : fmt(a))];
          if (ct) cells.push(h("td", {}, r.kind === "less" || r.kind === "header" ? "" : fmt(b)), h("td", {}, r.kind === "less" || a === null || b === null ? "" : fmtChg(a - b)));
          csv.push([code === "A" ? "Assets" : "Liabilities and net equity", niceLabel(r.label), a ?? "", ...(ct ? [b ?? "", a !== null && b !== null ? a - b : ""] : [])]);
          return h("tr", { class: cls }, cells);
        });
        return h("div", { class: "bs-side" }, h("div", { class: "table-scroll" },
          h("table", { class: "data bs" }, h("thead", {}, h("tr", {}, head)), h("tbody", {}, body))));
      };
      grid.replaceChildren(side("A", "Assets"), side("L", "Liabilities and net equity"));
      const unitText = state.units === "usd" ? "Millions of US dollars, at each balance's exchange rate"
        : state.units === "pct" ? "Percent of total assets on each date" : `Billions of pesos of each ${T.monthly ? "month" : "date"}`;
      const rateText = [fx ? `${fD(state.date)}: ${fx.toLocaleString(LOCALE, { maximumFractionDigits: 2 })} pesos per dollar` : null,
        ct && cfx ? `${fD(state.cdate)}: ${cfx.toLocaleString(LOCALE, { maximumFractionDigits: 2 })}` : null].filter(Boolean).join("; ");
      unitsNote.textContent = `${unitText}.${rateText ? " Exchange rate " + rateText + "." : ""}${ct ? " Lines are matched by name; a line renamed or regrouped between the two dates shows no change." : ""}`;
      const vn = [valuationAt(state.date), ct ? valuationAt(state.cdate) : null];
      const notes = [];
      if (vn[0]) notes.push(h("p", { class: "chips-note" }, h("b", {}, `† On ${fD(state.date)}: `), vn[0].text));
      if (vn[1] && vn[1] !== vn[0]) notes.push(h("p", { class: "chips-note" }, h("b", {}, `† On ${fD(state.cdate)}: `), vn[1].text));
      const bcraNotes = [...new Set([...(t.notes || []), ...(ct && ct !== t ? ct.notes || [] : [])])];
      if (bcraNotes.length) notes.push(h("details", { class: "table-view" }, h("summary", {}, "BCRA's notes to these balances"),
        bcraNotes.map((n) => h("p", { class: "chips-note" }, n))));
      notesEl.replaceChildren(...notes);
      view = { header: ["side", "line", `${state.group ? state.group + " " : ""}${state.date} (${unitText})`, ...(ct ? [state.cdate, "change"] : [])], rows: csv };
    }

    const onCSV = () => { if (view) downloadBlob(toCSV(view.header, view.rows), `${ind.id}_${state.group ? state.group + "_" : ""}${state.date}${state.cdate ? "_vs_" + state.cdate : ""}_${state.units}.csv`, "text/csv"); };
    appendAll(card,
      h("div", { class: "controls" }, gSel ? h("label", { class: "base-pick" }, h("span", {}, "Group:"), gSel) : null,
        h("label", { class: "base-pick" }, h("span", {}, "Balance:"), ySel, dSel),
        h("label", { class: "base-pick" }, h("span", {}, "Compare with:"), cySel, cdSel), clearBtn, h("span", { class: "spacer" }), uSeg),
      guide, unitsNote, grid, notesEl,
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", T.source_url ? h("a", { href: T.source_url, target: "_blank", rel: "noopener" }, ind.source_label) : ind.source_label,
          ` · Latest: ${fD(ind.last_obs)}`, ...srcTail(ind)),
        h("div", { class: "actions" },
          h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the balance sheet in this view as CSV" }, "CSV"))));
    card.draw = () => render().catch((e) => { console.error(e); grid.replaceChildren(h("div", { class: "error-box" }, "The balance sheet could not be loaded.")); });
    return card;
  }

  // ---------- card: the ten largest institutions and their balance-sheet mix ----------
  function top10Card(ind) {
    const T = ind.table;
    const card = cardFrame(ind, true);
    let data = null;
    const state = { date: null, side: "assets" };
    const dSel = h("select", { class: "select", "aria-label": "Date" });
    dSel.addEventListener("change", () => { state.date = dSel.value; render(); });
    const sSeg = segmented([["assets", "Assets"], ["funding", "Funding"], ["summary", "Summary"]], state.side, (k) => { state.side = k; sSeg.update(k); render(); }, "View");
    const tableEl = h("div", { class: "table-scroll top10" });
    const hint = h("p", { class: "hint" });
    const pct = (v) => (v === null || v === undefined ? "–" : (v < 0 ? "−" : "") + fx(Math.abs(v), 1));
    const SUMMARY = [["public_total", "Public sector (Treasury, provinces, BCRA notes and repos)"], ["loans_private", "Loans to the private sector"],
      ["liquid", "Cash and BCRA current accounts"], ["fx_share_dep", "Dollar share of deposits"], ["loans_to_dep", "Loans / deposits"], ["equity", "Net equity"]];
    let view = null;

    function render() {
      const t = data.tables[state.date];
      const cols = state.side === "summary" ? SUMMARY : data.rows[state.side];
      // Shade each cell relative to its column's range, so differences stand out.
      const all = [...t.banks, ...t.benchmarks];
      const range = Object.fromEntries(cols.map(([k]) => { const v = all.map((r) => r[k]).filter((x) => x !== null && x !== undefined); return [k, [Math.min(...v), Math.max(...v)]]; }));
      const shade = (k, v) => { const [a, b] = range[k]; if (v === null || v === undefined || b <= a) return null; const f = (v - a) / (b - a); return `background: color-mix(in srgb, var(--accent) ${Math.round(f * 28)}%, transparent)`; };
      const head = h("tr", {}, h("th", {}, "#"), h("th", {}, "Institution"), h("th", {}, "Share of system assets"), cols.map(([, l]) => h("th", {}, l)));
      const body = t.banks.map((b) => h("tr", {}, h("td", {}, String(b.rank)),
        h("td", { class: "pres" }, b.name, b.group ? h("span", { class: "at" }, ` ${LANG === "es" ? ({ public: "pública", private: "privada" }[b.group] || b.group) : b.group}`) : null),
        h("td", {}, pct(b.assets_share)), cols.map(([k]) => h("td", { style: shade(k, b[k]) }, pct(b[k])))));
      const bench = t.benchmarks.map((b, i) => h("tr", { class: i === 0 ? "bench first" : "bench" }, h("td", {}, ""), h("td", { class: "pres" }, h("b", {}, b.name)), h("td", {}, ""),
        cols.map(([k]) => h("td", { style: shade(k, b[k]) }, pct(b[k])))));
      tableEl.replaceChildren(h("table", { class: "data top" }, h("thead", {}, head), h("tbody", {}, body, bench)));
      const what = state.side === "assets" ? "Percent of each institution's total assets." : state.side === "funding" ? "Percent of each institution's total assets (liabilities plus net equity)." : "Percent of assets, except the dollar share (percent of deposits) and loans / deposits.";
      hint.textContent = `${what} ${t.n} institutions in the system. Shading: higher values within each column are darker.`;
      view = { header: ["rank", "institution", "share_of_system_assets", ...cols.map(([k]) => k)],
        rows: [...t.banks.map((b) => [b.rank, b.name, b.assets_share, ...cols.map(([k]) => b[k] ?? "")]), ...t.benchmarks.map((b) => ["", b.name, "", ...cols.map(([k]) => b[k] ?? "")])] };
    }
    const onCSV = () => { if (view) downloadBlob(toCSV(view.header, view.rows), `${ind.id}_${state.date}_${state.side}.csv`, "text/csv"); };
    appendAll(card, h("div", { class: "controls" }, h("label", { class: "base-pick" }, h("span", {}, "Date:"), dSel), h("span", { class: "spacer" }), sSeg),
      hint, tableEl, ind.note ? h("p", { class: "chips-note" }, ind.note) : null,
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", T.source_url ? h("a", { href: T.source_url, target: "_blank", rel: "noopener" }, ind.source_label) : ind.source_label, ` · Latest: ${fmtShortMonth(ind.last_obs)}`, ...srcTail(ind)),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download this table as CSV" }, "CSV"))));
    card.draw = async () => {
      if (!data) {
        try { data = await getJSON(`${DATA}${T.path}${T.file}`); } catch (e) { console.error(e); tableEl.replaceChildren(h("div", { class: "error-box" }, "The table could not be loaded.")); return; }
        const ds = data.dates.slice().reverse();
        dSel.replaceChildren(...ds.map((d) => h("option", { value: d }, d === data.latest ? `${fmtShortMonth(d)} (latest)` : (d.slice(5, 7) === "12" ? `Dec ${d.slice(0, 4)}` : fmtShortMonth(d)))));
        state.date = data.latest; dSel.value = state.date;
      }
      render();
    };
    return card;
  }

  // The recession card's track record and factor cross-check (pipeline/sources/recession.py), in the page's language.
  function recessionNote(R) {
    const es = LANG === "es", out = [];
    const n = (v) => Number(v).toLocaleString(LOCALE, { maximumFractionDigits: 1 });
    if (R.median_entry !== null && R.median_entry !== undefined) {
      const since = R.from ? fmtMonth(R.from) : "2016";
      const missed = R.missed ? (es ? ` (${R.missed} sin señal)` : ` (${R.missed} missed)`) : (es ? ", ninguna sin señal" : ", none missed");
      out.push(es
        ? `Historial en tiempo real desde ${since}, con cada publicación del EMAE tal como salió: en ${R.recessions} recesiones${missed}, la probabilidad superó el 50% una mediana de ${n(R.median_entry)} meses de datos después del inicio y bajó del 50% una mediana de ${n(R.median_exit)} meses después del fin (sume unos dos meses por la demora de publicación). Meses por encima del 50% fuera de una recesión fechada: ${R.false_alarms}.`
        : `Real-time record since ${since}, using each EMAE release as published: across ${R.recessions} recessions${missed}, the probability passed 50% a median of ${n(R.median_entry)} data months after each began and fell below 50% a median of ${n(R.median_exit)} months after it ended (add about two months for EMAE's release lag). Months above 50% outside a dated recession: ${R.false_alarms}.`);
    }
    const F = R.factor_check;
    if (F) out.push(es
      ? `Control: el mismo modelo aplicado a un factor común del EMAE, la producción industrial (IPI), la construcción (ISAC) y el empleo registrado da ${Math.round(100 * F.probability)}% para ${fmtMonth(F.month)}, con datos de industria y construcción un mes más recientes que el EMAE.`
      : `Cross-check: the same model on a common factor of EMAE, industrial production (IPI), construction (ISAC) and registered employment gives ${Math.round(100 * F.probability)}% for ${fmtMonth(F.month)}, with industry and construction data a month newer than EMAE.`);
    return out.length ? h("p", { class: "chips-note no-tr" }, out.join(" ")) : null;
  }

  // ---------- card: revision tracker (GDP, EMAE): first print vs today, and one period's path ----------
  // Year × month table of monthly (or 12-month) rates, shaded on a log scale; e.g. the CPI.
  function yearMonthCard(ind) {
    const card = cardFrame(ind, true);
    const ES = LANG === "es";
    const keys = Object.keys(ind.variants);
    const state = { variant: ind.default.variant || keys[0], rate: "mom" };
    const vSeg = segmented(keys.map((k) => [k, ind.variants[k].label]), state.variant, (k) => { state.variant = k; vSeg.update(k); draw(); }, "Series");
    const rSeg = segmented([["mom", ES ? "m/m %" : "m/m %"], ["ytd", ES ? "acum. %" : "YTD %"], ["yoy", ES ? "i.a. %" : "y/y %"]], state.rate, (k) => { state.rate = k; rSeg.update(k); draw(); }, "Rate");
    const wrap = h("div", { class: "ym-wrap" });
    const note = h("p", { class: "chips-note" });
    const MONTH = (m) => new Date(Date.UTC(2001, m, 1)).toLocaleString(LOCALE, { month: "short", timeZone: "UTC" }).replace(".", "");
    let csv = null;
    const shade = (v, top) => {
      if (v === null) return null;
      if (v < 0) return `color-mix(in srgb, var(--series-2, #5B8DB8) ${Math.round(20 + 50 * Math.min(1, -v / 2))}%, transparent)`;
      const s = Math.min(1, Math.log1p(v) / Math.log1p(top));
      return `color-mix(in srgb, var(--accent) ${Math.round(6 + 74 * s)}%, transparent)`;
    };
    function draw() {
      const vals = ind.variants[state.variant].values, lv = new Map(ind.dates.map((d, i) => [d, vals[i]]));
      const lag = state.rate === "mom" ? 1 : 12;
      const rows = new Map();
      ind.dates.forEach((d, i) => {
        const prev = state.rate === "ytd" ? lv.get(`${+d.slice(0, 4) - 1}-12-01`) ?? null   // since the previous December
          : ind.dates[i - lag] && monthIndex(ind.dates[i - lag]) === monthIndex(d) - lag ? vals[i - lag] : null;
        const r = vals[i] !== null && prev ? 100 * (vals[i] / prev - 1) : null;
        const y = +d.slice(0, 4);
        if (!rows.has(y)) rows.set(y, new Array(12).fill(null));
        rows.get(y)[+d.slice(5, 7) - 1] = r;
      });
      const years = [...rows.keys()].filter((y) => rows.get(y).some((v) => v !== null)).sort((a, b) => b - a);
      const all = years.flatMap((y) => rows.get(y)).filter((v) => v !== null);
      const top = Math.max(...all, 1);
      const last = ind.dates.filter((d, i) => vals[i] !== null).pop();
      const at = (y, m) => lv.get(`${y}-${String(m).padStart(2, "0")}-01`) ?? null;
      const f1 = (v) => (v === null ? "" : fx(v, 1));
      const header = [ES ? "Año" : "Year", ...Array.from({ length: 12 }, (_, m) => MONTH(m)), ES ? "Dic/dic" : "Dec/Dec", ES ? "Prom. mensual" : "Monthly avg."];
      const csvRows = [];
      const body = years.map((y) => {
        const r = rows.get(y);
        const dec = at(y, 12), pdec = at(y - 1, 12);
        let tot = null, ytd = false;
        if (dec !== null && pdec !== null) tot = 100 * (dec / pdec - 1);
        else if (pdec !== null) { const k = r.reduce((a, v, i) => (v !== null ? i : a), -1); if (k >= 0 && at(y, k + 1) !== null) { tot = 100 * (at(y, k + 1) / pdec - 1); ytd = true; } }
        // Average monthly rate: the geometric mean of the year's monthly rates, (1 + Dec/Dec)^(1/12) - 1 (year to date: over the months published).
        const have = Array.from({ length: 12 }, (_, m) => at(y, m + 1)).map((v, m) => (v !== null ? m + 1 : 0)).filter(Boolean);
        const nMonths = have.length ? have[have.length - 1] : 0;
        const ytdLevel = nMonths ? at(y, nMonths) : null;
        const avg = pdec !== null && ytdLevel !== null && nMonths ? 100 * (Math.pow(ytdLevel / pdec, 1 / nMonths) - 1) : null;
        csvRows.push([y, ...r.map((v) => (v === null ? "" : v.toFixed(2))), tot === null ? "" : tot.toFixed(2), avg === null ? "" : avg.toFixed(2)]);
        return h("tr", {},
          h("td", { class: "ym-y" }, String(y)),
          ...r.map((v, m) => h("td", { class: `${y}-${String(m + 1).padStart(2, "0")}-01` === last ? "ym-last" : null, style: v === null ? null : `background:${shade(v, top)}`, title: v === null ? null : `${MONTH(m)} ${y}: ${fx(v, 1)}%` }, f1(v))),
          h("td", { class: "ym-tot" }, tot === null ? "–" : [fx(tot, 1), ytd ? h("span", { class: "ym-ytd" }, ES ? " acum." : " ytd") : null]),
          h("td", { class: "ym-avg" }, avg === null ? "–" : fx(avg, 1)));
      });
      csv = { header, rows: csvRows };
      wrap.replaceChildren(h("table", { class: "ym-table" },
        h("thead", {}, h("tr", {}, header.map((c, i) => h("th", { class: i === 0 ? "ym-y" : i === 13 ? "ym-tot" : null }, c)))),
        h("tbody", {}, body)));
      note.textContent = ES ? (state.rate === "ytd"
        ? "Cada celda es la inflación acumulada desde el diciembre anterior, de modo que diciembre coincide con dic/dic. El sombreado crece con la tasa en escala logarítmica. La celda recuadrada es el último mes. Prom. mensual: la tasa mensual constante que, compuesta, da la inflación dic/dic del año (media geométrica; en el año en curso, sobre los meses publicados)."
        : state.rate === "mom"
        ? "Cada celda es la variación del mes respecto del mes anterior (serie original). El sombreado crece con la tasa en escala logarítmica, para que se lean tanto 2% como 25%. La celda recuadrada es el último mes. Dic/dic: la inflación del año (acumulada en el año en curso). Prom. mensual: la tasa mensual constante que, compuesta, da la inflación dic/dic del año (media geométrica; en el año en curso, sobre los meses publicados)."
        : "Cada celda es la variación respecto del mismo mes del año anterior. El sombreado crece con la tasa en escala logarítmica. La celda recuadrada es el último mes. Dic/dic: la inflación del año (acumulada en el año en curso). Prom. mensual: la tasa mensual constante que, compuesta, da la inflación dic/dic del año (media geométrica; en el año en curso, sobre los meses publicados).")
        : state.rate === "ytd"
        ? "Each cell is inflation accumulated since the previous December (year to date), so December equals Dec/Dec. Shading grows with the rate on a log scale. The outlined cell is the latest month. Monthly avg.: the constant monthly rate that compounds to the year's Dec/Dec (geometric mean; months published so far for the current year)."
        : state.rate === "mom"
        ? "Each cell is the month's change over the previous month (original series). Shading grows with the rate on a log scale, so 2% and 25% both read. The outlined cell is the latest month. Dec/Dec: the year's inflation (year to date for the current year). Monthly avg.: the constant monthly rate that compounds to the year's Dec/Dec (geometric mean; months published so far for the current year)."
        : "Each cell is the change over the same month a year earlier. Shading grows with the rate on a log scale. The outlined cell is the latest month. Dec/Dec: the year's inflation (year to date for the current year). Monthly avg.: the constant monthly rate that compounds to the year's Dec/Dec (geometric mean; months published so far for the current year).";
    }
    const onCSV = () => { if (csv) downloadBlob(toCSV(csv.header, csv.rows), `${ind.id}_${state.variant}_${state.rate}.csv`, "text/csv"); };
    appendAll(card, h("div", { class: "controls" }, vSeg, rSeg), wrap, note, methodLine(ind),
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", ind.source_label, ` · Latest: ${fmtPeriod(ind.last_obs, ind.frequency)}`, ...srcTail(ind)),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the data in this view as CSV" }, "CSV"),
          h("a", { class: "btn", href: `${DATA}${ind.id}${ES ? ".es" : ""}.csv`, download: `${ind.id}_all.csv`, title: "All variants, levels, as published" }, "All data"))));
    draw();
    card.draw = () => {};
    return card;
  }

  // The economy under each presidency: rows of measures, one column per term. No colors, no ranks.
  // IMF program page (pipeline/imf_program.py): five cards from one payload, by `ind.imf_view`.
  // Wording: the IMF's status exactly as printed; the Monitor's numbers are called estimates.
  // The US Treasury's swap line with the BCRA: ESF monthly statements and a timeline.
  function swapCard(ind) {
    const D = ind.swap;
    const card = cardFrame(ind, true);
    const ES = LANG === "es";
    const monthLabel = (ym) => new Date(ym + "-01T00:00:00Z").toLocaleDateString(LOCALE, { month: "short", year: "numeric", timeZone: "UTC" });
    const dayLabel = (d) => (d.length === 7 ? monthLabel(d) : new Date(d + "T00:00:00Z").toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }));
    const num = (v, d = 1) => (v === null || v === undefined ? "–" : v.toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d }));
    const S = D.statements.filter((r) => r.ceiling_usd_bn !== null);
    const last = S[S.length - 1];
    const drawn = last.outstanding_usd_bn || 0;
    const fig = (label, value, sub, cls) => h("div", { class: "swap-fig" + (cls ? " " + cls : "") },
      h("div", { class: "lab" }, label), h("div", { class: "val" }, value), sub ? h("div", { class: "sub" }, sub) : null);
    const figs = h("div", { class: "swap-figs" },
      fig(ES ? "Monto máximo" : "Ceiling", `US$${num(last.ceiling_usd_bn, 0)} ${ES ? "mil millones" : "billion"}`, ES ? "Acuerdo de Estabilización Cambiaria" : "Exchange Stabilization Agreement"),
      fig(ES ? "Utilizado al cierre del mes" : "Drawn at month-end", (drawn > 0 ? `US$${num(drawn, 1)} ${ES ? "mil millones" : "billion"}` : "US$0"),
        drawn > 0 ? (ES ? "uso vigente" : "drawing outstanding") : (ES ? "sin uso vigente" : "nothing outstanding"), drawn > 0 ? "neg" : null),
      fig(ES ? "Último estado del ESF" : "Latest ESF statement", monthLabel(last.month), h("a", { href: last.url, target: "_blank", rel: "noopener" }, ES ? "Notas (PDF)" : "Notes (PDF)")));
    const key = (d) => (d.length === 7 ? d + "-31" : d);   // a month-only date goes after the dated events of that month
    const events = D.events.slice().sort((a, b) => (key(a.date) < key(b.date) ? 1 : -1)).map((e) => h("li", {},
      h("span", { class: "when" }, dayLabel(e.date)),
      e.url ? h("a", { href: (ES && e.url_es) || e.url, target: "_blank", rel: "noopener" }, ES ? e.event_es : e.event_en) : (ES ? e.event_es : e.event_en),
      h("span", { class: "who" }, tr(e.source))));
    const rows = D.statements.slice().reverse().map((r) => h("tr", {},
      h("td", { class: "pres" }, h("a", { href: r.url, target: "_blank", rel: "noopener" }, monthLabel(r.month))),
      h("td", {}, num(r.ceiling_usd_bn, 1)), h("td", {}, num(r.outstanding_usd_bn, 1)),
      h("td", {}, num(r.pesos_held_usd_m, 0))));
    const head = ES ? ["Estado del ESF", "Monto máximo, US$ mil M", "Utilizado, US$ mil M", "Pesos en el ESF, US$ M"]
                    : ["ESF statement", "Ceiling, US$ bn", "Drawn, US$ bn", "Pesos held by the ESF, US$ m"];
    const note = ind.note ? h("p", { class: "chips-note" }, ind.note) : null;
    const csv = h("button", { class: "btn", type: "button", title: "Download as CSV",
      onclick: () => downloadBlob(toCSV(["month", "ceiling_usd_bn", "outstanding_usd_bn", "pesos_held_usd_m", "url"],
        D.statements.map((r) => [r.month, r.ceiling_usd_bn, r.outstanding_usd_bn, r.pesos_held_usd_m, r.url])), "us_swap_esf_statements.csv", "text/csv") }, "CSV");
    appendAll(card, figs,
      h("div", { class: "imf-status swap-body" },
        h("div", {}, h("h4", {}, ES ? "Cronología" : "Timeline"), h("ul", { class: "swap-events" }, events)),
        h("div", {}, h("h4", {}, ES ? "Lo que informa el Tesoro cada mes" : "What the Treasury reports each month"),
          h("div", { class: "imf-wrap" }, h("table", { class: "data imf-table swap-table" },
            h("thead", {}, h("tr", {}, head.map((x) => h("th", {}, x)))), h("tbody", {}, rows))))),
      note, methodLine(ind),
      h("div", { class: "card-foot" }, h("span", {}, (ES ? "Fuente: " : "Source: "), ind.source_label, ...srcTail(ind)), h("div", { class: "actions" }, csv)));
    card.draw = () => {};
    return card;
  }
  function imfCard(ind) {
    const D = ind.imf;
    const card = cardFrame(ind, true);
    const ES = LANG === "es";
    const fmtDate = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const testLabel = (iso) => (iso.slice(8) === "13" ? fmtDate(iso) : (ES ? "fin de " : "end-") + new Date(iso + "T00:00:00Z").toLocaleDateString(LOCALE, { month: "short", year: "numeric", timeZone: "UTC" }));
    const num = (v, d = 1) => (v === null || v === undefined ? "–" : (v < 0 ? "−" : "") + Math.abs(v).toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d }));
    const STATUS_ES = { "Met": "Cumplido", "Not met": "No cumplido", "Completed (prior action)": "Cumplida (acción previa)", "Pending assessment": "A evaluar",
      "Modified": "Modificado", "Modified (due date moved from end-December 2026)": "Modificado (plazo movido desde fin de diciembre de 2026)",
      "Disbursed": "Desembolsado", "Staff-level agreement": "Acuerdo técnico", "Scheduled": "Programado" };
    const st = (x) => (ES ? STATUS_ES[x] || x : x);
    const foot = (extra) => h("div", { class: "card-foot" },
      h("span", {}, (ES ? "Fuente: " : "Source: "), ind.source_label, ...srcTail(ind)),
      h("div", { class: "actions" }, extra));
    const csvBtn = (header, rows, name) => h("button", { class: "btn", type: "button", title: "Download as CSV",
      onclick: () => downloadBlob(toCSV(header, rows), name, "text/csv") }, "CSV");
    const note = ind.note ? h("p", { class: "chips-note" }, ind.note) : null;

    const legend = () => h("div", { class: "imf-legend", "aria-label": ES ? "Colores de estado" : "Status colors" },
      h("span", { class: "imf-st met" }, ES ? "Cumplido" : "Met"),
      h("span", { class: "imf-st not" }, ES ? "No cumplido" : "Not met"),
      h("span", { class: "imf-st pending" }, ES ? "por evaluar" : "to be assessed"),
      h("span", { class: "imf-st none" }, ES ? "sin estado impreso" : "no status printed"));

    if (ind.imf_view === "status") {
      const docs = D.calendar.filter((r) => r.kind === "document").sort((a, b) => (a.date < b.date ? 1 : -1));
      const today = new Date().toISOString().slice(0, 10);
      const next = D.calendar.filter((r) => r.kind === "next" && r.date >= today).sort((a, b) => (a.date < b.date ? -1 : 1));
      const item = (r, isDoc) => h("li", {},
        h("span", { class: "when" }, r.date_text ? tr(r.date_text) : fmtDate(r.date)),
        r.url ? h("a", { href: (ES && r.url_es) || r.url, target: "_blank", rel: "noopener" }, ES ? r.label_es : r.label) : (ES ? r.label_es : r.label));
      appendAll(card, h("div", { class: "imf-status" },
        h("div", {}, h("h4", {}, ES ? "Últimos documentos del FMI" : "Latest IMF documents"), h("ul", {}, docs.map((r) => item(r, true)))),
        h("div", {}, h("h4", {}, ES ? "Próximas fechas" : "Next dates"),
          next.length ? h("ul", {}, next.map((r) => item(r, false))) : h("p", {}, ES ? "Sin fechas anunciadas." : "No dates announced."))),
        note, foot([]));
      card.draw = () => {};
      return card;
    }

    if (ind.imf_view === "targets") {
      const tbody = h("tbody", {});
      const pick = h("select", { class: "imf-pick", "aria-label": ES ? "Meta" : "Target" },
        h("option", { value: "" }, ES ? "Todas las metas" : "All targets"),
        D.targets.map((t) => h("option", { value: t.key }, tr(t.label))));
      const rows = [], csv = [];
      D.targets.forEach((t) => {
        const d1 = t.units === "%" || t.units === "billions of US dollars" ? 1 : 1;
        const tag = (el) => { el._key = t.key; rows.push(el); };
        tag(h("tr", { class: "sc-sec" }, h("td", { colspan: 6 }, tr(t.label), h("span", { class: "imf-units" }, ` · ${tr(t.units)}`))));
        t.dates.forEach((x) => {
          const revised = x.revised !== null && x.first !== null && x.revised !== x.first;
          const status = x.status ? h("span", { class: `imf-st ${x.status === "Met" ? "met" : "not"}` }, st(x.status))
            : x.actual !== null ? h("span", { class: "imf-st none", title: ES ? "El informe no imprime un estado para esta fecha" : "The report prints no status for this date" }, ES ? "sin estado impreso" : "no status printed")
            : h("span", { class: "imf-st pending" }, ES ? "por evaluar" : "to be assessed");
          tag(h("tr", { class: x.note ? "imf-has-note" : null },
            h("td", { class: "pres" }, testLabel(x.date), h("div", { class: "imf-kind" }, tr(x.kind_label))),
            h("td", {}, num(x.first, d1)),
            h("td", { class: revised ? "imf-rev" : null, title: x.third !== null ? (ES ? "Modificada en la 3.ª revisión" : "Modified at the third review") : null }, x.revised === null ? "–" : num(x.revised, d1)),
            h("td", {}, num(x.adjusted, d1)),
            h("td", {}, h("b", {}, num(x.actual, d1))),
            h("td", {}, status)));
          if (x.note) tag(h("tr", { class: "imf-note-row" }, h("td", { colspan: 6 }, tr(x.note))));
          csv.push([t.key, x.date, x.kind, x.first, x.second, x.third, x.adjusted, x.actual, x.status || "", x.note || "", x.source]);
        });
      });
      const head = ES ? ["Fecha de evaluación", "Meta (1.ª revisión)", "Revisada (revisiones posteriores)", "Ajustada", "Resultado", "Estado (FMI)"]
        : ["Test date", "Target (first review)", "Revised (later reviews)", "Adjusted", "Outcome", "Status (IMF)"];
      const show = () => {
        const k = pick.value;
        tbody.replaceChildren(...rows.filter((r) => !k || r._key === k));
      };
      pick.addEventListener("change", show);
      show();
      appendAll(card, h("div", { class: "controls" }, pick), legend(), h("div", { class: "imf-wrap" }, h("table", { class: "data imf-table" },
        h("thead", {}, h("tr", {}, head.map((x) => h("th", {}, x)))), tbody)), note, methodLine(ind),
        foot(csvBtn(["target", "test_date", "kind", "target_first_review", "target_second_review", "target_third_review", "adjusted", "outcome", "status", "note", "source"], csv, "imf_program_targets.csv")));
      card.draw = () => {};
      return card;
    }

    if (ind.imf_view === "benchmarks") {
      const rows = D.benchmarks.map((b) => h("tr", {},
        h("td", {}, String(b.id)),
        h("td", { class: "imf-bm" }, ES ? b.benchmark_es : b.benchmark, h("div", { class: "imf-kind" }, tr(b.area))),
        h("td", {}, /^\d{4}-/.test(b.due) ? testLabel(b.due) : tr(b.due)),
        h("td", {}, h("span", { class: `imf-st ${b.status === "Met" || b.status.startsWith("Completed") ? "met" : b.status === "Not met" ? "not" : b.status.startsWith("Modified") ? "mod" : "pending"}` }, st(b.status)))));
      const head = ES ? ["", "Reforma", "Plazo", "Estado (última revisión)"] : ["", "Reform", "Due", "Status (latest review)"];
      appendAll(card, h("div", { class: "imf-wrap" }, h("table", { class: "data imf-table" },
        h("thead", {}, h("tr", {}, head.map((x, j) => h("th", { class: j === 1 ? "imf-txt" : null }, x)))), h("tbody", {}, rows))), note, methodLine(ind),
        foot(csvBtn(["id", "area", "due", "status", "status_as_of", "benchmark", "source"], D.benchmarks.map((b) => [b.id, b.area, b.due, b.status, b.status_as_of, b.benchmark, b.source]), "imf_program_benchmarks.csv")));
      card.draw = () => {};
      return card;
    }

    if (ind.imf_view === "purchases") {
      const total = D.purchases.reduce((a, p) => a + p.sdr_m, 0);
      const done = D.purchases.filter((p) => p.status === "Disbursed").reduce((a, p) => a + p.sdr_m, 0);
      const rows = D.purchases.map((p) => h("tr", {},
        h("td", { class: "pres" }, fmtDate(p.available)), h("td", {}, num(p.sdr_m, 0)), h("td", {}, `${p.quota_pct}%`),
        h("td", { class: "imf-txt" }, tr(p.condition), p.note ? h("div", { class: "imf-kind" }, tr(p.note)) : null),
        h("td", {}, h("span", { class: `imf-st ${p.status === "Disbursed" ? "met" : p.status === "Scheduled" ? "sched" : "pending"}` }, st(p.status)))));
      rows.push(h("tr", { class: "total" }, h("td", { class: "pres" }, h("b", {}, "Total")), h("td", {}, h("b", {}, num(total, 0))), h("td", {}, "479%"),
        h("td", {}, ES ? `Desembolsado: ${num(done, 0)} (${Math.round(100 * done / total)}%)` : `Disbursed: ${num(done, 0)} (${Math.round(100 * done / total)}%)`), h("td", {})));
      const head = ES ? ["Disponible desde", "DEG millones", "% de la cuota", "Condición", "Estado"] : ["Available on or after", "SDR millions", "% of quota", "Condition", "Status"];
      appendAll(card, h("div", { class: "imf-wrap" }, h("table", { class: "data imf-table" },
        h("thead", {}, h("tr", {}, head.map((x, j) => h("th", { class: j === 3 ? "imf-txt" : null }, x)))), h("tbody", {}, rows))), note, methodLine(ind),
        foot(csvBtn(["available", "sdr_m", "quota_pct", "condition", "status", "note", "source"], D.purchases.map((p) => [p.available, p.sdr_m, p.quota_pct, p.condition, p.status, p.note, p.source]), "imf_program_purchases.csv")));
      card.draw = () => {};
      return card;
    }

    // Trackers: the Monitor's estimate (line or bars) against targets and the IMF's outcomes.
    const T = ind.imf_view === "nir" ? D.nir : D.fiscal;
    const isNir = ind.imf_view === "nir";
    const unit = isNir ? (ES ? "US$ miles de millones" : "US$ billions") : (ES ? "miles de millones de pesos" : "billions of pesos");
    const chartEl = h("div", { class: "chart", role: "img", "aria-label": ind.title });
    const hint = h("p", { class: "hint" });
    const tests = T.tests;
    const lastI = T.values.length - 1;
    const nextTest = tests.find((x) => x.date >= T.latest && x.current !== null);
    const lastVal = T.values[lastI];
    const amt = (v) => (isNir ? `US$ ${num(v)} ${ES ? "miles de millones" : "billion"}` : `${num(v)} ${unit}`);
    hint.textContent = (ES ? "Estimación del Monitor al " : "Monitor's estimate at ") + fmtDate(T.latest) + `: ${amt(lastVal)}` +
      (nextTest ? (ES ? `. Meta para ${testLabel(nextTest.date)}: ${amt(nextTest.current)}` : `. Target for ${testLabel(nextTest.date)}: ${amt(nextTest.current)}`) : "") + ".";
    function traces() {
      const ink = cssVar("--ink");
      const out = [];
      if (isNir) {
        out.push({ type: "scatter", mode: "lines", name: ES ? "Estimación del Monitor" : "Monitor's estimate", x: T.dates, y: T.values,
          line: { color: groupColor("slate"), width: 2 }, hovertemplate: `%{x|%d %b %Y}: <b>%{y:.1f}</b><extra></extra>` });
      } else {
        out.push({ type: "bar", name: ES ? "Estimación del Monitor (acumulado del año)" : "Monitor's estimate (year to date)", x: T.dates, y: T.values,
          marker: { color: groupColor("sage"), line: { width: 0 } }, hovertemplate: `%{x|%b %Y}: <b>%{y:,.0f}</b><extra></extra>` });
      }
      const shown = tests.filter((x) => x.current !== null);
      out.push({ type: "scatter", mode: "markers", name: ES ? "Meta (vigente)" : "Target (current)", x: shown.map((x) => x.date), y: shown.map((x) => x.current),
        marker: { symbol: "line-ew-open", size: 22, line: { width: 3, color: groupColor("copper") }, color: groupColor("copper") },
        hovertemplate: `${ES ? "Meta" : "Target"} %{x|%d %b %Y}: <b>%{y:,.1f}</b><extra></extra>` });
      const orig = tests.filter((x) => x.first !== null && x.second !== null && x.second !== x.first);
      if (orig.length) out.push({ type: "scatter", mode: "markers", name: ES ? "Meta original (1.ª revisión)" : "Original target (first review)", x: orig.map((x) => x.date), y: orig.map((x) => x.first),
        marker: { symbol: "line-ew-open", size: 22, line: { width: 2, color: groupColor("copper"), dash: "dot" }, color: groupColor("copper"), opacity: 0.55 },
        hovertemplate: `${ES ? "Meta original" : "Original target"} %{x|%d %b %Y}: <b>%{y:,.1f}</b><extra></extra>` });
      const act = tests.filter((x) => x.actual !== null);
      const dot = (x) => (x.status === "Met" ? cssVar("--pos") : x.status === "Not met" ? cssVar("--neg") : ink);
      out.push({ type: "scatter", mode: "markers", name: ES ? "Resultado informado por el FMI (color: estado)" : "Outcome reported by the IMF (color: status)", x: act.map((x) => x.date), y: act.map((x) => x.actual),
        marker: { symbol: "circle", size: 10, color: act.map(dot), line: { color: cssVar("--surface"), width: 1.5 } },
        customdata: act.map((x) => (x.status ? st(x.status) : (ES ? "sin estado impreso" : "no status printed"))),
        hovertemplate: `${ES ? "FMI" : "IMF"} %{x|%d %b %Y}: <b>%{y:,.1f}</b> (%{customdata})<extra></extra>` });
      return out;
    }
    function draw() {
      const legend = { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: cssVar("--ink") } };
      Plotly.react(chartEl, traces(), baseLayout({
        yaxis: { tickformat: isNir ? ".0f" : ",.0f", title: { text: unit }, zeroline: true },
        extra: { showlegend: true, legend, bargap: 0.3, margin: { l: 70, r: 16, t: 60, b: 40 } },
      }), PLOT_CONFIG);
    }
    const onCSV = () => downloadBlob(toCSV(["date", isNir ? "nir_change_since_end2024_usd_bn" : "primary_balance_ytd_ars_bn"], T.dates.map((d, j) => [d, T.values[j]])), `${ind.id}.csv`, "text/csv");
    const onPNG = () => exportPNG(ind, traces(), `${ind.title}, ${unit}`, { suffix: "", signed: false }, `${ind.id}.png`, {});
    appendAll(card, hint, chartEl, note, methodLine(ind),
      foot([h("button", { class: "btn", type: "button", onclick: onPNG }, "PNG"), h("button", { class: "btn", type: "button", onclick: onCSV }, "CSV")]));
    card.draw = () => draw();
    return card;
  }

  function scorecardCard(ind) {
    const T = ind.scorecard;
    const card = cardFrame(ind, true);
    const ES = LANG === "es";
    const num = (v, d, signed) => {
      if (v === null || v === undefined) return "–";
      const s = Math.abs(v).toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d });
      return (v < 0 ? "−" : signed && v > 0 ? "+" : "") + s;
    };
    const yr = (iso) => (iso ? iso.slice(0, 4) : "");
    const fmtDate = (iso) => new Date(iso + "T00:00:00Z").toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
    const per = (iso) => (iso.length === 4 ? iso : iso.length >= 10 && iso.slice(8, 10) !== "01" ? fmtDate(iso) : fmtShortMonth(iso));
    const text = (r, c) => {
      if (!c) return "–";
      const mark = (c.partial ? "*" : "") + (c.annual ? "†" : "");
      if (r.measure === "se") return `${num(c.start, r.decimals)} → ${num(c.end, r.decimals)}${mark}`;
      const signed = r.measure === "diff" || r.measure === "cum" || (r.measure === "ann" && r.key === "gdp_pc");
      return `${num(c.value, r.decimals, signed)}${r.unit}${mark}`;
    };
    const head = h("tr", {}, h("th", { class: "sc-label" }, ""),
      T.terms.map((p) => h("th", {}, h("div", { class: "sc-name" }, p.short),
        h("div", { class: "sc-years" }, `${yr(p.start)}–${p.end ? yr(p.end) : (ES ? "hoy" : "today")}`))));
    const body = [];
    const csvRows = [];
    let sec = null;
    T.rows.forEach((r) => {
      if (r.section !== sec) { sec = r.section; body.push(h("tr", { class: "sc-sec" }, h("td", { colspan: T.terms.length + 1 }, tr(sec)))); }
      body.push(h("tr", {},
        h("td", { class: "sc-label" }, h("a", { href: `${ROOT}${r.slug}/#ind-${r.card}` }, tr(r.label))),
        r.cells.map((c) => h("td", { title: c ? `${per(c.from)} → ${per(c.to)}` : null, class: c ? null : "sc-na" }, text(r, c)))));
      csvRows.push([r.label, ...r.cells.map((c) => (c ? (r.measure === "se" ? `${c.start} -> ${c.end}` : c.value) + (c.partial ? "*" : "") + (c.annual ? "†" : "") : ""))]);
    });
    const onCSV = () => downloadBlob(toCSV(["Measure", ...T.terms.map((p) => p.short)], csvRows), `${ind.id}.csv`, "text/csv");
    appendAll(card,
      h("div", { class: "sc-wrap" }, h("table", { class: "sc-table" }, h("thead", {}, head), h("tbody", {}, body))),
      ind.note ? h("p", { class: "chips-note" }, ind.note) : null, methodLine(ind),
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", ind.source_label, ` · Latest: ${T.latest ? fmtDate(T.latest) : "–"}`),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the table as CSV" }, "CSV"))));
    card.draw = () => {};
    return card;
  }

  function revisionsCard(ind) {
    const T = ind.table;
    const card = cardFrame(ind, true);
    let data = null, csv = null;
    const Q = (ind.frequency || T.frequency) === "Q";
    const ES = LANG === "es";
    const short = Q ? "q/q" : "m/m";
    const state = { measure: "short", view: "first", period: null };
    const mSeg = segmented([["short", `${short}, seasonally adjusted`], ["yy", "y/y, original"]], state.measure, (k) => { state.measure = k; mSeg.update(k); draw(); }, "Measure");
    const vSeg = segmented([["first", "First print vs today"], ["path", "One period's revisions"]], state.view, (k) => { state.view = k; vSeg.update(k); draw(); }, "View");
    const pSel = h("select", { class: "select", "aria-label": Q ? "Quarter" : "Month" });
    pSel.addEventListener("change", () => { state.period = pSel.value; draw(); });
    const pPick = h("label", { class: "base-pick" }, h("span", {}, Q ? "Quarter:" : "Month:"), pSel);
    const chartEl = h("div", { class: "chart tall-ish", role: "img", "aria-label": "Revisions" });
    const hint = h("p", { class: "hint" });
    const statsEl = h("div", { class: "rer-grid rev-stats" });
    const per = (iso) => (Q ? fmtPeriod(iso, "Q") : fmtShortMonth(iso));
    const pct = (v, d = 1) => (v === null || v === undefined ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${fx(Math.abs(v), d)}%`);
    const pp = (v) => (v === null || v === undefined ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${fx(Math.abs(v), 2)} pp`);
    const M = () => data.measures[state.measure];
    const lab = () => (ES ? (state.measure === "short" ? `Crecimiento ${Q ? "t/t" : "m/m"}, desestacionalizado` : "Crecimiento interanual, serie original")
      : (state.measure === "short" ? `${short} growth, seasonally adjusted` : "y/y growth, original series"));

    function statsTiles() {
      const S = M().stats;
      const tile = (k, v, s) => h("div", { class: "rer-tile" }, h("div", { class: "rer-k" }, k), h("div", { class: "rer-v" }, v), h("div", { class: "rer-s" }, s));
      const span = ES ? `${per(S.from)} a ${per(S.to)}, ${S.n} ${Q ? "trimestres" : "meses"}` : `${per(S.from)} to ${per(S.to)}, ${S.n} ${Q ? "quarters" : "months"}`;
      statsEl.replaceChildren(
        tile("Average size of the revision", `${fx(S.mean_abs, 2)} pp`, ES ? `De la primera estimación a hoy, en valor absoluto (${span})` : `First print to today, in absolute value (${span})`),
        tile("Average direction", pp(S.mean), S.mean > 0.05 ? "First prints have tended to understate growth" : S.mean < -0.05 ? "First prints have tended to overstate growth" : "No clear direction"),
        tile("Changed sign", ES ? `${S.sign_changes} de ${S.n}` : `${S.sign_changes} of ${S.n}`, "First print and today's figure on opposite sides of zero"),
        tile("Largest revision", `${fx(S.max_abs, 1)} pp`, "In absolute value"));
    }

    function drawFirst() {
      const rows = M().rows.filter((r) => r.latest !== null);
      const x = rows.map((r) => r.period);
      const c0 = cssVar(SERIES_VARS[0]), ink3 = cssVar("--ink-3");
      // One thin segment per period from first print to today's figure.
      const sx = [], sy = [];
      rows.forEach((r) => { sx.push(r.period, r.period, null); sy.push(r.first, r.latest, null); });
      const traces = [
        { type: "scatter", mode: "lines", x: sx, y: sy, line: { color: ink3, width: 1 }, hoverinfo: "skip", showlegend: false, _light: "#85909A" },
        { type: "scatter", mode: "markers", name: "First print", x, y: rows.map((r) => r.first), marker: { size: 7, color: "rgba(0,0,0,0)", line: { color: c0, width: 1.6 } }, _slot: 0,
          customdata: rows.map((r) => [r.first_release]), hovertemplate: ES ? "Primera estimación: <b>%{y:.1f}%</b><extra></extra>" : "First print: <b>%{y:.1f}%</b><extra></extra>" },
        { type: "scatter", mode: "markers", name: "Today", x, y: rows.map((r) => r.latest), marker: { size: 7, color: c0 }, _slot: 0,
          customdata: rows.map((r) => [(r.latest - r.first).toFixed(1), r.releases]),
          hovertemplate: ES ? "Hoy: <b>%{y:.1f}%</b> (revisado %{customdata[0]} pp en %{customdata[1]} publicaciones)<extra></extra>"
            : "Today: <b>%{y:.1f}%</b> (revised %{customdata[0]} pp over %{customdata[1]} releases)<extra></extra>" },
      ];
      // Scale: without the 2020 collapse and rebound, which would flatten every other period (zoom out to see them).
      const vals = rows.filter((r) => !/^2020-0[3-9]/.test(r.period)).flatMap((r) => [r.first, r.latest]);
      const lo = Math.min(...vals), hi = Math.max(...vals), pad = 0.12 * (hi - lo);
      Plotly.react(chartEl, traces, baseLayout({
        xaxis: { hoverformat: "%b %Y" }, yaxis: { range: [lo - pad, hi + pad], ticksuffix: "%", zeroline: true },
        extra: { showlegend: true, legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: cssVar("--ink") } },
          hovermode: "x unified", margin: { l: 52, r: 16, t: 40, b: 36 } },
      }), PLOT_CONFIG);
      hint.textContent = ES ? `${lab()}: los puntos vacíos son la primera cifra publicada; los llenos, la de hoy. La línea entre ambos es la revisión total. 2020 queda fuera de escala; haga doble clic en el gráfico para verlo.`
        : `${lab()}: hollow dots are the first published figure, solid dots today's. The line between them is the total revision. 2020 is off the scale; double-click the chart to see it.`;
      csv = { header: ["period", "first_print", "first_release", "today", "revision_pp", "releases"],
        rows: rows.map((r) => [r.period, r.first, r.first_release, r.latest, +(r.latest - r.first).toFixed(1), r.releases]) };
    }

    function drawPath() {
      const P = M().paths, keys = Object.keys(P).sort();
      if (!state.period || !P[state.period]) {
        // Default: the latest period with at least four releases.
        state.period = keys.filter((k) => P[k].length >= 4).pop() || keys[keys.length - 1];
      }
      pSel.replaceChildren(...keys.slice().reverse().map((k) => h("option", { value: k }, per(k))));
      pSel.value = state.period;
      const path = P[state.period];
      const tr = [{ type: "scatter", mode: "lines+markers", name: per(state.period), x: path.map((p) => p[0].length === 7 ? `${p[0]}-15` : p[0]), y: path.map((p) => p[1]),
        line: { color: cssVar(SERIES_VARS[0]), width: 2, shape: "hv" }, marker: { size: 6, color: cssVar(SERIES_VARS[0]) }, _slot: 0,
        hovertemplate: ES ? `Publicación del %{x|%d %b %Y}: <b>%{y:.1f}%</b><extra></extra>` : `Release of %{x|%d %b %Y}: <b>%{y:.1f}%</b><extra></extra>` }];
      Plotly.react(chartEl, tr, baseLayout({
        xaxis: { hoverformat: "%d %b %Y" }, yaxis: { ticksuffix: "%", zeroline: true },
        extra: { showlegend: false, hovermode: "closest", margin: { l: 52, r: 16, t: 16, b: 36 } },
      }), PLOT_CONFIG);
      const first = path[0][1], last = path[path.length - 1][1];
      hint.textContent = ES ? `${lab()} de ${per(state.period)}, tal como se publicó en cada difusión: primero ${pct(first)}, hoy ${pct(last)} (${pp(+(last - first).toFixed(2))} en ${path.length} publicaciones).`
        : `${lab()} for ${per(state.period)}, as published in each release: first ${pct(first)}, now ${pct(last)} (${pp(+(last - first).toFixed(2))} over ${path.length} releases).`;
      csv = { header: ["period", "release", "value"], rows: path.map((p) => [state.period, p[0], p[1]]) };
    }

    function draw() {
      if (!data) return;
      pPick.style.display = state.view === "path" ? "" : "none";
      statsTiles();
      if (state.view === "first") drawFirst(); else drawPath();
    }
    const onCSV = () => { if (csv) downloadBlob(toCSV(csv.header, csv.rows), `${ind.id}_${state.measure}_${state.view}.csv`, "text/csv"); };
    appendAll(card, h("div", { class: "controls" }, vSeg, mSeg, pPick), hint, chartEl, statsEl,
      ind.note ? h("p", { class: "chips-note" }, ind.note) : null, methodLine(ind),
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", ind.source_label, ` · ${ES ? "Último período" : "Latest period"}: ${ind.last_obs ? per(ind.last_obs) : "–"}`, ...srcTail(ind)),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the data in this view as CSV" }, "CSV"),
          h("a", { class: "btn", href: `${DATA}${T.path}${T.file}`, download: `${ind.id}_all.json`, title: "Every release, first prints and revision paths (JSON)" }, "All data"))));
    card.draw = async () => {
      if (!data) {
        try { data = await getJSON(`${DATA}${T.path}${T.file}`); } catch (e) { console.error(e); chartEl.replaceChildren(h("div", { class: "error-box" }, "The revisions could not be loaded.")); return; }
      }
      draw();
    };
    return card;
  }

  // ---------- card: GDP per capita since 1820 (Maddison Project), by release ----------
  function maddisonCard(ind) {
    const T = ind.table;
    const card = cardFrame(ind, true);
    const ES = LANG === "es";
    const EVENTS = [
      [1890, "Baring crisis", "Crisis Baring"], [1914, "First World War: the export boom ends", "Primera Guerra Mundial: termina el auge exportador"],
      [1930, "Coup; the Great Depression", "Golpe de Estado; la Gran Depresión"], [1946, "Perón takes office", "Asume Perón"],
      [1955, "Coup ends Perón's government", "Un golpe termina el gobierno de Perón"], [1966, "Onganía coup", "Golpe de Onganía"],
      [1975, "Rodrigazo", "Rodrigazo"], [1976, "Coup; Martínez de Hoz program", "Golpe de Estado; programa de Martínez de Hoz"],
      [1982, "Malvinas war; debt crisis", "Guerra de Malvinas; crisis de la deuda"], [1985, "Plan Austral", "Plan Austral"],
      [1989, "Hyperinflation", "Hiperinflación"], [1991, "Convertibility", "Convertibilidad"],
      [2001, "Crisis, default and end of Convertibility (2001-02)", "Crisis, default y fin de la Convertibilidad (2001-02)"],
      [2018, "Exchange-rate crisis; IMF program", "Crisis cambiaria; programa con el FMI"], [2020, "Pandemic", "Pandemia"], [2023, "Milei takes office", "Asume Milei"],
    ];
    const BENCH = ["USA", "we12", "latam", "AUS", "CAN", "ESP", "ITA", "CHL", "BRA"];
    const state = { view: "level", release: null, compare: "", base: false, baseYear: 1950, picks: new Set(["USA", "we12"]),
      sample: "all", weight: "countries", events: true, from: 1870, mode: "chart", tunits: "pct",
      cols: ["USA", "we12", "AUS", "CAN", "ESP", "ITA", "CHL", "BRA", "latam"] };
    const TABLE_YEARS = [1870, 1913, 1929, 1950, 1975, 2000, 2015];
    let index = null, csv = null;
    const cache = {};
    const load = async (rel) => (cache[rel] = cache[rel] || await getJSON(`${DATA}${T.path}mpd${rel}.json`));
    const names = ES && typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["es"], { type: "region" }) : null;
    const cname = (D, k) => {
      if (D.regions[k]) return tr(D.regions[k].label);
      const c = D.countries[k]; if (!c) return k;
      if (names && c.a2) { try { return names.of(c.a2) || c.n; } catch (e) { /* unknown */ } }
      return c.n;
    };
    const vals = (D, k) => (D.regions[k] ? D.regions[k].g : D.countries[k] ? D.countries[k].g : null);

    const chartEl = h("div", { class: "chart tall", role: "img", "aria-label": "GDP per capita since 1820" });
    const hint = h("p", { class: "hint" });
    const evList = h("ol", { class: "lr-events" });
    const srcEl = h("details", { class: "lr-sources" });
    const vSeg = segmented([["level", "Level (log scale)"], ["pct", "World percentile"], ["rel", "Relative to"]], state.view, (k) => { state.view = k; vSeg.update(k); draw(); }, "View");
    const relSel = h("select", { class: "select", "aria-label": "Release" });
    const cmpSel = h("select", { class: "select", "aria-label": "Compare with release" });
    relSel.addEventListener("change", () => { state.release = relSel.value; draw(); });
    cmpSel.addEventListener("change", () => { state.compare = cmpSel.value; if (state.compare && state.view === "level") { state.base = true; baseChk.checked = true; } draw(); });
    const baseChk = h("input", { type: "checkbox", "aria-label": "Base year = 100" });
    const baseIn = h("input", { type: "number", class: "select lr-year", min: "1820", max: "2025", step: "1", value: String(state.baseYear), "aria-label": "Base year" });
    baseChk.addEventListener("change", () => { state.base = baseChk.checked; draw(); });
    baseIn.addEventListener("change", () => { state.baseYear = +baseIn.value || 1950; draw(); });
    const fromSel = h("select", { class: "select", "aria-label": "From" }, [1820, 1870, 1900, 1950, 1990].map((y) => h("option", { value: String(y) }, String(y))));
    fromSel.value = String(state.from);
    fromSel.addEventListener("change", () => { state.from = +fromSel.value; draw(); });
    const sSeg = segmented([["all", "All countries with data"], ["s1950", "Countries with data since 1950"], ["s1913", "Since 1913"]], state.sample, (k) => { state.sample = k; sSeg.update(k); draw(); }, "Sample");
    const wSeg = segmented([["countries", "Share of countries"], ["pop", "Share of world population"]], state.weight, (k) => { state.weight = k; wSeg.update(k); draw(); }, "Weight");
    const evBtn = h("button", { class: "btn toggle", type: "button", "aria-pressed": "true", onclick: () => { state.events = !state.events; evBtn.setAttribute("aria-pressed", String(state.events)); draw(); } }, "Events");
    const chips = h("div", { class: "chips lr-chips" });
    const addSel = h("select", { class: "select", "aria-label": "Add a country" });
    addSel.addEventListener("change", () => { if (addSel.value) { state.picks.add(addSel.value); addSel.value = ""; draw(); } });
    const lab = (t, el) => h("label", { class: "base-pick" }, h("span", {}, t), el);
    const mSeg = segmented([["chart", "Chart"], ["table", "Table"]], state.mode, (k) => { state.mode = k; mSeg.update(k); draw(); }, "View");
    mSeg.classList.add("card-switch");
    const tuSeg = segmented([["pct", "% of each"], ["level", "Levels"]], state.tunits, (k) => { state.tunits = k; tuSeg.update(k); draw(); }, "Units");
    const tableWrap = h("div", { class: "sc-wrap lr-bench" });
    const rowA = h("div", { class: "controls" }, vSeg, tuSeg, lab("Release:", relSel), lab("Compare with:", cmpSel), h("span", { class: "spacer" }), lab("From:", fromSel), evBtn);
    const baseWrap = h("label", { class: "base-pick" }, baseChk, h("span", {}, "Base year = 100:"), baseIn);
    const rowB = h("div", { class: "controls" }, baseWrap, sSeg, wSeg);
    const rowC = h("div", { class: "controls" }, chips, addSel);

    function fillChips(D) {
      chips.replaceChildren(...BENCH.filter((k) => vals(D, k)).map((k) => {
        const on = state.picks.has(k);
        return h("button", { class: "chip" + (on ? " on" : ""), type: "button", "aria-pressed": String(on),
          onclick: () => { on ? state.picks.delete(k) : state.picks.add(k); draw(); } }, cname(D, k));
      }), ...[...state.picks].filter((k) => !BENCH.includes(k)).map((k) => h("button", { class: "chip on", type: "button", "aria-pressed": "true",
        onclick: () => { state.picks.delete(k); draw(); } }, `${cname(D, k)} ×`)));
      const all = Object.keys(D.countries).filter((k) => k !== "ARG" && !BENCH.includes(k)).sort((a, b) => cname(D, a).localeCompare(cname(D, b), LOCALE));
      addSel.replaceChildren(h("option", { value: "" }, ES ? "Agregar un país…" : "Add a country…"), ...all.map((k) => h("option", { value: k }, cname(D, k))));
    }

    // Percentile of Argentina among a sample of countries, each year.
    function percentile(D) {
      const Y = D.years, C = D.countries, i50 = Y.indexOf(1950), i13 = Y.indexOf(1913);
      let members = Object.keys(C).filter((k) => k !== "ARG");
      if (state.sample !== "all") members = members.filter((k) => { const g = C[k].g; for (let i = i50; i < Y.length; i++) if (g[i] === null) return false; return state.sample === "s1950" || g[i13] !== null; });
      const fixed = state.sample !== "all";
      const out = [], cnt = [];
      Y.forEach((y, i) => {
        const a = C.ARG.g[i];
        let ms = members.filter((k) => C[k].g[i] !== null);
        if (a === null || (fixed && ms.length < members.length) || ms.length < 10) { out.push(null); cnt.push(ms.length); return; }
        if (state.weight === "pop") {
          ms = ms.filter((k) => C[k].p[i] !== null);
          const tot = ms.reduce((s, k) => s + C[k].p[i], 0), below = ms.reduce((s, k) => s + (C[k].g[i] < a ? C[k].p[i] : 0), 0);
          out.push(tot ? 100 * below / tot : null);
        } else out.push(100 * ms.filter((k) => C[k].g[i] < a).length / ms.length);
        cnt.push(ms.length);
      });
      return { y: out, n: cnt, members: fixed ? members.length : null };
    }

    function series(D, dashed, suffix) {
      const Y = D.years, iB = Y.indexOf(state.baseYear);
      const lines = [];
      const arg = D.countries.ARG.g.slice();
      const ext = D.extension && !dashed ? D.extension : null;
      const scale = (arr) => (state.base && iB >= 0 ? (arr[iB] ? arr.map((v) => (v === null ? null : 100 * v / arr[iB])) : arr.map(() => null)) : arr);
      if (state.view === "level") {
        lines.push({ key: "ARG", name: cname(D, "ARG"), y: scale(arg), x: Y, ext });
        [...state.picks].forEach((k) => { const v = vals(D, k); if (v) lines.push({ key: k, name: cname(D, k), y: scale(v), x: Y }); });
      } else if (state.view === "rel") {
        [...state.picks].forEach((k) => {
          const v = vals(D, k); if (!v) return;
          const r = arg.map((a, i) => (a !== null && v[i] ? 100 * a / v[i] : null));
          lines.push({ key: k, name: ES ? `Argentina / ${cname(D, k)}` : `Argentina / ${cname(D, k)}`, y: state.base && iB >= 0 ? (r[iB] ? r.map((x) => (x === null ? null : 100 * x / r[iB])) : r.map(() => null)) : r, x: Y });
        });
      } else {
        const P = percentile(D);
        lines.push({ key: "pct", name: ES ? "Percentil de la Argentina" : "Argentina's percentile", y: P.y, x: Y, n: P.n, members: P.members });
      }
      return lines.map((l) => ({ ...l, dashed, suffix }));
    }

    // Benchmark years: Argentina's GDP per capita, world rank, and as % of the columns' countries or regions (each column picks its own).
    function benchTable(D) {
      const Y = D.years, iy = (y) => Y.indexOf(y);
      const years = TABLE_YEARS.filter((y) => y >= D.first && y <= D.last);
      if (!years.includes(D.last)) years.push(D.last);
      const ext = D.extension ? D.extension.years.slice(-1)[0] : null;
      const evOf = (y) => { if (y === D.last) return null; const n = EVENTS.findIndex((e) => e[0] === y || e[0] === y + 1); if (n < 0) return null;
        const e = EVENTS[n]; return `${e[0] === y ? "" : (ES ? "antes de " : "before ")}(${n + 1}) ${ES ? e[2] : e[1]}`; };
      const opts = [...Object.keys(D.regions), ...Object.keys(D.countries).filter((k) => k !== "ARG").sort((a, b) => cname(D, a).localeCompare(cname(D, b), LOCALE))];
      const colSel = (j) => {
        const s = h("select", { class: "select lr-col", "aria-label": ES ? "País o región" : "Country or region" },
          h("optgroup", { label: ES ? "Regiones" : "Regions" }, Object.keys(D.regions).map((k) => h("option", { value: k }, cname(D, k)))),
          h("optgroup", { label: ES ? "Países" : "Countries" }, opts.filter((k) => !D.regions[k]).map((k) => h("option", { value: k }, cname(D, k)))));
        s.value = opts.includes(state.cols[j]) ? state.cols[j] : opts[0];
        s.addEventListener("change", () => { state.cols[j] = s.value; draw(); });
        return s;
      };
      const num = (v) => (v === null || v === undefined ? "–" : Math.round(v).toLocaleString(LOCALE));
      const rows = [], csvRows = [];
      const rowFor = (y, a, isExt) => {
        const i = iy(y);
        const all = isExt ? [] : Object.keys(D.countries).map((k) => D.countries[k].g[i]).filter((v) => v !== null && v !== undefined);
        const rank = a !== null && all.length ? `${all.filter((v) => v > a).length + 1} ${ES ? "de" : "of"} ${all.length}` : "–";
        const cells = state.cols.map((k) => {
          const v = isExt ? null : (vals(D, k) || [])[i] ?? null;
          if (state.tunits === "level") return { t: num(v), v };
          const r = a !== null && v ? 100 * a / v : null;
          return { t: r === null ? "–" : `${Math.round(r)}%`, v: r, rich: r !== null && r >= 100 };
        });
        const ev = isExt ? (ES ? "Extendido con datos del INDEC" : "Extended with INDEC data") : evOf(y);
        rows.push(h("tr", {}, h("td", { class: "sc-label" }, h("b", {}, String(y) + (isExt ? "‡" : "")), ev ? h("span", { class: "ev" }, ev) : null),
          h("td", {}, num(a)), h("td", {}, rank), cells.map((c, j) => h("td", { class: (j === 0 ? "grp" : "") + (c.rich ? " hi" : "") }, c.t))));
        csvRows.push([y + (isExt ? " (extension)" : ""), a === null ? "" : Math.round(a), rank, ...cells.map((c) => (c.v === null ? "" : state.tunits === "level" ? Math.round(c.v) : c.v.toFixed(1)))]);
      };
      years.forEach((y) => rowFor(y, D.countries.ARG.g[iy(y)], false));
      if (ext && ext > D.last) rowFor(ext, D.extension.values.slice(-1)[0], true);
      tableWrap.replaceChildren(h("table", { class: "sc-table" },
        h("thead", {}, h("tr", {}, h("th", { class: "sc-label" }, ES ? "Año" : "Year"),
          h("th", {}, "Argentina", h("span", { class: "ev" }, tr(D.unit))), h("th", {}, ES ? "Posición mundial" : "World rank", h("span", { class: "ev" }, ES ? "entre los países con datos" : "of countries with data")),
          state.cols.map((k, j) => h("th", { class: j === 0 ? "grp" : "" }, colSel(j))))),
        h("tbody", {}, rows)));
      hint.style.display = "";
      hint.textContent = (state.tunits === "pct"
        ? (ES ? `PIB per cápita de la Argentina como % del de cada país o región elegido en los encabezados; en negrita, donde la Argentina era más rica. ` : `Argentina's GDP per capita as % of each country or region chosen in the column headers; bold where Argentina was richer. `)
        : (ES ? `PIB per cápita en ${tr(D.unit)}. ` : `GDP per capita in ${tr(D.unit)}. `))
        + (ES ? `Versión ${state.release}. Las regiones son promedios ponderados por población de los países de la versión. Posición mundial: entre los países que la versión cubre ese año, que varían, de modo que posiciones muy alejadas en el tiempo no son estrictamente comparables.`
          : `${state.release} release. Regions are population-weighted averages of the release's own country figures. World rank: among the countries the release covers that year, which vary, so ranks far apart in time are not strictly comparable.`)
        + (ext && ext > D.last ? (ES ? ` ‡ Solo la Argentina: extendida con el crecimiento del PIB real del INDEC; los demás países terminan en ${D.last}.` : ` ‡ Argentina only: extended with INDEC's real GDP growth; the other countries end in ${D.last}.`) : "");
      csv = { header: ["year", "Argentina", "world rank", ...state.cols.map((k) => cname(D, k))], rows: csvRows };
    }

    async function draw() {
      if (!index) return;
      const D = await load(state.release);
      const D2 = state.compare && state.view !== "pct" ? await load(state.compare) : null;
      relSel.value = state.release;
      const TB = state.mode === "table";
      for (const el of [vSeg, cmpSel.parentElement, fromSel.parentElement, evBtn, rowB, rowC, chartEl, evList]) el.style.display = TB ? "none" : "";
      tuSeg.style.display = tableWrap.style.display = TB ? "" : "none";
      if (TB) { benchTable(D); return; }
      cmpSel.replaceChildren(h("option", { value: "" }, ES ? "ninguna" : "none"), ...index.releases.filter((r) => r !== state.release).map((r) => h("option", { value: r }, r)));
      cmpSel.value = state.compare && state.compare !== state.release ? state.compare : "";
      fillChips(D);
      baseWrap.style.display = state.view === "pct" ? "none" : "";
      sSeg.style.display = wSeg.style.display = state.view === "pct" ? "" : "none";
      rowC.style.display = state.view === "pct" ? "none" : "";
      cmpSel.parentElement.style.display = state.view === "pct" ? "none" : "";
      let lines = series(D, false, "");
      if (D2) lines = lines.concat(series(D2, true, ` (${state.compare})`));
      const colorOf = {}; let slot = 0;
      const traces = [];
      lines.forEach((l) => {
        if (colorOf[l.key] === undefined) colorOf[l.key] = l.key === "ARG" || l.key === "pct" ? 0 : (++slot);
        const c = cssVar(SERIES_VARS[colorOf[l.key] % SERIES_VARS.length]);
        const fmt = state.view === "pct" ? "%{y:.0f}" : state.view === "rel" || state.base ? "%{y:.1f}" : "%{y:,.0f}";
        traces.push({ type: "scatter", mode: "lines", name: `${l.name}${l.suffix}`, x: l.x.map((y) => `${y}-07-01`), y: l.y, connectgaps: false,
          line: { color: c, width: l.key === "ARG" || l.key === "pct" ? 2.6 : 1.8, dash: l.dashed ? "dash" : "solid" }, _slot: colorOf[l.key],
          customdata: l.n ? l.n : undefined,
          hovertemplate: `${l.name}${l.suffix}: <b>${fmt}</b>${l.n ? (ES ? " (%{customdata} países)" : " (%{customdata} countries)") : ""}<extra></extra>` });
        if (l.ext) {
          const x0 = l.x.indexOf(l.ext.from), base = l.y[x0], raw = D.countries.ARG.g[x0];
          traces.push({ type: "scatter", mode: "lines", name: ES ? "Argentina, extendida con datos del INDEC" : "Argentina, extended with INDEC data",
            x: [l.ext.from, ...l.ext.years].map((y) => `${y}-07-01`), y: [base, ...l.ext.values.map((v) => (state.base ? base * v / raw : v))],
            line: { color: c, width: 2.2, dash: "dot" }, _slot: 0, hovertemplate: `%{x|%Y}: <b>${fmt}</b><extra></extra>` });
        }
      });
      const shapes = [], annotations = [];
      const x1 = `${(D.extension ? D.extension.years.slice(-1)[0] : D.last)}-12-31`;
      if (state.events) EVENTS.forEach(([y], n) => {
        if (y < state.from) return;
        shapes.push({ type: "line", xref: "x", yref: "paper", x0: `${y}-07-01`, x1: `${y}-07-01`, y0: 0, y1: 1, line: { color: cssVar("--ink-3"), width: 1, dash: "dot" }, _light: "#85909A" });
        annotations.push({ xref: "x", yref: "paper", x: `${y}-07-01`, y: 1.0, yanchor: "bottom", showarrow: false, text: `<b>${n + 1}</b>`, font: { size: 11, color: cssVar("--accent-ink") } });
      });
      if (state.view === "pct" || state.view === "rel" || state.base) shapes.push({ type: "line", xref: "paper", yref: "y", x0: 0, x1: 1,
        y0: state.view === "pct" ? 50 : 100, y1: state.view === "pct" ? 50 : 100, line: { color: cssVar("--ink-2"), width: 1, dash: "dash" }, _light: "#5A6872" });
      const ylog = state.view === "level";
      Plotly.react(chartEl, traces, baseLayout({
        xaxis: { range: [`${state.from}-01-01`, x1], hoverformat: "%Y" },
        yaxis: ylog ? { type: "log", tickformat: ",.0f" } : state.view === "pct" ? { range: [0, 100], ticksuffix: "" } : {},
        extra: { showlegend: true, legend: { orientation: "h", x: 0, y: 1.08, yanchor: "bottom", font: { color: cssVar("--ink") } }, hovermode: "x unified",
          shapes, annotations, margin: { l: 60, r: 16, t: 56, b: 36 } },
      }), PLOT_CONFIG);
      evList.replaceChildren(...(state.events ? EVENTS.filter(([y]) => y >= state.from).map(([y, en, es_]) => h("li", { value: String(EVENTS.findIndex((e) => e[0] === y) + 1) }, h("b", {}, `${y} `), ES ? es_ : en)) : []));
      // Hint: what is shown, in which units.
      const unit = tr(D.unit);
      const P = lines.find((l) => l.key === "pct");
      hint.textContent = state.view === "level"
        ? (state.base ? (ES ? `PIB per cápita, ${state.baseYear} = 100 (escala logarítmica). Versión ${state.release}.` : `GDP per capita, ${state.baseYear} = 100 (log scale). ${state.release} release.`)
          : (ES ? `PIB per cápita en ${unit} (escala logarítmica). Versión ${state.release}.` : `GDP per capita in ${unit} (log scale). ${state.release} release.`))
          + (D.extension && !state.compare ? (ES ? ` Punteado: la Argentina después de ${D.extension.from}, con el crecimiento del PIB real del INDEC y el de la población según sus proyecciones del Censo 2022 (${fx(D.extension.pop_growth, 2)}% anual en promedio).` : ` Dotted: Argentina after ${D.extension.from}, with INDEC's real GDP growth and population growth from its 2022-census projections (${fx(D.extension.pop_growth, 2)}% a year on average).`) : "")
          + (D2 ? (ES ? ` Discontinuas: versión ${state.compare}.` : ` Dashed: ${state.compare} release.`) : "")
        : state.view === "rel"
          ? (ES ? `PIB per cápita de la Argentina como % del de cada país o región${state.base ? `, ${state.baseYear} = 100` : ""}. Las regiones son promedios ponderados por población de los países de la versión, solo en años con todos sus miembros.`
              : `Argentina's GDP per capita as % of each country's or region's${state.base ? `, ${state.baseYear} = 100` : ""}. Regions are population-weighted averages of the release's countries, only in years with every member present.`)
            + (D2 ? (ES ? ` Discontinuas: versión ${state.compare}.` : ` Dashed: ${state.compare} release.`) : "")
          : (ES ? `Porcentaje de ${state.weight === "pop" ? "la población mundial que vive en países" : "los países"} con un PIB per cápita menor que el de la Argentina. ${state.sample === "all" ? "Muestra: todos los países con datos cada año (la cobertura crece: pase el cursor para ver cuántos)." : `Muestra fija: ${P.members} países con datos ${state.sample === "s1913" ? "en 1913 y " : ""}cada año desde 1950; antes de 1950, solo los años en que todos tienen datos.`}`
            : `Share of ${state.weight === "pop" ? "the world's population living in countries" : "countries"} with a lower GDP per capita than Argentina. ${state.sample === "all" ? "Sample: every country with data each year (coverage grows over time: hover for the count)." : `Fixed sample: ${P.members} countries with data ${state.sample === "s1913" ? "in 1913 and " : ""}every year since 1950; before 1950, only the years when all of them have data.`}`);
      csv = { header: ["year", ...traces.map((t) => t.name)], rows: D.years.map((y, i) => [y, ...lines.map((l) => l.y[i])]) };
      // Citation: the release, and the original sources of the countries shown (the release's citation policy).
      const shown = state.view === "pct" ? [] : ["ARG", ...[...state.picks].flatMap((k) => (D.regions[k] ? D.regions[k].members : [k]))];
      const S = D.sources || {};
      srcEl.replaceChildren(h("summary", {}, ES ? "Fuentes y cita" : "Sources and citation"), h("p", {}, D.citation),
        ...(state.view === "pct" ? [h("p", {}, ES ? "La vista de percentiles usa todos los países de la versión: ver las fuentes de cada país en la hoja Sources de la base." : "The percentile view uses every country in the release: see each country's sources in the database's Sources sheet.")]
          : Object.keys(S).length ? [h("ul", {}, [...new Set(shown)].filter((k) => S[k]).map((k) => h("li", {}, h("b", {}, cname(D, k)), ": ", S[k].map((r) => `${r[0]}: ${r[1]}`).join("; "))))] : []));
    }
    const onCSV = () => { if (csv) downloadBlob(toCSV(csv.header, csv.rows), `${ind.id}_${state.mode === "table" ? "table_" + state.tunits : state.view}_${state.release}.csv`, "text/csv"); };
    appendAll(card, mSeg, rowA, rowB, rowC, hint, chartEl, tableWrap, evList, ind.note ? h("p", { class: "chips-note" }, ind.note) : null, srcEl, methodLine(ind),
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", T.source_url ? h("a", { href: T.source_url, target: "_blank", rel: "noopener" }, ind.source_label) : ind.source_label, ...srcTail(ind)),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the data in this view as CSV" }, "CSV"))));
    card.draw = async () => {
      if (!index) {
        try { index = await getJSON(`${DATA}${T.path}${T.file}`); } catch (e) { console.error(e); chartEl.replaceChildren(h("div", { class: "error-box" }, "The data could not be loaded.")); return; }
        state.release = index.releases[0];
        relSel.replaceChildren(...index.releases.map((r) => h("option", { value: r }, r)));
      }
      draw();
    };
    return card;
  }

  // ---------- International page: groups of countries and annual indicators ----------
  // Shared state: the country group chosen on any card applies to every card on the page.
  const INTL = { index: null, group: "latam", listeners: new Set(), loading: null };
  INTL.load = () => (INTL.loading = INTL.loading || getJSON(`${DATA}tables/intl/index.json`).then((x) => (INTL.index = x)));
  INTL.setGroup = (g) => { INTL.group = g; INTL.listeners.forEach((f) => f()); };
  const intlNames = LANG === "es" && typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["es"], { type: "region" }) : null;
  const intlName = (iso) => { const c = INTL.index && INTL.index.countries[iso]; if (!c) return iso; if (intlNames && c.a2) { try { return intlNames.of(c.a2) || c.n; } catch (e) { /* unknown */ } } return c.n; };
  function intlGroups() {
    const G = INTL.index.groups, out = [["world", G.world]];
    G.regions.forEach((r) => { out.push([r.key, r]); (r.sub || []).forEach((s) => out.push([s.key, s, true])); });
    G.blocs.forEach((b) => out.push([b.key, b, false, true]));
    (G.regimes || []).forEach((r) => out.push([r.key, r, false, false, true]));
    return out;
  }
  // A regime group's member counts only from its year of adoption (groups.yaml `since`).
  const inGroup = (g, c, year) => g.members.includes(c) && (!g.since || !g.since[c] || year >= g.since[c]);
  const intlGroup = (key) => (intlGroups().find((g) => g[0] === key) || intlGroups()[0])[1];
  function intlGroupSelect() {
    const sel = h("select", { class: "select", "aria-label": "Country group" });
    const G = intlGroups();
    sel.append(h("option", { value: "world" }, tr("World (all countries)")),
      h("optgroup", { label: LANG === "es" ? "Regiones" : "Regions" }, G.filter((g) => !g[3] && !g[4] && g[0] !== "world").map(([k, g, sub]) => h("option", { value: k }, (sub ? "  · " : "") + tr(g.label)))),
      h("optgroup", { label: LANG === "es" ? "Bloques" : "Blocs" }, G.filter((g) => g[3]).map(([k, g]) => h("option", { value: k }, tr(g.label)))),
      G.some((g) => g[4]) ? h("optgroup", { label: LANG === "es" ? "Regímenes monetarios" : "Monetary regimes" }, G.filter((g) => g[4]).map(([k, g]) => h("option", { value: k }, tr(g.label)))) : null);
    sel.value = INTL.group;
    sel.addEventListener("change", () => INTL.setGroup(sel.value));
    const wrap = h("label", { class: "base-pick" }, h("span", {}, "Compare with:"), sel);
    wrap.sync = () => { sel.value = INTL.group; };
    return wrap;
  }
  const intlMedian = (xs) => { const v = xs.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };

  function intlCard(ind) {
    const T = ind.table;
    const card = cardFrame(ind, true);
    const ES = LANG === "es", HOME = "ARG";
    let D = null, csv = null;
    const state = { view: "time", year: null, picks: null, pickGroup: null, from: 2000 };
    let gPick = h("span");
    const rSeg = segmented([["2000", "Since 2000"], ["max", "Max"]], "2000", (k) => { state.from = k === "max" ? null : 2000; rSeg.update(k); draw(); }, "Range");
    const vSeg = segmented([["time", "Over time"], ["rank", "Ranking"]], state.view, (k) => { state.view = k; vSeg.update(k); draw(); }, "View");
    const ySel = h("select", { class: "select", "aria-label": "Year" });
    ySel.addEventListener("change", () => { state.year = +ySel.value; draw(); });
    const yPick = h("label", { class: "base-pick" }, h("span", {}, "Year:"), ySel);
    const chips = h("div", { class: "chip-row" });
    const addSel = h("select", { class: "select", "aria-label": "Add a country" });
    addSel.addEventListener("change", () => { if (addSel.value) { state.picks.add(addSel.value); addSel.value = ""; draw(); } });
    const chartEl = h("div", { class: "chart tall-ish", role: "img", "aria-label": ind.title });
    const hint = h("p", { class: "hint" });
    const sumEl = h("p", { class: "summary-line stats-line no-tr", hidden: true });
    let sumItems = [], png = null;
    const nd = () => D.decimals;
    // Argentina's value, its rank in the group and the group's median, for one year.
    const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th"}`;
    function intlStats(g, members, med, year) {
      const i = D.years.indexOf(year), a = (D.values[HOME] || [])[i];
      if (i < 0 || a === null || a === undefined) return [];
      const u = (D.unit || "").toLowerCase();
      const v = (x) => (/^%/.test(u) ? `${fx(x, nd())}%` : /international dollars/.test(u) ? `$ ${Number(x).toLocaleString(LOCALE, { maximumFractionDigits: 0 })}` : fx(x, nd()));
      const has = (c) => D.values[c] && D.values[c][i] !== null && D.values[c][i] !== undefined;
      const set = [...new Set([...members, HOME])].filter(has).sort((p, q) => D.values[q][i] - D.values[p][i]);
      const r = set.indexOf(HOME) + 1, gname = tr(g.label), m = med[i];
      const pf = D.proj_from, pi = pf ? D.years.indexOf(year + 1) : -1, nxt = pi >= 0 && year + 1 >= pf ? (D.values[HOME] || [])[pi] : null;
      const proj = nxt !== null && nxt !== undefined;
      const items = [{ big: v(a), small: ES ? `la Argentina en ${year}${proj ? `; el FMI proyecta ${v(nxt)} para ${year + 1}` : ""}` : `Argentina in ${year}${proj ? `; the IMF projects ${v(nxt)} for ${year + 1}` : ""}` }];
      if (r) items.push({ big: ES ? `${r} de ${set.length}` : `${ordinal(r)} of ${set.length}`, small: ES ? `en ${gname}${members.includes(HOME) ? "" : " y la Argentina"}, de mayor a menor` : `in ${gname}${members.includes(HOME) ? "" : " and Argentina"}, highest first` });
      if (g.lines) {
        // A small group: each member's value instead of a median.
        const each = members.filter(has).map((c) => `${intlName(c)} ${v(D.values[c][i])}`);
        if (each.length) items.push({ big: v(m), small: ES ? `mediana; ${each.join(", ")}` : `median; ${each.join(", ")}` });
      } else if (m !== null && m !== undefined) {
        const d = a - m, ds = `${d > 0 ? "+" : d < 0 ? "−" : ""}${fx(Math.abs(d), nd())}${/^%/.test(u) ? " pp" : ""}`;
        const n = members.filter(has).length;
        items.push({ big: v(m), small: ES ? `mediana de ${gname} (${n} países); la Argentina, ${ds}` : `median of ${gname} (${n} countries); Argentina ${ds}` });
      }
      return items;
    }
    const fmt = (v) => (v === null || v === undefined ? "–" : fx(v, nd()));
    const lastActual = () => { const pf = D.proj_from || 1e9; const a = D.values[HOME] || []; let y = null; D.years.forEach((yy, i) => { if (yy < pf && a[i] !== null) y = yy; }); return y || Math.min(pf - 1, D.years[D.years.length - 1]); };
    function draw() {
      if (!D || !INTL.index) return;
      gPick.sync && gPick.sync();
      const g = intlGroup(INTL.group);
      if (state.pickGroup !== INTL.group) { state.picks = new Set((g.lines ? g.members : g.main).filter((c) => c !== HOME && D.values[c]).slice(0, g.lines ? 8 : 4)); state.pickGroup = INTL.group; }
      const single = D.years.length === 1;
      if (single) state.view = "rank";
      vSeg.style.display = single ? "none" : "";
      const Y = D.years, pf = D.proj_from;
      const yrs = Y.filter((y) => !pf || y < pf).slice().reverse();
      if (!state.year || !yrs.includes(state.year)) state.year = lastActual();
      ySel.replaceChildren(...yrs.map((y) => h("option", { value: String(y) }, String(y)))); ySel.value = String(state.year);
      yPick.style.display = state.view === "rank" && !single ? "" : "none";
      chips.style.display = addSel.style.display = rSeg.style.display = state.view === "time" ? "" : "none";
      const members = g.members.filter((c) => D.values[c]);
      const membersAt = (year) => members.filter((c) => inGroup(g, c, year));
      const med = Y.map((y, i) => intlMedian(membersAt(y).map((c) => D.values[c][i])));
      const gname = tr(g.label);
      sumItems = intlStats(g, membersAt(state.view === "rank" ? state.year : lastActual()), med, state.view === "rank" ? state.year : lastActual());
      statsLine(sumEl, sumItems);
      if (state.view === "time") {
        chips.replaceChildren(h("span", { class: "chip-label" }, ES ? "Mostrar:" : "Show:"),
          ...[...state.picks].map((c) => h("button", { type: "button", class: "chip", "aria-pressed": "true", onclick: () => { state.picks.delete(c); draw(); } }, `${intlName(c)} ×`)));
        const others = Object.keys(D.values).filter((c) => c !== HOME && !state.picks.has(c)).sort((a, b) => intlName(a).localeCompare(intlName(b), LOCALE));
        addSel.replaceChildren(h("option", { value: "" }, ES ? "Agregar un país…" : "Add a country…"),
          h("optgroup", { label: gname }, others.filter((c) => members.includes(c)).map((c) => h("option", { value: c }, intlName(c)))),
          h("optgroup", { label: ES ? "Otros países" : "Other countries" }, others.filter((c) => !members.includes(c)).map((c) => h("option", { value: c }, intlName(c)))));
        const x = Y.map((y) => `${y}-07-01`);
        const split = (arr) => { if (!pf) return [arr, null]; const i0 = Y.indexOf(pf); if (i0 < 0) return [arr, null]; return [arr.map((v, i) => (i < i0 ? v : null)), arr.map((v, i) => (i >= i0 - 1 ? v : null))]; };
        const traces = [];
        const line = (name, arr, style, extra = {}) => {
          const [a, p] = split(arr);
          traces.push({ type: "scatter", mode: "lines", name, x, y: a, connectgaps: false, line: style, legendgroup: name, hovertemplate: `${name} %{x|%Y}: <b>%{y:,.${nd()}f}</b><extra></extra>`, ...extra });
          if (p) traces.push({ type: "scatter", mode: "lines", name: `${name} (${ES ? "proyección" : "projection"})`, x, y: p, connectgaps: false, showlegend: false, legendgroup: name, line: { ...style, dash: "dash" },
            hovertemplate: `${name} %{x|%Y} (${ES ? "FMI, proyección" : "IMF projection"}): <b>%{y:,.${nd()}f}</b><extra></extra>` });
        };
        if (!g.lines) line(ES ? `Mediana: ${gname}` : `Median: ${gname}`, med, { color: cssVar("--ink-3"), width: 2, dash: "dot" });
        let slot = 0;
        for (const c of state.picks) {
          if (!D.values[c]) continue;
          const color = cssVar(SERIES_VARS[slot++ % SERIES_VARS.length]);
          const since = g.since && g.since[c] && members.includes(c) ? g.since[c] : null;
          if (since && since > Y[0]) {
            // Before the country adopted the regime: a faint line, outside the group.
            const k0 = Y.indexOf(since);
            traces.push({ type: "scatter", mode: "lines", name: `${intlName(c)} (${ES ? "antes de" : "before"} ${since})`, x, y: D.values[c].map((v, k) => (k <= k0 ? v : null)),
              connectgaps: false, showlegend: false, legendgroup: intlName(c), line: { color, width: 1.2, dash: "dot" }, opacity: 0.55,
              hovertemplate: `${intlName(c)} %{x|%Y} (${ES ? "antes del régimen" : "before the regime"}): <b>%{y:,.${nd()}f}</b><extra></extra>` });
            line(intlName(c), D.values[c].map((v, k) => (k >= k0 ? v : null)), { color, width: 1.6 });
          } else line(intlName(c), D.values[c], { color, width: 1.6 });
        }
        if (D.values[HOME]) line(intlName(HOME), D.values[HOME], { color: cssVar("--ink"), width: 3 });
        const shapes = pf && Y.includes(pf) ? [{ type: "rect", xref: "x", yref: "paper", x0: `${pf}-01-01`, x1: `${Y[Y.length - 1]}-12-31`, y0: 0, y1: 1, fillcolor: cssVar("--grid"), opacity: 0.35, line: { width: 0 }, layer: "below" }] : [];
        const ann = shapes.length ? [{ xref: "x", yref: "paper", x: `${pf}-01-01`, y: 1, xanchor: "left", yanchor: "bottom", showarrow: false, text: ES ? `Proyecciones del FMI (WEO ${D.edition.replace("April", "abril").replace("October", "octubre")})` : `IMF projections (WEO, ${D.edition})`, font: { size: 11, color: cssVar("--ink-2") } }] : [];
        chartEl.style.height = "";
        // The y axis fits the years shown, not the whole series (Brazil's early-1990s hyperinflation would flatten "Since 2000").
        const y0 = state.from && state.from > Y[0] ? state.from : Y[0];
        const vis = traces.flatMap((t) => t.y.filter((v, k) => v !== null && v !== undefined && Y[k] >= y0));
        const lo = Math.min(...vis), hi = Math.max(...vis), pad = (hi - lo) * 0.06 || 1;
        const yr = vis.length ? [lo - pad, hi + pad] : undefined;
        Plotly.react(chartEl, traces, baseLayout({ xaxis: { hoverformat: "%Y", range: [`${y0}-01-01`, `${Y[Y.length - 1]}-12-31`] }, yaxis: { tickformat: nd() === 0 ? ",.0f" : undefined, ...(yr ? { range: yr, autorange: false } : {}) },
          extra: { showlegend: true, legend: { orientation: "h", x: 0, y: 1.1, yanchor: "bottom", font: { color: cssVar("--ink") } }, hovermode: "x unified", shapes, annotations: ann, margin: { l: 56, r: 16, t: 56, b: 36 } } }), PLOT_CONFIG);
        const regimeNote = g.since ? (ES ? ` Cada país cuenta en el grupo desde el año en que adoptó el régimen (${Object.entries(g.since).map(([c, y]) => `${intlName(c)} ${y}`).join(", ")}); antes, línea punteada.`
          : ` Each country counts in the group from the year it adopted the regime (${Object.entries(g.since).map(([c, y]) => `${intlName(c)} ${y}`).join(", ")}); before that, dotted.`) : "";
        hint.textContent = (g.lines ? (ES ? `${tr(D.label)}, ${tr(D.unit)}. La Argentina y cada país de ${gname}.` : `${tr(D.label)}, ${tr(D.unit)}. Argentina and each country in ${gname}.`)
          : ES ? `${tr(D.label)}, ${tr(D.unit)}. La Argentina, la mediana de ${gname} (${members.length} países, cada año sobre los que tienen datos) y países elegidos.` : `${tr(D.label)}, ${tr(D.unit)}. Argentina, the median of ${gname} (${members.length} countries; each year over those with data) and chosen countries.`) + regimeNote
          + (pf ? (ES ? ` Desde ${pf}, estimaciones y proyecciones del FMI (líneas discontinuas).` : ` From ${pf}, IMF estimates and projections (dashed).`) : "");
        // For the PNG: light-theme colors, the median grey, Argentina charcoal, chosen countries by slot.
        const medName = ES ? `Mediana: ${gname}` : `Median: ${gname}`;
        const slots = new Map();
        const exp = traces.map((t) => {
          const c = { ...t };
          if (t.legendgroup === intlName(HOME)) c._light = "#36454F";
          else if (t.legendgroup === medName) c._light = "#85909A";
          else { if (!slots.has(t.legendgroup)) slots.set(t.legendgroup, slots.size % 8); c._slot = slots.get(t.legendgroup); }
          return c;
        });
        png = { traces: exp, sub: `${tr(D.label)} · ${tr(D.unit)}${pf ? (ES ? ` · desde ${pf}, proyecciones del FMI` : ` · from ${pf}, IMF projections`) : ""}`, file: `${ind.id}_${INTL.group}.png`,
          extras: { shapes: shapes.map((sh) => ({ ...sh, _lightFill: "rgba(236, 233, 227, 0.6)" })),
            xaxis: { range: [`${y0}-01-01`, `${Y[Y.length - 1]}-12-31`] }, ...(yr ? { yaxis: { range: yr } } : {}) } };
        csv = { name: `${ind.id}_${INTL.group}`, header: ["year", intlName(HOME), `median ${g.label}`, ...[...state.picks].map(intlName)],
          rows: Y.map((y, i) => [y, (D.values[HOME] || [])[i], med[i], ...[...state.picks].map((c) => D.values[c][i])]) };
      } else {
        const i = Y.indexOf(state.year);
        const mem = membersAt(state.year);
        const set = [...new Set([...mem, HOME])].filter((c) => D.values[c] && D.values[c][i] !== null && D.values[c][i] !== undefined);
        set.sort((a, b) => D.values[b][i] - D.values[a][i]);
        const m = med[i];
        const tall = Math.max(260, 20 * set.length + 50);
        chartEl.style.height = `${tall}px`;
        Plotly.react(chartEl, [{ type: "bar", orientation: "h", y: set.map(intlName), x: set.map((c) => D.values[c][i]),
          marker: { color: set.map((c) => (c === HOME ? cssVar("--accent") : members.includes(c) ? cssVar("--ink-3") : cssVar("--grid"))) },
          hovertemplate: `%{y}: <b>%{x:,.${nd()}f}</b><extra></extra>`, text: set.map((c) => fmt(D.values[c][i])), textposition: "outside", cliponaxis: false }],
          baseLayout({ xaxis: { type: "linear", zeroline: true }, yaxis: { autorange: "reversed", type: "category", automargin: true, tickfont: { size: 11 }, dtick: 1 },
            extra: { height: tall, hovermode: "closest", margin: { l: 120, r: 48, t: 10, b: 30 }, shapes: m === null ? [] : [{ type: "line", xref: "x", yref: "paper", x0: m, x1: m, y0: 0, y1: 1, line: { color: cssVar("--ink-2"), width: 1.5, dash: "dot" } }] } }), PLOT_CONFIG);
        const r = set.indexOf(HOME) + 1;
        {
          // For the PNG: at most 41 bars, centered on Argentina when the group is larger.
          let lo = 0, hi = set.length;
          if (set.length > 41) { lo = Math.max(0, Math.min(set.length - 41, r - 21)); hi = lo + 41; }
          const sub = set.slice(lo, hi).reverse();
          png = { traces: [{ type: "bar", orientation: "h", y: sub.map(intlName), x: sub.map((c) => D.values[c][i]),
              marker: { color: "#B9C2C9" }, _lightColors: sub.map((c) => (c === HOME ? "#B87333" : members.includes(c) ? "#B9C2C9" : "#E3E0D9")),
              text: sub.map((c) => fmt(D.values[c][i])), textposition: "outside", cliponaxis: false, textfont: { size: 12 } }],
            sub: `${tr(D.label)}, ${state.year} · ${gname}${hi - lo < set.length ? (ES ? ` · puestos ${lo + 1} a ${hi} de ${set.length}` : ` · ranks ${lo + 1}–${hi} of ${set.length}`) : ""}`,
            file: `${ind.id}_${INTL.group}_${state.year}.png`,
            extras: { xsuffix: "", rankBars: true, shapes: m === null ? [] : [{ type: "line", xref: "x", yref: "paper", x0: m, x1: m, y0: 0, y1: 1, line: { width: 1.5, dash: "dot", _light: "#5A6872" } }],
              yaxis: { type: "category", tickfont: { size: sub.length > 25 ? 11 : 14 }, dtick: 1 } } };
        }
        hint.textContent = ES ? `${tr(D.label)}, ${state.year}: ${gname}${members.includes(HOME) ? "" : " y la Argentina"}, de mayor a menor. Línea punteada: la mediana del grupo (${fmt(m)}). ${r ? `La Argentina: ${r}.ª de ${set.length}.` : "La Argentina: sin dato."}`
          : `${tr(D.label)}, ${state.year}: ${gname}${members.includes(HOME) ? "" : " and Argentina"}, highest first. Dotted line: the group median (${fmt(m)}). ${r ? `Argentina: ${r} of ${set.length}.` : "Argentina: no data."}`;
        csv = { name: `${ind.id}_${INTL.group}_${state.year}`, header: ["country", "iso3", "value"], rows: set.map((c) => [intlName(c), c, D.values[c][i]]) };
      }
    }
    INTL.listeners.add(() => draw());
    // Switch groups (revenue / expenditure / balance): view, range, year and added countries carry over.
    card.getView = () => ({ view: state.view, from: state.from, year: state.year, picks: state.picks ? [...state.picks] : null, pickGroup: state.pickGroup });
    card.setView = (v) => {
      if (v.view) { state.view = v.view; vSeg.update(v.view); }
      state.from = v.from; rSeg.update(v.from ? "2000" : "max");
      if (v.year) state.year = v.year;
      if (v.picks) { state.picks = new Set(v.picks); state.pickGroup = v.pickGroup; }
    };
    const onCSV = () => { if (csv) downloadBlob(toCSV(csv.header, csv.rows), `${csv.name}.csv`, "text/csv"); };
    const onPNG = () => { if (png) exportPNG(ind, png.traces, png.sub, { suffix: "", signed: false }, png.file, { ...png.extras, tiles: sumItems }); };
    appendAll(card, h("div", { class: "controls" }, vSeg, gPick, yPick, h("span", { class: "spacer" }), rSeg), sumEl, hint, chartEl, h("div", { class: "controls" }, chips, addSel),
      ind.note ? h("p", { class: "chips-note" }, ind.note) : null, methodLine(ind),
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", T.source_url ? h("a", { href: T.source_url, target: "_blank", rel: "noopener" }, ind.source_label) : ind.source_label, ...srcTail(ind)),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onPNG, title: "Download this chart as a 1200×800 PNG (dark when the site is in dark mode)" }, "PNG"),
          h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the data in this view as CSV" }, "CSV"),
          h("a", { class: "btn", href: `${DATA}${T.path}${T.file}`, download: `${ind.id}_all.json`, title: "Every country and year (JSON)" }, "All data"))));
    card.draw = async () => {
      if (!D) {
        try { [D] = await Promise.all([getJSON(`${DATA}${T.path}${T.file}`), INTL.load()]); }
        catch (e) { console.error(e); chartEl.replaceChildren(h("div", { class: "error-box" }, "The data could not be loaded.")); return; }
        const g = intlGroupSelect(); gPick.replaceWith(g); gPick = g;
      }
      draw();
    };
    return card;
  }

  // The snapshot: Argentina against the chosen group, latest year of each indicator.
  function intlSnapshotCard(ind) {
    const card = cardFrame(ind, true);
    const ES = LANG === "es", HOME = "ARG";
    const rowsDef = ind.rows || [];
    let tables = null, csv = null;
    let gPick = h("span");
    const wrap = h("div", { class: "sc-wrap" });
    const hint = h("p", { class: "hint" });
    function draw() {
      if (!tables || !INTL.index) return;
      gPick.sync && gPick.sync();
      const g = intlGroup(INTL.group), gname = tr(g.label);
      const main = g.main.filter((c) => c !== HOME).slice(0, 4);
      const head = h("tr", {}, h("th", { class: "sc-label" }, ""), h("th", {}, ES ? "Año" : "Year"), h("th", {}, "Argentina"), h("th", {}, ES ? "Mediana" : "Median"),
        h("th", {}, ES ? "Posición" : "Rank"), ...main.map((c) => h("th", {}, intlName(c))));
      const body = [], csvRows = [];
      let sec = null;
      rowsDef.forEach((r, n) => {
        const D = tables[n]; if (!D) return;
        if (r.section && r.section !== sec) { sec = r.section; body.push(h("tr", { class: "sc-sec" }, h("td", { colspan: 5 + main.length }, tr(sec)))); }
        const pf = D.proj_from || 1e9, a = D.values[HOME] || [];
        let i = -1; D.years.forEach((y, k) => { if (y < pf && a[k] !== null && a[k] !== undefined) i = k; });
        const members = g.members.filter((c) => D.values[c] && (i < 0 || inGroup(g, c, D.years[i])));
        const val = (c) => (i >= 0 && D.values[c] ? D.values[c][i] : null);
        const med = i >= 0 ? intlMedian(members.map(val)) : null;
        const pool = [...new Set([...members, HOME])].map((c) => [c, val(c)]).filter((x) => x[1] !== null && x[1] !== undefined);
        pool.sort((x, y) => y[1] - x[1]);
        const rank = pool.findIndex((x) => x[0] === HOME) + 1;
        const f = (v) => (v === null || v === undefined ? "–" : Number(v).toLocaleString(LOCALE, { minimumFractionDigits: D.decimals, maximumFractionDigits: D.decimals }));
        body.push(h("tr", {}, h("td", { class: "sc-label" }, h("a", { href: `#ind-${r.card}` }, tr(D.label)), h("span", { class: "ev" }, tr(D.unit))),
          h("td", {}, i >= 0 ? String(D.years[i]) : "–"), h("td", { class: "sc-arg" }, f(val(HOME))), h("td", {}, f(med)),
          h("td", {}, rank ? `${rank} ${ES ? "de" : "of"} ${pool.length}` : "–"), ...main.map((c) => h("td", {}, f(val(c))))));
        csvRows.push([D.label, i >= 0 ? D.years[i] : "", val(HOME), med, rank ? `${rank}/${pool.length}` : "", ...main.map(val)]);
      });
      wrap.replaceChildren(h("table", { class: "sc-table" }, h("thead", {}, head), h("tbody", {}, body)));
      hint.textContent = ES ? `La Argentina frente a ${gname}: el último año con dato publicado de la Argentina en cada indicador (sin proyecciones), la mediana del grupo ese año y la posición de la Argentina (1 = el valor más alto). A la derecha, las mayores economías del grupo. Cada fila lleva a su tarjeta.`
        : `Argentina against ${gname}: the latest year with published data for Argentina in each indicator (no projections), the group's median that year, and Argentina's rank (1 = highest value). On the right, the group's largest economies. Each row links to its card.`;
      csv = { header: ["indicator", "year", "Argentina", "median", "rank", ...main], rows: csvRows };
    }
    INTL.listeners.add(() => draw());
    const onCSV = () => { if (csv) downloadBlob(toCSV(csv.header, csv.rows), `${ind.id}_${INTL.group}.csv`, "text/csv"); };
    const ctl = h("div", { class: "controls" }, gPick);
    appendAll(card, ctl, hint, wrap, ind.note ? h("p", { class: "chips-note" }, ind.note) : null, methodLine(ind),
      h("div", { class: "card-foot" }, h("span", {}, "Source: ", ind.source_label),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the table as CSV" }, "CSV"))));
    card.draw = async () => {
      if (!tables) {
        try { [tables] = await Promise.all([Promise.all(rowsDef.map((r) => getJSON(`${DATA}tables/${r.source}/${r.file}`).catch(() => null))), INTL.load()]); }
        catch (e) { console.error(e); wrap.replaceChildren(h("div", { class: "error-box" }, "The data could not be loaded.")); return; }
        gPick = intlGroupSelect(); ctl.replaceChildren(gPick);
      }
      draw();
    };
    return card;
  }

  // ---------- card: the Latin American Left-Leaning Populism Index ----------
  // Three views: over time (one measure, Argentina and chosen countries), a map by year (slider), and
  // a country's path of institutional against economic populist policy, colored by head of government.
  function lallpiCard(ind) {
    const T = ind.table;
    const card = cardFrame(ind, true);
    const ES = LANG === "es";
    let data = null, geo = null, csv = null, timer = null;
    const state = { view: "time", measure: "pop", year: null, shown: new Set(["median"]), country: "ARG" };
    const HOME = "ARG";
    const names = ES && typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["es"], { type: "region" }) : null;
    const cname = (iso) => { const c = data.countries[iso]; if (!c) return iso; if (names && c.a2) { try { return names.of(c.a2) || c.n; } catch (e) { /* unknown */ } } return c.n; };
    const mlabel = (k) => tr((data.measures.find((m) => m.key === k) || {}).label || k);
    const nd = (k) => (k === "r" ? 2 : 1);
    const fv = (v, k) => (v === null || v === undefined ? "–" : fx(v, nd(k)));
    const role = (r) => (ES ? ({ "President": "Presidente", "Prime Minister": "Primer ministro", "President (interim)": "Presidente interino", "President (de facto)": "Presidente de facto" })[r] || r : r);
    const who = (c, i) => [c.leader[i] ? `${role(c.role[i])}: ${c.leader[i]}` : null, c.party[i] ? `${ES ? "Partido" : "Party"}: ${c.party_name[i] ? tr(c.party_name[i]) : c.party[i]} (${c.party[i]})` : (ES ? "Sin partido en V-Party" : "No party in V-Party's data"), c.leader_note[i] ? `(${c.leader_note[i]})` : null].filter(Boolean);
    const vSeg = segmented([["time", "Over time"], ["map", "Map"], ["path", "Policy path"]], state.view, (k) => { state.view = k; vSeg.update(k); stop(); render(); }, "View");
    const mSel = h("select", { class: "select", "aria-label": "Measure" });
    mSel.addEventListener("change", () => { state.measure = mSel.value; render(); });
    const mPick = h("label", { class: "base-pick" }, h("span", {}, "Measure:"), mSel);
    const yIn = h("input", { type: "range", class: "lp-year", step: "1", "aria-label": "Year" });
    const yLab = h("b", { class: "lp-ylab" });
    yIn.addEventListener("input", () => { state.year = +yIn.value; stop(); render(); });
    const playBtn = h("button", { class: "btn", type: "button", onclick: () => (timer ? stop() : play()) }, "▶ Play");
    const yPick = h("label", { class: "base-pick lp-ypick" }, h("span", {}, "Year:"), yIn, yLab, playBtn);
    const cSel = h("select", { class: "select", "aria-label": "Country" });
    cSel.addEventListener("change", () => { state.country = cSel.value; render(); });
    const cPick = h("label", { class: "base-pick" }, h("span", {}, "Country:"), cSel);
    const chips = h("div", { class: "chip-row" });
    const hint = h("p", { class: "hint" });
    const body = h("div", { class: "lp-body" });
    function stop() { if (timer) { clearInterval(timer); timer = null; playBtn.textContent = ES ? "▶ Reproducir" : "▶ Play"; } }
    function play() {
      const Y = data.years; if (state.year >= Y[Y.length - 1]) state.year = Y[0];
      playBtn.textContent = ES ? "❚❚ Pausa" : "❚❚ Pause";
      timer = setInterval(() => { if (state.year >= Y[Y.length - 1]) { stop(); return; } state.year += 1; render(); }, 900);
    }

    function timeView() {
      const Y = data.years, k = state.measure, isos = Object.keys(data.countries).sort((a, b) => cname(a).localeCompare(cname(b), LOCALE));
      chips.replaceChildren(h("span", { class: "chip-label" }, ES ? "Mostrar:" : "Show:"),
        ...["median", ...isos.filter((x) => x !== HOME)].map((key) => h("button", { type: "button", class: "chip", "aria-pressed": String(state.shown.has(key)),
          onclick: () => { state.shown.has(key) ? state.shown.delete(key) : state.shown.add(key); render(); } }, key === "median" ? (ES ? "Mediana de la región" : "Regional median") : cname(key))));
      const el = h("div", { class: "chart tall-ish", role: "img", "aria-label": mlabel(k) });
      const x = Y.map((y) => `${y}-07-01`);
      const c = data.countries[HOME];
      const traces = [{ type: "scatter", mode: "lines+markers", name: cname(HOME), x, y: c[k], line: { color: cssVar("--ink"), width: 3 }, marker: { size: 5, color: cssVar("--ink") },
        customdata: Y.map((y, i) => who(c, i).join("<br>")), hovertemplate: `<b>${cname(HOME)}</b> %{x|%Y}: <b>%{y:.${nd(k)}f}</b><br>%{customdata}<extra></extra>` }];
      let slot = 0;
      for (const key of state.shown) {
        if (key === "median") { traces.push({ type: "scatter", mode: "lines", name: ES ? "Mediana de la región" : "Regional median", x, y: data.median[k], line: { color: cssVar("--ink-3"), width: 2, dash: "dot" }, hovertemplate: `${ES ? "Mediana" : "Median"} %{x|%Y}: %{y:.${nd(k)}f}<extra></extra>` }); continue; }
        const o = data.countries[key]; if (!o) continue;
        const col = cssVar(SERIES_VARS[slot++ % SERIES_VARS.length]);
        traces.push({ type: "scatter", mode: "lines+markers", name: cname(key), x, y: o[k], line: { color: col, width: 1.8 }, marker: { size: 4, color: col },
          customdata: Y.map((y, i) => who(o, i).join("<br>")), hovertemplate: `<b>${cname(key)}</b> %{x|%Y}: <b>%{y:.${nd(k)}f}</b><br>%{customdata}<extra></extra>` });
      }
      requestAnimationFrame(() => Plotly.react(el, traces, baseLayout({ xaxis: { hoverformat: "%Y" }, yaxis: k === "r" ? { range: [0, 1] } : { rangemode: "tozero" },
        extra: { showlegend: true, legend: { orientation: "h", x: 0, y: 1.08, yanchor: "bottom", font: { color: cssVar("--ink") } }, hovermode: "closest", margin: { l: 52, r: 16, t: 40, b: 36 } } }), PLOT_CONFIG));
      hint.textContent = ES ? `${mlabel(k)}, ${k === "r" ? "0 a 1" : "0 a 100"}; más alto es más populista. Pase el cursor por un punto para ver el gobierno de ese año.`
        : `${mlabel(k)}, ${k === "r" ? "0 to 1" : "0 to 100"}; higher is more populist. Hover over a point for that year's government.`;
      csv = { name: `${ind.id}_${k}`, header: ["year", cname(HOME), ...[...state.shown].map((s) => (s === "median" ? "median" : cname(s)))],
        rows: Y.map((y, i) => [y, c[k][i], ...[...state.shown].map((s) => (s === "median" ? data.median[k][i] : data.countries[s][k][i]))]) };
      return h("div", {}, el, chips);
    }

    function mapView() {
      const Y = data.years, k = state.measure, i = Y.indexOf(state.year);
      yIn.value = String(state.year); yLab.textContent = String(state.year);
      const vals = Object.values(data.countries).map((c) => c[k][i]).filter((v) => v !== null);
      const all = Object.values(data.countries).flatMap((c) => c[k]).filter((v) => v !== null);
      const lo = 0, hi = k === "r" ? 1 : Math.max(...all);
      const fill = (v) => (v === null || v === undefined ? "var(--grid)" : `color-mix(in srgb, var(--series-1) ${Math.round(8 + 92 * (v - lo) / (hi - lo))}%, var(--surface))`);
      const rankOf = (v) => (v === null ? null : vals.filter((x) => x > v).length + 1);
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", `0 0 ${geo.width} ${geo.height}`); svg.setAttribute("class", "ci-map"); svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", `${mlabel(k)}, ${state.year}`);
      const info = h("div", { class: "ci-side" });
      const show = (iso) => {
        const c = data.countries[iso];
        if (!c) { info.replaceChildren(h("p", { class: "hint" }, ES ? "No cubierto por el índice." : "Not covered by the index.")); return; }
        const v = c[k][i];
        info.replaceChildren(h("div", { class: "ci-info" }, h("h4", {}, `${cname(iso)}, ${state.year}`),
          h("p", { class: "ci-big" }, fv(v, k), h("small", {}, ` ${mlabel(k)}`)),
          h("p", { class: "ci-ranks" }, v === null ? (ES ? "Sin dato este año" : "No score this year") : (ES ? `${rankOf(v)}.º de ${vals.length} (1 = más populista)` : `${rankOf(v)} of ${vals.length} (1 = most populist)`)),
          ...who(c, i).map((s) => h("p", { class: "lp-who" }, s)),
          ...data.measures.filter((m) => m.key !== k).map((m) => h("div", { class: "ci-mini" }, h("span", {}, mlabel(m.key)),
            h("span", { class: "ci-track" }, h("i", { style: `--w:${(c[m.key][i] || 0) / (m.key === "r" ? 1 : 100)}` })), h("b", {}, fv(c[m.key][i], m.key))))));
      };
      const order = Object.keys(geo.paths).sort((a, b) => (a === HOME) - (b === HOME));
      for (const iso of order) {
        const c = data.countries[iso];
        const p = document.createElementNS(ns, "path");
        p.setAttribute("d", geo.paths[iso]);
        p.setAttribute("class", "ci-c" + (iso === HOME ? " home" : "") + (c ? "" : " none"));
        p.style.fill = c ? fill(c[k][i]) : "var(--grid)";
        p.dataset.iso = iso;
        if (c) {
          const t = document.createElementNS(ns, "title"); t.textContent = `${cname(iso)} ${state.year}: ${fv(c[k][i], k)}${c.leader[i] ? " · " + c.leader[i] : ""}`; p.append(t);
          p.addEventListener("mouseenter", () => show(iso)); p.addEventListener("click", () => show(iso)); p.addEventListener("mouseleave", () => show(state.hover || HOME));
        }
        svg.append(p);
      }
      // Small islands get a marker so they can be found and hovered.
      requestAnimationFrame(() => ["BRB", "TTO", "JAM"].forEach((iso) => {
        const p = svg.querySelector(`path[data-iso="${iso}"]`), c = data.countries[iso]; if (!p || !c) return;
        const b = p.getBBox(), dot = document.createElementNS(ns, "circle");
        dot.setAttribute("cx", b.x + b.width / 2); dot.setAttribute("cy", b.y + b.height / 2); dot.setAttribute("r", String(Math.max(6, geo.width / 140)));
        dot.setAttribute("class", "ci-c lp-dot"); dot.style.fill = fill(c[k][i]);
        const t = document.createElementNS(ns, "title"); t.textContent = `${cname(iso)} ${state.year}: ${fv(c[k][i], k)}`; dot.append(t);
        dot.addEventListener("mouseenter", () => show(iso)); dot.addEventListener("click", () => show(iso)); dot.addEventListener("mouseleave", () => show(HOME));
        svg.append(dot);
      }));
      show(HOME);
      const legend = h("div", { class: "ci-legend" }, h("span", {}, fv(lo, k)), h("i", {}), h("span", {}, fv(hi, k)), h("span", { class: "ci-na" }, h("i", {}), ES ? "Sin dato" : "No score"));
      hint.textContent = ES ? `${mlabel(k)} en ${state.year}. La escala de color es la misma para todos los años (de 0 al máximo de la serie), así que los cambios de color son cambios del índice. Mueva el control del año o use Reproducir; pase el cursor por un país.`
        : `${mlabel(k)} in ${state.year}. The color scale is the same for every year (0 to the series' maximum), so a change of color is a change in the index. Move the year control or press Play; hover over a country.`;
      csv = { name: `${ind.id}_map_${k}_${state.year}`, header: ["country", "iso3", "year", k, "rank", "head_of_government", "party"],
        rows: Object.entries(data.countries).map(([iso, c]) => [c.n, iso, state.year, c[k][i], rankOf(c[k][i]), c.leader[i], c.party[i]]) };
      return h("div", { class: "ci-mapwrap" }, h("div", { class: "ci-mapcol" }, svg, legend), info);
    }

    function pathView() {
      const Y = data.years, c = data.countries[state.country];
      const el = h("div", { class: "chart tall", role: "img", "aria-label": "Policy path" });
      const segs = []; // consecutive years with the same head of government
      Y.forEach((y, i) => { if (c.ip[i] === null || c.ep[i] === null) return; const L = c.leader[i] || "?"; const last = segs[segs.length - 1];
        if (last && last.leader === L && last.i[last.i.length - 1] === i - 1) last.i.push(i); else segs.push({ leader: L, i: [i] }); });
      const colorOf = new Map(); let slot = 0;
      segs.forEach((s) => { if (!colorOf.has(s.leader)) colorOf.set(s.leader, SERIES_VARS[slot++ % SERIES_VARS.length]); });
      const traces = [];
      segs.forEach((s, n) => {
        const col = cssVar(colorOf.get(s.leader));
        const idx = n ? [segs[n - 1].i[segs[n - 1].i.length - 1], ...s.i] : s.i;   // join from the previous year
        const first = segs.findIndex((q) => q.leader === s.leader) === n;
        const yrs = s.i.map((i) => Y[i]);
        traces.push({ type: "scatter", mode: "lines+markers+text", x: idx.map((i) => c.ep[i]), y: idx.map((i) => c.ip[i]),
          name: `${s.leader} (${yrs[0]}${yrs.length > 1 ? "–" + yrs[yrs.length - 1] : ""})`, legendgroup: s.leader, showlegend: true,
          line: { color: col, width: 2.2 }, marker: { size: idx.map((i, j) => (n && j === 0 ? 0 : 7)), color: col },
          text: idx.map((i, j) => (n && j === 0 ? "" : String(Y[i]).slice(2))), textposition: "top right", textfont: { size: 10, color: cssVar("--ink-2") },
          customdata: idx.map((i) => [Y[i], c.r[i] === null ? "–" : fx(c.r[i], 2), c.pop[i] === null ? "–" : fx(c.pop[i], 1), c.party[i] || "–"]),
          hovertemplate: `<b>%{customdata[0]}</b> · ${s.leader} (%{customdata[3]})<br>${ES ? "Política económica" : "Economic policy"}: %{x:.1f}<br>${ES ? "Política institucional" : "Institutional policy"}: %{y:.1f}<br>${ES ? "Retórica" : "Rhetoric"}: %{customdata[1]} · ${ES ? "Índice" : "Index"}: %{customdata[2]}<extra></extra>` });
        if (!first) traces[traces.length - 1].showlegend = false;
      });
      const xs = c.ep.filter((v) => v !== null), ys = c.ip.filter((v) => v !== null);
      const pad = (a) => { const lo = Math.min(...a), hi = Math.max(...a), d = Math.max(4, (hi - lo) * 0.12); return [Math.max(0, lo - d), Math.min(100, hi + d)]; };
      requestAnimationFrame(() => Plotly.react(el, traces, baseLayout({
        xaxis: { type: "linear", range: pad(xs), title: { text: ES ? "Política económica populista (EP, 0-100) →" : "Economic populist policy (EP, 0-100) →", font: { size: 12 } } },
        yaxis: { range: pad(ys), title: { text: ES ? "Política institucional populista (IP, 0-100) →" : "Institutional populist policy (IP, 0-100) →", font: { size: 12 } } },
        extra: { showlegend: true, legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: cssVar("--ink") } }, hovermode: "closest", margin: { l: 64, r: 16, t: 56, b: 52 } } }), PLOT_CONFIG));
      hint.textContent = ES ? `${cname(state.country)}, ${Y[0]}-${Y[Y.length - 1]}: cada punto es un año (rótulo: los dos últimos dígitos), coloreado por jefe de gobierno. Arriba y a la derecha, políticas más populistas. Los ejes no son comparables entre sí, y este gráfico muestra la política, no la retórica (que está en el cursor).`
        : `${cname(state.country)}, ${Y[0]}-${Y[Y.length - 1]}: each point is a year (labeled by its last two digits), colored by head of government. Up and to the right is more populist policy. The two axes are not comparable with each other, and the chart shows policy, not rhetoric (on hover).`;
      csv = { name: `${ind.id}_path_${state.country}`, header: ["year", "head_of_government", "party", "EP", "IP", "rhetoric", "index"],
        rows: Y.map((y, i) => [y, c.leader[i], c.party[i], c.ep[i], c.ip[i], c.r[i], c.pop[i]]) };
      return el;
    }

    function render() {
      if (!data) return;
      mPick.style.display = state.view === "path" ? "none" : "";
      yPick.style.display = state.view === "map" ? "" : "none";
      cPick.style.display = state.view === "path" ? "" : "none";
      body.replaceChildren(state.view === "map" ? mapView() : state.view === "path" ? pathView() : timeView());
    }
    const onCSV = () => { if (csv) downloadBlob(toCSV(csv.header, csv.rows), `${csv.name}.csv`, "text/csv"); };
    appendAll(card, h("div", { class: "controls" }, vSeg, mPick, cPick), h("div", { class: "controls" }, yPick), hint, body,
      ind.note ? h("p", { class: "chips-note" }, ind.note) : null,
      h("details", { class: "lr-sources" }, h("summary", {}, ES ? "Cita" : "Citation"), h("p", { class: "no-tr" },
        "Cachanosky, Nicolas, João Pedro Bastos, and Alexandre Padilla. 2026. Latin American Left-Leaning Populism Index, V2025.1. Harvard Dataverse. ",
        h("a", { href: "https://doi.org/10.7910/DVN/KEJ9VF", target: "_blank", rel: "noopener" }, "https://doi.org/10.7910/DVN/KEJ9VF"))),
      methodLine(ind),
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", h("a", { href: T.source_url, target: "_blank", rel: "noopener" }, ind.source_label), ...srcTail(ind)),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the data in this view as CSV" }, "CSV"),
          h("a", { class: "btn", href: `${DATA}${T.path}${T.file}`, download: `${ind.id}_all.json`, title: "Every country, year and measure, with heads of government (JSON)" }, "All data"))));
    card.draw = async () => {
      if (!data) {
        try { [data, geo] = await Promise.all([getJSON(`${DATA}${T.path}${T.file}`), getJSON(`${DATA}${T.path}latam_map.json`)]); }
        catch (e) { console.error(e); body.replaceChildren(h("div", { class: "error-box" }, "The data could not be loaded.")); return; }
        mSel.replaceChildren(...data.measures.map((m) => h("option", { value: m.key }, mlabel(m.key))));
        cSel.replaceChildren(...Object.keys(data.countries).sort((a, b) => cname(a).localeCompare(cname(b), LOCALE)).map((iso) => h("option", { value: iso }, cname(iso))));
        cSel.value = state.country;
        state.year = data.years[data.years.length - 1];
        yIn.min = String(data.years[0]); yIn.max = String(state.year); yIn.value = String(state.year);
      }
      render();
    };
    return card;
  }

  // ---------- card: a cross-country index, one edition (Archbridge's Social Mobility Index) ----------
  // Three views: a map of Latin America shaded by score, the ranking (region or world), and
  // Argentina's profile by pillar and sub-pillar against the regional median.
  function countryIndexCard(ind) {
    const T = ind.table;
    const card = cardFrame(ind, true);
    let data = null, geo = null, M = null;
    const state = { view: "map", measure: "overall", scope: "latam", hover: null };
    const HOME = "ARG";
    const vSeg = segmented([["map", "Map"], ["ranking", "Ranking"], ["profile", "Argentina"]], state.view, (k) => { state.view = k; vSeg.update(k); render(); }, "View");
    const sSeg = segmented([["latam", "Latin America"], ["world", "All countries"]], state.scope, (k) => { state.scope = k; sSeg.update(k); render(); }, "Countries");
    const mSel = h("select", { class: "select", "aria-label": "Measure" });
    mSel.addEventListener("change", () => { state.measure = mSel.value; render(); });
    const mPick = h("label", { class: "base-pick" }, h("span", {}, "Measure:"), mSel);
    const summary = h("div", { class: "ci-summary" });
    const hint = h("p", { class: "hint" });
    const body = h("div", { class: "ci-body" });
    const s2 = (v) => (v === null || v === undefined ? "–" : fx(v, 2));
    const ord = (n) => (LANG === "es" ? `${n}.º` : n + ([11, 12, 13].includes(n % 100) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[n % 10] || "th"));
    const names = LANG === "es" && typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["es"], { type: "region" }) : null;
    const nameOf = (c) => { if (names && c.iso2) { try { return names.of(c.iso2) || c.name; } catch (e) { /* unknown code */ } } return c.name; };
    const label = (k) => tr(M[k].label === "Overall" ? "Overall index" : M[k].label);
    const median = (xs) => { const v = xs.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b); if (!v.length) return null; const m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; };
    const latam = () => data.countries.filter((c) => c.region === data.latam);
    const regionRank = (c, k) => 1 + latam().filter((o) => o.score[k] > c.score[k]).length;
    let csv = null;

    function fillMeasures() {
      M = Object.fromEntries(data.measures.map((m) => [m.key, m]));
      const opts = [];
      for (const m of data.measures) {
        if (m.parent) continue;
        opts.push(h("option", { value: m.key }, label(m.key)));
        for (const sm of data.measures.filter((x) => x.parent === m.key)) opts.push(h("option", { value: sm.key }, ` – ${label(sm.key)}`));
      }
      mSel.replaceChildren(...opts);
      mSel.value = state.measure;
    }

    function renderSummary() {
      const a = data.countries.find((c) => c.iso === HOME), L = latam();
      const stat = (big, small) => h("div", { class: "ci-stat" }, h("b", {}, big), h("span", {}, small));
      summary.replaceChildren(
        stat(s2(a.score.overall), LANG === "es" ? "puntaje general, 0 a 10" : "overall score, 0 to 10"),
        stat(ord(a.rank.overall), LANG === "es" ? `de ${data.count} países` : `of ${data.count} countries`),
        stat(ord(a.region_rank), LANG === "es" ? `de ${L.length} en América Latina y el Caribe` : `of ${L.length} in Latin America and the Caribbean`),
        stat(s2(median(L.map((c) => c.score.overall))), LANG === "es" ? "mediana regional" : "regional median"));
    }

    // Shade: the measure's range within the region, pale (low) to the accent (high).
    function shader(k) {
      const v = latam().map((c) => c.score[k]).filter((x) => x !== null);
      const lo = Math.min(...v), hi = Math.max(...v);
      return { lo, hi, fill: (x) => (x === null || x === undefined ? "var(--grid)" : `color-mix(in srgb, var(--series-1) ${Math.round(12 + 88 * (hi > lo ? (x - lo) / (hi - lo) : 1))}%, var(--surface))`) };
    }

    function infoPanel(c, k) {
      if (!c) return h("p", { class: "hint" }, "Not covered by the index.");
      const L = latam();
      const rows = data.measures.filter((m) => !m.parent).map((m) => h("div", { class: "ci-mini" },
        h("span", {}, label(m.key)), h("span", { class: "ci-track" }, h("i", { style: `--w:${(c.score[m.key] || 0) / 10}` })), h("b", {}, s2(c.score[m.key]))));
      return h("div", { class: "ci-info" },
        h("h4", {}, nameOf(c)),
        h("p", { class: "ci-big" }, s2(c.score[k]), h("small", {}, ` ${label(k)}`)),
        h("p", { class: "ci-ranks" }, LANG === "es"
          ? `${ord(c.rank[k])} de ${data.count} en el mundo · ${ord(regionRank(c, k))} de ${L.length} en la región`
          : `${ord(c.rank[k])} of ${data.count} in the world · ${ord(regionRank(c, k))} of ${L.length} in the region`),
        ...rows);
    }

    function mapView() {
      const k = state.measure, sh = shader(k);
      const by = Object.fromEntries(data.countries.map((c) => [c.iso, c]));
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("viewBox", `0 0 ${geo.width} ${geo.height}`);
      svg.setAttribute("class", "ci-map");
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", `${label(k)}: map of Latin America and the Caribbean`);
      const info = h("div", { class: "ci-side" });
      const show = (iso) => { info.replaceChildren(infoPanel(by[iso], k)); };
      const order = Object.keys(geo.paths).sort((a, b) => (a === HOME) - (b === HOME));   // Argentina's outline on top
      for (const iso of order) {
        const c = by[iso];
        const p = document.createElementNS(ns, "path");
        p.setAttribute("d", geo.paths[iso]);
        p.setAttribute("class", "ci-c" + (iso === HOME ? " home" : "") + (c ? "" : " none"));
        p.style.fill = c ? sh.fill(c.score[k]) : "var(--grid)";
        if (c) {
          const t = document.createElementNS(ns, "title");
          t.textContent = `${nameOf(c)}: ${s2(c.score[k])} (${ord(c.rank[k])})`;
          p.append(t);
          p.addEventListener("mouseenter", () => show(iso));
          p.addEventListener("click", () => show(iso));
          p.addEventListener("mouseleave", () => show(HOME));
        }
        svg.append(p);
      }
      show(HOME);
      const legend = h("div", { class: "ci-legend" }, h("span", {}, s2(sh.lo)), h("i", {}), h("span", {}, s2(sh.hi)),
        h("span", { class: "ci-na" }, h("i", {}), "Not covered"));
      hint.textContent = LANG === "es"
        ? `${label(k)}, 0 a 10. El color va del puntaje más bajo al más alto de la región. Pase el cursor (o toque) un país para ver sus datos.`
        : `${label(k)}, 0 to 10. Shading runs from the region's lowest score to its highest. Hover over (or tap) a country for its figures.`;
      const L = latam().slice().sort((a, b) => a.rank[k] - b.rank[k]);
      csv = { name: `${ind.id}_map_${k}`, header: ["country", "iso3", "score", "world_rank", "region_rank"],
        rows: L.map((c) => [c.name, c.iso, c.score[k], c.rank[k], regionRank(c, k)]) };
      return h("div", { class: "ci-mapwrap" }, h("div", { class: "ci-mapcol" }, svg, legend), info);
    }

    function rankingView() {
      const k = state.measure;
      const list = (state.scope === "latam" ? latam() : data.countries).slice().sort((a, b) => a.rank[k] - b.rank[k] || a.name.localeCompare(b.name));
      const pillars = data.measures.filter((m) => !m.parent && m.key !== "overall");
      const cols = [k, ...(k === "overall" ? pillars.map((m) => m.key) : ["overall"])];
      const L = latam();
      const head = h("tr", {}, h("th", {}, state.scope === "latam" ? "Region" : "World"), state.scope === "latam" ? h("th", {}, "World") : null,
        h("th", { class: "ci-l" }, "Country"), state.scope === "world" ? h("th", { class: "ci-l" }, "Region") : null,
        h("th", { class: "ci-barh" }, label(k)), cols.slice(1).map((c) => h("th", { title: label(c) }, label(c))));
      const row = (c, i) => h("tr", { class: c.iso === HOME ? "ci-home" : null },
        h("td", {}, String(state.scope === "latam" ? regionRank(c, k) : c.rank[k])), state.scope === "latam" ? h("td", { class: "ci-dim" }, String(c.rank[k])) : null,
        h("td", { class: "ci-name" }, nameOf(c)), state.scope === "world" ? h("td", { class: "ci-dim ci-reg" }, tr(c.region)) : null,
        h("td", { class: "ci-barcell" }, h("span", { class: "ci-bar" }, h("i", { style: `--w:${(c.score[k] || 0) / 10}` })), h("b", {}, s2(c.score[k]))),
        cols.slice(1).map((m) => h("td", {}, s2(c.score[m]), h("span", { class: "ci-dim" }, ` (${c.rank[m]})`))));
      const med = h("tr", { class: "bench first" }, h("td", {}, ""), state.scope === "latam" ? h("td", {}, "") : null,
        h("td", { class: "ci-name" }, h("b", {}, "Latin America (median)")), state.scope === "world" ? h("td", {}, "") : null,
        h("td", { class: "ci-barcell" }, h("b", {}, s2(median(L.map((c) => c.score[k]))))), cols.slice(1).map((m) => h("td", {}, s2(median(L.map((c) => c.score[m]))))));
      hint.textContent = LANG === "es"
        ? `Ordenado por ${label(k).toLowerCase()}. Puntajes de 0 a 10; entre paréntesis, el puesto mundial (de ${data.count}). La mediana es la de los ${L.length} países de América Latina y el Caribe.`
        : `Sorted by ${label(k).toLowerCase()}. Scores 0 to 10; world rank (of ${data.count}) in parentheses. The median is over the ${L.length} countries of Latin America and the Caribbean.`;
      csv = { name: `${ind.id}_ranking_${state.scope}_${k}`, header: ["world_rank", "country", "region", ...cols.flatMap((m) => [`${m}_score`, `${m}_rank`])],
        rows: list.map((c) => [c.rank[k], c.name, c.region, ...cols.flatMap((m) => [c.score[m], c.rank[m]])]) };
      const wrap = h("div", { class: "table-scroll ci-rank" }, h("table", { class: "data" }, h("thead", {}, head), h("tbody", {}, list.map(row), med)));
      // In the world ranking, open with Argentina's row in view.
      if (state.scope === "world") requestAnimationFrame(() => { const r = wrap.querySelector(".ci-home"); if (r) wrap.scrollTop = Math.max(0, r.offsetTop - wrap.clientHeight / 2); });
      return wrap;
    }

    function profileView() {
      const a = data.countries.find((c) => c.iso === HOME), L = latam();
      const rows = [], out = [];
      const line = (k, level) => {
        const med = median(L.map((c) => c.score[k]));
        const r = a.rank[k];
        out.push([label(k), a.score[k], r, regionRank(a, k), med]);
        return h("div", { class: `ci-prow lvl${level}` },
          h("span", { class: "ci-plabel" }, label(k)),
          h("span", { class: "ci-pbar", title: LANG === "es" ? `Mediana regional: ${s2(med)}` : `Regional median: ${s2(med)}` },
            h("i", { style: `--w:${(a.score[k] || 0) / 10}` }), med !== null ? h("u", { style: `--m:${med / 10}` }) : null),
          h("b", {}, s2(a.score[k])),
          h("span", { class: "ci-prank" + (r > data.count * 0.75 ? " low" : r <= data.count * 0.25 ? " high" : "") },
            LANG === "es" ? `${ord(r)} de ${data.count}` : `${ord(r)} of ${data.count}`));
      };
      rows.push(line("overall", 0));
      for (const p of data.measures.filter((m) => !m.parent && m.key !== "overall")) {
        rows.push(line(p.key, 1));
        for (const sp of data.measures.filter((m) => m.parent === p.key)) {
          rows.push(line(sp.key, 2));
          const labels = data.components[sp.key];
          const comp = h("details", { class: "ci-comp" }, h("summary", {}, LANG === "es" ? `Componentes (${labels.length})` : `Components (${labels.length})`),
            h("table", { class: "data" }, h("thead", {}, h("tr", {}, h("th", {}, "Component"), h("th", {}, "Argentina"), h("th", {}, "Latin America (median)"))),
              h("tbody", {}, labels.map((lab, j) => {
                const med = median(L.map((c) => c.comp[sp.key][j]));
                out.push([`${label(sp.key)}: ${tr(lab)}`, a.comp[sp.key][j], "", "", med]);
                return h("tr", {}, h("td", {}, tr(lab)), h("td", {}, s2(a.comp[sp.key][j])), h("td", {}, s2(med)));
              }))));
          rows.push(comp);
        }
      }
      hint.textContent = LANG === "es"
        ? `Puntajes de Argentina, 0 a 10, y su puesto entre ${data.count} países. La marca vertical es la mediana de América Latina y el Caribe. Abra «Componentes» para ver de qué está hecho cada subpilar.`
        : `Argentina's scores, 0 to 10, and its rank among ${data.count} countries. The tick is the median for Latin America and the Caribbean. Open "Components" to see what each sub-pillar is made of.`;
      csv = { name: `${ind.id}_argentina`, header: ["measure", "score", "world_rank", "region_rank", "latam_median"], rows: out };
      return h("div", { class: "ci-profile" }, rows);
    }

    function render() {
      if (!data) return;
      mPick.style.display = state.view === "profile" ? "none" : "";
      sSeg.style.display = state.view === "ranking" ? "" : "none";
      body.replaceChildren(state.view === "map" ? mapView() : state.view === "ranking" ? rankingView() : profileView());
    }
    const onCSV = () => { if (csv) downloadBlob(toCSV(csv.header, csv.rows), `${csv.name}.csv`, "text/csv"); };
    appendAll(card, summary, h("div", { class: "controls" }, vSeg, mPick, h("span", { class: "spacer" }), sSeg), hint, body,
      ind.note ? h("p", { class: "chips-note" }, ind.note) : null,
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", T.source_url ? h("a", { href: T.source_url, target: "_blank", rel: "noopener" }, ind.source_label) : ind.source_label,
          LANG === "es" ? ` · Datos de ${String(ind.last_obs).slice(0, 4)}` : ` · Data for ${String(ind.last_obs).slice(0, 4)}`, ...srcTail(ind)),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the data in this view as CSV" }, "CSV"),
          h("a", { class: "btn", href: `${DATA}${T.path}${T.file}`, download: `${ind.id}_all.json`, title: "All countries, every measure and component (JSON)" }, "All data"))));
    card.draw = async () => {
      if (!data) {
        try {
          [data, geo] = await Promise.all([getJSON(`${DATA}${T.path}${T.file}`), getJSON(`${DATA}${T.path}latam_map.json`)]);
        } catch (e) { console.error(e); body.replaceChildren(h("div", { class: "error-box" }, "The index could not be loaded.")); return; }
        fillMeasures(); renderSummary();
      }
      render();
    };
    return card;
  }

  // ---------- card: debt maturity profile (Finance Secretariat, quarterly) ----------
  function scheduleCard(ind) {
    const T = ind.table;
    const card = cardFrame(ind, true);
    let data = null;
    const state = { view: "monthly", part: "total" };
    const vSeg = segmented([["monthly", "Next 18 months"], ["annual", "By year"]], state.view, (k) => { state.view = k; vSeg.update(k); draw(); }, "View");
    const pSeg = segmented([["total", "Capital + interest"], ["capital", "Capital"], ["interest", "Interest"]], state.part, (k) => { state.part = k; pSeg.update(k); draw(); }, "Payments");
    const chartEl = h("div", { class: "chart tall-ish", role: "img", "aria-label": "Debt maturities by type of debt" });
    const hint = h("p", { class: "hint" });
    const sumEl = h("div", { class: "table-scroll" });
    const fmt = (v) => (v === null || v === undefined ? "–" : Math.round(v).toLocaleString(LOCALE));
    const LAST_YEAR = 2040;
    let view = null;

    // Columns for the current view: labels and, per group, the values of the chosen part.
    function columns() {
      const P = data[state.view];
      const val = (k, j) => (state.part === "capital" ? P.capital[k][j] : state.part === "interest" ? P.interest[k][j] : P.capital[k][j] + P.interest[k][j]);
      if (state.view === "monthly") {
        const labels = P.dates.map((d) => fmtShortMonth(d));
        return { labels, keys: P.dates, cols: data.groups.map((g) => ({ ...g, values: P.dates.map((_, j) => val(g.key, j)) })) };
      }
      // Years after LAST_YEAR (and the 2055-2089 block) together.
      const idx = P.years.map((y, j) => j);
      const keep = idx.filter((j) => /^\d{4}$/.test(P.years[j]) && Number(P.years[j]) <= LAST_YEAR);
      const rest = idx.filter((j) => !keep.includes(j));
      const first = data.as_of ? Number(data.as_of.slice(5, 7)) : 12;
      const labels = keep.map((j) => (j === 0 && first < 12 ? `${P.years[j]} (rest)` : P.years[j])).concat(rest.length ? [`${LAST_YEAR + 1}+`] : []);
      return { labels, keys: labels, cols: data.groups.map((g) => ({ ...g,
        values: keep.map((j) => val(g.key, j)).concat(rest.length ? [rest.reduce((a, j) => a + val(g.key, j), 0)] : []) })) };
    }

    function traces() {
      const { labels, keys, cols } = columns();
      const paidMonths = state.view === "monthly" ? keys.map((d) => data.paid[d] !== undefined) : keys.map(() => false);
      const tr = cols.map((g) => ({
        type: "bar", name: g.label, x: labels, y: g.values,
        marker: { color: groupColor(g.color), opacity: paidMonths.map((p) => (p ? 0.4 : 1)), line: { width: 0 } },
        _lightColors: labels.map(() => GROUP_LIGHT[g.color] || "#B0B7BD"),
        hovertemplate: `${g.label}: <b>%{y:,.0f}</b><extra></extra>`,
      }));
      if (state.view === "monthly" && state.part === "total" && paidMonths.some(Boolean)) {
        const ink = cssVar("--ink");
        tr.push({ type: "scatter", mode: "markers", name: "Actually paid (all debt)", x: labels.filter((_, j) => paidMonths[j]),
          y: keys.filter((_, j) => paidMonths[j]).map((d) => data.paid[d]),
          marker: { color: ink, size: 9, symbol: "diamond", line: { color: cssVar("--surface"), width: 1 } }, _light: "#36454F",
          hovertemplate: `Actually paid: <b>%{y:,.0f}</b><extra></extra>` });
      }
      return tr;
    }

    function draw() {
      if (!data) return;
      const { labels, cols } = columns();
      const legend = { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: cssVar("--ink") } };
      Plotly.react(chartEl, traces(), baseLayout({
        xaxis: { type: "category" }, yaxis: { tickformat: ",.0f" },
        extra: { barmode: "stack", bargap: 0.25, showlegend: true, legend, margin: { l: 64, r: 16, t: 60, b: 48 } },
      }), PLOT_CONFIG);
      // Next twelve months not yet elapsed: totals by group, and what needs dollars.
      const M = data.monthly;
      const ahead = M.dates.map((d, j) => j).filter((j) => data.paid[M.dates[j]] === undefined).slice(0, 12);
      const tot = (k, part) => ahead.reduce((a, j) => a + (part === "capital" ? M.capital[k][j] : part === "interest" ? M.interest[k][j] : M.capital[k][j] + M.interest[k][j]), 0);
      const rows = data.groups.map((g) => [g.label, tot(g.key, "capital"), tot(g.key, "interest"), tot(g.key, "total")]);
      const sum = (c) => rows.reduce((a, r) => a + r[c], 0);
      const fxNeed = ["fx_bonds", "imf", "ifis"].reduce((a, k) => a + tot(k, "total"), 0);
      const span = ahead.length ? `${fmtShortMonth(M.dates[ahead[0]])} - ${fmtShortMonth(M.dates[ahead[ahead.length - 1]])}` : "";
      sumEl.replaceChildren(h("table", { class: "data sched" },
        h("thead", {}, h("tr", {}, h("th", {}, `Next ${ahead.length} months (${span}), US$ m`), h("th", {}, "Capital"), h("th", {}, "Interest"), h("th", {}, "Total"))),
        h("tbody", {}, rows.map((r) => h("tr", {}, h("td", { class: "pres" }, r[0]), h("td", {}, fmt(r[1])), h("td", {}, fmt(r[2])), h("td", {}, fmt(r[3])))),
          h("tr", { class: "total" }, h("td", { class: "pres" }, h("b", {}, "Total")), h("td", {}, fmt(sum(1))), h("td", {}, fmt(sum(2))), h("td", {}, h("b", {}, fmt(sum(3))))))));
      hint.textContent = `As of ${fmtDay(data.as_of)}, millions of US dollars at that date's exchange rates. ` +
        `Next ${ahead.length} months: ${fmt(sum(3))} in all, of which ${fmt(fxNeed)} in foreign-currency bonds, the IMF and other multilaterals.` +
        (state.view === "monthly" && Object.keys(data.paid).length ? " Faded bars: months already past; the diamond is what was actually paid." : "");
      view = { header: [state.view === "monthly" ? "month" : "year", ...cols.map((g) => g.label), "total"],
        rows: labels.map((l, j) => [state.view === "monthly" ? M.dates[j] : l, ...cols.map((g) => +g.values[j].toFixed(1)), +cols.reduce((a, g) => a + g.values[j], 0).toFixed(1)]) };
    }
    const partWord = () => (state.part === "total" ? "Capital and interest" : state.part === "capital" ? "Capital" : "Interest");
    const onPNG = () => exportPNG(ind, traces(), `${partWord()} due, millions of US dollars, as of ${fmtDay(data.as_of)}`, { suffix: "", signed: false },
      `${ind.id}_${state.view}_${state.part}.png`, { barmode: "stack", xcategory: true });
    const onCSV = () => { if (view) downloadBlob(toCSV(view.header, view.rows), `${ind.id}_${state.view}_${state.part}.csv`, "text/csv"); };
    appendAll(card, h("div", { class: "controls" }, vSeg, h("span", { class: "spacer" }), pSeg), hint, chartEl, sumEl,
      ind.note ? h("p", { class: "chips-note" }, ind.note) : null,
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", T.source_url ? h("a", { href: T.source_url, target: "_blank", rel: "noopener" }, ind.source_label) : ind.source_label,
          ` · Report as of: ${ind.last_obs ? fmtDay(ind.last_obs) : "–"}`, ...srcTail(ind)),
        h("div", { class: "actions" },
          h("button", { class: "btn", type: "button", onclick: onPNG, title: "Download this chart as a 1200×800 PNG (dark when the site is in dark mode)" }, "PNG"),
          h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download this view as CSV" }, "CSV"))));
    card.draw = async () => {
      if (!data) {
        try { data = await getJSON(`${DATA}${T.path}${T.file}`); } catch (e) { console.error(e); chartEl.replaceChildren(h("div", { class: "error-box" }, "The maturity profile could not be loaded.")); return; }
      }
      draw();
    };
    return card;
  }

  // ---------- navbar: a grouped "Dashboards" menu, then Methodology and About ----------
  function buildNav(nav, manifest, pageHref) {
    const topics = manifest.topics.filter((t) => manifest.indicators.some((m) => m.topic === t.id));
    const groups = [];
    for (const t of topics) {
      const name = t.group || tr("Dashboards");
      let g = groups.find((x) => x.name === name);
      if (!g) { g = { name, topics: [] }; groups.push(g); }
      g.topics.push(t);
    }
    const current = topics.find((t) => t.id === PAGE);
    const panel = h("div", { class: "nav-panel", id: "nav-panel", hidden: true },
      groups.map((g) => h("div", { class: "nav-group" }, h("div", { class: "nav-group-title" }, g.name),
        g.topics.map((t) => h("a", { href: pageHref(t.id), "aria-current": t.id === PAGE ? "page" : null }, t.title)))));
    const trigger = h("button", { class: "nav-trigger" + (current ? " is-current" : ""), type: "button", "aria-expanded": "false", "aria-controls": "nav-panel" },
      current ? current.title : tr("Dashboards"), h("span", { class: "caret", "aria-hidden": "true" }, "▾"));
    const menu = h("div", { class: "nav-menu" }, trigger, panel);
    const links = () => [...panel.querySelectorAll("a")];
    const open = (focusFirst) => {
      panel.hidden = false; trigger.setAttribute("aria-expanded", "true");
      if (focusFirst) (links().find((a) => a.getAttribute("aria-current")) || links()[0]).focus();
    };
    const close = (refocus) => {
      if (panel.hidden) return;
      panel.hidden = true; trigger.setAttribute("aria-expanded", "false");
      if (refocus) trigger.focus();
    };
    trigger.addEventListener("click", () => (panel.hidden ? open(false) : close(false)));
    trigger.addEventListener("keydown", (e) => { if (e.key === "ArrowDown") { e.preventDefault(); open(true); } });
    panel.addEventListener("keydown", (e) => {
      const l = links(), i = l.indexOf(document.activeElement);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); l[(i + (e.key === "ArrowDown" ? 1 : l.length - 1)) % l.length].focus(); }
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") close(menu.contains(document.activeElement)); });
    document.addEventListener("click", (e) => { if (!menu.contains(e.target)) close(false); });
    menu.addEventListener("focusout", (e) => { if (e.relatedTarget && !menu.contains(e.relatedTarget)) close(false); });
    nav.append(menu,
      h("a", { href: `${ROOT}methodology/`, "aria-current": PAGE === "methodology" ? "page" : null }, tr("Methodology")),
      h("a", { href: `${ROOT}calendar/`, "aria-current": PAGE === "calendar" ? "page" : null }, tr("Calendar")),
      h("a", { href: `${ROOT}download/`, "aria-current": PAGE === "download" ? "page" : null }, tr("Data")),
      h("a", { href: `${ROOT}about/`, "aria-current": PAGE === "about" ? "page" : null }, tr("About")));
  }

  // ---------- card: a statement (balance of payments, investment position) as a table ----------
  // Flows: a quarter, the last four quarters, the year to date or a calendar year, against
  // the same period a year earlier. Stocks: a quarter-end against a quarter and a year earlier.
  function statementCard(ind) {
    const S = ind.statement || {};
    const card = cardFrame(ind, true);
    const D = ind.dates;
    const V = (k) => (ind.variants[k] ? ind.variants[k].values : []);
    const last = (() => { for (let i = D.length - 1; i >= 0; i--) if (V(S.rows.find((r) => r.key).key)[i] !== null) return i; return D.length - 1; })();
    // Quarterly statements (balance of payments) or monthly ones (the budget).
    const MQ = ind.frequency === "M", N = MQ ? 12 : 4;
    const qLabel = (i) => fmtPeriod(D[i], MQ ? "M" : "Q");
    const state = { mode: S.stock ? "stock" : "q", end: last, years: false, yunits: "gdp" };
    // Year by year (year_table): calendar years and the latest twelve months, as % of GDP, real change or pesos.
    // GDP over twelve months comes from another card's revenue ratio: sum12(row) / (ratio / 100).
    const YT = ind.year_table || null;
    let gdpRatio = null;
    const fmt = (v) => (v === null || v === undefined || Number.isNaN(v) ? "–" : (v < 0 ? "−" : "") + Math.abs(Math.round(v)).toLocaleString(LOCALE));
    const fmtP = (v) => (v === null || v === undefined || Number.isNaN(v) ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + fx(Math.abs(v), 1) + "%");
    const fmtD = (v) => (v === null || v === undefined || Number.isNaN(v) ? "–" : (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(Math.round(v)).toLocaleString(LOCALE));
    // Sum of quarters i0..i1 (inclusive) of a row; null if any is missing.
    const sum = (k, i0, i1) => { if (i0 < 0) return null; let a = 0; for (let i = i0; i <= i1; i++) { const v = V(k)[i]; if (v === null || v === undefined) return null; a += v; } return a; };
    const quarterNo = (i) => (MQ ? Number(D[i].slice(5, 7)) : Math.floor((Number(D[i].slice(5, 7)) - 1) / 3) + 1);
    // Period [i0, i1] for the mode and its end quarter; and its label.
    function period(end) {
      if (state.mode === "q" || state.mode === "stock") return [end, end, qLabel(end)];
      if (state.mode === "l4") return [end - N + 1, end, MQ ? `12 months to ${qLabel(end)}` : `4 quarters to ${qLabel(end)}`];
      if (state.mode === "ytd") { const n = quarterNo(end); return [end - n + 1, end, n === N ? D[end].slice(0, 4) : MQ ? `${D[end].slice(0, 4)}, ${fmtShortMonth(D[end - n + 1]).split(" ")[0]}–${fmtShortMonth(D[end]).split(" ")[0]}` : `${D[end].slice(0, 4)} to Q${n}`]; }
      return [end - N + 1, end, D[end].slice(0, 4)];   // calendar year: end is the year's last period
    }
    const endChoices = () => D.map((d, i) => i).filter((i) => i <= last && (state.mode !== "year" || quarterNo(i) === N) && (state.mode === "q" || state.mode === "stock" || i >= N - 1));
    // By presidency (monthly statements with a deflator): each term against the twelve months before it.
    const PRES_OK = MQ && !S.stock && ind.deflator && PRESIDENCIES.length;
    const modeSeg = S.stock ? null : segmented([["q", MQ ? "Month" : "Quarter"], ["l4", MQ ? "Last 12 months" : "Last 4 quarters"], ["ytd", "Year to date"], ["year", "Calendar year"], ...(PRES_OK ? [["pres", "By presidency"]] : [])], state.mode, (k) => {
      state.mode = k; modeSeg.update(k); endWrap.hidden = k === "pres";
      const ok = endChoices(); if (!ok.includes(state.end)) state.end = ok[ok.length - 1];
      fillSel(); draw();
    }, "Period");
    const ySeg = YT ? segmented([["periods", "Month by month"], ["years", "Year by year"]], "periods", (k) => { state.years = k === "years"; ySeg.update(k); draw(); }, "View") : null;
    if (ySeg) ySeg.classList.add("card-switch");
    const yuSeg = YT ? segmented([["gdp", "% of GDP"], ["real", "Real change, %"], ["ars", "Millions of pesos"]], state.yunits, (k) => { state.yunits = k; yuSeg.update(k); draw(); }, "Units") : null;
    const sel = h("select", { "aria-label": "Period" });
    sel.addEventListener("change", () => { state.end = Number(sel.value); draw(); });
    function fillSel() {
      sel.replaceChildren(...endChoices().slice().reverse().map((i) => h("option", { value: i, selected: i === state.end ? true : null },
        state.mode === "year" ? D[i].slice(0, 4) : qLabel(i))));
    }
    const tableEl = h("div", { class: "table-scroll flat" });
    const hint = h("p", { class: "hint" });
    let view = null;
    // A row with more-indented rows under it folds them away; all start open.
    const ind0 = (r) => r.indent || 0;
    const hasKids = S.rows.map((r, n) => !!r.key && n + 1 < S.rows.length && !!S.rows[n + 1].key && ind0(S.rows[n + 1]) > ind0(r));
    const parents = hasKids.map((k, n) => (k ? n : null)).filter((n) => n !== null);
    const collapsed = new Set();
    const isHidden = (n) => {   // under a collapsed row (walk up to each ancestor)
      let lvl = ind0(S.rows[n]);
      for (let j = n - 1; j >= 0 && lvl > 0; j--) {
        const r = S.rows[j];
        if (!r.key) break;
        if (ind0(r) < lvl) { if (collapsed.has(j)) return true; lvl = ind0(r); }
      }
      return false;
    };
    const foldAll = h("button", { class: "btn", type: "button", onclick: () => {
      if (collapsed.size) collapsed.clear(); else parents.filter((n) => ind0(S.rows[n]) === 0).forEach((n) => collapsed.add(n));
      draw();
    } }, "Collapse all");
    function draw() {
      const Y = YT && state.years;
      for (const el of [modeSeg, endWrap]) if (el) el.style.display = Y ? "none" : "";
      if (yuSeg) yuSeg.style.display = Y ? "" : "none";
      if (Y && !gdpRatio && state.yunits === "gdp") {
        getJSON(`${DATA}${YT.gdp_ratio.card}.json`).then((c) => { const m = new Map(c.dates.map((d, i) => [d, c.variants[YT.gdp_ratio.variant].values[i]])); gdpRatio = D.map((d) => m.get(d) ?? null); draw(); })
          .catch((e) => { console.error(e); gdpRatio = D.map(() => null); draw(); });
        return;
      }
      const [i0, i1, lab] = state.mode === "pres" || Y ? [last, last, ""] : period(state.end);
      let cols;   // [{label, get(key)}]
      if (Y) {
        const DF = ind.deflator ? ind.deflator.values : null;
        const s12 = (k, e) => sum(k, e - 11, e);
        const r12 = (k, e) => { if (!DF || e < 11) return null; let s = 0; for (let i = e - 11; i <= e; i++) { const v = V(k)[i]; if (v === null || v === undefined || !DF[i]) return null; s += v / DF[i]; } return s; };
        const gdp = (e) => { const a = s12(YT.gdp_ratio.row, e), r = gdpRatio ? gdpRatio[e] : null; return a !== null && r ? a / (r / 100) : null; };
        const ends = D.map((d, i) => i).filter((i) => i >= 11 && i <= last && quarterNo(i) === 12);
        if (quarterNo(last) !== 12) ends.push(last);
        const latestLab = LANG === "es" ? `12 meses a ${qLabel(last)}` : `12 months to ${qLabel(last)}`;
        cols = ends.map((e) => ({
          label: quarterNo(e) === 12 ? D[e].slice(0, 4) : latestLab, cur: quarterNo(e) !== 12,
          pct: state.yunits === "real", gdp: state.yunits === "gdp",
          get: state.yunits === "gdp" ? (k) => { const a = s12(k, e), g = gdp(e); return a !== null && g ? 100 * a / g : null; }
            : state.yunits === "real" ? (k) => { const a = r12(k, e), b = r12(k, e - 12); return a !== null && b !== null && a > 0 && b > 0 ? (a / b - 1) * 100 : null; }
            : (k) => s12(k, e),
        }));
      } else if (state.mode === "pres") {
        // Real twelve-month totals, in pesos of the latest CPI month: the last twelve months of each term (to the
        // latest month for the sitting president) against the twelve months before the term began.
        const DF = ind.deflator.values, L = ind.deflator.latest_value;
        const at = (iso) => D.indexOf(iso);
        const real12 = (k, e) => { if (e < 11) return null; let s = 0; for (let i = e - 11; i <= e; i++) { const v = V(k)[i]; if (v === null || v === undefined || !DF[i]) return null; s += v * L / DF[i]; } return s; };
        const lastCpi = (() => { for (let i = D.length - 1; i >= 0; i--) if (DF[i]) return i; return -1; })();
        const terms = PRESIDENCIES.map((p) => ({ p, w: termWindow(p, "M") })).map(({ p, w }) => {
          const b = at(w.base), e = w.last ? at(w.last) : Math.min(last, lastCpi);
          return { p, b, e: e < 0 && !w.last ? Math.min(last, lastCpi) : e };
        }).filter((x) => x.b >= 11 && x.e > x.b).reverse();
        cols = terms.flatMap(({ p, b, e }) => [
          { label: `${p.short}, real %`, pct: true, get: (k) => { const a = real12(k, e), z = real12(k, b); return a !== null && z !== null && a > 0 && z > 0 ? (a / z - 1) * 100 : null; } },
          { label: `${p.short}, change (m ${fmtShortMonth(ind.deflator.latest)} pesos)`, delta: true, get: (k) => { const a = real12(k, e), z = real12(k, b); return a !== null && z !== null ? a - z : null; } },
        ]);
        const w12 = LANG === "es" ? "12 meses a" : "12 months to";
        state._presNote = terms.map(({ p, b, e }) => `${p.short}: ${w12} ${qLabel(b)} → ${w12} ${qLabel(e)}`).join("; ");
      } else if (S.stock) {
        cols = [
          { label: qLabel(i1), get: (k) => V(k)[i1] },
          { label: i1 >= 1 ? qLabel(i1 - 1) : "–", get: (k) => (i1 >= 1 ? V(k)[i1 - 1] : null) },
          { label: i1 >= 4 ? qLabel(i1 - 4) : "–", get: (k) => (i1 >= 4 ? V(k)[i1 - 4] : null) },
        ];
        cols.push({ label: "Change, quarter", delta: true, get: (k) => (cols[0].get(k) !== null && cols[1].get(k) !== null && cols[1].get(k) !== undefined ? cols[0].get(k) - cols[1].get(k) : null) });
        cols.push({ label: "Change, year", delta: true, get: (k) => (cols[0].get(k) !== null && cols[2].get(k) !== null && cols[2].get(k) !== undefined ? cols[0].get(k) - cols[2].get(k) : null) });
      } else {
        const prevLab = period(state.end - N)[2];
        cols = [
          { label: lab, get: (k) => sum(k, i0, i1) },
          { label: state.end >= N ? prevLab : "–", get: (k) => sum(k, i0 - N, i1 - N) },
        ];
        if (S.pct_change) {
          // Percent changes, nominal and deflated by the CPI month by month; only where both periods are positive.
          const DF = ind.deflator ? ind.deflator.values : null;
          const rsum = (k, a, b) => { if (!DF || a < 0) return null; let s = 0; for (let i = a; i <= b; i++) { const v = V(k)[i]; if (v === null || v === undefined || !DF[i]) return null; s += v / DF[i]; } return s; };
          const pc = (a, b) => (a !== null && b !== null && a > 0 && b > 0 ? (a / b - 1) * 100 : null);
          cols.push({ label: "Change, %", pct: true, get: (k) => pc(cols[0].get(k), cols[1].get(k)) });
          if (DF) cols.push({ label: "Real change, %", pct: true, get: (k) => pc(rsum(k, i0, i1), rsum(k, i0 - N, i1 - N)) });
        } else cols.push({ label: "Change", delta: true, get: (k) => { const a = cols[0].get(k), b = cols[1].get(k); return a !== null && b !== null ? a - b : null; } });
      }
      const rows = S.rows.map((r, n) => {
        if (!r.key) return h("tr", { class: "st-head" + (r.rule ? " rule" : "") }, h("td", { class: "pres", colspan: cols.length + 1 }, r.heading));
        if (isHidden(n)) return null;
        const name = ind.variants[r.key] ? ind.variants[r.key].label : r.key;
        const open = !collapsed.has(n);
        const label = hasKids[n] ? h("button", { class: "st-fold", type: "button", "aria-expanded": String(open), title: open ? "Hide the items below" : "Show the items below",
          onclick: () => { open ? collapsed.add(n) : collapsed.delete(n); draw(); } }, h("span", { class: "st-caret", "aria-hidden": "true" }, open ? "▾" : "▸"), name)
          : h("span", {}, h("span", { class: "st-caret", "aria-hidden": "true" }), name);
        const cls = [r.bold ? "st-bold" : "", r.rule ? "rule" : ""].join(" ").trim();
        return h("tr", { class: cls || null },
          h("td", { class: "pres", style: `padding-left:${10 + 18 * (r.indent || 0)}px${Y ? ";min-width:240px" : ""}` }, label),
          ...cols.map((c) => { const v = c.get(r.key); return h("td", { class: [c.delta || c.pct ? "st-delta" : "", c.cur ? "st-cur" : ""].join(" ").trim() || null },
            c.gdp ? (v === null || v === undefined || Number.isNaN(v) ? "–" : (v < 0 ? "−" : "") + fx(Math.abs(v), 1)) : c.pct ? fmtP(v) : c.delta ? fmtD(v) : fmt(v)); }));
      });
      tableEl.replaceChildren(h("table", { class: "data statement" },
        h("thead", {}, h("tr", {}, h("th", {}, Y ? (state.yunits === "gdp" ? (LANG === "es" ? "% del PIB" : "% of GDP") : state.yunits === "real" ? (LANG === "es" ? "Variación real, % (año contra año anterior)" : "Real change, % (year on previous year)") : ind.units) : ind.units),
          ...cols.map((c) => h("th", { class: c.cur ? "st-cur" : null, style: c.cur ? "white-space:normal;width:7em" : null }, c.label)))), h("tbody", {}, rows.filter(Boolean))));
      foldAll.textContent = collapsed.size ? "Expand all" : "Collapse all";
      hint.textContent = Y ? (LANG === "es"
          ? `Años calendario y los últimos doce meses. ${state.yunits === "gdp" ? "Flujos del año sobre el PIB nominal del mismo año (los meses que las cuentas nacionales aún no cubren, con el PIB extendido por el IPC)." : state.yunits === "real" ? "Cada mes deflactado por el IPC; cada año contra el anterior (la última columna, contra los doce meses previos)." : "Millones de pesos corrientes."}`
          : `Calendar years and the latest twelve months. ${state.yunits === "gdp" ? "Each year's flows over that year's nominal GDP (months the national accounts have not yet covered use GDP extended with the CPI)." : state.yunits === "real" ? "Each month deflated by the CPI; each year against the previous one (the last column against the twelve months before)." : "Millions of current pesos."}`)
        : state.mode === "pres" ? `By presidency: twelve-month totals in real terms (each month deflated by the CPI), the last twelve months of each term against the twelve months before it began. ${state._presNote}.`
        : S.stock ? `End-of-quarter positions; latest: ${qLabel(last)}.`
        : `Flows over the period, against the same period a year earlier. Latest ${MQ ? "month" : "quarter"}: ${qLabel(last)}.${S.pct_change && ind.deflator ? " Real change: each month deflated by the CPI." : ""}`;
      view = { header: ["item", ...cols.map((c) => c.label)],
        rows: S.rows.filter((r) => r.key).map((r) => [ind.variants[r.key].label, ...cols.map((c) => { const v = c.get(r.key); return v === null || v === undefined ? "" : +v.toFixed(1); })]) };
    }
    const onCSV = () => { if (view) downloadBlob(toCSV(view.header, view.rows), `${ind.id}_${YT && state.years ? "years_" + state.yunits : state.mode + "_" + D[state.end]}.csv`, "text/csv"); };
    fillSel();
    const endWrap = h("label", { class: "inline-select" }, S.stock ? "Quarter: " : "Ending: ", sel);
    appendAll(card, ySeg, h("div", { class: "controls" }, modeSeg, yuSeg, parents.length ? foldAll : null, h("span", { class: "spacer" }), endWrap),
      hint, tableEl, ind.note ? h("p", { class: "chips-note" }, ind.note) : null, methodLine(ind),
      h("div", { class: "card-foot" },
        h("span", {}, `Source: ${ind.source_label} · Latest: ${qLabel(last)}`, ...srcTail(ind)),
        h("div", { class: "actions" },
          h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download this view as CSV" }, "CSV"))));
    card.draw = () => draw();
    return card;
  }

  // ---------- card: nominal GDP from two sides (pipeline/ngdp.py) ----------
  // Prices and output: NGDP y/y split into real growth and the deflator, with the growth
  // the REM expected twelve months earlier. Money and velocity: NGDP y/y as private M2
  // growth times velocity growth, with velocity's level below.
  function ngdpCard(ind) {
    const N = ind.ngdp, D = N.dates;
    const card = cardFrame(ind, true);
    const es = LANG === "es";
    const state = { mode: "output", range: "3Y" };
    const iOf = (d) => D.indexOf(d);
    const proxyI = N.proxy_from ? iOf(N.proxy_from) : D.length;
    const remAt = (d) => { let v = null; for (let k = 0; k < N.rem.dates.length && N.rem.dates[k] <= d; k++) v = N.rem.rate[k]; return v; };
    const yoy = (a, i) => (i >= 12 && a[i] !== null && a[i - 12] !== null ? (a[i] / a[i - 12] - 1) * 100 : null);
    const pctSpec = { suffix: "%", signed: true };
    const lvlSpec = { suffix: "", signed: false };

    const modeSeg = segmented([["output", "Prices and output"], ["money", "Money and velocity"]], state.mode, (k) => { state.mode = k; modeSeg.update(k); draw(); }, "View");
    const rSeg = segmented([["3Y", "3Y"], ["10Y", "10Y"], ["Max", "Max"]], state.range, (k) => { state.range = k; rSeg.update(k); draw(); }, "Time range");
    const sumEl = h("p", { class: "summary-line" });
    const hintEl = h("p", { class: "hint" });
    const chartEl = h("div", { class: "chart tall-ish", role: "img", "aria-label": `${ind.title} chart` });
    const velEl = h("div", { class: "chart", role: "img", "aria-label": "Velocity", style: "height:220px" });
    const velTitle = h("p", { class: "hint", style: "margin-top:12px" }, "Velocity: nominal GDP (annual rate) over private M2. M2 is not seasonally adjusted, so velocity dips around June and December, when the aguinaldo raises cash holdings.");

    function splitTraces(x, y, name, color, light, fmt) {
      const solid = { type: "scatter", mode: "lines", name, x: x.filter((d) => iOf(d) < proxyI), y: y.filter((v, k) => iOf(x[k]) < proxyI),
        line: { color, width: 2.4 }, _light: light, hovertemplate: `%{x|%b %Y}: <b>${fmt}</b><extra>${name}</extra>` };
      const px = x.filter((d) => iOf(d) >= proxyI - 1), py = y.filter((v, k) => iOf(x[k]) >= proxyI - 1);
      const dashed = { type: "scatter", mode: "lines", name: `${name} (proxy)`, x: px, y: py, showlegend: false,
        line: { color, width: 2.4, dash: "dot" }, _light: light, hovertemplate: `%{x|%b %Y}: <b>${fmt}</b> (proxy)<extra>${name}</extra>` };
      return px.length > 1 ? [solid, dashed] : [solid];
    }
    function outputData() {
      const n = D.map((d, i) => yoy(N.ngdp, i)), r = D.map((d, i) => yoy(N.real, i));
      const p = n.map((v, i) => (v === null || r[i] === null ? null : ((1 + v / 100) / (1 + r[i] / 100) - 1) * 100));
      const ex = D.map((d) => remAt(addMonths(d, -12)));   // nominal growth the REM expected twelve months earlier
      return { n, r, p, ex };
    }
    function moneyData() {
      const n = D.map((d, i) => yoy(N.ngdp, i)), m = D.map((d, i) => yoy(N.m2, i));
      const v = n.map((x, i) => (x === null || m[i] === null ? null : ((1 + x / 100) / (1 + m[i] / 100) - 1) * 100));
      const vl = D.map((d, i) => (N.ngdp[i] !== null && N.m2[i] ? N.ngdp[i] / N.m2[i] : null));
      return { n, m, v, vl };
    }
    const startOf = () => (state.range === "Max" ? "0000" : addMonths(D[D.length - 1], state.range === "3Y" ? -36 : -120));
    function traces() {
      const ink = cssVar("--ink");
      if (state.mode === "money") {
        const { n, m, v } = moneyData();
        const idx = D.map((d, i) => i).filter((i) => D[i] >= startOf() && n[i] !== null);
        const x = idx.map((i) => D[i]);
        return [
          ...splitTraces(x, idx.map((i) => n[i]), "Nominal GDP growth", ink, "#36454F", "%{y:.1f}%"),
          { type: "scatter", mode: "lines", name: "Private M2", x, y: idx.map((i) => m[i]), line: { color: cssVar(SERIES_VARS[1]), width: 1.8 }, _slot: 1, hovertemplate: "%{y:.1f}%<extra>Private M2</extra>" },
          { type: "scatter", mode: "lines", name: "Velocity", x, y: idx.map((i) => v[i]), line: { color: cssVar(SERIES_VARS[0]), width: 1.8 }, _slot: 0, hovertemplate: "%{y:+.1f}%<extra>Velocity</extra>" },
        ];
      }
      const { n, r, p, ex } = outputData();
      const idx = D.map((d, i) => i).filter((i) => D[i] >= startOf() && n[i] !== null);
      const x = idx.map((i) => D[i]);
      return [
        ...splitTraces(x, idx.map((i) => n[i]), "Nominal GDP growth", ink, "#36454F", "%{y:.1f}%"),
        { type: "scatter", mode: "lines", name: "Real growth", x, y: idx.map((i) => r[i]), line: { color: cssVar(SERIES_VARS[2]), width: 1.6 }, _slot: 2, hovertemplate: "%{y:.1f}%<extra>Real growth</extra>" },
        { type: "scatter", mode: "lines", name: "GDP deflator", x, y: idx.map((i) => p[i]), line: { color: cssVar(SERIES_VARS[0]), width: 1.6 }, _slot: 0, hovertemplate: "%{y:.1f}%<extra>GDP deflator</extra>" },
        { type: "scatter", mode: "lines", name: "Expected 12 months earlier (REM)", x, y: idx.map((i) => ex[i]),
          line: { color: cssVar(SERIES_VARS[5]), width: 1.8, dash: "dash" }, _light: "#C96B7E", hovertemplate: "%{y:.1f}%<extra>REM</extra>" },
      ];
    }
    function velTrace() {
      const { vl } = moneyData();
      const idx = D.map((d, i) => i).filter((i) => D[i] >= startOf() && vl[i] !== null);
      return [{ type: "scatter", mode: "lines", name: "Velocity", x: idx.map((i) => D[i]), y: idx.map((i) => vl[i]),
        line: { color: cssVar(SERIES_VARS[0]), width: 2 }, _slot: 0, hovertemplate: "%{x|%b %Y}: <b>%{y:.2f}</b><extra>Velocity</extra>" }];
    }
    const lastOf = (a) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] !== null) return i; return -1; };
    function draw() {
      const money = state.mode === "money";
      velEl.hidden = !money; velTitle.hidden = !money;
      const proxyNote = N.proxy_from ? ` Dotted: proxy from ${fmtShortMonth(N.proxy_from)} (EMAE × CPI) until INDEC publishes the quarter.` : "";
      if (money) {
        const { n, m, v } = moneyData(); const k = lastOf(v);
        sumEl.textContent = k < 0 ? "" : es
          ? `${fmtShortMonth(D[k])}: PIB nominal ${fx(n[k], 1)}% interanual = M2 privado ${fx(m[k], 1)}% y velocidad ${v[k] >= 0 ? "+" : ""}${fx(v[k], 1)}%.`
          : `${fmtShortMonth(D[k])}: nominal GDP ${fx(n[k], 1)}% y/y = private M2 ${fx(m[k], 1)}% and velocity ${v[k] >= 0 ? "+" : ""}${fx(v[k], 1)}%.`;
        hintEl.textContent = tr(`Year-over-year change, %. Velocity is nominal over money growth: positive when people hold less money for the same spending.${proxyNote}`);
      } else {
        const { n, r, p, ex } = outputData(); const k = lastOf(n);
        sumEl.textContent = k < 0 ? "" : es
          ? `${fmtShortMonth(D[k])}: PIB nominal ${fx(n[k], 1)}% interanual = crecimiento real ${fx(r[k], 1)}% y deflactor ${fx(p[k], 1)}%${ex[k] === null ? "" : `; el REM esperaba ${fx(ex[k], 1)}% doce meses antes`}.`
          : `${fmtShortMonth(D[k])}: nominal GDP ${fx(n[k], 1)}% y/y = real growth ${fx(r[k], 1)}% and deflator ${fx(p[k], 1)}%${ex[k] === null ? "" : `; the REM expected ${fx(ex[k], 1)}% twelve months earlier`}.`;
        hintEl.textContent = tr(`Year-over-year change, %. The deflator is nominal over real growth.${proxyNote}`);
      }
      const legend = { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: cssVar("--ink") } };
      Plotly.react(chartEl, traces(), baseLayout({ pct: pctSpec, xaxis: { hoverformat: "%b %Y" },
        extra: { showlegend: true, legend, margin: { l: 56, r: 16, t: 40, b: 36 } } }), PLOT_CONFIG);
      if (money) Plotly.react(velEl, velTrace(), baseLayout({ pct: lvlSpec, xaxis: { hoverformat: "%b %Y" } }), PLOT_CONFIG);
    }
    const onPNG = () => exportPNG(ind, traces(), state.mode === "money" ? "Nominal GDP, private M2 and velocity, y/y %" : "Nominal GDP, real growth and the GDP deflator, y/y %; dashed: growth the REM expected a year earlier",
      pctSpec, `${ind.id}_${state.mode}.png`);
    const onCSV = () => {
      const { n, r, p, ex } = outputData(), { m, v, vl } = moneyData();
      const f = (x, d = 4) => (x === null || x === undefined ? "" : +x.toFixed(d));
      downloadBlob(toCSV(["month", "ngdp_trillions_sa_ar", "real_gdp_billions_2004_sa_ar", "proxy", "ngdp_yoy", "real_yoy", "deflator_yoy", "rem_expected_12m_earlier", "m2_private_trillions", "m2_yoy", "velocity", "velocity_yoy"],
        D.map((d, i) => [d, f(N.ngdp[i]), f(N.real[i], 2), i >= proxyI ? 1 : 0, f(n[i], 2), f(r[i], 2), f(p[i], 2), f(ex[i], 2), f(N.m2[i]), f(m[i], 2), f(vl[i], 3), f(v[i], 2)])),
        `${ind.id}.csv`, "text/csv");
    };
    appendAll(card, sumEl,
      h("div", { class: "controls" }, modeSeg, h("span", { class: "spacer" }), rSeg),
      hintEl, methodLine(ind), chartEl, velTitle, velEl,
      ind.note ? h("p", { class: "chips-note" }, ind.note) : null,
      h("div", { class: "card-foot" }, h("span", {}, `Source: ${ind.source_label} · Latest: ${fmtShortMonth(D[D.length - 1])}${N.proxy_from ? " (proxy)" : ""}`, ...srcTail(ind)),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onPNG }, "PNG"), h("button", { class: "btn", type: "button", onclick: onCSV }, "CSV"))));
    card.draw = draw;
    return card;
  }

  // ---------- card: the EMAE trend-cycle in real time (pipeline/emae_turns.py) ----------
  function turnsCard(ind) {
    const R = ind.turns, S = R.summary;
    const card = cardFrame(ind, true);
    const spec = { suffix: "%", signed: true };
    const kindName = (k) => (k === "peak" ? "Peak" : "Trough");
    const mon = (iso) => (iso ? fmtShortMonth(iso) : "–");
    const nConf = fx(S.median_confirmed_data_lag, 1).replace(/[.,]0$/, "");
    const sumEl = LANG === "es"
      ? h("p", { class: "summary-line no-tr" },
        `${S.n_releases} informes, de ${mon(S.first_release)} a ${mon(S.last_release)}. La primera señal de un giro llegó tras una mediana de `,
        h("b", {}, `${fx(S.median_first_data_lag, 0)} meses de datos`),
        ` (rango ${S.range_first_data_lag[0]}–${S.range_first_data_lag[1]}), unos ${fx(S.median_first_lag, 0)} meses después del giro; la confirmación por ${S.confirm} informes seguidos, tras una mediana de `,
        h("b", {}, `${nConf} meses de datos`),
        `. ${S.n_reversed} señales se revirtieron.`)
      : h("p", { class: "summary-line" },
        `${S.n_releases} releases, ${mon(S.first_release)} to ${mon(S.last_release)}. First signal of a turn after a median of `,
        h("b", {}, `${fx(S.median_first_data_lag, 0)} months of data`),
        ` (range ${S.range_first_data_lag[0]}–${S.range_first_data_lag[1]}), about ${fx(S.median_first_lag, 0)} months after the turn; confirmed by ${S.confirm} releases in a row after a median of `,
        h("b", {}, `${nConf} months of data`),
        `. ${S.n_reversed} signals turned back.`);
    const head = h("tr", {}, ["Turn", "Month (today's dating)", "First signal", "Months of data", "Confirmed (3 in a row)", "Months of data", "That release dated the turn at"].map((x) => h("th", {}, x)));
    const relCell = (x) => [fmtDay(x.release), h("br"), h("span", { class: "muted no-tr" }, `${LANG === "es" ? "datos a" : "data to"} ${mon(x.data_to)}`)];
    const body = R.turns.slice().reverse().map((t) => h("tr", {},
      h("td", { class: "pres" }, kindName(t.kind)), h("td", {}, mon(t.month)),
      h("td", {}, t.first ? relCell(t.first) : "–"),
      h("td", {}, t.first ? String(t.first.data_lag) : "–"),
      h("td", {}, t.confirmed ? relCell(t.confirmed) : "Not before the next turn"),
      h("td", {}, t.confirmed ? String(t.confirmed.data_lag) : "–"),
      h("td", {}, t.dated_then ? mon(t.dated_then) : t.confirmed ? "No turn nearby" : "–")));
    const tableEl = h("div", { class: "table-scroll" }, h("table", { class: "data turns" }, h("thead", {}, head), h("tbody", {}, body)));
    const chartEl = h("div", { class: "chart tall-ish", role: "img", "aria-label": `${ind.title} chart` });
    const rSeg = segmented([["5Y", "5Y"], ["Max", "Max"]], "Max", (k) => { range = k; rSeg.update(k); draw(); }, "Time range");
    let range = "Max";
    function traces() {
      const start = range === "5Y" ? addMonths(R.releases[R.releases.length - 1].data_to, -60) : null;
      const rel = R.releases.filter((r) => !start || r.data_to >= start);
      const rev = new Set(R.reversed.map((r) => r.release));
      const fin = rel.filter((r) => r.final !== null);
      return [
        { type: "scatter", mode: "lines", name: "Today's trend-cycle", x: fin.map((r) => r.data_to), y: fin.map((r) => r.final),
          line: { color: cssVar("--ink"), width: 2.4 }, _light: "#36454F", hovertemplate: "%{x|%b %Y}: <b>%{y:.1f}%</b><extra>Today</extra>" },
        { type: "scatter", mode: "lines+markers", name: "As published at each release (latest month)", x: rel.map((r) => r.data_to), y: rel.map((r) => r.mom),
          customdata: rel.map((r) => fmtDay(r.release)), line: { color: cssVar(SERIES_VARS[0]), width: 1.4 }, marker: { size: 5, color: cssVar(SERIES_VARS[0]) }, _slot: 0,
          hovertemplate: "%{x|%b %Y}: <b>%{y:.1f}%</b> in the release of %{customdata}<extra>As published</extra>" },
        { type: "scatter", mode: "markers", name: "Signal that turned back", x: rel.filter((r) => rev.has(r.release)).map((r) => r.data_to), y: rel.filter((r) => rev.has(r.release)).map((r) => r.mom),
          marker: { size: 12, color: "rgba(0,0,0,0)", line: { color: cssVar("--neg"), width: 2 } }, _light: "#C0504D", hoverinfo: "skip" },
      ];
    }
    function shapes() {
      const start = range === "5Y" ? addMonths(R.releases[R.releases.length - 1].data_to, -60) : "0000";
      const sh = [], an = [];
      R.turns.filter((t) => t.month >= start).forEach((t) => {
        sh.push({ type: "line", xref: "x", yref: "paper", x0: t.month, x1: t.month, y0: 0, y1: 1, line: { color: cssVar("--ink-3"), width: 1, dash: "dot", _light: "#85909A" } });
        an.push({ xref: "x", yref: "paper", x: t.month, y: 1, yanchor: "bottom", showarrow: false, text: t.kind === "peak" ? "P" : LANG === "es" ? "V" : "T", font: { size: 11, color: cssVar("--ink-3") } });
      });
      return { sh, an };
    }
    function draw() {
      const { sh, an } = shapes();
      Plotly.react(chartEl, traces(), baseLayout({ pct: spec, xaxis: { hoverformat: "%b %Y" },
        extra: { shapes: sh, annotations: an, showlegend: true, legend: { orientation: "h", x: 0, y: 1.08, yanchor: "bottom", font: { color: cssVar("--ink") } }, margin: { l: 52, r: 16, t: 36, b: 36 } } }), PLOT_CONFIG);
    }
    const onPNG = () => { const { sh, an } = shapes(); exportPNG(ind, traces(), "Change in the trend-cycle, % m/m: latest month of each release vs. today's series · P/T: peaks and troughs", spec, `${ind.id}.png`, { shapes: sh, annotations: an }); };
    const onCSV = () => downloadBlob(toCSV(["release", "latest_month", "trend_mom_as_published", "trend_mom_today"], R.releases.map((r) => [r.release, r.data_to, r.mom, r.final ?? ""])), `${ind.id}_releases.csv`, "text/csv");
    appendAll(card, sumEl, tableEl, h("div", { class: "controls", style: "margin-top:14px" }, h("span", { class: "hint" }, "Latest month of each release against today's trend-cycle."), h("span", { class: "spacer" }), rSeg),
      chartEl, ind.note ? h("p", { class: "chips-note" }, ind.note) : null, methodLine(ind),
      h("div", { class: "card-foot" }, h("span", {}, `Source: ${ind.source_label} · Latest release: ${fmtDay(S.last_release)}`, ...srcTail(ind)),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onPNG }, "PNG"), h("button", { class: "btn", type: "button", onclick: onCSV }, "CSV"))));
    card.draw = draw;
    return card;
  }

  // ---------- card: real exchange rate calculator ----------
  // The rate that would put the real exchange rate index back at a reference level:
  // E* = E_today x RER_ref / RER_today (a higher index is a weaker peso).
  function rerCalcCard(ind) {
    const card = cardFrame(ind, true);
    const D = ind.dates, V = (k) => ind.variants[k].values;
    const weekday = D.map((d) => { const w = new Date(d + "T00:00:00Z").getUTCDay(); return w !== 0 && w !== 6; });
    const lastIdx = (k) => { const v = V(k); for (let i = v.length - 1; i >= 0; i--) if (v[i] !== null) return i; return -1; };
    const state = { mode: "m", ref: "avg2003", date: "2015-12-17", calc: "one", dA: "2015-12-17", dB: D[D.length - 1], alpha: 0.5 };
    const REFS = [
      ["avg1997", "Average since 1997"], ["avg2003", "Average since 2003 (after convertibility)"], ["avg2016", "Average since 2016"],
      ["med2003", "Median since 2003"], ["d20151217", "17 Dec 2015 (exchange-rate unification)"], ["date", "A date of your choice…"],
    ];
    const modeSeg = segmented([["m", "Official rate"], ["mkt", "CCL (market) rate"]], state.mode, (k) => { state.mode = k; modeSeg.update(k); draw(); }, "Exchange rate");
    const refSel = h("select", { "aria-label": "Reference" }, REFS.map(([k, l]) => h("option", { value: k, selected: k === state.ref ? true : null }, l)));
    const dateIn = h("input", { type: "date", value: state.date, min: D[0], max: D[D.length - 1], "aria-label": "Reference date", hidden: true });
    refSel.addEventListener("change", () => { state.ref = refSel.value; dateIn.hidden = state.ref !== "date"; draw(); });
    dateIn.addEventListener("change", () => { if (dateIn.value) { state.date = dateIn.value; draw(); } });
    const calcSeg = segmented([["one", "Restore a reference"], ["two", "Two equilibrium dates"]], state.calc, (c) => {
      state.calc = c; calcSeg.update(c); refWrap.hidden = c !== "one"; twoWrap.hidden = c !== "two"; draw();
    }, "Question");
    const inA = h("input", { type: "date", value: state.dA, min: D[0], max: D[D.length - 1], "aria-label": "First equilibrium date" });
    const inB = h("input", { type: "date", value: state.dB, min: D[0], max: D[D.length - 1], "aria-label": "Second equilibrium date" });
    inA.addEventListener("change", () => { if (inA.value) { state.dA = inA.value; draw(); } });
    inB.addEventListener("change", () => { if (inB.value) { state.dB = inB.value; draw(); } });
    const aOut = h("b", {}, fx(state.alpha, 2));
    const aIn = h("input", { type: "range", min: "0.3", max: "0.7", step: "0.05", value: String(state.alpha), "aria-label": "Weight of non-tradables (alpha)" });
    aIn.addEventListener("input", () => { state.alpha = Number(aIn.value); aOut.textContent = fx(state.alpha, 2); draw(); });
    const outEl = h("div", { class: "rer-out" });
    const chartEl = h("div", { class: "chart", role: "img", "aria-label": "Real exchange rate and the reference" });
    const fmtR = (v, d = 0) => (v === null || v === undefined || isNaN(v) ? "–" : Number(v).toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d }));
    const pct = (v) => (v === null || isNaN(v) ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${fx(Math.abs(v), 1)}%`);
    const sample = (k, from) => V(k).map((v, i) => [D[i], v]).filter(([d, v], i) => v !== null && weekday[i] && d >= from).map(([, v]) => v);
    const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
    const quant = (a, q) => { const b = [...a].sort((x, y) => x - y); const p = (b.length - 1) * q, lo = Math.floor(p); return b[lo] + (b[Math.min(lo + 1, b.length - 1)] - b[lo]) * (p - lo); };
    function at(k, day) { let j = -1; for (let i = 0; i < D.length && D[i] <= day; i++) if (V(k)[i] !== null) j = i; return j; }
    // The same four boxes for both questions: A is the reference (or the first date), B the second date
    // (by default the latest observation).
    let last = null, lastFig = null;   // the latest result and chart, for PNG and CSV
    function boxes(A, bIdx) {
      const k = state.mode, fxk = k === "m" ? "ofx" : "ccl", fxName = k === "m" ? "official (wholesale) rate" : "CCL rate";
      const rA = A.v, rB = V(k)[bIdx], al = state.alpha;
      const jf = at(fxk, D[bIdx]), fxB = jf >= 0 ? V(fxk)[jf] : null;
      const implied = rA && fxB ? fxB * rA / rB : null;
      const rer = 100 * (rB / rA - 1), g = -Math.log(rB / rA) / al, total = 100 * (Math.exp(g) - 1);
      const years = A.date ? (isoMs(D[bIdx]) - isoMs(A.date)) / (365.25 * dayMs) : null;
      const perYear = years && years > 0.05 ? 100 * (Math.exp(g / years) - 1) : null;
      const tA = A.date ? at("tot", A.date) : -1, tB = at("tot", D[bIdx]);
      const totCh = tA >= 0 && tB >= 0 && tA !== tB ? 100 * (V("tot")[tB] / V("tot")[tA] - 1) : null;
      const aName = A.date ? fmtDay(A.date) : tr(A.label);
      // The span between the dates in calendar terms: "10 years and 10 months".
      const span = (() => {
        if (!A.date) return null;
        const a = new Date(A.date + "T00:00:00Z"), b = new Date(D[bIdx] + "T00:00:00Z");
        let m = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
        if (b.getUTCDate() < a.getUTCDate()) m -= 1;
        const es = LANG === "es", y = Math.floor(m / 12), r = m % 12;
        const yy = y ? `${y} ${es ? (y === 1 ? "año" : "años") : (y === 1 ? "year" : "years")}` : "";
        const mm = r ? `${r} ${es ? (r === 1 ? "mes" : "meses") : (r === 1 ? "month" : "months")}` : "";
        if (yy || mm) return [yy, mm].filter(Boolean).join(es ? " y " : " and ");
        const d = Math.round((b - a) / dayMs);
        return `${d} ${es ? (d === 1 ? "día" : "días") : (d === 1 ? "day" : "days")}`;
      })();
      last = { mode: k === "m" ? "official" : "CCL", reference: A.date ? `${A.date}` : A.label, reference_index: rA, date_b: D[bIdx], index_b: rB,
        rer_change_pct: rer, rate_that_restores: implied, actual_rate: fxB, actual_rate_date: jf >= 0 ? D[jf] : null, alpha: al,
        productivity_change_pct: total, productivity_change_per_year_pct: perYear, span, terms_of_trade_change_pct: totCh,
        aName, fxName, question: state.calc };
      outEl.replaceChildren(
        h("div", { class: "rer-grid" },
          h("div", { class: "rer-tile" }, h("div", { class: "rer-k" }, "Real exchange rate"), h("div", { class: "rer-v" }, `${fmtR(rA, 1)} → ${fmtR(rB, 1)}`),
            h("div", { class: "rer-s" }, `${aName} to ${fmtDay(D[bIdx])}: ${pct(rer)} (${rer < 0 ? "real appreciation" : "real depreciation"})`)),
          h("div", { class: "rer-tile" }, h("div", { class: "rer-k" }, `${k === "m" ? "Official" : "CCL"} rate that restores ${A.date ? "A" : "the reference"}`), h("div", { class: "rer-v" }, fmtR(implied)),
            h("div", { class: "rer-s" }, fxB ? `Actual ${fxName} ${fmtR(fxB, 2)} on ${fmtDay(D[jf])}${implied ? `: ${pct(100 * (implied / fxB - 1))} away` : ""}` : "")),
          h("div", { class: "rer-tile" }, h("div", { class: "rer-k" }, "Required change in relative productivity"), h("div", { class: "rer-v" }, pct(total)),
            h("div", { class: "rer-s" }, `${perYear === null ? "total" : `total; ${pct(perYear)} a year over ${span}`}, with α = ${fx(al, 2)}`)),
          h("div", { class: "rer-tile" }, h("div", { class: "rer-k" }, "Terms of trade over the same span"), h("div", { class: "rer-v" }, totCh === null ? "–" : pct(totCh)),
            h("div", { class: "rer-s" }, totCh === null ? (A.date ? "no quarterly data for these dates" : "needs a reference date") : `${fmtPeriod(D[tA], "Q")} to ${fmtPeriod(D[tB], "Q")} (INDEC); a rise also supports a stronger peso`))),
        h("p", { class: "hint" }, `Rate that restores the reference: the ${fxName} on the second date × reference index / index on the second date. If both were equilibria, Argentina's productivity in tradables relative to non-tradables, compared with its trading partners, must have changed by ${pct(total)} for the real exchange rate to move ${pct(rer)} (Balassa–Samuelson: Δln RER = −α × Δln relative productivity); other fundamentals, such as the terms of trade, would reduce or add to it.${k === "mkt" ? " CCL mode: the index at the CCL rate (the official index before November 2011, when there were no controls)." : ""}`));
    }
    function drawTwo() {
      const k = state.mode, a = Math.min(at(k, state.dA), at(k, state.dB)), b = Math.max(at(k, state.dA), at(k, state.dB));
      if (a < 0 || b < 0 || a === b) { outEl.replaceChildren(h("p", { class: "hint" }, "Pick two different dates with data.")); return null; }
      boxes({ v: V(k)[a], date: D[a] }, b);
      return { a, b };
    }
    function refValue(k) {
      const r = state.ref;
      if (r === "avg1997") return { v: mean(sample(k, "1997-01-01")), label: "average since 1997" };
      if (r === "avg2003") return { v: mean(sample(k, "2003-01-01")), label: "average since 2003" };
      if (r === "avg2016") return { v: mean(sample(k, "2016-01-01")), label: "average since 2016" };
      if (r === "med2003") return { v: quant(sample(k, "2003-01-01"), 0.5), label: "median since 2003" };
      const day = r === "d20151217" ? "2015-12-17" : state.date;
      // The last value on or before the chosen day.
      let j = -1; for (let i = 0; i < D.length && D[i] <= day; i++) if (V(k)[i] !== null) j = i;
      return j < 0 ? { v: null, label: fmtDay(day) } : { v: V(k)[j], label: fmtDay(D[j]), date: D[j] };
    }
    function draw() {
      if (state.calc === "two") return drawTwoChart(drawTwo());
      const k = state.mode, fxk = k === "m" ? "ofx" : "ccl", fxName = k === "m" ? "official (wholesale) rate" : "CCL rate";
      const i = lastIdx(k), jf = lastIdx(fxk);
      const now = V(k)[i], fxNow = V(fxk)[jf];
      const ref = refValue(k);
      const s03 = sample(k, "2003-01-01"), p25 = quant(s03, 0.25), p75 = quant(s03, 0.75);
      if (ref.v) boxes(ref, i); else outEl.replaceChildren(h("p", { class: "hint" }, "No data for that reference."));
      // Weekdays with data; a gap of more than a month (no CCL series, Nov 2011 - Dec 2012) breaks the line.
      const x = [], y = [];
      D.forEach((d, n) => {
        if (V(k)[n] === null || !weekday[n]) return;
        if (x.length && isoMs(d) - isoMs(x[x.length - 1]) > 31 * dayMs) { x.push(d); y.push(null); }
        x.push(d); y.push(V(k)[n]);
      });
      const ink3 = cssVar("--ink-3"), accent = cssVar(SERIES_VARS[0]);
      const traces = [{ type: "scatter", mode: "lines", name: ind.variants[k].label, x, y, line: { color: accent, width: 1.6 }, _slot: 0,
        hovertemplate: "%{x|%d %b %Y}: <b>%{y:.1f}</b><extra></extra>" }];
      if (ref.date) traces.push({ type: "scatter", mode: "markers", name: "Reference date", x: [ref.date], y: [ref.v], marker: { color: cssVar("--ink"), size: 9, symbol: "diamond" }, _light: "#36454F", hovertemplate: `Reference: <b>%{y:.1f}</b><extra></extra>` });
      const shapes = [
        { type: "rect", xref: "paper", x0: 0, x1: 1, y0: p25, y1: p75, fillcolor: isDark() ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.05)", line: { width: 0 }, layer: "below", _lightFill: "rgba(0,0,0,0.05)" },
        ...(ref.v ? [{ type: "line", xref: "paper", x0: 0, x1: 1, y0: ref.v, y1: ref.v, line: { color: ink3, width: 1.5, dash: "dash" } }] : []),
      ];
      lastFig = { traces, shapes };
      Plotly.react(chartEl, traces, baseLayout({ yaxis: { tickformat: ".0f" }, extra: { shapes, showlegend: false, hovermode: "closest", margin: { l: 48, r: 16, t: 10, b: 36 } } }), PLOT_CONFIG);
    }
    function lineXY(k) {
      const x = [], y = [];
      D.forEach((d, n) => {
        if (V(k)[n] === null || !weekday[n]) return;
        if (x.length && isoMs(d) - isoMs(x[x.length - 1]) > 31 * dayMs) { x.push(d); y.push(null); }
        x.push(d); y.push(V(k)[n]);
      });
      return { x, y };
    }
    function drawTwoChart(sel) {
      const k = state.mode, { x, y } = lineXY(k);
      const tr = [{ type: "scatter", mode: "lines", name: ind.variants[k].label, x, y, line: { color: cssVar(SERIES_VARS[0]), width: 1.6 },
        hovertemplate: "%{x|%d %b %Y}: <b>%{y:.1f}</b><extra></extra>" }];
      if (sel) tr.push({ type: "scatter", mode: "markers+text", name: "Equilibrium dates", x: [D[sel.a], D[sel.b]], y: [V(k)[sel.a], V(k)[sel.b]],
        text: ["A", "B"], textposition: "top center", textfont: { color: cssVar("--ink") },
        marker: { color: cssVar("--ink"), size: 10, symbol: "diamond" }, hovertemplate: "%{x|%d %b %Y}: <b>%{y:.1f}</b><extra></extra>" });
      lastFig = { traces: tr, shapes: [] };
      Plotly.react(chartEl, tr, baseLayout({ yaxis: { tickformat: ".0f" }, extra: { showlegend: false, hovermode: "closest", margin: { l: 48, r: 16, t: 10, b: 36 } } }), PLOT_CONFIG);
    }
    const caveats = h("div", { class: "chips-note rer-caveats" },
      h("p", {}, h("b", {}, "Read with care. "), "This is relative purchasing-power parity: it assumes the reference was an equilibrium and that nothing fundamental has changed since. Both are strong assumptions. ",
        "The terms of trade are about 45% above their 2004 level and energy has turned from a deficit into a surplus, changes that support a stronger peso than history suggests; productivity growth relative to partners (the Balassa–Samuelson effect) works the same way. Single dates can be overshoots: the index spiked after the 2002 and December 2023 devaluations, and was at its strongest at the end of convertibility in 2001. The range across reference choices is the honest answer, not any one number."),
      h("p", {}, "Model-based assessments (the IMF's External Balance Assessment) estimate the real exchange rate consistent with fundamentals and desirable policies. The IMF's May 2026 staff report judges Argentina's external position \"weaker than the level implied by medium-term fundamentals and desirable policies\", a preliminary assessment subject to exceptionally high uncertainty. ",
        h("a", { href: "https://www.imf.org/en/publications/cr/issues/2026/05/22/argentina-2026-article-iv-consultation-second-review-under-the-extended-arrangement-under-576253", target: "_blank", rel: "noopener" }, "IMF Country Report, May 2026"), "."));
    // Exports carry the result and its assumptions (reference, dates, α), not just the line.
    function onPNG() {
      if (!lastFig || !last) return;
      const ES = LANG === "es", L = last;
      const sub = ES
        ? `Índice de tipo de cambio real${L.mode === "CCL" ? " al CCL" : ""} · ${L.question === "two" ? "A" : "Referencia"}: ${L.aName} (${fmtR(L.reference_index, 1)}) → ${fmtDay(L.date_b)} (${fmtR(L.index_b, 1)}), ${pct(L.rer_change_pct)}<br>Tipo de cambio que la restablece: ${fmtR(L.rate_that_restores)} (efectivo ${fmtR(L.actual_rate, 2)}) · Cambio requerido en la productividad relativa: ${pct(L.productivity_change_pct)}, con α = ${fx(L.alpha, 2)}`
        : `Real exchange rate index${L.mode === "CCL" ? " at the CCL rate" : ""} · ${L.question === "two" ? "A" : "Reference"}: ${L.aName} (${fmtR(L.reference_index, 1)}) → ${fmtDay(L.date_b)} (${fmtR(L.index_b, 1)}), ${pct(L.rer_change_pct)}<br>Rate that restores it: ${fmtR(L.rate_that_restores)} (actual ${fmtR(L.actual_rate, 2)}) · Required change in relative productivity: ${pct(L.productivity_change_pct)}, with α = ${fx(L.alpha, 2)}`;
      exportPNG(ind, lastFig.traces, sub, { suffix: "", signed: false }, `${ind.id}_${L.mode}_${L.date_b}.png`, { shapes: lastFig.shapes, margin: { t: 160 } });
    }
    function onCSV() {
      if (!last) return;
      const keys = ["question", "mode", "reference", "reference_index", "date_b", "index_b", "rer_change_pct", "rate_that_restores", "actual_rate", "actual_rate_date",
        "alpha", "productivity_change_pct", "productivity_change_per_year_pct", "span", "terms_of_trade_change_pct"];
      const rows = keys.map((k) => [k, last[k] === null || last[k] === undefined ? "" : typeof last[k] === "number" ? Number(last[k].toFixed(4)) : last[k]]);
      rows.push(["method", "Relative PPP; Balassa-Samuelson: dln RER = -alpha x dln relative productivity (see the methodology page)"]);
      downloadBlob(toCSV(["item", "value"], rows), `${ind.id}_${last.mode}_${last.date_b}.csv`, "text/csv");
    }
    const refWrap = h("label", { class: "inline-select" }, "Reference: ", refSel, dateIn);
    const twoWrap = h("div", { class: "inline-select rer-two", hidden: true },
      h("label", {}, "A: ", inA), h("label", {}, "B: ", inB));
    const aWrap = h("label", { class: "inline-select", title: "Weight of non-tradables in the price index" }, "α: ", aIn, aOut);
    appendAll(card, h("div", { class: "controls" }, calcSeg, modeSeg, h("span", { class: "spacer" }), refWrap, twoWrap, aWrap),
      outEl, chartEl, h("p", { class: "hint rer-legend" }, "Restore a reference: shaded is the middle half of the index since 2003 (25th to 75th percentile), dashed is the reference. Two dates: A and B are marked."),
      caveats, methodLine(ind), footer(ind, onPNG, onCSV));
    card.draw = () => draw();
    return card;
  }

  // ---------- card: dollar futures curve ----------
  function curveCard(ind) {
    const T = ind.table;
    const card = cardFrame(ind, true);
    let data = null, view = null;
    const chartEl = h("div", { class: "chart tall-ish", role: "img", "aria-label": "Dollar futures curve" });
    const hint = h("p", { class: "hint" });
    const sumEl = h("div", { class: "table-scroll flat" });
    const fmt = (v, d = 0) => (v === null || v === undefined || isNaN(v) ? "–" : Number(v).toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d }));
    const pct = (v) => (v === null || v === undefined || isNaN(v) ? "–" : `${v >= 0 ? "" : "−"}${fx(Math.abs(v), 1)}%`);
    const NAMES = ["Today", "A month ago", "Three months ago"];
    const DASH = ["solid", "dash", "dot"];

    function traces() {
      const ink = cssVar("--ink"), ink3 = cssVar("--ink-3");
      const tr = data.curves.map((c, i) => ({
        type: "scatter", mode: "lines+markers", name: `${NAMES[i] || c.date} (${fmtDay(c.date)})`,
        x: c.contracts.map((k) => k.expiry), y: c.contracts.map((k) => k.settlement),
        line: { color: cssVar(SERIES_VARS[0]), width: i ? 1.8 : 2.8, dash: DASH[i] }, marker: { size: i ? 4 : 6, color: cssVar(SERIES_VARS[0]) },
        _slot: 0, opacity: i ? 0.75 : 1,
        hovertemplate: `${NAMES[i] || c.date}: <b>%{y:,.2f}</b><extra></extra>`,
      }));
      const B = data.band || {};
      [["ceiling", "Band ceiling, projected"]].forEach(([k, label]) => {
        if (!B[k]) return;
        tr.push({ type: "scatter", mode: "lines", name: label, x: [B[k].date, ...B[k].projected.map((p) => p.expiry)], y: [B[k].value, ...B[k].projected.map((p) => p.value)],
          line: { color: ink3, width: 1.5, dash: "dash" }, _light: "#85909A", hovertemplate: `${label}: <b>%{y:,.0f}</b><extra></extra>` });
      });
      // REM survey: expected monthly average of the official rate (median, middle half as error bars), mid-month.
      const R = ind.forecast && ind.forecast.items[0];
      if (R) {
        const t0 = data.curves[0].date, pts = R.points.filter((q) => q.date.slice(0, 8) + "15" > t0.slice(0, 8) + "00" && q.med !== null);
        if (pts.length) tr.push({ type: "scatter", mode: "lines+markers", name: `REM survey, ${fmtMonth(ind.forecast.survey)} (monthly average, median)`,
          x: pts.map((q) => q.date.slice(0, 8) + "15"), y: pts.map((q) => q.med), line: { color: cssVar(SERIES_VARS[1]), width: 1.8, dash: "dash" },
          marker: { size: 6, symbol: "square", color: cssVar(SERIES_VARS[1]) }, _slot: 1,
          error_y: { type: "data", symmetric: false, array: pts.map((q) => (q.p75 !== null ? q.p75 - q.med : 0)), arrayminus: pts.map((q) => (q.p25 !== null ? q.med - q.p25 : 0)),
            color: cssVar(SERIES_VARS[1]), thickness: 1, width: 3 },
          hovertemplate: `REM, %{x|%b %Y} average: <b>%{y:,.0f}</b><extra></extra>` });
      }
      if (data.spot) tr.push({ type: "scatter", mode: "markers", name: `Official rate (${fmtDay(data.spot.date)})`, x: [data.spot.date], y: [data.spot.value],
        marker: { color: ink, size: 10, symbol: "diamond", line: { color: cssVar("--surface"), width: 1 } }, _light: "#36454F",
        hovertemplate: `Official rate: <b>%{y:,.2f}</b><extra></extra>` });
      return tr;
    }

    function draw() {
      if (!data) return;
      const legend = { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: cssVar("--ink") } };
      Plotly.react(chartEl, traces(), baseLayout({
        yaxis: { tickformat: ",.0f" }, xaxis: { hoverformat: "%b %Y" },
        extra: { showlegend: true, legend, hovermode: "closest", margin: { l: 64, r: 16, t: 60, b: 40 } },
      }), PLOT_CONFIG);
      const C = data.curves[0], spot = data.spot ? data.spot.value : null, t0 = new Date(C.date);
      const ceil = {}; ((data.band || {}).ceiling ? data.band.ceiling.projected : []).forEach((p) => { ceil[p.expiry] = p.value; });
      const rows = C.contracts.map((k) => {
        const days = (new Date(k.expiry) - t0) / 864e5;
        const dev = spot ? 100 * (k.settlement / spot - 1) : null;
        const ann = spot && days > 20 ? 100 * (Math.pow(k.settlement / spot, 365 / days) - 1) : null;
        return { k, days, dev, ann, room: ceil[k.expiry] ? 100 * (ceil[k.expiry] / k.settlement - 1) : null };
      });
      sumEl.replaceChildren(h("table", { class: "data sched" },
        h("thead", {}, h("tr", {}, h("th", {}, "Contract (expiry)"), h("th", {}, "Price"), h("th", {}, "vs official rate"), h("th", {}, "Annualized"),
          h("th", {}, "Projected ceiling above price"), h("th", {}, "Open interest, US$ m"))),
        h("tbody", {}, rows.map((r) => h("tr", {}, h("td", { class: "pres" }, fmtShortMonth(r.k.expiry)), h("td", {}, fmt(r.k.settlement, 2)),
          h("td", {}, pct(r.dev)), h("td", {}, pct(r.ann)), h("td", {}, pct(r.room)), h("td", {}, fmt(r.k.oi / 1000)))))));
      const last = rows[rows.length - 1];
      hint.textContent = `Settlement prices on ${fmtDay(C.date)}` + (spot ? `; official wholesale rate ${fmt(spot, 2)}.` : ".") +
        (last && last.dev !== null ? ` The longest contract (${fmtShortMonth(last.k.expiry)}) prices a ${pct(last.dev)} rise in the official rate (${pct(last.ann)} a year).` : "") +
        (ind.forecast ? ` Squares: the monthly average expected in the BCRA's REM survey of ${fmtMonth(ind.forecast.survey)} (median; bars: middle half of forecasters); futures settle on the month's last business day, so they run slightly above a monthly average when the rate is rising.` : "") +
        ((data.band || {}).ceiling ? ` The grey dashed line extends the band's ceiling at the pace of its last three months (${fx((100 * data.band.ceiling.monthly_pace), 2)}% a month): an illustration, not an announced path.` : "");
      view = { header: ["curve_date", "symbol", "expiry", "settlement", "open_interest_contracts"],
        rows: data.curves.flatMap((c) => c.contracts.map((k) => [c.date, k.symbol, k.expiry, k.settlement, k.oi])) };
    }
    const onPNG = () => exportPNG(ind, traces(), `Settlement prices, pesos per US dollar, ${fmtDay(data.curves[0].date)}`, { suffix: "", signed: false },
      `${ind.id}.png`, {});
    const onCSV = () => { if (view) downloadBlob(toCSV(view.header, view.rows), `${ind.id}.csv`, "text/csv"); };
    appendAll(card, hint, chartEl, sumEl,
      ind.note ? h("p", { class: "chips-note" }, ind.note) : null, methodLine(ind),
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", T.source_url ? h("a", { href: T.source_url, target: "_blank", rel: "noopener" }, ind.source_label) : ind.source_label,
          ` · Latest: ${ind.last_obs ? fmtDay(ind.last_obs) : "–"}`, ...srcTail(ind)),
        h("div", { class: "actions" },
          h("button", { class: "btn", type: "button", onclick: onPNG, title: "Download this chart as a 1200×800 PNG (dark when the site is in dark mode)" }, "PNG"),
          h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the curves as CSV" }, "CSV"))));
    card.draw = async () => {
      if (!data) {
        try { data = await getJSON(`${DATA}${T.path}${T.file}`); } catch (e) { console.error(e); chartEl.replaceChildren(h("div", { class: "error-box" }, "The futures curve could not be loaded.")); return; }
      }
      draw();
    };
    return card;
  }

  // ---------- card: tenure of officials (BCRA presidents, ministers of the economy) ----------
  function tenureCard(ind) {
    const T = ind.table;
    const card = cardFrame(ind, true);
    let data = null;
    const state = { range: "1983" };
    const chartEl = h("div", { class: "chart tall-ish", role: "img", "aria-label": `${ind.title} chart` });
    const hint = h("p", { class: "hint" });
    const keyEl = h("p", { class: "band-key" });
    const sumEl = h("div", { class: "table-scroll flat" });
    const rSeg = segmented([["1983", "Since 1983"], ["all", "All"]], state.range, (k) => { state.range = k; rSeg.update(k); draw(); }, "Period");
    const DAY = 864e5;
    const today = new Date().toISOString().slice(0, 10);
    const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
    const fmtInt = (v) => Math.round(v).toLocaleString(LOCALE);
    const yrs = (d) => fx((d / 365.25), 1);
    const START_1983 = "1983-12-10";

    function rows() {
      return data.roles[T.role].rows.map((r, i) => {
        const p = termOf(r.start, "D");
        return { ...r, i, open: !r.end, days: daysBetween(r.start, r.end || today), pres: r.start >= START_1983 ? p : null };
      });
    }
    function view() { const all = rows(); return state.range === "1983" ? all.filter((r) => r.start >= START_1983) : all; }
    const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
    const shortName = (n) => {
      const w = n.replace(/\s*\(.*?\)\s*/g, " ").trim().split(" ");
      let i = w.length - 1;
      while (i > 1 && /^(de|del|la|las|los|y)$/.test(w[i - 1])) i -= 2;   // "Marcó del Pont", "Martínez de Hoz"
      return w.slice(Math.max(1, i), w.length).join(" ");
    };

    function build(light) {
      const V = view();
      const many = V.length > 30;
      const colors = V.map((r) => (r.pres ? (light ? termLight(r.pres) : termColor(r.pres)) : light ? "#C9CED3" : cssVar("--ink-3")));
      const tr = [{
        type: "bar", x: V.map((r, j) => j), y: V.map((r) => r.days),
        marker: { color: colors, opacity: V.map((r) => (r.open ? 0.6 : 1)), pattern: { shape: V.map((r) => (r.open ? "/" : "")), fgcolor: light ? "#36454F" : cssVar("--ink"), size: 6 } },
        _lightColors: V.map((r) => (r.pres ? termLight(r.pres) : "#C9CED3")),
        text: V.map((r) => fmtInt(r.days)), textposition: "outside", cliponaxis: false, textangle: many ? -90 : 0,
        textfont: { size: many ? 9 : 11, color: light ? "#5A6872" : cssVar("--ink-2") },
        customdata: V.map((r) => [r.name, fmtDay(r.start), r.open ? "in office" : fmtDay(r.end), r.pres ? r.pres.short : "", yrs(r.days)]),
        hovertemplate: "<b>%{customdata[0]}</b><br>%{customdata[1]} – %{customdata[2]}<br>%{y:,} days (%{customdata[4]} years)<extra>%{customdata[3]}</extra>",
        showlegend: false,
      }];
      const done = V.filter((r) => !r.open).map((r) => r.days);
      const avg = mean(done);
      const shapes = avg === null ? [] : [{ type: "line", xref: "paper", x0: 0, x1: 1, yref: "y", y0: avg, y1: avg, line: { color: light ? "#36454F" : cssVar("--ink"), width: 1.5, dash: "dash", _light: "#36454F" } }];
      const annotations = [];
      const xaxis = { type: "linear", tickmode: "array", tickvals: V.map((r, j) => j), ticktext: V.map((r) => (many ? shortName(r.name) : r.name)), tickangle: -60, tickfont: { size: many ? 9 : 11 }, range: [-0.7, V.length - 0.3] };
      return { V, tr, shapes, annotations, xaxis, avg, done };
    }

    function draw() {
      if (!data) return;
      const { V, tr, shapes, annotations, xaxis, avg, done } = build(false);
      Plotly.react(chartEl, tr, baseLayout({
        yaxis: { tickformat: ",.0f", title: { text: "Days in office", font: { size: 12 } } },
        extra: { xaxis, shapes, annotations, showlegend: false, bargap: 0.25, hovermode: "closest", margin: { l: 64, r: 16, t: 24, b: V.length > 30 ? 90 : 130 } },
      }), PLOT_CONFIG);
      // Party key (presidencies since 1983).
      const seen = new Map();
      V.forEach((r) => { if (r.pres && !seen.has(r.pres.party)) seen.set(r.pres.party, r.pres); });
      keyEl.replaceChildren(...[...seen.values()].map((p) => h("span", {}, h("span", { class: "band-sw", style: `background:${termColor(p)}` }), (PARTY_COLORS[p.party] || {}).label || p.party)),
        ...(V.some((r) => !r.pres) ? [h("span", {}, h("span", { class: "band-sw", style: `background:${cssVar("--ink-3")}` }),
          V.some((r) => !r.pres && r.start < START_1983) ? "Before December 1983" : "Interim presidents (December 2001)")] : []),
        h("span", {}, h("span", { class: "band-sw hatch" }), "In office (to today)"),
        avg !== null ? h("span", {}, h("span", { class: "band-sw dashline" }), `Average of completed tenures: ${fmtInt(avg)} days (${yrs(avg)} years)`) : null);
      // Summary line.
      const cur = V.find((r) => r.open);
      const role = data.roles[T.role].label;
      const plural = T.role === "bcra" ? "presidents of the BCRA" : "ministers of the economy";
      let msg = `${state.range === "1983" ? "Since December 1983" : `Since ${V[0].start.slice(0, 4)}`}: ${V.length} ${plural}` +
        (avg !== null ? `; completed tenures average ${fmtInt(avg)} days (${yrs(avg)} years), median ${fmtInt(median(done))}.` : ".");
      if (cur) {
        const longer = done.filter((d) => d < cur.days).length;
        msg += ` ${role} in office: ${cur.name}, ${fmtInt(cur.days)} days so far, longer than ${longer} of the ${done.length} completed tenures shown.`;
      }
      hint.textContent = msg;
      // By presidency (since 1983).
      const all = rows().filter((r) => r.pres);
      const byP = PRESIDENCIES.map((p) => {
        const rs = all.filter((r) => r.pres.id === p.id);
        const comp = rs.filter((r) => !r.open).map((r) => r.days);
        const long = rs.reduce((a, r) => (!a || r.days > a.days ? r : a), null);
        return { p, n: rs.length, avg: mean(comp), long, open: rs.some((r) => r.open) };
      }).filter((x) => x.n);
      sumEl.replaceChildren(h("table", { class: "data sched" },
        h("thead", {}, h("tr", {}, h("th", {}, "Appointed under"), h("th", {}, "Appointed"), h("th", {}, "Average tenure, days"), h("th", {}, "Longest"))),
        h("tbody", {}, byP.map((x) => h("tr", {}, h("td", { class: "pres" }, x.p.name), h("td", {}, String(x.n)),
          h("td", {}, x.avg === null ? "–" : fmtInt(x.avg)), h("td", {}, x.long ? `${x.long.name} (${fmtInt(x.long.days)}${x.long.open ? ", in office" : ""})` : "–"))))));
    }

    const onPNG = () => {
      const { V, tr, shapes, annotations, xaxis, avg } = build(true);
      exportPNG(ind, tr, `Days in office, ${state.range === "1983" ? "since December 1983" : `since ${V[0].start.slice(0, 4)}`}; dashed line: average of completed tenures (${fmtInt(avg)} days)`, { suffix: "", signed: false },
        `${ind.id}_${state.range}.png`, { shapes, annotations, xaxis: { ...xaxis, tickfont: { size: V.length > 30 ? 11 : 14 } }, margin: { b: 250 }, sourceY: -0.5 });
    };
    const onCSV = () => {
      const R = rows();
      downloadBlob(toCSV(["name", "start", "end", "days_in_office", "in_office", "appointed_under", "note"],
        R.map((r) => [r.name, r.start, r.end || "", r.days, r.open ? "yes" : "", r.pres ? r.pres.name : "", r.note || ""])), `${ind.id}.csv`, "text/csv");
    };
    appendAll(card, h("div", { class: "controls" }, h("span", { class: "spacer" }), rSeg), hint, methodLine(ind), keyEl, chartEl, sumEl,
      ind.note ? h("p", { class: "chips-note" }, ind.note) : null,
      h("div", { class: "card-foot" },
        h("span", {}, `Source: ${ind.source_label}`, data && data.latest ? ` · Latest change: ${fmtDay(data.latest)}` : "", ...srcTail(ind)),
        h("div", { class: "actions" },
          h("button", { class: "btn", type: "button", onclick: onPNG, title: "Download this chart as a 1200×800 PNG (dark when the site is in dark mode)" }, "PNG"),
          h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the full list as CSV" }, "CSV"))));
    card.draw = async () => {
      if (!data) {
        try { data = await getJSON(`${DATA}${T.path}${T.file}`); } catch (e) { console.error(e); chartEl.replaceChildren(h("div", { class: "error-box" }, "The list of officials could not be loaded.")); return; }
      }
      draw();
    };
    return card;
  }


  // ---------- card: REM forecasts for each calendar year, survey by survey ----------
  function remRevisionsCard(ind) {
    const T = ind.table;
    const card = cardFrame(ind, true);
    let data = null;
    const VARS = {
      cpi: { label: "Inflation (Dec/Dec)", units: "%", fmt: ",.1f", sfx: "%" },
      gdp: { label: "GDP growth", units: "%", fmt: ",.1f", sfx: "%" },
      fx: { label: "Exchange rate (Dec)", units: "Pesos per US dollar, December average", fmt: ",.0f", sfx: "", log: true },
      primary: { label: "Primary balance", units: "Billions of pesos", fmt: ",.0f", sfx: "" },
    };
    const state = { v: "cpi", range: "recent" };
    const chartEl = h("div", { class: "chart tall-ish", role: "img", "aria-label": `${ind.title} chart` });
    const hint = h("p", { class: "hint" });
    const vSeg = segmented(Object.entries(VARS).map(([k, v]) => [k, v.label]), state.v, (k) => { state.v = k; vSeg.update(k); draw(); }, "Variable");
    const rSeg = segmented([["recent", "Last 5 years"], ["all", "All"]], state.range, (k) => { state.range = k; rSeg.update(k); draw(); }, "Years");

    function build(light) {
      const V = VARS[state.v], D = data.vars[state.v] || {}, O = (ind.outcomes || {})[state.v] || {};
      let years = Object.keys(D).sort();
      if (state.range === "recent") years = years.slice(-5);
      const tr = [];
      years.forEach((y, n) => {
        const pts = D[y], slot = n % SERIES_VARS.length, c = light ? undefined : cssVar(SERIES_VARS[slot]);
        tr.push({ type: "scatter", mode: "lines+markers", name: y, x: pts.map((q) => q[0]), y: pts.map((q) => q[1]), line: { color: c, width: 2 }, marker: { size: 4, color: c }, _slot: slot,
          hovertemplate: `Survey of %{x|%b %Y}: <b>%{y:${V.fmt}}${V.sfx}</b><extra>${y}</extra>` });
        if (O[y] !== undefined) {
          const x0 = pts[0][0], x1 = pts[pts.length - 1][0];
          tr.push({ type: "scatter", mode: "lines+markers", name: `${y} actual`, showlegend: false, x: [x0, x1], y: [O[y], O[y]],
            line: { color: c, width: 1.2, dash: "dot" }, marker: { size: [0, 9], symbol: "star", color: c }, _slot: slot,
            hovertemplate: `Actual ${y}: <b>%{y:${V.fmt}}${V.sfx}</b><extra></extra>` });
        }
      });
      return { tr, V, years };
    }

    function draw() {
      if (!data) return;
      const { tr, V, years } = build(false);
      Plotly.react(chartEl, tr, baseLayout({
        yaxis: { tickformat: V.sfx === "%" ? ",.0f" : V.fmt, ticksuffix: V.sfx, ...(V.log ? { type: "log" } : {}), ...(V.sfx === "%" ? {} : { title: { text: V.units, font: { size: 11 } } }) },
        extra: { showlegend: true, legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: cssVar("--ink") } }, hovermode: "closest", margin: { l: 64, r: 16, t: 30, b: 36 } },
      }), PLOT_CONFIG);
      const O = (ind.outcomes || {})[state.v] || {}, D = data.vars[state.v] || {};
      const done = years.filter((y) => O[y] !== undefined);
      const msg = [`Each line is one year's forecast as it evolved; stars and dotted lines mark the outcome. Latest survey: ${fmtMonth(data.latest)}.`];
      if (done.length) {
        const y = done[done.length - 1], first = D[y][0];
        msg.push(` For ${y}, the first survey (${fmtShortMonth(first[0])}) expected ${first[1].toLocaleString(LOCALE, { maximumFractionDigits: 1 })}${V.sfx}; the outcome was ${O[y].toLocaleString(LOCALE, { maximumFractionDigits: 1 })}${V.sfx}.`);
      }
      if (V.log) msg.push(" Log scale.");
      hint.textContent = msg.join("");
    }
    const onPNG = () => { const { tr, V } = build(true);
      exportPNG(ind, tr, `${V.label}: REM median forecast for each year, by survey date; dotted: outcome`, { suffix: V.sfx, signed: false }, `${ind.id}_${state.v}.png`, { ylog: !!V.log }); };
    const onCSV = () => {
      const D = data.vars[state.v] || {}, O = (ind.outcomes || {})[state.v] || {};
      const rows = Object.keys(D).sort().flatMap((y) => D[y].map((q) => [y, q[0], q[1], q[2] ?? "", q[3] ?? "", O[y] ?? ""]));
      downloadBlob(toCSV(["target_year", "survey", "median", "p25", "p75", "outcome"], rows), `${ind.id}_${state.v}.csv`, "text/csv");
    };
    appendAll(card, h("div", { class: "controls" }, vSeg, h("span", { class: "spacer" }), rSeg), hint, methodLine(ind), chartEl,
      ind.note ? h("p", { class: "chips-note" }, ind.note) : null,
      h("div", { class: "card-foot" }, h("span", {}, `Source: ${ind.source_label} · Latest survey: ${ind.last_obs ? fmtMonth(ind.last_obs) : "–"}`, ...srcTail(ind)),
        h("div", { class: "actions" },
          h("button", { class: "btn", type: "button", onclick: onPNG, title: "Download this chart as a 1200×800 PNG (dark when the site is in dark mode)" }, "PNG"),
          h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download every survey's forecasts for this variable as CSV" }, "CSV"))));
    card.draw = async () => {
      if (!data) {
        try { data = await getJSON(`${DATA}${T.path}${T.file}`); } catch (e) { console.error(e); chartEl.replaceChildren(h("div", { class: "error-box" }, "The survey data could not be loaded.")); return; }
      }
      draw();
    };
    return card;
  }

  // ---------- card: Treasury placements, auction by auction ----------
  function placementsCard(ind) {
    const T = ind.table;
    const card = cardFrame(ind, true);
    let index = null;
    const cache = new Map();
    const load = (y) => { if (!cache.has(y)) cache.set(y, getJSON(`${DATA}${T.path}placements/${y}.json`)); return cache.get(y); };
    const state = { year: null, date: null };
    const ySel = h("select", { class: "select", "aria-label": "Year" });
    const dSel = h("select", { class: "select", "aria-label": "Settlement date" });
    ySel.addEventListener("change", () => { state.year = ySel.value; fillDates(); state.date = index.years[state.year].slice(-1)[0]; dSel.value = state.date; render(); });
    dSel.addEventListener("change", () => { state.date = dSel.value; render(); });
    const tableEl = h("div", { class: "table-scroll" });
    const hint = h("p", { class: "hint" });
    const n0 = (v) => (v === null || v === undefined ? "–" : Math.round(v).toLocaleString(LOCALE));
    const n1 = (v, d = 1) => (v === null || v === undefined ? "–" : v.toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d }));
    const KCOL = { fixed: "copper", cer: "gold", floating: "sage", dual: "lavender", dlinked: "teal", usd: "sky" };
    let view = null;
    const isPrelim = (d) => (index.prelim || []).includes(d);
    function fillDates() {
      dSel.replaceChildren(...index.years[state.year].slice().reverse().map((d) => h("option", { value: d }, isPrelim(d) ? `${fmtDay(d)} ${L_("(auction, preliminary)", "(licitación, preliminar)")}` : fmtDay(d))));
    }
    async function render() {
      const t = await load(state.year);
      const rows = t.auctions[state.date] || [];
      const head = h("tr", {}, ["Instrument", "Type", "Maturity", "Face value", "Cash value", "Price / 1,000", "Life, yrs", "TEM %", "TEA %", "Real yield %"].map((x) => h("th", {}, x)));
      const body = rows.map((r) => h("tr", {},
        h("td", { class: "pres", title: r.coupon || "" }, r.name),
        h("td", {}, h("span", { class: "sw", style: `background:${groupColor(KCOL[r.kind])}` }), " ", (index.kinds || {})[r.kind] || r.kind),
        h("td", {}, r.maturity ? fmtDay(r.maturity) : "–"),
        h("td", {}, n0(r.vn)), h("td", {}, n0(r.ve)), h("td", {}, n1(r.price)), h("td", {}, n1(r.life, 2)),
        h("td", {}, n1(r.tem, 2)), h("td", {}, n1(r.tea, 1)), h("td", {}, n1(r.real, 1))));
      const ars = rows.filter((r) => r.currency === "ARS").reduce((a, r) => a + (r.ve || 0), 0);
      const usd = rows.filter((r) => r.currency === "USD").reduce((a, r) => a + (r.ve || 0), 0);
      tableEl.replaceChildren(h("table", { class: "data plc" }, h("thead", {}, head), h("tbody", {}, body)));
      hint.textContent = `${fmtDay(state.date)}: ${rows.length} placement${rows.length === 1 ? "" : "s"}; cash raised ${n0(ars)} million pesos` +
        (usd ? ` and US$ ${n0(usd)} million (dollar and dollar-linked)` : "") + ". Amounts in millions of the instrument's currency; hover an instrument for its terms." +
        (isPrelim(state.date) ? ` Preliminary: the auction's results announcement, by auction date (the Finanzas file, through ${fmtDay(index.file_latest)}, lists placements by settlement date and will replace it). TEA: the announcement's TIREA.` : "");
      view = { header: ["settlement", "instrument", "type", "issue", "maturity", "terms", "currency", "face_value", "cash_value", "price_per_1000", "life_years", "tem_pct", "tea_pct", "real_yield_pct"],
        rows: rows.map((r) => [state.date, r.name, r.kind, r.issue, r.maturity, r.coupon, r.currency, r.vn, r.ve, r.price, r.life, r.tem, r.tea, r.real]) };
    }
    const onCSV = async () => {
      // The whole year, not just the date shown.
      const t = await load(state.year);
      const rows = Object.entries(t.auctions).flatMap(([d, rs]) => rs.map((r) => [d, r.name, r.kind, r.issue, r.maturity, r.coupon, r.currency, r.vn, r.ve, r.price, r.life, r.tem, r.tea, r.real]));
      downloadBlob(toCSV(view.header, rows), `${ind.id}_${state.year}.csv`, "text/csv");
    };
    // ----- Auction by auction (results announcements: data/tables/finanzas/auctions.json) -----
    let AUC = null;
    const av = { n: 12, focus: null, curve: "fixed" };
    const aucFocus = h("select", { class: "select", "aria-label": "Auction" });
    aucFocus.addEventListener("change", () => { av.focus = aucFocus.value; renderAuctions(); });
    const curveSeg = segmented([["fixed", "Fixed rate"], ["cer", "CER (real)"], ["floating", "TAMAR"], ["dlinked", "Dollar-linked"]], "fixed", (k) => { av.curve = k; curveSeg.update(k); renderAuctions(); }, "Curve");
    const sumA = h("p", { class: "summary-line stats-line" });
    const mixEl = h("div", { class: "chart", role: "img", "aria-label": "Cash value awarded by auction and type" });
    const curveEl = h("div", { class: "chart", role: "img", "aria-label": "Yield by days to maturity, this auction and the previous one" });
    const daysEl = h("div", { class: "chart auc-small", role: "img", "aria-label": "Weighted days to maturity by auction" });
    const accEl = h("div", { class: "chart auc-small", role: "img", "aria-label": "Share of offers accepted by auction" });
    const aHint = h("p", { class: "hint" });
    const errEl = h("div");
    const tn = (v) => (v / 1e6).toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dShort = (d) => { const [y, m, dd] = d.split("-"); return `${+dd}/${+m}/${y.slice(2)}`; };
    async function renderAuctions() {
      if (!AUC) {
        try { AUC = await getJSON(`${DATA}${T.path}auctions.json`); } catch (e) { errEl.replaceChildren(h("div", { class: "error-box" }, "The auction results could not be loaded.")); return; }
        const S0 = AUC.summary;
        aucFocus.replaceChildren(...S0.slice().reverse().map((x) => h("option", { value: x.date }, fmtDay(x.date))));
        av.focus = S0[S0.length - 1].date;
      }
      const S = AUC.summary, fi = S.findIndex((x) => x.date === av.focus);
      const cur = S[fi], prev = fi > 0 ? S[fi - 1] : null;
      const win = S.slice(Math.max(0, fi - av.n + 1), fi + 1);
      const xs = win.map((x) => dShort(x.date));
      const hl = (x) => x.date === cur.date;
      const ink = cssVar("--ink"), ink2 = cssVar("--ink-2"), acc = cssVar("--accent");
      const bp = (a, b) => `${a - b >= 0 ? "+" : "−"}${Math.round(Math.abs(a - b) * 100)} ${L_("bp", "pb")}`;
      statsLine(sumA, [
        { big: `$ ${tn(cur.awarded)} ${L_("tn", "billones")}`, small: L_("cash value awarded", "valor efectivo adjudicado") + (prev ? ` · ${fx(cur.awarded / prev.awarded, 1)}× ${L_("the previous auction", "la licitación anterior")} ($ ${tn(prev.awarded)})` : "") },
        ...(cur.accepted !== null ? [{ big: `${fx(cur.accepted, 0)}%`, small: L_("of the cash offered was accepted", "de lo ofertado fue aceptado") + (prev && prev.accepted !== null ? ` · ${fx(prev.accepted, 0)}% ${L_("before", "antes")}` : "") }] : []),
        ...(cur.days !== null ? [{ big: `${cur.days} ${L_("days", "días")}`, small: L_("to maturity, weighted by cash value", "al vencimiento, ponderado por valor efectivo") + ` · ${fx(cur.over_1y, 0)}% ${L_("beyond a year", "a más de un año")}` + (prev && prev.days !== null ? ` · ${prev.days} ${L_("before", "antes")}` : "") }] : []),
        ...(cur.fixed_tirea !== null ? [{ big: `${fx(cur.fixed_tirea, 1)}%`, small: L_("fixed-rate yield (TIREA), weighted", "TIREA de la tasa fija, ponderada") + (prev && prev.fixed_tirea !== null ? ` · ${fx(prev.fixed_tirea, 1)}% ${L_("before", "antes")}, ${bp(cur.fixed_tirea, prev.fixed_tirea)}` : "") }] : []),
      ]);
      // What was placed, by type
      const kinds = Object.keys(KCOL).filter((k) => win.some((x) => x.by_kind[k]));
      const kl = (k) => tr((AUC.kinds || {})[k] || k);
      const traces = kinds.map((k) => ({ type: "bar", name: kl(k), x: xs, y: win.map((x) => (x.by_kind[k] || 0) / 1e6),
        marker: { color: groupColor(KCOL[k]), opacity: win.map((x) => (hl(x) ? 1 : 0.6)) },
        hovertemplate: `%{x}: <b>$ %{y:,.2f} ${L_("tn", "billones")}</b><extra>${kl(k)}</extra>` }));
      Plotly.react(mixEl, traces, baseLayout({ xaxis: { type: "category" }, yaxis: { title: { text: L_("$ trillion", "$ billones"), font: { size: 11 } } },
        extra: { barmode: "stack", bargap: 0.3, hovermode: "closest", showlegend: true, legend: { orientation: "h", x: 0, y: 1.14, font: { color: ink } }, margin: { l: 52, r: 16, t: 40, b: 36 },
          annotations: win.map((x, i) => ({ x: xs[i], y: x.awarded / 1e6, text: `<b>${tn(x.awarded)}</b>`, showarrow: false, yanchor: "bottom", font: { size: 11, color: hl(x) ? acc : ink } })) } }), PLOT_CONFIG);
      // Yields by maturity: this auction against the previous one
      const pts = (x) => (x ? x.rows.filter((r) => r.kind === av.curve && r.tirea !== null && r.days > 0).sort((a, b) => a.days - b.days) : []);
      const ct = [[prev, false], [cur, true]].filter(([x]) => x && pts(x).length).map(([x, main]) => ({
        type: "scatter", mode: "lines+markers+text", name: fmtDay(x.date), x: pts(x).map((r) => r.days), y: pts(x).map((r) => r.tirea),
        text: pts(x).map((r) => r.code || ""), textposition: main ? "top center" : "bottom center", textfont: { size: 10, color: main ? acc : ink2 },
        line: { color: main ? acc : ink2, width: main ? 2.4 : 1.6, dash: main ? "solid" : "dash" }, marker: { size: main ? 8 : 6, color: main ? acc : ink2 },
        customdata: pts(x).map((r) => [r.name, (r.ve_ars || 0) / 1e3]),
        hovertemplate: `%{customdata[0]}<br>%{x} ${L_("days", "días")}: <b>%{y:.2f}%</b> · $ %{customdata[1]:,.0f} ${L_("bn", "mil millones")}<extra>${fmtDay(x.date)}</extra>` }));
      Plotly.react(curveEl, ct, baseLayout({ xaxis: { type: "linear", title: { text: L_("days to maturity", "días al vencimiento"), font: { size: 11 } }, rangemode: "tozero" },
        yaxis: { ticksuffix: "%" }, extra: { hovermode: "closest", showlegend: true, legend: { orientation: "h", x: 0, y: 1.14, font: { color: ink } }, margin: { l: 52, r: 16, t: 40, b: 44 },
          annotations: ct.length ? [] : [{ text: L_("No instruments of this type in these two auctions.", "Sin instrumentos de este tipo en estas dos licitaciones."), showarrow: false, xref: "paper", yref: "paper", x: 0.5, y: 0.5, font: { color: ink2 } }] } }), PLOT_CONFIG);
      // Weighted maturity and acceptance, auction by auction
      const bar = (el, vals, title, suffix) => Plotly.react(el, [{ type: "bar", x: xs, y: vals, marker: { color: win.map((x) => (hl(x) ? acc : alpha(ink2, 0.45))) },
        text: vals.map((v) => (v === null ? "" : fx(v, 0) + suffix)), textposition: "outside", cliponaxis: false, textfont: { size: 10, color: ink },
        hovertemplate: `%{x}: <b>%{y:,.0f}${suffix}</b><extra></extra>` }],
        baseLayout({ xaxis: { type: "category", tickfont: { size: 10 } }, yaxis: { ticksuffix: suffix, rangemode: "tozero" }, extra: { hovermode: "closest", bargap: 0.3, margin: { l: 44, r: 8, t: 34, b: 36 },
          title: { text: title, x: 0, xanchor: "left", font: { size: 13, color: ink } } } }), PLOT_CONFIG);
      bar(daysEl, win.map((x) => x.days), L_("Days to maturity, weighted by cash value", "Días al vencimiento, ponderados por valor efectivo"), "");
      bar(accEl, win.map((x) => x.accepted), L_("Share of the cash offered that was accepted", "Proporción de lo ofertado que se aceptó"), "%");
      aHint.textContent = L_(`From the Finance Secretariat's results announcement of each cash auction, by auction date: the ${win.length} auctions to ${fmtDay(cur.date)}. Dollar instruments in pesos at the reference rate the announcement uses; a hard-dollar BONAR auction held the same day counts in the amounts, not in the share accepted. The curve compares this auction's yields (TIREA; for CER, the real yield; for dollar-linked, the yield in dollars) with the previous auction's; instruments of different maturities, not the same instrument. Amounts against what fell due: see Rollover of Peso Debt.`,
        `Del comunicado de resultados de cada licitación por efectivo de la Secretaría de Finanzas, por fecha de licitación: las ${win.length} licitaciones hasta el ${fmtDay(cur.date)}. Los instrumentos en dólares, en pesos al tipo de cambio de referencia del comunicado; una licitación de BONAR en dólares del mismo día cuenta en los montos, no en la proporción aceptada. La curva compara las tasas de esta licitación (TIREA; para CER, la tasa real; para dólar linked, la tasa en dólares) con las de la anterior: instrumentos de distintos plazos, no el mismo instrumento. Los montos frente a los vencimientos: ver Rollover de la deuda en pesos.`);
    }
    const auctionWrap = h("div", {},
      h("div", { class: "controls" }, h("label", { class: "base-pick" }, h("span", {}, "Auction:"), aucFocus)), errEl, sumA,
      h("h4", { class: "auc-h" }, "What was placed: amount and composition"), mixEl,
      h("div", { class: "controls" }, h("h4", { class: "auc-h" }, "Yields by maturity: this auction against the previous one"), h("span", { class: "spacer" }), curveSeg), curveEl,
      h("div", { class: "auc-grid" }, daysEl, accEl), aHint);
    const tableWrap = h("div", { hidden: true });
    const viewSeg = segmented([["auctions", "Auction by auction"], ["table", "Placements table"]], "auctions", (k) => {
      viewSeg.update(k); auctionWrap.hidden = k !== "auctions"; tableWrap.hidden = k !== "table";
      if (k === "auctions") renderAuctions().then(() => [mixEl, curveEl, daysEl, accEl].forEach((el) => { try { Plotly.Plots.resize(el); } catch (e) {} }));
    }, "View");
    viewSeg.classList.add("card-switch");
    tableWrap.append(h("div", { class: "controls" }, h("label", { class: "base-pick" }, h("span", {}, "Year:"), ySel),
      h("label", { class: "base-pick" }, h("span", {}, "Settlement date:"), dSel)), hint, tableEl);
    appendAll(card, viewSeg, methodLine(ind), auctionWrap, tableWrap,
      ind.note ? h("p", { class: "chips-note" }, ind.note) : null,
      h("div", { class: "card-foot" },
        h("span", {}, "Source: ", T.source_url ? h("a", { href: T.source_url, target: "_blank", rel: "noopener" }, ind.source_label) : ind.source_label,
          ` · Latest: ${ind.last_obs ? fmtDay(ind.last_obs) : "–"}`, ...srcTail(ind)),
        h("div", { class: "actions" }, h("button", { class: "btn", type: "button", onclick: onCSV, title: "Download the year's placements as CSV" }, "CSV (year)"))));
    card.draw = async () => {
      if (!auctionWrap.hidden) renderAuctions();
      if (!index) {
        try { index = await getJSON(`${DATA}${T.path}${T.file}`); } catch (e) { console.error(e); tableEl.replaceChildren(h("div", { class: "error-box" }, "The placements could not be loaded.")); return; }
        const ys = Object.keys(index.years).sort();
        ySel.replaceChildren(...ys.slice().reverse().map((y) => h("option", { value: y }, y)));
        state.year = ys[ys.length - 1]; ySel.value = state.year; fillDates();
        state.date = index.latest; dSel.value = state.date;
      }
      render();
    };
    return card;
  }

  // ---------- card: panel of components (EMAE by sector, UCII by block) ----------
  // Breaks the bar axis when one value dwarfs the rest (e.g. fishing +424%),
  // so the others stay readable. Returns the axis cap, or null if no break.
  function axisBreak(vals) {
    const abs = vals.filter((v) => v !== null).map(Math.abs).sort((a, b) => b - a);
    if (abs.length < 6 || abs[1] === 0 || abs[0] < 2.5 * abs[1]) return null;
    return abs[1] * 1.35;
  }

  function panelCard(ind) {
    const keys = Object.keys(ind.variants);
    const T = tfs(ind);
    const isRate = ind.measure === "rate";
    // What the ranked bars show: level (rates) or a change (m/m, y/y, YTD,
    // chosen with `bar_transforms`), optionally as incidence: the contribution
    // to the total's change in pp, when fixed-base weights exist.
    const W = ind.weights && ind.weights.values;
    const baseKind = ind.bar_transform || (isRate ? "level" : "yoy");
    // "pres": each component's change over a presidential term, from the last month before it began to its
    // last month (or the latest, for the sitting president).
    const PRES_T = { label: "By presidency", short: "Change over the term, %", suffix: "%", signed: true, change: true };
    const barKinds = (ind.bar_transforms && ind.bar_transforms.length ? ind.bar_transforms : [baseKind]).filter((k) => T[k] || INDEX_TRANSFORMS[k] || (k === "pres" && PRESIDENCIES.length));
    const specFor = (k) => (k === "pres" ? PRES_T : T[k] || INDEX_TRANSFORMS[k]);
    const presTerms = PRESIDENCIES.filter((p) => { const w = termWindow(p, ind.frequency, handoverOf(ind)); return ind.dates.includes(w.base); });
    let presPick = presTerms.length ? presTerms[presTerms.length - 1].id : null;
    const bstate = { kind: barKinds.includes(baseKind) ? baseKind : barKinds[0], inc: false };
    let barSpec = specFor(bstate.kind);
    // `inflation_ref`: the CPI's change over the same period, as a dashed reference (a vertical
    // line on the bars, a line on the chart), to see at a glance which series outgrow prices.
    // Optional, on by default; not shown in real terms (already net of inflation), in incidence
    // or level views.
    const CPI = ind.inflation_ref && ind.deflator && ind.deflator.values ? ind.deflator.values : null;
    let showCpi = !!CPI;
    const cpiChange = (kind, i) => {
      if (!CPI || i < 0) return null;
      if (kind === "pres") {
        const p = presTerms.find((q) => q.id === presPick); if (!p) return null;
        const b = ind.dates.indexOf(termWindow(p, ind.frequency, handoverOf(ind)).base);
        return b >= 0 && CPI[b] && CPI[i] !== null ? (CPI[i] / CPI[b] - 1) * 100 : null;
      }
      const s = transform(ind.dates, CPI, kind, undefined, ind.frequency);
      return s[i] === undefined ? null : s[i];
    };
    const cpiOn = (kind) => showCpi && !ind._real && !bstate.inc && kind !== "level";
    const defaults = [].concat(ind.default.variant).slice(0, MAX_PANEL_SERIES);
    const slots = new Map(defaults.map((k, i) => [k, i]));   // color follows the component, not its rank
    const state = { transform: ind.default.transform || baseKind, range: rangeFromDefault(ind) };
    const noun = ind.component_noun || "series";

    const card = cardFrame(ind, true);
    const barEl = h("div", { class: "chart tall", role: "img", "aria-label": `Latest ${barSpec.short || "level"} by ${noun}` });
    const lineEl = h("div", { class: "chart", role: "img", "aria-label": `Selected ${noun} over time` });
    const chipsEl = h("div", { class: "chips", role: "group", "aria-label": `${noun} to compare` });
    const chipsNote = h("span", { class: "chips-note" });
    const lineKinds = ind.transforms && ind.transforms.length ? Object.keys(T) : Object.keys(T).filter((k) => k !== "mom");
    const tSeg = segmented(lineKinds.map((k) => [k, T[k].label]), state.transform, (k) => { state.transform = k; drawLines(); }, "Transformation");
    const rSeg = segmented(rangeKeys(ind).map((k) => [k, k]), state.range, (k) => { state.range = k; drawLines(); }, "Time range");
    let table;

    // Incidence_k,t = w_k (X_k,t - X_k,b) / sum_j w_j X_j,b * 100, with b the
    // comparison month of the bar metric (previous month, a year earlier, or
    // the previous December). Contributions add up to the total's change.
    const pos = new Map(ind.dates.map((d, i) => [monthIndex(d), i]));
    const baseIdx = (kind, i) => pos.get(monthIndex(ind.dates[i]) - lagOf(kind, ind.dates[i], ind.frequency));
    function incidence(kind) {
      // Accumulated change: the same formula on year-to-date sums, a year back.
      const lv = Object.fromEntries(keys.map((k) => [k, kind === "acc" ? yearToDateSum(ind.dates, ind.variants[k].values) : ind.variants[k].values]));
      const out = Object.fromEntries(keys.map((k) => [k, ind.dates.map(() => null)]));
      for (let i = 0; i < ind.dates.length; i++) {
        const j = baseIdx(kind, i);
        if (j === undefined) continue;
        let den = 0, ok = true;
        for (const k of keys) { if (W[k] === undefined) continue; const p = lv[k][j]; if (p === null) { ok = false; break; } den += W[k] * p; }
        if (!ok || !den) continue;
        for (const k of keys) {
          const a = lv[k][i], p = lv[k][j];
          if (W[k] !== undefined && a !== null && p !== null) out[k][i] = (W[k] * (a - p)) / den * 100;
        }
      }
      return out;
    }
    const cache = new Map();
    function presMetric() {
      const p = presTerms.find((q) => q.id === presPick); const out = Object.fromEntries(keys.map((k) => [k, ind.dates.map(() => null)]));
      if (!p) return out;
      const w = termWindow(p, ind.frequency, handoverOf(ind)), b = ind.dates.indexOf(w.base);
      let e = w.last ? ind.dates.indexOf(w.last) : -1;
      if (e < 0) { e = ind.dates.length - 1; while (e > b && keys.some((k) => ind.variants[k].values[e] === null)) e--; }
      for (const k of keys) { const v = ind.variants[k].values; if (b >= 0 && v[b] && v[e] !== null) out[k][e] = (v[e] / v[b] - 1) * 100; }
      return out;
    }
    function metricFor(kind, inc) {
      if (kind === "pres") return presMetric();
      const key = `${kind}:${inc}`;
      if (!cache.has(key)) cache.set(key, inc ? incidence(kind)
        : Object.fromEntries(keys.map((k) => [k, transform(ind.dates, ind.variants[k].values, kind, ind.measure, ind.frequency)])));
      return cache.get(key);
    }
    // Bars use the most recent month every component shares.
    function refFor(m) {
      let i = ind.dates.length - 1;
      while (i > 0 && keys.some((k) => m[k][i] === null)) i--;
      return i;
    }
    let metric = metricFor(bstate.kind, false), refIdx = refFor(metric), refDate = ind.dates[refIdx];
    const fmtRef = (iso) => (ind.frequency === "D" ? fmtDay(iso) : fmtMonth(iso));
    const INC = { label: "Incidence (pp)", short: "Contribution to the total's change, percentage points", suffix: " pp", signed: true, change: true };
    const totalInc = () => keys.reduce((a, k) => a + (metric[k][refIdx] || 0), 0);
    const WORDS = { pres: ["Change over the term", "term"], mom: ["Month-over-month change", "m/m"], yoy: ["Year-over-year change", "y/y"], ytd: ["Year-to-date change", "YTD"],
      acc: ["Accumulated change (year to date vs. same months a year earlier)", "accumulated"], level: ["Level", ""] };
    const ytdNote = () => (bstate.kind === "ytd" ? ` (since Dec ${Number(refDate.slice(0, 4)) - 1})` : "");
    const barTitleFor = () => isRate ? `${ind.units}, ${fmtRef(refDate)}`
      : bstate.inc ? `Incidence (contribution to total ${WORDS[bstate.kind][1]} change${ytdNote()}), ${fmtRef(refDate)}; total ${(totalInc() > 0 ? "+" : "") + fx(totalInc(), 2)} pp`
      : bstate.kind === "pres" ? (() => { const p = presTerms.find((q) => q.id === presPick); return p ? `Change over ${p.name}'s term, ${fmtRef(termWindow(p, ind.frequency, handoverOf(ind)).base)} to ${fmtRef(refDate)}` : ""; })()
      : `${WORDS[bstate.kind][0]}${ytdNote()}, ${fmtRef(refDate)}`;
    let barTitle = barTitleFor();
    const barTitleEl = h("span", {}, `${barTitle}. `);
    function setBars() {
      metric = metricFor(bstate.kind, bstate.inc);
      refIdx = refFor(metric); refDate = ind.dates[refIdx];
      barSpec = bstate.inc ? INC : specFor(bstate.kind);
      barTitle = barTitleFor(); barTitleEl.textContent = `${barTitle}. `;
      bSeg && bSeg.update(bstate.kind);
      if (presSel) presSel.hidden = bstate.kind !== "pres";
      if (incBtn) incBtn.hidden = bstate.kind === "pres";
      incBtn && incBtn.setAttribute("aria-pressed", String(bstate.inc));
      drawBars();
    }
    const bSeg = barKinds.length > 1 ? segmented(barKinds.map((k) => [k, specFor(k).label]), bstate.kind, (k) => { bstate.kind = k; setBars(); }, "Bar metric") : null;
    const realSeg = realSwitch(ind, () => { cache.clear(); setBars(); drawLines(); });
    const presSel = barKinds.includes("pres") && presTerms.length ? h("select", { "aria-label": "Presidency", hidden: true,
      onchange: (e) => { presPick = e.target.value; setBars(); } }, presTerms.slice().reverse().map((p) => h("option", { value: p.id, selected: p.id === presPick ? true : null }, p.name))) : null;
    const incBtn = W && !isRate ? h("button", { class: "btn toggle", type: "button", "aria-pressed": "false", title: "Show each component's contribution to the total's change",
      onclick: () => { bstate.inc = !bstate.inc; setBars(); } }, "Incidence (pp)") : null;
    const cpiBtn = CPI ? h("button", { class: "btn toggle", type: "button", "aria-pressed": "true", title: "The CPI's change over the same period, as a dashed reference",
      onclick: () => { showCpi = !showCpi; cpiBtn.setAttribute("aria-pressed", String(showCpi)); drawBars(); drawLines(); } }, "Inflation (CPI)") : null;

    function freeSlot() { const used = new Set(slots.values()); for (let i = 0; i < MAX_PANEL_SERIES; i++) if (!used.has(i)) return i; return -1; }

    function toggle(k) {
      if (slots.has(k)) { if (slots.size > 1) slots.delete(k); }
      else { const s = freeSlot(); if (s >= 0) slots.set(k, s); }
      drawAll();
    }

    function bars(forExport) {
      const order = keys.slice().sort((a, b) => metric[a][refIdx] - metric[b][refIdx]);
      const actual = order.map((k) => metric[k][refIdx]);
      const cap = axisBreak(actual);
      const shown = actual.map((v) => (cap && Math.abs(v) > cap ? Math.sign(v) * cap : v));
      const clipped = actual.map((v) => !!cap && Math.abs(v) > cap);
      const muted = forExport ? "#C9CED3" : (isDark() ? "#4A5761" : "#C9CED3");
      const lightSeries = ["#B87333", "#5B9BD5", "#87A96B", "#8E7AB5", "#C9A227", "#C96B7E", "#3E9C9A", "#6C7A89"];
      const colors = order.map((k) => (slots.has(k) ? (forExport ? lightSeries[slots.get(k)] : cssVar(SERIES_VARS[slots.get(k)])) : muted));
      const inkColor = forExport ? "#36454F" : cssVar("--ink");
      const trace = {
        type: "bar", orientation: "h",
        y: order.map((k) => ind.variants[k].label),
        x: shown,
        marker: { color: colors },
        customdata: order.map((k, i) => [k, actual[i], W && W[k] !== undefined ? W[k] : null]),
        text: actual.map((v) => (bstate.inc ? (v > 0 ? "+" : "") + fx(v, 2) + " pp" : fmtNum(v, barSpec))),
        textposition: clipped.map((c) => (c ? "inside" : "outside")),
        insidetextanchor: "end",
        textfont: { family: cssVar("--font-ui") || "Calibri, Arial, sans-serif", size: forExport ? 15 : 12, color: clipped.map((c, i) => (c && slots.has(order[i]) ? "#FFFFFF" : inkColor)) },
        cliponaxis: false,
        hovertemplate: `%{y}: <b>%{customdata[1]:,${bstate.inc ? ".2f" : ".1f"}}${barSpec.suffix}</b>${W ? `<br>Weight: %{customdata[2]:.1f}% (${ind.weights.label || "weight"})` : ""}<extra></extra>`,
        _lightColors: colors,
      };
      // Room for outside labels; the broken bar ends at the axis edge.
      const lo = Math.min(0, ...shown), hi = Math.max(0, ...shown);
      const pad = (hi - lo) * 0.12;
      const range = [lo < 0 ? lo - pad : 0, hi > 0 ? (clipped.some((c, i) => c && shown[i] > 0) ? hi : hi + pad) : 0 + pad * 0.2];
      if (isRate) { range[0] = 0; range[1] = Math.min(100, hi + pad); }
      // Two slanted strokes in the background color mark where the axis is broken.
      const shapes = [];
      clipped.forEach((c, i) => {
        if (!c) return;
        const xm = shown[i] * 0.8, d = Math.abs(shown[i]) * 0.012, bg = forExport ? "#FFFFFF" : cssVar("--surface");
        for (const off of [-1.6 * d, 1.6 * d]) {
          shapes.push({ type: "line", xref: "x", yref: "y", x0: xm + off - d, x1: xm + off + d, y0: i - 0.42, y1: i + 0.42, line: { color: bg, width: 3, _light: "#FFFFFF" } });
        }
      });
      const annotations = [];
      // The CPI is published about two weeks after the month ends, so the latest month of the
      // aggregates may not have one yet: then the CPI of the latest month available (up to two
      // back), with its month in the label.
      let ci = refIdx, cv = null;
      if (cpiOn(bstate.kind)) for (; ci >= refIdx - 2 && ci >= 0; ci--) { cv = cpiChange(bstate.kind, ci); if (cv !== null && cv !== undefined) break; }
      const cpiWhen = ci !== refIdx && cv !== null ? ` (${fmtShortMonth(ind.dates[ci])})` : "";
      if (cv !== null && cv !== undefined) {
        const ink2 = forExport ? "#5A6872" : cssVar("--ink-2");
        shapes.push({ type: "line", xref: "x", yref: "paper", x0: cv, x1: cv, y0: 0, y1: 1, line: { color: ink2, width: 1.6, dash: "dash", _light: "#5A6872" } });
        annotations.push({ xref: "x", yref: "paper", x: cv, y: 1, yanchor: "bottom", xanchor: "center", showarrow: false,
          text: `${LANG === "es" ? "IPC" : "CPI"} ${fmtNum(cv, barSpec)}${cpiWhen}`, font: { size: forExport ? 14 : 11, color: ink2 }, _lightColor: "#5A6872" });
        if (cv > range[1]) range[1] = cv * 1.08;
        if (cv < range[0]) range[0] = cv * 1.08;
      }
      return { traces: [trace], shapes, annotations, range, cap };
    }

    function lineTraces() {
      const t = T[state.transform];
      const start = startDate(ind.last_obs, RANGES[state.range]);
      const cpiLine = [];
      if (cpiOn(state.transform)) {
        const y = transform(ind.dates, CPI, state.transform, undefined, ind.frequency);
        const idx = ind.dates.map((d, i) => i).filter((i) => (!start || ind.dates[i] >= start) && y[i] !== null && y[i] !== undefined);
        cpiLine.push({ type: "scatter", mode: "lines", name: LANG === "es" ? "Precios al consumidor (IPC)" : "Consumer prices (CPI)", x: idx.map((i) => ind.dates[i]), y: idx.map((i) => y[i]),
          line: { color: cssVar("--ink-2"), width: 1.8, dash: "dash" }, _light: "#5A6872",
          hovertemplate: `%{y:,.1f}${t.suffix}<extra>CPI</extra>` });
      }
      return [...slots.entries()].sort((a, b) => a[1] - b[1]).map(([k, slot]) => {
        const y = state.transform === "level" ? ind.variants[k].values : transform(ind.dates, ind.variants[k].values, state.transform, ind.measure, ind.frequency);
        const idx = ind.dates.map((d, i) => i).filter((i) => (!start || ind.dates[i] >= start) && y[i] !== null);
        return {
          type: "scatter", mode: "lines", name: ind.variants[k].label,
          x: idx.map((i) => ind.dates[i]), y: idx.map((i) => y[i]),
          line: { color: cssVar(SERIES_VARS[slot]), width: 2 }, _slot: slot,
          hovertemplate: `%{y:,.1f}${t.suffix}<extra>${ind.variants[k].label}</extra>`,
        };
      }).concat(cpiLine);
    }

    function drawChips() {
      chipsEl.replaceChildren(...keys.map((k) => {
        const on = slots.has(k);
        const sw = h("span", { class: "sw" });
        if (on) sw.style.background = cssVar(SERIES_VARS[slots.get(k)]);
        return h("button", { class: "chip", type: "button", "aria-pressed": String(on), disabled: !on && slots.size >= MAX_PANEL_SERIES ? true : null, onclick: () => toggle(k) }, sw, ind.variants[k].label);
      }));
      chipsNote.textContent = `Compare up to ${MAX_PANEL_SERIES} ${noun}. Click a bar or a name to add or remove it.`;
    }

    let barNote;
    function drawBars() {
      const b = bars(false);
      Plotly.react(barEl, b.traces, baseLayout({
        xaxis: { type: "linear", ticksuffix: barSpec.suffix, zeroline: true, zerolinecolor: cssVar("--ink-2"), range: b.range },
        yaxis: { ticksuffix: "", automargin: true, gridcolor: "rgba(0,0,0,0)" },
        extra: { hovermode: "closest", margin: { l: 10, r: 16, t: b.annotations.length ? 26 : 10, b: 36 }, bargap: 0.3, shapes: b.shapes, annotations: b.annotations, uniformtext: { minsize: 10, mode: "show" } },
      }), PLOT_CONFIG);
      barNote.textContent = b.cap ? ` Axis broken at ${fmtNum(b.cap, barSpec)}; the marked bar extends beyond it; its label shows the full value.` : "";
    }

    function drawLines() {
      tSeg.update(state.transform); rSeg.update(state.range);
      if (card._realHint) card._realHint.textContent = [ind._real ? `Real terms: deflated by the ${ind.deflator.label}, in pesos of ${fmtMonth(ind.deflator.latest)}.` : "", partialNote(ind)].filter(Boolean).join(" ");
      const t = T[state.transform];
      const tr = lineTraces();
      Plotly.react(lineEl, tr, baseLayout({ pct: t, extra: { showlegend: true, legend: { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: cssVar("--ink") } }, margin: { l: 52, r: 16, t: 30, b: 36 } } }), PLOT_CONFIG);
      table && table.refresh(tr[0] ? tr[0].x : [], tr.map((s) => ({ label: s.name, values: s.y })), t);
    }

    function drawAll() { drawChips(); drawBars(); drawLines(); }

    const seriesNote = isRate || ind.topic === "prices" ? "" : " · original series";
    const onPNG = () => {
      const t = T[state.transform];
      exportPNG(ind, lineTraces(), `${t.change ? t.short : ind.units}${seriesNote}`, t, `${ind.id}_${state.transform}.png`);
    };
    const onBarPNG = () => {
      const b = bars(true);
      exportPNG({ ...ind, title: `${ind.title}: ${barTitle.charAt(0).toLowerCase() + barTitle.slice(1)}` }, b.traces,
        isRate ? `Latest month, by ${noun}` : bstate.inc ? `Percentage points; weights: ${ind.weights.label}${seriesNote}`
          : bstate.kind === "mom" ? `Percent change vs. previous month${seriesNote}`
          : bstate.kind === "acc" ? `Year to date vs. the same months a year earlier, %${seriesNote}` : bstate.kind === "ytd" ? `Percent change vs. December of the previous year${seriesNote}` : `Percent change vs. same month a year earlier${seriesNote}`,
        barSpec, `${ind.id}_latest_${bstate.kind}${bstate.inc ? "_incidence" : ""}.png`,
        { shapes: b.shapes, annotations: b.annotations, xrange: b.range, xsuffix: barSpec.suffix });
    };
    const onBarCSV = () => {
      const tr0 = bars(true).traces[0];
      downloadBlob(toCSV([noun, `${barTitle}${barSpec.suffix ? ` (${barSpec.suffix.trim()})` : ""}`], tr0.y.map((lab, i) => [lab, +(+tr0.customdata[i][1]).toFixed(4)])),
        `${ind.id}_latest_${bstate.kind}${bstate.inc ? "_incidence" : ""}.csv`, "text/csv");
    };
    const onCSV = () => {
      const t = T[state.transform];
      const tr = lineTraces();
      const all = [...new Set(tr.flatMap((s) => s.x))].sort();
      const maps = tr.map((s) => new Map(s.x.map((d, i) => [d, s.y[i]])));
      downloadBlob(toCSV(["date", ...tr.map((s) => `${s.name}${t.change ? ` (${t.label})` : ""}`)], all.map((d) => [d, ...maps.map((m) => (m.has(d) ? +m.get(d).toFixed(4) : ""))])),
        `${ind.id}_${state.transform}.csv`, "text/csv");
    };

    barNote = h("span", {});
    const weightsTable = W ? h("details", { class: "table-view" }, h("summary", {}, ind.weights.method === "fit" ? `Weights (${ind.weights.label}, recovered from the published indices)` : `Weights (${ind.weights.label} at constant prices)`),
      h("div", { class: "table-scroll" }, h("table", { class: "data" },
        h("thead", {}, h("tr", {}, h("th", {}, noun.charAt(0).toUpperCase() + noun.slice(1, -1).replace(/ie$/, "y")), h("th", {}, "Weight"))),
        h("tbody", {}, keys.filter((k) => W[k] !== undefined).sort((a, b) => W[b] - W[a]).map((k) => h("tr", {}, h("td", {}, ind.variants[k].label), h("td", {}, W[k].toFixed(1) + "%"))))))) : null;
    appendAll(card, 
      bSeg || incBtn || realSeg || cpiBtn ? h("div", { class: "controls" }, bSeg, presSel, incBtn, cpiBtn, realSeg) : null,
      partialNote(ind) || realSeg ? (() => { const p = h("p", { class: "hint" }); card._realHint = p; p.textContent = partialNote(ind); return p; })() : null,
      h("p", { class: "hint" }, barTitleEl, barNote),
      barEl, chartActions(ind, onBarPNG, onBarCSV), weightsTable,
      h("div", { class: "controls", style: "margin-top:14px" }, tSeg, h("span", { class: "spacer" }), rSeg),
      chipsEl, chipsNote, lineEl);
    table = tableView([], [], T[state.transform], ind.frequency);
    appendAll(card, table, ind.note ? h("p", { class: "chips-note" }, ind.note) : null, footer(ind, onPNG, onCSV));
    card.draw = () => {
      drawAll();
      if (!barEl.dataset.bound) {
        barEl.on("plotly_click", (ev) => { const cd = ev.points && ev.points[0] && ev.points[0].customdata; if (cd) toggle(cd[0]); });
        barEl.dataset.bound = "1";
      }
    };
    return card;
  }

  // ---------- card: contributions to growth (GDP by expenditure) ----------
  const GROUP_VARS = { copper: "--series-1", sky: "--series-2", sage: "--series-3", lavender: "--series-4",
    gold: "--series-5", rose: "--series-6", teal: "--series-7", slate: "--series-8" };
  const GROUP_LIGHT = { copper: "#B87333", sky: "#5B9BD5", sage: "#87A96B", lavender: "#8E7AB5",
    gold: "#C9A227", rose: "#C96B7E", teal: "#3E9C9A", slate: "#6C7A89", neutral: "#B0B7BD" };
  const groupColor = (c) => (GROUP_VARS[c] ? cssVar(GROUP_VARS[c]) : (isDark() ? "#5C6A74" : "#B0B7BD"));

  function contributionsCard(ind) {
    const C = ind.contributions;
    const DF = ind.frequency === "Q" ? "Q%q %Y" : "%b %Y";
    const fP = (iso) => fmtPeriod(iso, ind.frequency);
    // Shares (units "%") read as percent of the total; contributions as pp.
    // Units: "%" (shares), "pp" (contributions), or a custom suffix (e.g. "% GDP", " m").
    const csfx = C.suffix ? tr(C.suffix) : null;
    const pp = csfx ? { suffix: csfx.startsWith("%") || csfx.startsWith(" ") ? csfx : " " + csfx, signed: !!C.signed }
      : C.units === "%" ? { suffix: "%", signed: false } : { suffix: " pp", signed: true };
    const sfx = pp.suffix;
    const pct = INDEX_TRANSFORMS.yoy;
    const gdpLabel = C.total.label;
    // Precomputed contributions (e.g. sources of base money): no component lines,
    // and the total is a change in the stock, not y/y growth.
    const PC = !!C.precomputed;
    const yoyWord = PC ? "" : " y/y";
    const state = { range: rangeFromDefault(ind), yearly: !!(C.yearly && ind.default && ind.default.yearly), quarterly: false };
    const lineKeys = Object.keys(C.lines);
    // Lines keep the same color as their bar component (color follows the entity).
    const lc = (k) => C.lines[k].color || "neutral";
    const lineColor = (k) => (lc(k) === "neutral" ? cssVar("--ink-2") : groupColor(lc(k)));
    const lineLight = (k) => (lc(k) === "neutral" ? "#5A6872" : GROUP_LIGHT[lc(k)]);
    const shown = new Set(C.default_lines || lineKeys.slice(0, 3));
    // Overlays: memo lines drawn over the bars, not part of the stack.
    const OV = C.overlays || [];
    const ovTrace = (o, x, y) => ({ type: "scatter", mode: "lines", name: o.label, x, y, connectgaps: false,
      line: { color: groupColor(o.color), width: 2.2, dash: o.dash || "dash" }, _light: GROUP_LIGHT[o.color] || "#5A6872",
      hovertemplate: `${o.label}: <b>%{y:,.1f}${sfx}</b><extra></extra>` });

    const card = cardFrame(ind, true);
    const barEl = h("div", { class: "chart tall-ish", role: "img", "aria-label": `Contributions to ${C.total.label} growth` });
    const lineEl = h("div", { class: "chart", role: "img", "aria-label": "Components, year-over-year change" });
    const chipsEl = h("div", { class: "chips", role: "group", "aria-label": "Components to compare" });
    const rSeg = segmented(rangeKeys(ind).map((k) => [k, k]), state.range, (k) => { state.range = k; drawAll(); }, "Time range");
    const CY = C.yearly, CQ = C.quarterly;
    const freqKey = () => (state.yearly ? "yearly" : state.quarterly ? "quarterly" : "monthly");
    const setFreq = (k) => { state.yearly = k === "yearly" && !!CY; state.quarterly = k === "quarterly" && !!CQ; };
    const ySeg = CY || CQ ? segmented([["monthly", ind.frequency === "Q" ? "Quarterly" : "Monthly"], ...(CQ ? [["quarterly", "Quarterly"]] : []), ...(CY ? [["yearly", "Yearly"]] : [])],
      freqKey(), (k) => { setFreq(k); ySeg.update(k); drawAll(); }, "Frequency") : null;
    const hintEl = h("p", { class: "hint" });
    const lineTitleEl = lineKeys.length ? h("p", { class: "hint", style: "margin-top:14px" }, C.lines_title || "Components, year-over-year change") : null;
    let table;

    // Yearly view: each group's yearly value (December of the twelve-month series).
    function yearlyTraces() {
      const start = startDate(ind.last_obs, RANGES[state.range]);
      const agg = (vals) => yearlyAgg(CY.dates, vals, CY.how);
      const tot = agg(CY.total);
      const keep = tot.years.map((y, i) => i).filter((i) => !start || `${tot.years[i].slice(0, 4)}-12-31` >= start);
      const x = keep.map((i) => tot.years[i]);
      const pick = (a) => x.map((l) => { const j = a.years.indexOf(l); return j < 0 ? null : a.values[j]; });
      const tr = C.groups.map((g, n) => ({
        type: "bar", name: g.label, x, y: pick(agg(CY.groups[n])),
        marker: { color: groupColor(g.color), line: { width: 0 } }, _lightColors: x.map(() => GROUP_LIGHT[g.color] || "#B0B7BD"),
        hovertemplate: `${g.label}: <b>%{y:,.1f}${sfx}</b><extra></extra>`,
      }));
      const ink = cssVar("--ink");
      const tl = CY.total_label || C.total.label;
      if (!C.hide_total) tr.push({ type: "scatter", mode: "markers+lines", name: tl, x, y: keep.map((i) => tot.values[i]),
        line: { color: ink, width: 1 }, marker: { color: ink, size: 8, symbol: "diamond", line: { color: cssVar("--surface"), width: 1 } }, _light: "#36454F",
        hovertemplate: `<b>${tl}: %{y:,.1f}${PC && !CY.total_label ? sfx : "%"}</b><extra></extra>` });
      OV.forEach((o, n) => { if (CY.overlays && CY.overlays[n]) tr.push(ovTrace(o, x, pick(agg(CY.overlays[n])))); });
      return { tr, x, partial: tot.partial };
    }

    // Quarterly view: each quarter's last month of the quarter-so-far series; a quarter in progress is marked *.
    function quarterlyTraces() {
      const start = startDate(ind.last_obs, RANGES[state.range]);
      const last = new Map();
      CQ.dates.forEach((d, i) => { const m = Number(d.slice(5, 7)); const q = `${d.slice(0, 4)}-${String(3 * Math.ceil(m / 3) - 2).padStart(2, "0")}-01`; last.set(q, i); });
      const qs = [...last.keys()].filter((q) => !start || q >= start).sort();
      const done = (q) => Number(CQ.dates[last.get(q)].slice(5, 7)) % 3 === 0;
      const x = qs.map((q) => `${fmtPeriod(q, "Q")}${done(q) ? "" : "*"}`);
      const tr = C.groups.map((g, n) => ({ type: "bar", name: g.label, x, y: qs.map((q) => CQ.groups[n][last.get(q)]),
        marker: { color: groupColor(g.color), line: { width: 0 } }, _lightColors: x.map(() => GROUP_LIGHT[g.color] || "#B0B7BD"),
        hovertemplate: `${g.label}: <b>%{y:,.1f}${sfx}</b><extra></extra>` }));
      const ink = cssVar("--ink");
      if (!C.hide_total) tr.push({ type: "scatter", mode: "markers+lines", name: C.total.label, x, y: qs.map((q) => CQ.total[last.get(q)]),
        line: { color: ink, width: 1 }, marker: { color: ink, size: 8, symbol: "diamond", line: { color: cssVar("--surface"), width: 1 } }, _light: "#36454F",
        hovertemplate: `<b>${C.total.label}: %{y:,.1f}${sfx}</b><extra></extra>` });
      const open = qs.length && !done(qs[qs.length - 1]) ? CQ.dates[last.get(qs[qs.length - 1])] : null;
      return { tr, x, open };
    }

    const visible = () => {
      const start = startDate(ind.last_obs, RANGES[state.range]);
      return C.dates.map((d, i) => i).filter((i) => !start || C.dates[i] >= start);
    };

    function barTraces() {
      const idx = visible(), x = idx.map((i) => C.dates[i]);
      if (C.style === "area") {
        // Filled areas: components that are mostly negative stack downward from zero.
        const median = (a) => { const v = a.filter((q) => q !== null).sort((p, q) => p - q); return v.length ? v[v.length >> 1] : 0; };
        return C.groups.map((g) => ({
          type: "scatter", mode: "lines", name: g.label, x, y: idx.map((i) => g.values[i]),
          stackgroup: median(g.values) < 0 ? "neg" : "pos", line: { width: 0.6, color: groupColor(g.color) },
          fillcolor: groupColor(g.color), _light: GROUP_LIGHT[g.color] || "#B0B7BD",
          hovertemplate: `${g.label}: <b>%{y:,.1f}${sfx}</b><extra></extra>`,
        }));
      }
      const tr = C.groups.map((g) => ({
        type: "bar", name: g.label, x, y: idx.map((i) => g.values[i]),
        marker: { color: groupColor(g.color), line: { width: 0 } }, _lightColors: idx.map(() => GROUP_LIGHT[g.color] || "#B0B7BD"),
        hovertemplate: `${g.label}: <b>%{y:,.1f}${sfx}</b><extra></extra>`,
      }));
      const ink = cssVar("--ink");
      if (!C.hide_total) tr.push({
        type: "scatter", mode: "markers+lines", name: PC ? C.total.label : `${C.total.label} growth`, x, y: idx.map((i) => C.total.values[i]),
        line: { color: ink, width: 1 }, marker: { color: ink, size: 7, symbol: "diamond", line: { color: cssVar("--surface"), width: 1 } },
        _light: "#36454F", hovertemplate: `<b>${C.total.label}: %{y:,.1f}${PC ? sfx : "%"}</b><extra></extra>`,
      });
      OV.forEach((o) => tr.push(ovTrace(o, x, idx.map((i) => o.values[i]))));
      return tr;
    }

    function lineTraces() {
      const idx = visible();
      return lineKeys.filter((k) => shown.has(k)).map((k) => {
        const ln = C.lines[k];
        const ii = idx.filter((i) => ln.values[i] !== null);
        return {
          type: "scatter", mode: "lines", name: ln.label, x: ii.map((i) => C.dates[i]), y: ii.map((i) => ln.values[i]),
          line: { color: lineColor(k), width: 2, dash: lc(k) === "neutral" ? "dot" : undefined }, _light: lineLight(k),
          hovertemplate: `%{y:,.1f}%<extra>${ln.label}</extra>`,
        };
      });
    }

    function toggle(k) {
      if (shown.has(k)) { if (shown.size > 1) shown.delete(k); } else shown.add(k);
      drawAll();
    }

    function drawAll() {
      rSeg.update(state.range);
      drawSumStats();
      const legend = { orientation: "h", x: 0, y: 1.02, yanchor: "bottom", font: { color: cssVar("--ink") } };
      // The component lines below are the monthly/quarterly view only.
      [lineTitleEl, chipsEl, lineEl].forEach((el) => { if (el) el.hidden = state.quarterly || state.yearly; });
      if (state.quarterly) {
        const { tr: qtr, x, open } = quarterlyTraces();
        hintEl.textContent = [tr("Each quarter: the change over the quarter, in percentage points of the stock at the end of the previous quarter."),
          open ? tr(`*Quarter in progress, through ${fmtMonth(open)}.`) : ""].filter(Boolean).join(" ");
        hintEl.hidden = false;
        Plotly.react(barEl, qtr, baseLayout({
          pct: pp, xaxis: { type: "category", automargin: true, tickangle: x.length > 12 ? -45 : 0 },
          extra: { barmode: "relative", bargap: 0.25, showlegend: true, legend, margin: { l: 56, r: 16, t: 40, b: 36 } },
        }), PLOT_CONFIG);
        table && table.refresh(x, qtr.map((t) => ({ label: `${t.name} (${sfx.trim()})`, values: t.y })), pp, "Y");
        return;
      }
      if (state.yearly) {
        const { tr: ytr, x, partial } = yearlyTraces();
        hintEl.textContent = [tr(`Calendar years${CY.how === "sum" ? ": totals" : ""}.`), tr(yearlyNote(CY.how, partial, CY.note))].filter(Boolean).join(" ");
        hintEl.hidden = false;
        Plotly.react(barEl, ytr, baseLayout({
          pct: pp, xaxis: yearAxis(x.length),
          extra: { barmode: C.style === "area" ? "stack" : "relative", bargap: 0.25, showlegend: true, legend, margin: { l: 56, r: 16, t: 40, b: 36 } },
        }), PLOT_CONFIG);
        table && table.refresh(x, ytr.map((t) => ({ label: `${t.name} (${t.type === "bar" ? sfx.trim() : "%"})`, values: t.y })), pp, "Y");
        return;
      }
      hintEl.hidden = true;
      Plotly.react(barEl, barTraces(), baseLayout({
        pct: pp, xaxis: { hoverformat: DF }, ...(C.axis_title ? { yaxis: { title: { text: C.axis_title, font: { size: 12, color: cssVar("--ink-3") } } } } : {}),
        extra: { barmode: "relative", bargap: 0.25, showlegend: true, legend, margin: { l: 56, r: 16, t: 40, b: 36 } },
      }), PLOT_CONFIG);
      chipsEl.replaceChildren(...lineKeys.map((k) => {
        const on = shown.has(k);
        const sw = h("span", { class: "sw" });
        if (on) sw.style.background = lineColor(k);
        return h("button", { class: "chip", type: "button", "aria-pressed": String(on), onclick: () => toggle(k) }, sw, C.lines[k].label);
      }));
      const lt = lineTraces();
      if (lineKeys.length) {
        Plotly.react(lineEl, lt, baseLayout({ pct, xaxis: { hoverformat: DF }, extra: { showlegend: true, legend, margin: { l: 52, r: 16, t: 30, b: 36 } } }), PLOT_CONFIG);
        // The legend and the chips above toggle the same lines.
        if (!lineEl._legendHook) {
          lineEl._legendHook = true;
          lineEl.on("plotly_legendclick", (e) => {
            const name = e.data[e.curveNumber] && e.data[e.curveNumber].name;
            const k = lineKeys.find((q) => C.lines[q].label === name);
            if (k) toggle(k);
            return false;
          });
          lineEl.on("plotly_legenddoubleclick", () => false);
        }
      }
      const idx = visible();
      table && table.refresh(idx.map((i) => C.dates[i]), [
        ...(C.hide_total ? [] : [{ label: `${C.total.label} (${PC ? sfx.trim() : "y/y %"})`, values: idx.map((i) => C.total.values[i]) }]),
        ...C.groups.map((g) => ({ label: `${g.label} (${sfx.trim()})`, values: idx.map((i) => g.values[i]) })),
        ...OV.map((o) => ({ label: `${o.label} (${sfx.trim()})`, values: idx.map((i) => o.values[i]) })),
      ], pp, ind.frequency);
    }

    const latestI = C.dates.length - 1;
    // Summary statistics of the total (see summaryStats): its changes or flows, monthly view only.
    const sumEl = h("p", { class: "summary-line stats-line no-tr", hidden: true });
    let sumItems = [];
    function drawSumStats() {
      const SG = ind.stats && ind.stats.sum_groups;
      if ((C.hide_total && !SG) || state.yearly || state.quarterly) { sumItems = []; statsLine(sumEl, []); return; }
      const tot = SG ? C.dates.map((d, i) => (C.groups.some((g) => g.values[i] === null) ? null : C.groups.reduce((a, g) => a + g.values[i], 0))) : C.total.values;
      // Shares that add up to 100 have no total worth summarizing.
      const tv = tot.filter((v) => v !== null);
      if (PC && tv.length && tv.filter((v) => Math.abs(v - 100) < 5).length > tv.length / 2) { sumItems = []; statsLine(sumEl, []); return; }
      // Contributions in percentage points add up to a percent change.
      const pctTotal = !PC || pp.suffix === " pp";
      const t = pctTotal ? INDEX_TRANSFORMS.yoy : { ...pp, change: false };
      sumItems = summaryStats({ ind, dates: C.dates, y: tot, t, tkey: pctTotal ? "yoy_total" : "level",
        units: pctTotal ? "%" : (ind._units_en || ind.units), start: startDate(ind.last_obs, RANGES[state.range]) });
      const lead = SG ? (ind.stats.label || tr("Total")) : C.total.label;
      statsLine(sumEl, sumItems, !PC ? `${lead}${LANG === "es" ? ", var. i.a." : ", y/y growth"}` : lead);
    }
    const onPNG = () => state.quarterly ? (() => { const qt = quarterlyTraces(); return exportPNG(ind, qt.tr, `${ind.units} · quarterly${qt.open ? " · *quarter in progress" : ""}`, pp, `${ind.id}_quarterly.png`, { barmode: "relative", xcategory: true }); })()
      : state.yearly ? (() => { const yt = yearlyTraces(); return exportPNG(ind, yt.tr, `${ind.units} · yearly${yt.partial ? " · " + yearlyNote(CY.how, yt.partial, CY.note) : ""}`, pp, `${ind.id}_yearly.png`, { barmode: C.style === "area" ? "stack" : "relative", xcategory: true }); })()
      : exportPNG(ind, barTraces(), `${PC ? ind.units : `Contributions to year-over-year ${C.total.label} growth, percentage points`} · latest: ${fP(C.dates[latestI])}`,
      pp, `${ind.id}_contributions.png`, { barmode: "relative", tiles: sumItems });
    const onLinePNG = () => exportPNG({ ...ind, title: C.lines_title || "Components, year-over-year change" }, lineTraces(), `Percent change vs. same ${ind.frequency === "Q" ? "quarter" : "month"} a year earlier · constant 2004 prices`, pct, `${ind.id}_lines_yoy.png`);
    const onCSV = () => {
      if (state.quarterly) {
        const qt = quarterlyTraces();
        return downloadBlob(toCSV(["quarter", ...qt.tr.map((t) => t.name)], qt.x.map((l, i) => [l, ...qt.tr.map((t) => (t.y[i] === null || t.y[i] === undefined ? "" : +t.y[i].toFixed(4)))])), `${ind.id}_quarterly.csv`, "text/csv");
      }
      if (state.yearly) {
        const yt = yearlyTraces();
        return downloadBlob(toCSV(["year", ...yt.tr.map((t) => t.name)], yt.x.map((l, i) => [l, ...yt.tr.map((t) => (t.y[i] === null ? "" : +t.y[i].toFixed(4)))])), `${ind.id}_yearly.csv`, "text/csv");
      }
      const header = PC ? ["date", `${C.total.label} (${sfx.trim()})`, ...C.groups.map((g) => `${g.label} (${sfx.trim()})`), ...OV.map((o) => `${o.label} (${sfx.trim()})`)]
        : ["date", `${C.total.label} y/y %`, ...C.groups.map((g) => `${g.label} contribution (pp)`), ...lineKeys.map((k) => `${C.lines[k].label} y/y %`)];
      const rows = C.dates.map((d, i) => [d, C.total.values[i], ...C.groups.map((g) => g.values[i]), ...(PC ? OV.map((o) => o.values[i]) : lineKeys.map((k) => C.lines[k].values[i]))]
        .map((v, j) => (j === 0 || v === null ? v : +v.toFixed(4))));
      downloadBlob(toCSV(header, rows), `${ind.id}_contributions.csv`, "text/csv");
    };

    // Latest-quarter summary line.
    // Components with no value that month (a part that has ended, like LELIQ) are left out.
    const parts = C.groups.filter((g) => g.values[latestI] !== null && g.values[latestI] !== undefined)
      .map((g) => `${g.label} ${fmtNum(g.values[latestI], pp)}`).join(" · ");
    appendAll(card, 
      h("p", { class: "hint" }, C.hide_total ? `${fP(C.dates[latestI])}: ${parts}` : `${fP(C.dates[latestI])}: ${C.total.label} ${fmtNum(C.total.values[latestI], PC ? pp : pct)}${yoyWord} — ${parts}`),
      h("div", { class: "controls" }, ySeg, h("span", { class: "spacer" }), rSeg),
      sumEl, hintEl, methodLine(ind), barEl,
      lineKeys.length ? chartActions(ind, onPNG, onCSV) : null,
      lineTitleEl,
      lineKeys.length ? chipsEl : null, lineKeys.length ? lineEl : null);
    table = tableView([], [], pp, ind.frequency);
    const onLineCSV = () => {
      const lt = lineTraces(), all = [...new Set(lt.flatMap((t) => t.x))].sort(), maps = lt.map((t) => new Map(t.x.map((d, i) => [d, t.y[i]])));
      downloadBlob(toCSV(["date", ...lt.map((t) => `${t.name} y/y %`)], all.map((d) => [d, ...maps.map((m) => (m.has(d) && m.get(d) !== null ? +m.get(d).toFixed(4) : ""))])), `${ind.id}_lines_yoy.csv`, "text/csv");
    };
    appendAll(card, table, ind.note ? h("p", { class: "chips-note" }, ind.note) : null, lineKeys.length ? footer(ind, onLinePNG, onLineCSV) : footer(ind, onPNG, onCSV));
    card.draw = drawAll;
    // Switch groups (exports / imports / balance) carry the frequency and range across.
    card.getView = () => ({ freq: freqKey(), range: state.range });
    card.setView = (v) => {
      if (v.freq) { setFreq(v.freq); ySeg && ySeg.update(freqKey()); }
      if (v.range && rangeKeys(ind).includes(v.range)) state.range = v.range;
    };
    return card;
  }

  // ---------- last-value labels ----------
  // The latest value of each line. One or two lines: a dashed line at that value across the plot, back to the y-axis,
  // and the value written by the axis in the line's color ("Latest: ..." when there is one line).
  // Labels close together are pushed apart. Bars, bands, survey forecasts and faint context lines
  // get none; more than eight lines, none at all. Returns annotations, each carrying its shape.
  function endLabels(traces, t, log) {
    const lines = new Map();
    traces.forEach((tr) => {
      if (tr.type !== "scatter" || !tr.mode || !tr.mode.includes("lines") || tr.yaxis === "y2" || tr.fill) return;
      if (tr.visible === "legendonly" || tr.visible === false) return;   // hidden from the legend
      if (tr.hoverinfo === "skip" || (tr.line && tr.line.width === 0) || (tr.legendgroup || "").startsWith("rem-")) return;
      if (!tr.name || /not seasonally adjusted|colored by presidency/.test(tr.name) || (tr.opacity && tr.opacity < 0.62)) return;
      let i = (tr.y || []).length - 1;
      while (i >= 0 && (tr.y[i] === null || tr.y[i] === undefined || !Number.isFinite(tr.y[i]))) i--;
      if (i < 0) return;
      const prev = lines.get(tr.name);
      if (!prev || String(tr.x[i]) >= String(prev.x)) lines.set(tr.name, { x: tr.x[i], y: tr.y[i], color: tr.line && tr.line.color, light: tr._light });
    });
    // Three or more lines: the value at each line's end, in its color, so it stays by its line and shows
    // where each one stops; a dashed line for each would clutter the plot and make every value look current.
    if (lines.size >= 3 && lines.size <= 8) {
      const sfx = specOf(t).suffix || "";
      const fmt = (v) => { const d = Math.abs(v) >= 100 ? 0 : Math.abs(v) < 1 ? 2 : 1;
        return v.toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d }) + sfx; };
      const pos = (v) => (log ? Math.log10(Math.max(v, 1e-9)) : v);
      const L = [...lines.values()].map((l) => ({ ...l, p: pos(l.y) })).sort((a, b) => a.p - b.p);
      const span = Math.max(...L.map((l) => l.p)) - Math.min(...L.map((l) => l.p));
      const all = traces.flatMap((tr) => (tr.yaxis === "y2" ? [] : (tr.y || []).filter((v) => v !== null && Number.isFinite(v)).map(pos)));
      const range = Math.max(span, Math.max(...all) - Math.min(...all)) || 1;
      const gap = 0.055 * range;
      for (let k = 1; k < L.length; k++) if (L[k].p - L[k - 1].p < gap) L[k].p = L[k - 1].p + gap;
      return L.map((l) => ({
        x: l.x, y: l.p, xref: "x", yref: "y", xanchor: "left", yanchor: "middle", showarrow: false,
        ax: 0, ay: 0, xshift: 5, yshift: 0, _endLabel: true, _v: l.y,
        text: `<b>${fmt(l.y)}</b>`, font: { size: 11, color: l.color || cssVar("--ink") }, _lightColor: l.light || l.color,
      }));
    }
    // One or two lines. A line that stopped long before the others (a discontinued series) gets none:
    // across the plot its value would read as current.
    const lastX = [...lines.values()].reduce((m, l) => (String(l.x) > m ? String(l.x) : m), "");
    const t0 = /^\d{4}-\d{2}-\d{2}/.test(lastX) ? Date.parse(lastX.slice(0, 10)) : NaN;
    if (Number.isFinite(t0)) {
      const cut = new Date(t0 - 400 * 864e5).toISOString().slice(0, 10);
      for (const [k, l] of lines) if (String(l.x).slice(0, 10) < cut) lines.delete(k);
    }
    if (!lines.size || lines.size > 8) return [];
    const sfx = specOf(t).suffix || "";
    // Decimals by size: two below 1 (0-1 indices such as V-Dem's), one below 100, none above.
    const fmt = (v) => { const d = Math.abs(v) >= 100 ? 0 : Math.abs(v) < 1 ? 2 : 1;
      return v.toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d }) + sfx; };
    // Push labels apart: positions in axis units (log10 on log axes), at least 5% of the span between neighbors.
    const pos = (v) => (log ? Math.log10(Math.max(v, 1e-9)) : v);
    const L = [...lines.values()].map((l) => ({ ...l, p: pos(l.y) })).sort((a, b) => a.p - b.p);
    const span = Math.max(...L.map((l) => l.p)) - Math.min(...L.map((l) => l.p));
    const all = traces.flatMap((tr) => (tr.yaxis === "y2" ? [] : (tr.y || []).filter((v) => v !== null && Number.isFinite(v)).map(pos)));
    const range = Math.max(span, Math.max(...all) - Math.min(...all)) || 1;
    const gap = 0.055 * range;
    for (let k = 1; k < L.length; k++) if (L[k].p - L[k - 1].p < gap) L[k].p = L[k - 1].p + gap;
    const one = L.length === 1;
    return L.map((l) => ({
      xref: "paper", yref: "y", x: 0.005, y: l.p, xanchor: "left", yanchor: "bottom", showarrow: false, _latestLine: true, _v: l.y,
      text: one ? `${LANG === "es" ? "Último" : "Latest"}: ${fmt(l.y)}` : `<b>${fmt(l.y)}</b>`,
      font: { size: one ? 12 : 11, color: one ? cssVar("--ink-2") : l.color || cssVar("--ink") }, _lightColor: one ? "#5A6872" : l.light || l.color,
      _shape: { type: "line", xref: "paper", yref: "y", x0: 0, x1: 1, y0: l.y, y1: l.y, layer: "below",
                line: { color: one ? cssVar("--ink-3") : l.color || cssVar("--ink-3"), width: 1, dash: "dash", _light: one ? "#85909A" : l.light || l.color },
                ...(one ? {} : { opacity: 0.55 }) },
    }));
  }

  const endLabelWidth = (ends) => Math.min(80, 12 + 7 * Math.max(...ends.map((a) => a.text.replace(/<[^>]+>/g, "").length)));

  // ---------- summary statistics ----------
  // Three numbers about the series on screen, chosen by rule from what kind of series it is; a line
  // of text under the controls, and tiles in the PNG. Kinds:
  //   flow   amounts per period that add up (millions of dollars or pesos a month): total over the
  //          range shown, the latest against a year earlier, this year's average against last year's
  //   rate   percentages and changes (inflation, unemployment, y/y growth): the latest, a year
  //          earlier (or the 12-month change of a monthly rate), the average of the current term
  //   level  prices, indices, stocks: the latest, the change over the range shown, the change since
  //          the current term began (bounded scales such as a 0-10 rating: changes in points)
  // A dated break (registry `bands` with break: true, e.g. a debt swap that changed the index)
  // starts totals and changes at the break. A number the data cannot support is left out.
  // Registry `stats`: false hides the line; {ratio: true} adds latest / comparison as "N×".
  const ES_ = () => LANG === "es";
  const L_ = (en, es) => (ES_() ? es : en);
  const nf = (v, d) => Number(v).toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d });
  const autoDigits = (v) => (Math.abs(v) >= 100 ? 0 : Math.abs(v) < 1 && v !== 0 ? 2 : 1);
  const signed = (v, d, sfx = "") => (v > 0 ? "+" : v < 0 ? "−" : "") + nf(Math.abs(v), d) + sfx;
  // Amounts in millions: "US$ 3,070 m", "US$ 56.4 bn" ("US$ 56,4 mil M" in Spanish).
  function moneyFmt(v, cur) {
    const a = Math.abs(v), s = v < 0 ? "−" : "", c = cur === "usd" ? "US$ " : "$ ";
    if (a >= 1e6) return `${s}${c}${nf(a / 1e6, 1)} ${L_("tn", "billones")}`;
    if (a >= 1e4) return `${s}${c}${nf(a / 1e3, 1)} ${L_("bn", "mil M")}`;
    return `${s}${c}${nf(a, 0)} ${L_("m", "M")}`;
  }
  // How to write a value of this card in its units.
  function valueFmt(ind, units, t, ref) {
    const u = (units || "").toLowerCase();
    if (t && t.change) return (v) => fmtNum(v, t).replace(/^-/, "−");
    // Decimals: the card's headline digits, or by the size of the latest value (for all values alike).
    const bounded = /^(rating|index, 0|gini|hhi|times|years)/.test(u);
    const a = Math.abs(ref || 0);
    const d = ind.headline && ind.headline.digits !== undefined && ind.headline.transform !== "yoy" ? ind.headline.digits
      : ref === undefined ? null : bounded ? (a < 10 ? 2 : a < 100 ? 1 : 0) : a >= 100 ? 0 : a >= 10 ? 1 : 2;
    if (/^millions of us dollars/.test(u)) return (v) => moneyFmt(v, "usd");
    if (/^billions of us dollars/.test(u)) return (v) => moneyFmt(v * 1000, "usd");
    if (/^pesos per month/.test(u)) return (v) => `$ ${nf(v, 0)}`;
    if (/^millions of pesos/.test(u)) return (v) => moneyFmt(v, "ars");
    if (/^us dollars/.test(u)) return (v) => `US$ ${nf(v, d !== null ? d : autoDigits(v))}`;
    if (/^basis points/.test(u)) return (v) => `${nf(v, 0)} ${L_("bp", "pb")}`;
    if (/^pesos per us dollar/.test(u)) return (v) => `$ ${nf(v, d !== null ? d : v >= 100 ? 0 : 2)}`;
    if (/^(%|percentage points|probability)/.test(u)) return (v) => (v < 0 ? "−" : "") + nf(Math.abs(v), 1) + (u.startsWith("percentage points") ? " pp" : "%");
    return (v) => (v < 0 ? "−" : "") + nf(Math.abs(v), d !== null ? d : autoDigits(v));
  }
  function statsKind(ind, units, t, tkey) {
    const u = (units || "").toLowerCase();
    if (t && t.change) return "rate";
    if (tkey === "share") return null;
    if (/^(%|percentage points|probability)/.test(u) || ind.measure === "rate") return "rate";
    if (ind.measure === "flow" && /^(millions|billions) of (us dollars|pesos)(, .* prices)?$/.test(u)) return "flow";
    if (/^(rating|index, 0|gini|hhi|times|years)/.test(u)) return "bounded";
    return "level";
  }
  // o: {ind, dates, y, levels, t, tkey, units, start, compare: {label, y}, freq}
  function summaryStats(o) {
    const { ind, dates, y, t } = o;
    const S = ind.stats === undefined ? {} : ind.stats;
    if (S === false || S === "False") return [];
    const freq = o.freq || ind.frequency;
    const kind = S.kind || statsKind(ind, o.units, t, o.tkey);
    if (!kind || !y || !y.length) return [];
    const per = (iso) => fmtPeriod(iso, freq);
    let L = y.length - 1;
    while (L >= 0 && (y[L] === null || y[L] === undefined || !Number.isFinite(y[L]))) L--;
    if (L < 0) return [];
    const fmt = valueFmt(ind, o.units, t, y[L]);
    const ok = (i) => i !== undefined && i >= 0 && y[i] !== null && y[i] !== undefined && Number.isFinite(y[i]);
    // Window start: the range shown, or a later dated break.
    const brk = (ind.bands || []).filter((b) => b.break && b.break !== "False" && b.start <= dates[L]).map((b) => b.start).sort().pop();
    const brkLabel = brk ? (ind.bands.find((b) => b.start === brk).label || "") : "";
    let s0 = o.start ? dates.findIndex((d) => d >= o.start) : 0;
    if (s0 < 0) s0 = 0;
    let fromBreak = false;
    if (brk && dates[s0] < brk) { s0 = dates.findIndex((d) => d >= brk); fromBreak = true; }
    while (s0 < L && !ok(s0)) s0++;
    // A year earlier: the same month or quarter, or for daily data the last day on or before.
    const yearAgo = (i) => {
      if (freq === "D") { const ms = dates.map(isoMs); const j = lastOnOrBefore(ms, isoMs(dates[i]) - 365 * dayMs); return j; }
      return dates.indexOf(addMonths(dates[i], -12));
    };
    const A = yearAgo(L);
    const term = PRESIDENCIES.length && !ind.no_presidency && !ind.plain_level ? PRESIDENCIES.find((p) => !p.end) : null;
    const pct = (a, b) => (a / b - 1) * 100;
    const pctTxt = (a, b) => { const r = a / b; return r >= 10 ? `${nf(r, 0)} ${L_("times", "veces")}` : signed(pct(a, b), Math.abs(pct(a, b)) >= 10 ? 0 : 1, "%"); };
    const cmp = o.compare && ok(L) ? (() => { let j = L; while (j >= 0 && (o.compare.y[j] === null || o.compare.y[j] === undefined)) j--; return j >= 0 && dates[L] && isoMs(dates[L]) - isoMs(dates[j]) < 10 * dayMs ? o.compare.y[j] : null; })() : null;
    const cmpTxt = cmp === null ? "" : `; ${o.compare.label} ${fmt(cmp)}${S.ratio && cmp ? ` (${nf(y[L] / cmp, 1)}×)` : ""}`;
    const items = [];
    if (ind.level_bars) {
      // Surprises (registry `level_bars`): the latest, and the last twelve months' count by sign,
      // average and average size. At one decimal, as the series is built.
      const sv = (v) => `${v > 0.04 ? "+" : v < -0.04 ? "−" : ""}${fx(Math.abs(v), Math.abs(v) < 0.1 && v !== 0 ? 2 : 1)} pp`;
      items.push({ big: sv(y[L]), small: `${L_("in", "en")} ${per(dates[L])}` });
      const w = []; for (let i = L; i >= 0 && w.length < 12; i--) if (ok(i)) w.push(y[i]);
      if (w.length === 12) {
        const up = w.filter((v) => v > 0.05).length, dn = w.filter((v) => v < -0.05).length;
        items.push({ big: L_(`${up} above, ${dn} below`, `${up} arriba, ${dn} abajo`), small: L_(`last 12 months (${12 - up - dn} on the median)`, `últimos 12 meses (${12 - up - dn} en la mediana)`) });
        const m = w.reduce((a, b) => a + b, 0) / 12, ma = w.reduce((a, b) => a + Math.abs(b), 0) / 12;
        items.push({ big: sv(m), small: L_(`average over 12 months; average size ${fx(ma, 2)} pp`, `promedio de 12 meses; tamaño promedio ${fx(ma, 2)} pp`) });
      }
      return items;
    }
    const latest = { big: fmt(y[L]), small: `${L_(freq === "D" ? "on" : "in", freq === "D" ? "el" : "en")} ${per(dates[L])}${cmpTxt}` };
    if (kind === "flow") {
      const ii = []; for (let i = s0; i <= L; i++) if (ok(i)) ii.push(i);
      const cap = freq === "Q" ? 21 : freq === "Y" ? 6 : 61;   // five years
      if (ii.length > cap && freq !== "D") {
        // A long range: the last twelve months (four quarters) against the twelve before.
        const k = freq === "Q" ? 4 : freq === "Y" ? 1 : 12;
        const last = ii.slice(-k), prev = ii.slice(-2 * k, -k);
        if (last.length === k && prev.length === k && dates.indexOf(addMonths(dates[last[0]], -12)) === prev[0]) {
          const s1 = last.reduce((a, i) => a + y[i], 0), s2 = prev.reduce((a, i) => a + y[i], 0);
          const span = freq === "Q" ? L_("last four quarters", "últimos cuatro trimestres") : freq === "Y" ? per(dates[L]) : L_("last 12 months", "últimos 12 meses");
          items.push({ big: fmt(s1), small: L_(`total, ${span} to ${per(dates[L])} (${fmt(s2)} in the ${freq === "Q" ? "four quarters" : "12 months"} before)`, `total, ${span} a ${per(dates[L])} (${fmt(s2)} en ${freq === "Q" ? "los cuatro trimestres" : "los 12 meses"} anteriores)`) });
        }
      } else if (ii.length > 1 && freq !== "D") {
        const tot = ii.reduce((a, i) => a + y[i], 0);
        const n = ii.length, unit = freq === "Q" ? L_(n === 1 ? "quarter" : "quarters", n === 1 ? "trimestre" : "trimestres") : freq === "Y" ? L_(n === 1 ? "year" : "years", n === 1 ? "año" : "años") : L_(n === 1 ? "month" : "months", n === 1 ? "mes" : "meses");
        items.push({ big: fmt(tot), small: fromBreak
          ? L_(`total since ${brkLabel} (${per(dates[ii[0]])} – ${per(dates[L])})`, `total desde ${brkLabel} (${per(dates[ii[0]])} – ${per(dates[L])})`)
          : L_(`total, ${per(dates[ii[0]])} – ${per(dates[L])} (${n} ${unit})`, `total, ${per(dates[ii[0]])} – ${per(dates[L])} (${n} ${unit})`) });
      }
      items.push(ok(A) ? { big: fmt(y[L]), small: `${L_("in", "en")} ${per(dates[L])}, ${L_("vs.", "frente a")} ${fmt(y[A])} ${L_("a year earlier", "un año antes")}${y[L] > 0 && y[A] > 0 ? ` (${pctTxt(y[L], y[A])})` : ""}` } : latest);
      if (freq === "M" || freq === "Q") {
        // This year so far against the same months of last year; early in the year, the last 12 months against the 12 before.
        const yr = dates[L].slice(0, 4), m = Number(dates[L].slice(5, 7));
        const avg = (a, b) => { const v = []; for (let i = 0; i < dates.length; i++) if (dates[i] >= a && dates[i] <= b && ok(i)) v.push(y[i]); return v.length ? { v: v.reduce((p, q) => p + q, 0) / v.length, n: v.length } : null; };
        const word = freq === "Q" ? L_("quarterly", "trimestral") : L_("monthly", "mensual");
        if (m >= 3 || freq === "Q") {
          const a1 = avg(`${yr}-01-01`, dates[L]), a0 = avg(`${+yr - 1}-01-01`, addMonths(dates[L], -12));
          const q = Math.floor((m - 1) / 3) + 1, Qp = L_("Q", "T");
          const span = freq === "Q" ? (q === 4 ? yr : q === 1 ? `${Qp}1 ${yr}` : `${Qp}1–${Qp}${q} ${yr}`) : m === 12 ? yr : `${fmtShortMonth(`${yr}-01-01`).split(" ")[0]}–${fmtShortMonth(dates[L]).split(" ")[0]} ${yr}`;
          if (a1 && a0 && a1.n === a0.n && (!brk || `${+yr - 1}-01-01` >= brk)) items.push({ big: fmt(a1.v), small: L_(`${word} average, ${span} (${fmt(a0.v)} in ${+yr - 1})`, `promedio ${word}, ${span} (${fmt(a0.v)} en ${+yr - 1})`) });
        } else {
          const a1 = avg(addMonths(dates[L], -11), dates[L]), a0 = avg(addMonths(dates[L], -23), addMonths(dates[L], -12));
          if (a1 && a0 && a1.n === 12 && a0.n === 12 && (!brk || addMonths(dates[L], -23) >= brk)) items.push({ big: fmt(a1.v), small: L_(`${word} average, last 12 months (${fmt(a0.v)} in the 12 before)`, `promedio ${word}, últimos 12 meses (${fmt(a0.v)} en los 12 anteriores)`) });
        }
      }
      return items.slice(0, 3);
    }
    if (kind === "rate") {
      items.push(latest);
      const lv = o.levels;
      if ((o.tkey === "mom") && lv && ind.measure !== "rate" && freq !== "D") {
        const yy = transform(dates, lv, "yoy", ind.measure, freq);
        if (yy[L] !== null && yy[L] !== undefined) items.push({ big: fmtNum(yy[L], INDEX_TRANSFORMS.yoy).replace(/^-/, "−"), small: freq === "Q"
          ? L_(`year over year in ${per(dates[L])}`, `interanual en ${per(dates[L])}`) : L_(`over the 12 months to ${per(dates[L])}`, `en los 12 meses a ${per(dates[L])}`) });
      } else if (ok(A) && (!brk || dates[A] >= brk)) {
        const dpp = y[L] - y[A];
        const unit = t && t.change ? (t.suffix || "").trim() === "pp" ? " pp" : " pp" : " pp";
        items.push({ big: fmt(y[A]), small: L_(`a year earlier (${per(dates[A])}); change ${signed(dpp, 1, unit)}`, `un año antes (${per(dates[A])}); variación ${signed(dpp, 1, unit)}`) });
      }
      if (term) {
        const row = termStats(dates, y, false, ind.measure, freq, o.tkey || "level", lv, handoverOf(ind)).find((r) => r.p.id === term.id);
        const w = termWindow(term, freq, handoverOf(ind));
        if (row && row.avg !== null && row.avg !== undefined && (!brk || w.first >= brk)) {
          const geo = isGeometric(o.tkey, ind.measure), ann = isAnnualized(o.tkey, ind.measure);
          const f = ann ? (v) => fmtNum(v, INDEX_TRANSFORMS.yoy).replace(/^-/, "−") : fmt;
          items.push({ big: f(row.avg), small: ann
            ? L_(`a year on average under ${term.short} (annualized since ${per(w.base)})`, `anual en promedio con ${term.short} (anualizado desde ${per(w.base)})`)
            : geo ? L_(`a ${freq === "Q" ? "quarter" : "month"} on average under ${term.short} (geometric, since ${per(row.first)})`, `${freq === "Q" ? "trimestral" : "mensual"} en promedio con ${term.short} (geométrico, desde ${per(row.first)})`)
            : L_(`average under ${term.short}, since ${per(row.first)}`, `promedio con ${term.short}, desde ${freq === "D" ? "el " : ""}${per(row.first)}`) });
        }
      } else {
        const ii = []; for (let i = s0; i <= L; i++) if (ok(i)) ii.push(i);
        if (ii.length > 2) items.push({ big: fmt(ii.reduce((a, i) => a + y[i], 0) / ii.length), small: L_(`average since ${per(dates[ii[0]])}`, `promedio desde ${freq === "D" ? "el " : ""}${per(dates[ii[0]])}`) });
      }
      return items.slice(0, 3);
    }
    // level / bounded
    items.push(latest);
    const chg = (i) => (kind === "bounded" ? signed(y[L] - y[i], Math.abs(y[L]) < 10 ? 2 : Math.abs(y[L]) >= 100 ? 0 : 1) : y[i] > 0 && y[L] > 0 ? pctTxt(y[L], y[i]) : null);
    if (ok(s0) && s0 < L) {
      const c = chg(s0);
      if (c) items.push({ big: c, small: fromBreak
        ? L_(`since ${brkLabel} (${fmt(y[s0])} ${freq === "D" ? "on" : "in"} ${per(dates[s0])})`, `desde ${brkLabel} (${fmt(y[s0])} ${freq === "D" ? "el" : "en"} ${per(dates[s0])})`)
        : L_(`since ${per(dates[s0])} (${fmt(y[s0])})`, `desde ${freq === "D" ? "el " : ""}${per(dates[s0])} (${fmt(y[s0])})`) });
    }
    if (term) {
      const w = termWindow(term, freq, handoverOf(ind));
      let b = dates.indexOf(w.base);
      if (b < 0 && (freq === "D" || freq === "W")) b = lastOnOrBefore(dates.map(isoMs), isoMs(w.base));
      if (freq === "D") while (b > 0 && !ok(b)) b--;   // overlays share one calendar: the last day this series has
      const c = ok(b) && (!brk || dates[b] >= brk) && b < L ? chg(b) : null;
      if (c) items.push({ big: c, small: L_(`since ${term.short} took office (${fmt(y[b])} ${freq === "D" ? "on" : "in"} ${per(dates[b])})`, `desde que asumió ${term.short} (${fmt(y[b])} ${freq === "D" ? "el" : "en"} ${per(dates[b])})`) });
    } else if (ok(A) && (!brk || dates[A] >= brk)) {
      const c = chg(A);
      if (c) items.push({ big: c, small: L_(`over a year (${fmt(y[A])} ${freq === "D" ? "on" : "in"} ${per(dates[A])})`, `en un año (${fmt(y[A])} ${freq === "D" ? "el" : "en"} ${per(dates[A])})`) });
    }
    return items.slice(0, 3);
  }
  // The line of text under the controls.
  function statsLine(el, items, lead) {
    el.replaceChildren(...(lead && items.length ? [h("span", { class: "stat-lead" }, lead + ": ")] : []), ...items.flatMap((it, n) => [...(n ? [h("span", { class: "sep" }, " · ")] : []), h("span", { class: "stat" }, h("b", {}, it.big), " ", it.small)]));
    el.hidden = !items.length;
  }

  // ---------- headline tiles ----------
  // Summary boxes of a card: its headline and any extra `tiles`.
  const tilesOf = (ind, href) => (ind.kind === "country_index" ? [indexTile(ind, href)].filter(Boolean)
    : [ind.headline, ...(ind.tiles || [])].filter(Boolean).map((spec) => tile(ind, href, spec)).filter(Boolean));
  // A cross-country index (one edition): Argentina's score and ranks.
  function indexTile(ind, href) {
    const S = ind.summary;
    if (!S) return null;
    const ord = (n) => (LANG === "es" ? `${n}.º` : n + ([11, 12, 13].includes(n % 100) ? "th" : ({ 1: "st", 2: "nd", 3: "rd" })[n % 10] || "th"));
    return h("a", { class: "tile", href: href || `#ind-${ind.id}` },
      h("div", { class: "tile-label" }, ind.short_title),
      h("div", { class: "tile-value" }, Number(S.score).toLocaleString(LOCALE, { minimumFractionDigits: 2, maximumFractionDigits: 2 })),
      h("div", { class: "tile-sub" }, LANG === "es" ? `${S.year} · puntaje 0 a 10 (Archbridge)` : `${S.year} · score, 0 to 10 (Archbridge)`),
      h("div", { class: "tile-sub" }, LANG === "es" ? `${ord(S.rank)} de ${S.count} países; ${ord(S.region_rank)} de ${S.region_count} en la región`
        : `${ord(S.rank)} of ${S.count} countries; ${ord(S.region_rank)} of ${S.region_count} in the region`));
  }
  function tile(ind, href, spec) {
    const hl = spec || ind.headline;
    const T = tfs(ind);
    const v = ind.variants[hl.variant];
    const series = transform(ind.dates, v.values, hl.transform, ind.measure, ind.frequency);
    const last = lastValid(ind.dates, series);
    if (!last) return null;
    const t = T[hl.transform] || INDEX_TRANSFORMS[hl.transform];
    const isRate = ind.measure === "rate";
    // Second line: y/y of the original series (indices) or of the same series in pp (rates).
    // Second line: y/y of the original series (indices) or of the same series in pp (rates); none when the box is already y/y.
    const yoySrc = hl.transform === "yoy" ? null : isRate ? v : ind.variants[hl.orig || "original"];
    const yoySpec = isRate ? RATE_TRANSFORMS.yoy : INDEX_TRANSFORMS.yoy;
    const yoy = yoySrc ? lastValid(ind.dates, transform(ind.dates, yoySrc.values, "yoy", ind.measure, ind.frequency)) : null;
    // Color: green for an improvement, red for a deterioration (`good`: up, the default; down; none).
    const good = hl.good || "up";
    const dir = good === "none" ? 0 : (good === "down" ? -1 : 1) * Math.sign(Math.round(last.value * 10) / 10);
    // Levels are colored only for rates with an explicit direction (e.g. a fiscal balance: surplus or deficit).
    const cls = good !== "none" && (t.change || (isRate && hl.good)) && dir ? (dir > 0 ? " pos" : " neg") : "";
    const what = hl.sub || (isRate ? (t.change ? t.label : ind.units) : `${hl.transform === "mom" ? tr(ind.frequency === "Q" ? "q/q" : "m/m") : t.label}, ${tr(v.label).toLowerCase()}`);
    return h("a", { class: "tile", href: href || `#ind-${ind.id}` },
      h("div", { class: "tile-label" }, hl.label || ind.short_title),
      h("div", { class: "tile-value" + cls }, hl.digits !== undefined ? Number(last.value).toLocaleString(LOCALE, { minimumFractionDigits: hl.digits, maximumFractionDigits: hl.digits }) : fmtNum(last.value, t)),
      h("div", { class: "tile-sub" }, `${fmtPeriod(last.date, ind.frequency)} · ${what}`),
      yoy ? h("div", { class: "tile-sub" }, isRate ? `${fmtNum(yoy.value, yoySpec)} vs. a year earlier` : `${fmtNum(yoy.value, yoySpec)} y/y (original series, ${fmtPeriod(yoy.date, ind.frequency)})`) : null);
  }

  // ---------- home: summary dashboard (data/dashboard.json, built by pipeline/dashboard.py) ----------
  function dashboardView(D, pageHref) {
    let mode = "mm";
    try { mode = localStorage.getItem("aem-dash-mode") || "mm"; } catch (e) {}
    const wrap = h("section", { class: "dash", "aria-label": "Summary of the latest data" });
    const MON = (iso) => new Date(iso + "T00:00:00Z").toLocaleString(LOCALE, { month: "short", timeZone: "UTC" });
    const YR = (iso) => iso.slice(2, 4);
    const QN = (iso) => `${LANG === "es" ? "T" : "Q"}${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1}`;
    const nf = (v, d) => Number(v).toLocaleString(LOCALE, { minimumFractionDigits: d, maximumFractionDigits: d });
    const signed = (v, d) => { const r = Number(v.toFixed(d)); return `${r > 0 ? "+" : r < 0 ? "−" : ""}${nf(Math.abs(r), d)}`; };
    const isPctUnit = (u) => /^%/.test(u.trim());
    function fmtChange(r, kind, v) {
      if (kind === "pct") return `${signed(v, 1)}%`;
      if (isPctUnit(r.unit)) return `${signed(v, 1)} pp`;
      if (/bn/.test(r.unit)) return signed(v, 1);
      return signed(v, Math.abs(v) < 10 ? 1 : 0);
    }
    function fmtLevel(r) {
      if (/\(index\)/.test(r.unit)) return "";
      const d = Math.abs(r.level) >= 1000 ? 0 : Math.abs(r.level) >= 100 ? 0 : 1;
      return `${nf(r.level, d)}${r.unit}`;
    }
    // Cell color from the signed z-score: green better than usual, red worse, grey unusual with no direction.
    function cellStyle(r, z) {
      if (z === null || z === undefined || Math.abs(z) < 0.5) return "";
      const a = (0.12 + 0.5 * Math.min(1, (Math.abs(z) - 0.5) / 2.5)).toFixed(2);
      const v = r.good === "none" ? "--ink-3" : z > 0 ? "--pos" : "--neg";
      return `background:${alpha(cssVar(v), a)}`;
    }
    function spark(r) {
      const ys = r.spark; if (!ys || ys.length < 2) return h("span");
      const W = 90, H = 24, lo = Math.min(...ys), hi = Math.max(...ys), sp = hi - lo || 1;
      const pts = ys.map((y, i) => `${(i / (ys.length - 1) * W).toFixed(1)},${(H - 2 - (y - lo) / sp * (H - 4)).toFixed(1)}`).join(" ");
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("width", W); svg.setAttribute("height", H); svg.setAttribute("aria-hidden", "true");
      const pl = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      pl.setAttribute("points", pts); pl.setAttribute("fill", "none"); pl.setAttribute("stroke", "currentColor"); pl.setAttribute("stroke-width", "1.5");
      svg.append(pl);
      return svg;
    }
    const seg = segmented([["mm", "Month on month (s.a.)"], ["yy", "12-month change"]], mode, (k) => {
      mode = k; seg.update(k); try { localStorage.setItem("aem-dash-mode", k); } catch (e) {} render();
    }, "Change shown");
    const tableWrap = h("div", { class: "dash-scroll" });
    const foot = h("p", { class: "dash-foot" });

    function render() {
      const cols = D.columns;
      const partial = D.rows.find((r) => r.partial);
      const head = h("tr", {}, h("th", { class: "dash-name", scope: "col" }, "Indicator"),
        cols.map((c, i) => h("th", { scope: "col" }, `${MON(c)} ${YR(c)}`, partial && i === cols.length - 1 ? "*" : "")),
        h("th", { scope: "col", class: "dash-level" }, "Latest"), h("th", { scope: "col" }, "3 years"));
      const body = [];
      let group = null, anyFb = false;
      for (const r of D.rows) {
        // The group name sits in a sticky span so it stays in view when the table is scrolled sideways (phones).
        if (r.group !== group) { group = r.group; body.push(h("tr", { class: "dash-group" }, h("th", { colspan: cols.length + 3, scope: "colgroup" }, h("span", {}, group)))); }
        const fb = mode === "mm" && !r.mm && !!r.yy;   // no s.a. series: the 12-month change stands in
        const V = fb ? r.yy : r[mode];
        if (fb) anyFb = true;
        const label = h("a", { href: pageHref(r.topic, `ind-${r.ind}`) }, r.label);
        const marks = [mode === "mm" && r.mm_nsa ? h("sup", { title: "Not seasonally adjusted" }, "†") : null,
          fb ? h("sup", { title: "No seasonally adjusted series: 12-month change shown" }, "‡") : null,
          r.real ? h("span", { class: "dash-tag" }, "real") : null,
          r.status !== "ok" ? h("span", { class: "dash-tag warn", title: r.status === "stale" ? "No new data for longer than usual" : "Last update failed; showing the last good data" }, r.status) : null];
        const cells = cols.map((c) => {
          if (!V) return h("td", { class: "na", title: "No seasonally adjusted series: see the 12-month view" }, "n/a");
          const x = V.values[c];
          if (!x) return h("td", { class: "empty" }, "");
          const [v, z] = x;
          const tip = `${r.label}, ${r.freq === "Q" ? QN(c) + " " + c.slice(0, 4) : MON(c) + " " + c.slice(0, 4)}: ${fmtChange(r, V.kind, v)}` +
            (z === null ? "" : ` · ${Math.abs(z) < 0.5 ? "a usual move" : `${z > 0 ? (r.good === "none" ? "higher" : "better") : (r.good === "none" ? "lower" : "worse")} than usual (${fx(Math.abs(z), 1)} s.d.)`} for this series`);
          return h("td", { class: fb ? "dash-fb" : null, style: cellStyle(r, z), title: tip }, fmtChange(r, V.kind, v), r.freq === "Q" ? h("span", { class: "dash-q" }, QN(c)) : null);
        });
        const lvlDate = r.freq === "Q" ? `${QN(r.level_date)} ${r.level_date.slice(0, 4)}` : `${MON(r.level_date)} ${r.level_date.slice(0, 4)}`;
        // Latest: the level when the series has one (reserves, rates), otherwise the latest change in
        // the view shown, so every row has a number even where the month columns are off screen.
        const lastCol = V ? [...cols].reverse().find((c) => V.values[c]) : null;
        const lvl = fmtLevel(r);
        const latestMain = lvl || (lastCol ? fmtChange(r, V.kind, V.values[lastCol][0]) : "");
        const latestDate = lvl || !lastCol ? lvlDate
          : (r.freq === "Q" ? `${QN(lastCol)} ${lastCol.slice(0, 4)}` : `${MON(lastCol)} ${lastCol.slice(0, 4)}`) + " · " + tr(mode === "mm" && !fb ? (r.freq === "Q" ? "q/q" : "m/m") : "y/y");
        body.push(h("tr", {}, h("th", { class: "dash-name", scope: "row" }, label, ...marks), cells,
          h("td", { class: "dash-level" }, h("span", { class: "dash-latest" }, latestMain), h("span", { class: "dash-date" }, latestDate)),
          h("td", { class: "dash-spark" }, spark(r))));
      }
      tableWrap.replaceChildren(h("table", { class: "dash-table" }, h("thead", {}, head), h("tbody", {}, body)));
      // On narrow screens open on the latest months (the indicator names stay pinned on the left).
      requestAnimationFrame(() => { tableWrap.scrollLeft = tableWrap.scrollWidth; });
      foot.replaceChildren(
        mode === "mm" ? "Month on month on seasonally adjusted series (quarter on quarter for quarterly data, in the quarter's last month); † not seasonally adjusted, read with care. " : "",
        mode === "mm" && anyFb ? "‡ No seasonally adjusted series: the 12-month change is shown, in italics. " : "",
        mode === "mm" ? ""
          : "Change over twelve months (four quarters) on the original series. ",
        "Changes in rates are in percentage points; reserves in US$ billions. Color: how unusual the change is against the same change over the previous ",
        `${D.history_years} years — green better than usual, red worse, grey large with no better or worse direction (e.g. the exchange rate); no color, a usual move. `,
        partial ? `*${MON(D.columns[D.columns.length - 1])}: daily series averaged to ${fmtDay(partial.partial)}. ` : "",
        "Click a name for its chart.");
    }
    render();
    appendAll(wrap, h("div", { class: "dash-head" }, h("h2", {}, "The latest data at a glance"), seg), tableWrap, foot);
    return wrap;
  }

  // ---------- home: what's new and what's coming (data/updates.json) ----------
  // Today's date in Buenos Aires (YYYY-MM-DD): official releases follow the Argentine calendar.
  const baToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const relPeriod = (iso, f) => (f === "Q" ? fmtPeriod(iso.slice(0, 7) + "-01", "Q") : f === "S" ? fmtPeriod(iso.slice(0, 7) + "-01", "S") : fmtMonth(iso.slice(0, 7) + "-01"));
  const relName = (r, pageHref) => (r.indicators.length
    ? h("a", { href: pageHref(r.indicators[0].topic, `ind-${r.indicators[0].id}`), title: r.name }, shortRelease(r.name))
    : h("span", { title: r.name }, shortRelease(r.name)));

  // "Today's releases": shown above the dashboard only on days with a scheduled release.
  function todayStrip(U, pageHref) {
    const today = baToday();
    const due = U.ahead.filter((r) => r.date === today);
    if (!due.length) return null;
    const seenToday = new Set(U.recent.filter((r) => r.seen === today).map((r) => r.id));
    const label = new Date(today + "T12:00:00Z").toLocaleDateString(LOCALE, { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
    return h("section", { class: "today-strip", "aria-label": "Today's releases" },
      h("div", { class: "today-head" }, h("span", { class: "today-kicker" }, "Today's releases"), h("span", { class: "today-date" }, label)),
      h("ul", { class: "today-list" }, due.map((r) => {
        const out = r.in_monitor || r.indicators.some((i) => seenToday.has(i.id));
        return h("li", {},
          h("span", { class: "today-pub" }, r.publisher || "INDEC"),
          relName(r, pageHref),
          h("span", { class: "tl-sub" }, ` · ${relPeriod(r.period, r.frequency)}`),
          out ? h("span", { class: "fresh-tag ok", title: "The new figures are already on the Monitor." }, "On the Monitor")
            : h("span", { class: "fresh-tag due", title: "Scheduled for today. The Monitor checks every source twice a day and adds the new figures once they are out." }, "Due today"));
      })));
  }

  function timelineView(U, pageHref) {
    const day = (iso) => new Date(iso + "T12:00:00Z").toLocaleDateString(LOCALE, { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
    const today = baToday();
    const recent = U.recent.length ? h("ul", { class: "tl-list" }, U.recent.map((r) => h("li", {},
      h("span", { class: "tl-date" }, day(r.seen)),
      h("a", { href: pageHref(r.topic, `ind-${r.id}`) }, r.title), h("span", { class: "tl-sub" }, ` · ${relPeriod(r.period, r.frequency)}`))))
      : h("p", { class: "tl-none" }, "No new monthly or quarterly releases in the last three weeks.");
    const next = U.ahead.filter((r) => r.date > today);
    const ahead = next.length ? h("ul", { class: "tl-list" }, next.map((r) => h("li", {},
      h("span", { class: "tl-date" }, day(r.date)),
      h("span", { class: "tl-pub" }, r.publisher || "INDEC"),
      relName(r, pageHref),
      h("span", { class: "tl-sub" }, ` · ${relPeriod(r.period, r.frequency)}`))))
      : h("p", { class: "tl-none" }, "No scheduled releases in the next three weeks.");
    return h("section", { class: "timeline", "aria-label": "Recent and upcoming releases" },
      h("div", {}, h("h3", {}, "New data"), recent),
      h("div", {}, h("h3", {}, "Coming up"), ahead,
        h("p", { class: "tl-more" }, h("a", { href: `${ROOT}calendar/` }, "Full release calendar →"))));
  }
  // "Índice de precios al consumidor (IPC)" -> "CPI"; other names keep their acronym or a short form.
  function shortRelease(name) {
    const MAP = { IPC: "Consumer prices (CPI)", EMAE: "Economic activity (EMAE)", "IPI manufacturero": "Industrial production (IPI)", UCII: "Capacity utilization",
      SIPM: "Wholesale prices", ICA: "International trade", "PIB trimestral": "GDP" };
    const m = /\(([^)]+)\)\s*$/.exec(name || "");
    if (m && MAP[m[1]]) return MAP[m[1]];
    if (/construcci/i.test(name)) return "Construction (ISAC)";
    if (/salarios/i.test(name)) return "Wages (INDEC index)";
    if (/pobreza/i.test(name)) return "Poverty and indigence";
    if (/Balanza de pagos/i.test(name)) return "Balance of payments";
    if (/Mercado de trabajo/i.test(name)) return "Labor market (EPH)";
    if (/generaci/i.test(name)) return "Labor share of income";
    if (/distribuci/i.test(name)) return "Income distribution (EPH)";
    if (/Expectativas de Mercado/i.test(name)) return "Market expectations survey (REM)";
    if (/Informe sobre Bancos/i.test(name)) return "Banking report";
    if (/Mercado de Cambios/i.test(name)) return "FX market and balance cambiario";
    return name;
  }

  // Count downloads, shares and embeds as events when analytics (GoatCounter) is on; nothing otherwise.
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".card-foot .btn, .dash .seg button");
    if (!b || !window.goatcounter || !window.goatcounter.count) return;
    const card = b.closest(".card");
    window.goatcounter.count({ path: `${b.textContent.trim().toLowerCase().replace(/\s+/g, "-")}${card ? "/" + card.id.replace(/^ind-/, "") : ""}`, title: b.textContent.trim(), event: true });
  });

  // Chart texts: replace every string in a card's data that has a translation
  // (titles, descriptions, notes, series and group labels, units, sources).
  function localize(obj) {
    if (!I18N || !I18N.content) return obj;
    const C = { ...I18N.ui, ...I18N.content };
    // Fields that hold keys, codes or data, never text.
    const SKIP = new Set(["id", "source_id", "values", "dates", "key", "kind", "topic", "measure", "frequency", "variant", "transform", "range",
      "default", "headline", "emphasis", "muted", "overlay_default", "composition", "anchor", "slug", "sign", "color", "style", "file", "path",
      "source", "status", "party", "status_id", "role", "ranges", "transforms", "bar_transforms", "bar_transform", "of", "rem", "freq", "good", "ind", "unit",
      "line_styles", "ratio", "group", "sum_groups", "timing", "handover_incoming"]);
    // Summary boxes: only their label and subtitle are text.
    const box = (b) => { if (b && typeof b === "object") for (const f of ["label", "sub"]) if (typeof b[f] === "string") b[f] = walk(b[f]); return b; };
    const walk = (x) => {
      if (typeof x === "string") { const k = x.trim(); return C[k] !== undefined ? C[k] : C[k.split(/\s+/).join(" ")] !== undefined ? C[k.split(/\s+/).join(" ")] : x; }
      if (Array.isArray(x)) return x.length > 400 ? x : x.map(walk);   // long arrays are data, not text
      if (x && typeof x === "object") {
        if (typeof x.units === "string" && x._units_en === undefined) x._units_en = x.units;   // the summary statistics read the English units
        for (const key of Object.keys(x)) {
          if (key === "_units_en") continue;
          if (key === "headline" || key === "tiles") { x[key] = Array.isArray(x[key]) ? x[key].map(box) : box(x[key]); continue; }
          if (SKIP.has(key)) continue;
          x[key] = key === "component_noun" && typeof x[key] === "string" ? ((I18N.nouns || {})[x[key]] || x[key]) : walk(x[key]);
        }
        return x;
      }
      return x;
    };
    return walk(obj);
  }

  // ---------- Spanish pages: translate the interface as it renders ----------
  // Text nodes and labels are translated when they enter the page (exact strings, then
  // patterns); charts are translated as they are drawn (trace names, hover text,
  // annotations), with Spanish number separators and month names.
  function installTranslation() {
    const ATTRS = ["title", "aria-label", "placeholder"];
    const skip = (n) => n.closest && n.closest("svg, script, style, textarea, code, .no-tr");
    const doText = (t) => { const v = t.nodeValue; if (v && /[A-Za-z]/.test(v)) { const x = tr(v); if (x !== v) t.nodeValue = x; } };
    const doEl = (el) => {
      if (el.nodeType !== 1 || skip(el)) return;
      for (const a of ATTRS) if (el.hasAttribute(a)) { const v = el.getAttribute(a), x = tr(v); if (x !== v) el.setAttribute(a, x); }
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
        acceptNode: (n) => (n.nodeType === 1 && n.matches("svg, script, style, textarea, code, .no-tr") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      for (let n = w.nextNode(); n; n = w.nextNode()) {
        if (n.nodeType === 3) doText(n);
        else for (const a of ATTRS) if (n.hasAttribute(a)) { const v = n.getAttribute(a), x = tr(v); if (x !== v) n.setAttribute(a, x); }
      }
    };
    doEl(document.body);
    new MutationObserver((recs) => {
      for (const r of recs) {
        if (r.type === "characterData") { if (!skip(r.target.parentElement || document.body)) doText(r.target); }
        else if (r.type === "attributes") { if (ATTRS.includes(r.attributeName)) { const v = r.target.getAttribute(r.attributeName), x = tr(v); if (v && x !== v && !skip(r.target)) r.target.setAttribute(r.attributeName, x); } }
        else r.addedNodes.forEach((n) => (n.nodeType === 3 ? (!skip(n.parentElement || document.body) && doText(n)) : doEl(n)));
      }
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    // Charts.
    const hov = I18N.hover || [];
    const trHover = (t) => {
      if (typeof t !== "string") return t;
      let o = t.replace(/Q%q/g, "T%q").replace(/<extra>([^<%]*)<\/extra>/g, (m, x) => `<extra>${tr(x)}</extra>`);
      for (const [a, b] of hov) o = o.split(a).join(b);
      return o;
    };
    const trTrace = (t) => ({ ...t, ...(t.name ? { name: tr(t.name) } : {}), ...(t.hovertemplate ? { hovertemplate: trHover(t.hovertemplate) } : {}),
      ...(Array.isArray(t.text) ? { text: t.text.map((x) => tr(x)) } : typeof t.text === "string" ? { text: tr(t.text) } : {}) });
    const trAxis = (a) => (a && a.title ? { ...a, title: typeof a.title === "string" ? tr(a.title) : { ...a.title, text: tr(a.title.text) } } : a);
    const trLayout = (l) => {
      if (!l) return l;
      const o = { ...l, separators: ",.", ...(l.annotations ? { annotations: l.annotations.map((a) => ({ ...a, text: tr(a.text) })) } : {}) };
      for (const k of Object.keys(o)) if (/^[xy]axis\d*$/.test(k)) o[k] = trAxis(o[k]);
      if (o.title && o.title.text) o.title = { ...o.title, text: o.title.text.replace(/>([^<>]+)</g, (m, x) => `>${tr(x)}<`) };
      return o;
    };
    const cfg = (c) => ({ ...(c || {}), locale: "es" });
    if (!window.Plotly) return;
    window.Plotly.register({ moduleType: "locale", name: "es", dictionary: { "Zoom in": "Ampliar", "Zoom out": "Reducir", "Pan": "Desplazar", "Zoom": "Zoom",
      "Reset axes": "Restablecer ejes", "Autoscale": "Escala automática", "Download plot as a png": "Descargar como PNG", "Double-click to zoom back out": "Doble clic para volver" },
      format: { days: ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"], shortDays: ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"],
        months: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
        shortMonths: ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"], date: "%d/%m/%Y", decimal: ",", thousands: "." } });
    for (const f of ["react", "newPlot"]) {
      const orig = window.Plotly[f].bind(window.Plotly);
      window.Plotly[f] = (el, data, layout, config) => orig(el, (data || []).map(trTrace), trLayout(layout), cfg(config));
    }
    const toImg = window.Plotly.toImage.bind(window.Plotly);
    window.Plotly.toImage = (fig, opts) => toImg({ ...fig, data: (fig.data || []).map(trTrace), layout: trLayout(fig.layout), config: cfg(fig.config) }, opts);
  }

  // ---------- page ----------
  async function main() {
    const topicsEl = $("#topics");
    let manifest;
    try {
      manifest = await getJSON(DATA + "manifest.json");
      for (const m of manifest.indicators) IND_META.set(m.id, { frequency: m.frequency, units: m.units });
    } catch (e) {
      topicsEl.replaceChildren(h("div", { class: "error-box" }, "Data could not be loaded. Please try again later."));
      console.error(e);
      return;
    }

    if (LANG === "es") {
      try {
        I18N = await getJSON(`${DATA}i18n/es.json`);
        I18N._patterns = (I18N.patterns || []).map(([re, out]) => [new RegExp(`^${re}$`), out]);
        // Page and group names in the menu and on the home page.
        for (const t of manifest.topics) Object.assign(t, (I18N.topics || {})[t.id] || {});
        localize(manifest.indicators);
        installTranslation();
      } catch (e) { console.error("translations not loaded", e); }
    }
    PRESIDENCIES = manifest.presidencies || [];
    PARTY_COLORS = manifest.party_colors || {};
    const site = manifest.site || {};
    if (site.publisher_url) {
      const sub = $("#subscribe"); sub.href = site.publisher_url; sub.hidden = false;
      $("#eo-link").href = site.publisher_url;
    }
    if (site.repo_url) $("#repo-link").href = site.repo_url;
    // The language switch keeps the chart anchor (#ind-…), so a chart link survives the change of language.
    const ls = document.querySelector(".lang-switch");
    if (ls) { const base = ls.getAttribute("href").split("#")[0]; const sync = () => { ls.href = base + location.hash; }; sync(); window.addEventListener("hashchange", sync); }
    const built = new Date(manifest.built_at);
    $("#build-meta").textContent = `Last data check: ${built.toLocaleString(LOCALE, { dateStyle: "medium", timeStyle: "short", timeZone: "America/Argentina/Buenos_Aires" })} (${LANG === "es" ? "hora de Buenos Aires" : "Buenos Aires time"})`;

    const topicOf = new Map(manifest.indicators.map((m) => [m.id, m.topic]));
    const slugOf = new Map(manifest.topics.map((t) => [t.id, t.slug]));
    const pageHref = (topicId, anchor) => `${ROOT}${slugOf.get(topicId)}/${anchor ? "#" + anchor : ""}`;

    // Links shared before the site had one page per topic (…/#ind-emae,
    // …/#topic-real_sector) land on the home page: send them on.
    if (PAGE === "home") {
      const m = location.hash.match(/^#(ind|topic)-(.+)$/);
      const oldId = (id) => (manifest.topics.find((t) => (t.old_ids || []).includes(id)) || {}).id || id;
      const topicId = m && (m[1] === "ind" ? topicOf.get(m[2]) : oldId(m[2]));
      if (topicId && slugOf.has(topicId)) { location.replace(pageHref(topicId, m[1] === "ind" ? `ind-${m[2]}` : "")); return; }
    }

    buildNav($("#nav"), manifest, pageHref);
    setupSearch(manifest, pageHref);

    // Charts are redrawn on a theme change (set once the page has charts).
    let redraw = () => redrawAll();
    $("#theme-toggle").addEventListener("click", () => {
      const next = isDark() ? "light" : "dark";
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem("aem-theme", next); } catch (e) {}
      redraw();
    });
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { if (!document.documentElement.dataset.theme) redraw(); });

    // Share this page: the phone's share sheet where there is one, else a small menu.
    const shareBtn = $("#site-share");
    if (shareBtn) shareBtn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const url = (document.querySelector('link[rel="canonical"]') || {}).href || location.href.split(/[?#]/)[0];
      const title = document.title;
      if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title, url }); return; } catch (e) { return; } }
      const old = document.getElementById("share-menu");
      if (old) { old.remove(); return; }
      const u = encodeURIComponent(url), t = encodeURIComponent(title);
      const item = (label, href) => h("a", { role: "menuitem", href, target: "_blank", rel: "noopener" }, label);
      const copy = h("button", { role: "menuitem", type: "button" }, tr("Copy link"));
      copy.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(url); copy.textContent = tr("Link copied"); } catch (e) { window.prompt("", url); }
        setTimeout(() => menu.remove(), 1200);
      });
      const menu = h("div", { class: "share-menu", id: "share-menu", role: "menu" },
        item("X", `https://x.com/intent/post?text=${t}&url=${u}`),
        item("LinkedIn", `https://www.linkedin.com/sharing/share-offsite/?url=${u}`),
        item("WhatsApp", `https://wa.me/?text=${t}%20${u}`),
        item(tr("Email"), `mailto:?subject=${t}&body=${u}`),
        copy);
      shareBtn.parentElement.append(menu);
      const r = shareBtn.getBoundingClientRect(), pr = shareBtn.parentElement.getBoundingClientRect();
      menu.style.left = `${Math.max(0, r.left - pr.left + r.width - 180)}px`;
      const close = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener("click", close); } };
      document.addEventListener("click", close);
      document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { menu.remove(); document.removeEventListener("keydown", esc); } });
    });

    const topicsEl2 = $("#topics");
    if (PAGE === "methodology" || PAGE === "about" || PAGE === "calendar" || PAGE === "download") return;   // static pages: nothing to load
    if (PAGE === "home") {
      // Home: the summary dashboard, then one card per topic.
      let dash = null;
      try { dash = localize(await getJSON(`${DATA}dashboard.json`)); } catch (e) { console.error(e); }
      let upd = null;
      try { upd = localize(await getJSON(`${DATA}updates.json`)); } catch (e) { console.error(e); }
      if (dash && dash.rows.length) { $("#tiles").className = "dash-host"; $("#tiles").replaceChildren(dashboardView(dash, pageHref)); }
      if (upd) {
        $("#tiles").after(timelineView(upd, pageHref));
        const strip = todayStrip(upd, pageHref);
        if (strip) $("#tiles").before(strip);
      }
      else {
        const heads = await Promise.all(manifest.indicators.filter((m) => m.headline)
          .map((m) => getJSON(`${DATA}${m.id}.json`).catch((e) => { console.error(e); return null; })));
        $("#tiles").replaceChildren(...heads.filter(Boolean).flatMap((ind) => tilesOf(ind, pageHref(ind.topic, `ind-${ind.id}`))));
      }
      redraw = () => { if (dash && dash.rows.length) $("#tiles").replaceChildren(dashboardView(dash, pageHref)); };
      topicsEl2.replaceChildren(h("h2", { class: "home-sub" }, "Dashboards"), h("div", { class: "topic-grid" }, manifest.topics.map((t) => {
        const list = manifest.indicators.filter((m) => m.topic === t.id || (m.also_on || []).includes(t.id));
        if (!list.length) return null;
        return h("a", { class: "topic-card", href: pageHref(t.id) },
          h("h2", {}, t.title), h("p", {}, t.description || ""),
          h("p", { class: "topic-list" }, list.map((m) => m.short_title).join(" · ")));
      })));
      return;
    }

    if (PAGE === "embed") {
      // One card, for an iframe on another site: /embed/?id=<card>[&theme=light|dark]
      const q = new URLSearchParams(location.search), id = RETIRED[q.get("id")] || q.get("id");
      if (q.get("theme") === "light" || q.get("theme") === "dark") document.documentElement.dataset.theme = q.get("theme");
      const meta = manifest.indicators.find((m) => m.id === id);
      if (!meta) { topicsEl2.replaceChildren(h("div", { class: "error-box" }, "Chart not found.")); return; }
      let ind;
      try { ind = localize(await getJSON(`${DATA}${id}.json`)); } catch (e) { topicsEl2.replaceChildren(h("div", { class: "error-box" }, "Data could not be loaded.")); return; }
      const card = makeCard(ind);
      const full = new URL(pageHref(meta.topic, `ind-${id}`), location.href).href;
      card.append(h("p", { class: "embed-credit" }, h("a", { href: full, target: "_blank", rel: "noopener" }, "Argentina Economic Monitor"), " · Economic Order · ",
        h("a", { href: full, target: "_blank", rel: "noopener" }, "Full chart and data ↗")));
      topicsEl2.replaceChildren(h("div", { class: "cards" }, card));
      startDrawing();
      // Tell a parent page our height, for auto-resizing iframes.
      const post = () => { try { parent.postMessage({ aem: "height", id, height: document.documentElement.scrollHeight }, "*"); } catch (e) {} };
      new ResizeObserver(post).observe(document.body); post();
      return;
    }

    const topic = manifest.topics.find((t) => t.id === PAGE);
    // A link to a card merged into another: point it at the card that replaced it.
    const oldId = (location.hash.match(/^#ind-([\w-]+)/) || [])[1];
    if (oldId && RETIRED[oldId]) history.replaceState(null, "", `#ind-${RETIRED[oldId]}`);
    // A link to a card that has moved to another page (e.g. /prices/#ind-cpi_long): go there.
    const movedTo = () => {
      const hashId = (location.hash.match(/^#ind-([\w-]+)/) || [])[1];
      const m = hashId && manifest.indicators.find((x) => x.id === hashId && x.topic !== PAGE && !(x.also_on || []).includes(PAGE));
      if (m) location.replace(pageHref(m.topic, `ind-${m.id}`));
      return !!m;
    };
    window.addEventListener("hashchange", movedTo);
    if (movedTo()) return;
    // The page's own cards, then cards from other pages shown here too (also_on), in menu order.
    const order = new Map(manifest.topics.map((t, i) => [t.id, i]));
    const guests = manifest.indicators.filter((m) => m.topic !== PAGE && (m.also_on || []).includes(PAGE))
      .map((m, i) => [m, i]).sort((a, b) => order.get(a[0].topic) - order.get(b[0].topic) || a[1] - b[1]).map((x) => x[0]);
    const own = manifest.indicators.filter((m) => m.topic === PAGE);
    const list = [...own, ...guests];
    if (!topic || !list.length) { topicsEl2.replaceChildren(h("div", { class: "error-box" }, "Nothing to show on this page yet.")); return; }
    const inds = (await Promise.all(list.map((m) => getJSON(`${DATA}${m.id}.json`).then(localize).catch((e) => { console.error(e); return null; })))).filter(Boolean);

    // Registry order; panels and cards flagged `wide` span the full row.
    const cards = h("div", { class: "cards" }, inds.flatMap((x) => [x.heading ? h("h2", { class: "cards-heading", id: `sec-${x.heading.toLowerCase().replace(/[^a-z]+/g, "-")}` }, tr(x.heading)) : null, makeCard(x)].filter(Boolean)));
    linkSwitchGroups(cards, inds);
    // A pointer to cards that moved to another page.
    const SA = topic.see_also;
    const pointer = SA ? h("p", { class: "page-pointer" }, tr(SA.text), " ", h("a", { href: pageHref(SA.page) }, `${tr((manifest.topics.find((t) => t.id === SA.page) || {}).title || "")} →`)) : null;
    topicsEl2.replaceChildren(h("section", { class: "topic", id: `topic-${topic.id}` }, cards, pointer));
    addEmbedButtons(cards, topic);
    $("#tiles").replaceChildren(...inds.filter((i) => i.topic === PAGE).flatMap((i) => tilesOf(i)));
    const sn = $("#section-nav");
    sn.replaceChildren(...inds.filter((i) => !i.switch || inds.find((j) => j.switch && j.switch.group === i.switch.group) === i).map((i) => h("a", { href: `#ind-${i.id}` }, i.short_title)));
    sn.hidden = false;
    startDrawing();
  }

  // Cards with the same `switch.group` (e.g. exports, imports and the balance by partner) take
  // one place on the page: a switch at the top of each shows one and hides the others.
  function linkSwitchGroups(container, inds) {
    const groups = new Map();
    inds.forEach((ind) => { if (ind.switch && ind.switch.group) { if (!groups.has(ind.switch.group)) groups.set(ind.switch.group, []); groups.get(ind.switch.group).push(ind); } });
    for (const members of groups.values()) {
      const els = members.map((m) => container.querySelector(`#ind-${CSS.escape(m.id)}`)).filter(Boolean);
      if (els.length < 2) continue;
      let ready = false;
      const show = (id) => {
        const from = ready ? els.find((e) => !e.hidden && e.id !== `ind-${id}`) : null;
        ready = true;
        els.forEach((el) => { el.hidden = el.id !== `ind-${id}`; });
        const el = els.find((e) => e.id === `ind-${id}`);
        if (from && from.getView && el && el.setView) el.setView(from.getView());
        segs.forEach((sg) => sg.update(id));
        if (el && el.draw) requestAnimationFrame(() => el.draw());
      };
      const segs = els.map((el) => {
        const sg = members.every((m) => m.switch.dims) ? dimSwitch(members, (k) => show(k))
          : members.length > 4 ? switchSelect(members, (k) => show(k)) : segmented(members.map((m) => [m.id, m.switch.label]), members[0].id, (k) => show(k), "View");
        sg.classList.add("card-switch");
        el.querySelector(".desc").after(sg);
        return sg;
      });
      // Later members follow the first one on the page.
      els.slice(1).forEach((el) => els[0].after(el));
      const fromHash = members.find((m) => location.hash === `#ind-${m.id}`);
      show((fromHash || members[0]).id);
    }
  }

  // A switch over two or more dimensions (`switch.dims`, e.g. {Population: Persons, Line: Poverty}):
  // one row of buttons per dimension; a click keeps the other dimensions and changes that one.
  function dimSwitch(members, onChange) {
    const keys = Object.keys(members[0].switch.dims);
    const vals = (k) => [...new Set(members.map((m) => m.switch.dims[k]))];
    let cur = members[0];
    const rows = keys.map((k) => {
      const sg = segmented(vals(k).map((v) => [v, tr(v)]), cur.switch.dims[k], (v) => {
        const want = { ...cur.switch.dims, [k]: v };
        const m = members.find((q) => keys.every((d) => q.switch.dims[d] === want[d])) || members.find((q) => q.switch.dims[k] === v);
        if (m) onChange(m.id);
      }, tr(k));
      sg._key = k;
      return sg;
    });
    const wrap = h("div", { class: "dim-switch" }, rows);
    wrap.update = (id) => {
      cur = members.find((m) => m.id === id) || cur;
      rows.forEach((sg) => sg.update(cur.switch.dims[sg._key]));
    };
    return wrap;
  }

  // A switch with many views: a dropdown, grouped by `switch.section` (in order of first appearance).
  function switchSelect(members, onChange) {
    const sections = [];
    members.forEach((m) => { const s = m.switch.section || ""; if (!sections.includes(s)) sections.push(s); });
    const opt = (m) => h("option", { value: m.id }, m.switch.label);
    const sel = h("select", { class: "select", "aria-label": tr("View") },
      sections.map((s) => { const ms = members.filter((m) => (m.switch.section || "") === s); return s ? h("optgroup", { label: s }, ms.map(opt)) : ms.map(opt); }));
    sel.addEventListener("change", () => onChange(sel.value));
    const wrap = h("label", { class: "base-pick switch-pick" }, h("span", {}, tr("View:")), sel);
    wrap.update = (cur) => { sel.value = cur; };
    return wrap;
  }

  function makeCard(ind) {
    const el = makeCardInner(ind);
    if (el) el._ind = ind;
    return el;
  }
  function makeCardInner(ind) {
    return ind.kind === "panel" ? panelCard(ind)
        : ind.kind === "contributions" ? contributionsCard(ind)
        : ind.kind === "balance_sheet" ? balanceCard(ind)
        : ind.kind === "top10" ? top10Card(ind)
        : ind.kind === "schedule" ? scheduleCard(ind)
        : ind.kind === "imf" ? imfCard(ind)
        : ind.kind === "swap" ? swapCard(ind)
        : ind.kind === "placements" ? placementsCard(ind)
        : ind.kind === "curve" ? curveCard(ind)
        : ind.kind === "tenure" ? tenureCard(ind)
        : ind.kind === "rem_revisions" ? remRevisionsCard(ind)
        : ind.kind === "statement" ? statementCard(ind)
        : ind.kind === "rer_calc" ? rerCalcCard(ind)
        : ind.kind === "turns" ? turnsCard(ind)
        : ind.kind === "ngdp" ? ngdpCard(ind)
        : ind.kind === "country_index" ? countryIndexCard(ind)
        : ind.kind === "lallpi" ? lallpiCard(ind)
        : ind.kind === "intl" ? intlCard(ind)
        : ind.kind === "intl_snapshot" ? intlSnapshotCard(ind)
        : ind.kind === "revisions" ? revisionsCard(ind)
        : ind.kind === "year_month" ? yearMonthCard(ind)
        : ind.kind === "scorecard" ? scorecardCard(ind)
        : ind.kind === "maddison" ? maddisonCard(ind)
        : variantsCard(ind, !ind.half);
  }

  // ---------- site search: card titles, short titles, descriptions and page names ----------
  // Runs in the browser over the manifest; accent- and case-insensitive; "/" focuses the box.
  function setupSearch(manifest, pageHref) {
    const box = $("#site-search");
    if (!box) return;
    const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const topics = new Map(manifest.topics.map((t) => [t.id, t]));
    const items = [
      ...manifest.topics.map((t) => ({ title: t.title, where: tr("Page"), href: pageHref(t.id), text: norm(`${t.title} ${t.description || ""}`), tn: norm(t.title) })),
      ...manifest.indicators.filter((m) => topics.has(m.topic)).map((m) => {
        const title = tr(m.title), short = tr(m.short_title || ""), desc = tr(m.description || "");
        return { title, where: topics.get(m.topic).title, href: pageHref(m.topic, `ind-${m.id}`), id: m.id,
          text: norm(`${title} ${short} ${desc} ${m.id.replace(/_/g, " ")}`), tn: norm(`${title} ${short}`) };
      }),
      { title: tr("Methodology"), where: tr("Page"), href: `${ROOT}methodology/`, text: norm(`${tr("Methodology")} methodology metodologia sources fuentes`), tn: norm(tr("Methodology")) },
      { title: tr("About"), where: tr("Page"), href: `${ROOT}about/`, text: norm(`${tr("About")} about acerca cite citar`), tn: norm(tr("About")) },
    ];
    const label = tr("Search charts");
    const input = h("input", { type: "search", class: "search-input", placeholder: `${label}…`, "aria-label": label, autocomplete: "off", spellcheck: "false",
      role: "combobox", "aria-expanded": "false", "aria-controls": "search-results", "aria-autocomplete": "list" });
    const list = h("ul", { class: "search-results", id: "search-results", role: "listbox", hidden: true });
    const toggle = h("button", { class: "btn icon-btn search-toggle", type: "button", "aria-label": label, title: label },
      (() => { const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"); s.setAttribute("width", "16"); s.setAttribute("height", "16"); s.setAttribute("viewBox", "0 0 16 16"); s.setAttribute("aria-hidden", "true");
        s.innerHTML = '<circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="m10.5 10.5 3.5 3.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>'; return s; })());
    const panel = h("div", { class: "search-panel" }, input, list);
    box.append(toggle, panel);
    let results = [], sel = -1;
    const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); sel = -1; };
    const go = (r) => {
      if (!r) return;
      close(); box.classList.remove("open"); input.blur();
      const u = new URL(r.href, location.href);
      if (u.pathname === location.pathname && u.hash) {
        const el = document.getElementById(u.hash.slice(1));
        if (el) { history.replaceState(null, "", u.hash); el.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
      }
      location.href = r.href;
    };
    const render = () => {
      list.replaceChildren(...results.map((r, k) => {
        const li = h("li", { role: "option", id: `sr-${k}`, "aria-selected": String(k === sel), class: k === sel ? "active" : null },
          h("span", { class: "sr-title" }, r.title), h("span", { class: "sr-where" }, r.where));
        li.addEventListener("mousedown", (e) => { e.preventDefault(); go(r); });
        return li;
      }));
      if (!results.length && input.value.trim()) list.append(h("li", { class: "sr-empty" }, tr("No charts match.")));
      list.hidden = !input.value.trim();
      input.setAttribute("aria-expanded", String(!list.hidden));
      input.setAttribute("aria-activedescendant", sel >= 0 ? `sr-${sel}` : "");
    };
    input.addEventListener("input", () => {
      const terms = norm(input.value).split(/\s+/).filter(Boolean);
      sel = -1;
      if (!terms.length) { results = []; render(); return; }
      // Each term must start a word (not sit inside one); title hits rank above description hits, and
      // description-only hits are dropped when the titles already give five or more results.
      const words = (s) => s.split(/[^a-z0-9]+/);
      results = items.map((it) => {
        const tw = it._tw || (it._tw = words(it.tn)), dw = it._dw || (it._dw = words(it.text));
        if (!terms.every((w) => dw.some((x) => x.startsWith(w)))) return null;
        let score = 0, inTitle = true;
        for (const w of terms) { if (tw.some((x) => x.startsWith(w))) score += tw.includes(w) ? 3 : 2; else { score += 1; inTitle = false; } }
        if (it.where === tr("Page")) score += 0.5;
        return { ...it, score, inTitle };
      }).filter(Boolean);
      if (results.filter((r) => r.inTitle).length >= 5) results = results.filter((r) => r.inTitle);
      results = results.sort((a, b) => b.score - a.score || a.title.length - b.title.length).slice(0, 8);
      if (window.goatcounter && window.goatcounter.count && terms.join(" ").length > 2) {
        clearTimeout(input._gc); input._gc = setTimeout(() => window.goatcounter.count({ path: `search/${terms.join("-")}`, title: "search", event: true }), 1500);
      }
      render();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(results.length - 1, sel + 1); render(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(-1, sel - 1); render(); }
      else if (e.key === "Enter") { e.preventDefault(); go(results[Math.max(0, sel)]); }
      else if (e.key === "Escape") { input.value = ""; results = []; close(); box.classList.remove("open"); input.blur(); }
    });
    input.addEventListener("blur", () => setTimeout(close, 150));
    input.addEventListener("focus", () => { if (input.value.trim()) render(); });
    const place = () => box.style.setProperty("--search-top", `${Math.round(toggle.getBoundingClientRect().bottom + 8)}px`);
    toggle.addEventListener("click", () => { place(); box.classList.toggle("open"); if (box.classList.contains("open")) input.focus(); });
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "")) { e.preventDefault(); place(); box.classList.add("open"); input.focus(); }
    });
  }

  // Frequency and units by card id (from the manifest), for the code snippets.
  const IND_META = new Map();
  // "Code": lines that load the card's "All data" file in Python (pandas) or Stata.
  function codeSnippets(id, href) {
    const url = new URL(href, location.href).href;
    const meta = IND_META.get(id) || {}, f = meta.frequency || "M";
    const json = /\.json$/.test(url);
    if (json) return {
      python: `import json, urllib.request\n\nurl = "${url}"\nwith urllib.request.urlopen(url) as r:\n    data = json.load(r)\nprint(data.keys())`,
      stata: `* This chart's data come as JSON; read them in Python (above) and save a CSV,\n* or open them in a browser: ${url}`,
      r: `# install.packages("jsonlite")\nlibrary(jsonlite)\n\nurl <- "${url}"\ndata <- fromJSON(url)\nstr(data, max.level = 1)`,
    };
    const tsfmt = { M: ["mofd", "%tm"], Q: ["qofd", "%tq"], S: ["hofd", "%th"], Y: ["yofd", "%ty"], D: ["", "%td"] }[f] || ["mofd", "%tm"];
    const per = { M: "monthly", Q: "quarterly", S: "half-yearly", Y: "yearly", D: "daily" }[f] || "";
    const pyFreq = { M: "MS", Q: "QS", Y: "YS" }[f];
    // R: a ts object for monthly, quarterly and yearly data (daily data: use zoo or xts).
    const rStart = { M: `c(as.integer(format(df$date[1], "%Y")), as.integer(format(df$date[1], "%m")))`,
      Q: `c(as.integer(format(df$date[1], "%Y")), (as.integer(format(df$date[1], "%m")) - 1) %/% 3 + 1)`,
      Y: `as.integer(format(df$date[1], "%Y"))` }[f];
    const rBy = { M: "month", Q: "quarter", Y: "year" }[f];
    const rTs = rStart ? `\n\n# As time series (every column but the date), with any missing periods as NA:\nfull <- data.frame(date = seq(df$date[1], df$date[nrow(df)], by = "${rBy}"))\ndf_ts <- merge(full, df, all.x = TRUE)\ny <- ts(df_ts[, -1], start = ${rStart.replace(/df\$date\[1\]/g, "df_ts$date[1]")}, frequency = ${{ M: 12, Q: 4, Y: 1 }[f]})` : "";
    return {
      python: `import pandas as pd\n\n# ${per} data${meta.units ? `; units: ${meta.units}` : ""}\nurl = "${url}"\ndf = pd.read_csv(url, parse_dates=["date"], index_col="date")${pyFreq ? `\ndf = df.asfreq("${pyFreq}")` : ""}\nprint(df.tail())`,
      r: `# ${per} data${meta.units ? `; units: ${meta.units}` : ""}\nurl <- "${url}"\ndf <- read.csv(url, check.names = FALSE)   # keep the column names as published\ndf$date <- as.Date(df$date)\nnames(df)\ntail(df)${rTs}`,
      stata: `* ${per} data${meta.units ? `; units: ${meta.units}` : ""}\nimport delimited "${url}", varnames(1) clear\ngen t = ${tsfmt[0] ? `${tsfmt[0]}(date(date, "YMD"))` : `date(date, "YMD")`}\nformat t ${tsfmt[1]}\ndrop date\norder t\ntsset t${f === "D" ? ", daily" : ""}\n* Variable names come from the column headers; see -describe-.`,
    };
  }
  function codeDialog(card, id, href) {
    const C = codeSnippets(id, href);
    const ta = h("textarea", { class: "embed-code", readonly: true, rows: 9, wrap: "off", "aria-label": "Code", spellcheck: "false" });
    let lang = "python";
    const status = h("span", { class: "embed-status", role: "status" });
    const seg = segmented([["python", "Python"], ["stata", "Stata"], ["r", "R"]], lang, (k) => { lang = k; seg.update(k); ta.value = C[k]; status.textContent = ""; }, "Language");
    ta.value = C[lang];
    const close = () => dlg.remove();
    const dlg = h("div", { class: "embed-dialog", role: "dialog", "aria-modal": "true", "aria-label": "Load this chart's data" },
      h("div", { class: "embed-box" },
        h("h4", {}, "Load this chart's data"),
        h("p", {}, "Code that reads the chart's \"All data\" file straight from the Monitor: every series of the card, as published, refreshed with each update."),
        seg, ta,
        h("div", { class: "embed-actions" },
          h("button", { class: "btn btn-primary", type: "button", onclick: async () => {
            try { await navigator.clipboard.writeText(ta.value); status.textContent = "Copied."; } catch (e) { ta.select(); status.textContent = "Press Ctrl+C to copy."; } } }, "Copy code"),
          status,
          h("button", { class: "btn", type: "button", onclick: close }, "Close"))));
    dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
    document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", esc); } });
    document.body.append(dlg);
    ta.focus();
  }

  // Each card gets an "Embed" button: an iframe of /embed/?id=<card> to paste into another site.
  function addEmbedButtons(container, topic) {
    container.querySelectorAll(".card").forEach((card) => {
      const id = card.id.replace(/^ind-/, "");
      if (!id) return;
      card.querySelectorAll(".card-foot .actions").forEach((actions) => actions.append(
        ...(() => {
          // The card's own "All data" file (a CSV, or JSON for a few cards).
          const all = actions.querySelector('a.btn[href$=".csv"], a.btn[href$=".json"]');
          if (!all) return [];
          const href = all.getAttribute("href").replace(/\.es\.csv$/, ".csv");   // English headers: stable variable names
          return [h("button", { class: "btn", type: "button", title: "Code to load this chart's data in Python, Stata or R", onclick: () => codeDialog(card, id, href) }, "Code")];
        })(),
        h("button", { class: "btn", type: "button", title: "Copy a link to this chart (with a preview for social media)", onclick: (e) => shareCard(card, id, e.currentTarget) }, "Share"),
        h("button", { class: "btn", type: "button", title: "Embed this chart in another page", onclick: () => embedDialog(card, id) }, "Embed"),
        h("button", { class: "btn", type: "button", title: "Copy a citation for this chart", onclick: (e) => citeCard(card, id, e.currentTarget) }, "Cite")));
    });
  }
  // Cite: a reference for the chart (title, Monitor, link to the card, its sources, access date).
  async function citeCard(card, id, btn) {
    const ind = card._ind || {};
    const title = (card.querySelector("h3") || {}).textContent || id;
    const url = new URL(`${location.pathname}#ind-${id}`, location.href).href;
    const today = new Date().toLocaleDateString(LOCALE, { day: "numeric", month: "long", year: "numeric" });
    const text = LANG === "es"
      ? `«${title}». Monitor de la Economía Argentina, Economic Order. ${url}. Datos: ${ind.source_label || "véase el gráfico"}. Consultado el ${today}.`
      : `"${title}." Argentina Economic Monitor, Economic Order. ${url}. Data: ${ind.source_label || "see the chart"}. Accessed ${today}.`;
    const old = btn.textContent;
    try { await navigator.clipboard.writeText(text); btn.textContent = tr("Citation copied"); } catch (e) { window.prompt(tr("Copy this citation:"), text); }
    setTimeout(() => { btn.textContent = old; }, 1800);
  }
  // Share: the card's share page (title, description and preview image for social media) redirects to the card.
  async function shareCard(card, id, btn) {
    const url = new URL(`${ROOT}share/${id}/`, location.href).href;
    const title = card.querySelector("h3").firstChild.textContent;
    if (navigator.share && matchMedia("(pointer: coarse)").matches) { try { await navigator.share({ title, url }); return; } catch (e) {} }
    const old = btn.textContent;
    try { await navigator.clipboard.writeText(url); btn.textContent = "Link copied"; } catch (e) { window.prompt("Copy this link:", url); }
    setTimeout(() => { btn.textContent = old; }, 1800);
  }
  function embedDialog(card, id) {
    const base = new URL(`${ROOT}embed/`, location.href).href;
    const src = `${base}?id=${encodeURIComponent(id)}`;
    const height = Math.max(420, Math.min(1400, Math.round(card.offsetHeight + 40)));
    const code = `<iframe src="${src}" width="100%" height="${height}" style="border:0;max-width:100%" loading="lazy" title="${card.querySelector("h3").textContent.replace(/"/g, "&quot;")} (Argentina Economic Monitor)"></iframe>`;
    const ta = h("textarea", { class: "embed-code", readonly: true, rows: 4, "aria-label": "Embed code" });
    ta.value = code;
    const status = h("span", { class: "embed-status", role: "status" });
    const close = () => dlg.remove();
    const dlg = h("div", { class: "embed-dialog", role: "dialog", "aria-modal": "true", "aria-label": "Embed this chart" },
      h("div", { class: "embed-box" },
        h("h4", {}, "Embed this chart"),
        h("p", {}, "Paste this code into your page. The chart stays interactive and updates with the data; it links back to the Monitor."),
        ta,
        h("div", { class: "embed-actions" },
          h("button", { class: "btn btn-primary", type: "button", onclick: async () => {
            try { await navigator.clipboard.writeText(code); status.textContent = "Copied."; } catch (e) { ta.select(); status.textContent = "Press Ctrl+C to copy."; } } }, "Copy code"),
          h("a", { class: "btn", href: src, target: "_blank", rel: "noopener" }, "Preview"),
          status,
          h("button", { class: "btn", type: "button", onclick: close }, "Close"))));
    dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
    document.addEventListener("keydown", function esc(e) { if (e.key === "Escape") { close(); document.removeEventListener("keydown", esc); } });
    document.body.append(dlg);
    ta.focus(); ta.select();
  }

  // Draw each chart when it comes near the viewport, so long pages open fast.
  let redrawAll = () => {};
  function startDrawing() {
    const topicsEl2 = $("#topics");
    if (!window.Plotly) { topicsEl2.prepend(h("div", { class: "error-box" }, "The charting library could not be loaded.")); return; }
    // Draw each chart when it comes near the viewport, so long pages open fast.
    const drawn = new Set();
    const drawCard = (c) => { if (c.draw) { c.draw(); drawn.add(c); } };
    const all = [...document.querySelectorAll(".card")];
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((entries) => entries.forEach((e) => {
        if (e.isIntersecting && !drawn.has(e.target)) { drawCard(e.target); io.unobserve(e.target); }
      }), { rootMargin: "600px 0px" });
      all.forEach((c) => io.observe(c));
    } else all.forEach(drawCard);
    // The cards were built after load, so jump to a linked card now.
    if (location.hash) { const el = document.getElementById(location.hash.slice(1)); if (el) { drawCard(el); el.scrollIntoView(); } }
    redrawAll = () => drawn.forEach((c) => c.draw());
  }

  document.addEventListener("DOMContentLoaded", main);
})();
