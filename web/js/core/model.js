// Project data model (browser). Chainage in metres; times are naive local "YYYY-MM-DDTHH:MM"; an activity's finish is exclusive.
export const SCHEMA_VERSION = 1;
export const newId = (prefix = "") => prefix + Math.random().toString(16).slice(2, 12).padEnd(10, "0");

const LT = (id, name, symbol, colour, row, grid) => ({ id, name, symbol, colour, row, grid });
export const PRESETS = {
  rail: { label: "Rail", location_types: [
    LT("loop", "Crossing loop / yard", "trapezoid", "#C26A12", 1, true), LT("station", "Station / town", "circle", "#1F6E8C", 1, true),
    LT("lx", "Level crossing", "tick", "#B13A3A", 2, false), LT("ped", "Pedestrian crossing", "tick", "#1F6E8C", 2, false),
    LT("bridge", "Bridge", "box", "#6A4FA3", 3, false), LT("culvert", "Culvert", "box", "#6A4FA3", 3, false),
    LT("turnout", "Turnout", "triangle", "#996633", 4, false), LT("zone", "Work zone / track section", "band", "#8B0000", 1, false),
    LT("limit", "Contract / network limit", "bar", "#18262B", 1, true), LT("other", "Other", "diamond", "#5D6B70", 4, false)],
    styles: [["RESLEEPER", "Re-sleepering", "line", "#0072B2"], ["DRAIN", "Drainage", "line", "#2B8CC4", { dash: "dash" }], ["BALLAST", "Ballast, lift & tamp", "line", "#B07D00"],
      ["TAMP", "Tamp & regulate", "line", "#009E73", { dash: "dashdot" }], ["RERAIL", "Re-railing", "line", "#A8508A", { width: 4 }], ["STRUC", "Structures", "line", "#6A3D9A", { dash: "dot" }],
      ["SITE", "Site establishment", "block", "#737373"], ["POSS", "Possession", "block", "#8C564B", { fill_pattern: "hatch" }]] },
  road: { label: "Road", location_types: [
    LT("interchange", "Interchange", "trapezoid", "#C26A12", 1, true), LT("intersection", "Intersection", "circle", "#1F6E8C", 1, true),
    LT("bridge", "Bridge / overpass", "box", "#6A4FA3", 2, true), LT("culvert", "Culvert", "box", "#6A4FA3", 3, false),
    LT("wall", "Retaining wall", "band", "#7F6000", 3, false), LT("utility", "Utility crossing", "tick", "#B13A3A", 4, false),
    LT("access", "Property access", "tick", "#5D6B70", 4, false), LT("limit", "Project limit", "bar", "#18262B", 1, true), LT("other", "Other", "diamond", "#5D6B70", 4, false)],
    styles: [["CLEAR", "Clear & grub", "line", "#009E73"], ["EARTH", "Bulk earthworks", "block", "#B07D00"], ["DRAIN", "Drainage", "line", "#2B8CC4", { dash: "dash" }],
      ["SUBBASE", "Subbase", "line", "#737373", { dash: "dot" }], ["BASE", "Basecourse", "line", "#404040", { dash: "dash" }], ["ASPHALT", "Asphalt", "line", "#18262B", { width: 4 }],
      ["BRIDGE", "Bridge works", "block", "#6A3D9A"], ["TRAFFIC", "Traffic switch", "milestone", "#A8508A"]] },
  tunnel: { label: "Tunnel", location_types: [
    LT("portal", "Portal", "bar", "#18262B", 1, true), LT("shaft", "Shaft", "circle", "#1F6E8C", 1, true), LT("station", "Station box", "band", "#1F6E8C", 1, true),
    LT("xp", "Cross passage", "tick", "#C26A12", 2, false), LT("geology", "Geology / fault zone", "band", "#B13A3A", 3, false),
    LT("vent", "Ventilation / services", "box", "#6A4FA3", 3, false), LT("other", "Other", "diamond", "#5D6B70", 4, false)],
    styles: [["TBM", "TBM drive", "line", "#0072B2"], ["DNB", "Drill & blast / roadheader", "line", "#B07D00", { dash: "dash" }], ["LINING", "Lining", "line", "#737373"],
      ["INVERT", "Invert", "line", "#404040", { dash: "dash" }], ["XP", "Cross passage construction", "block", "#009E73"], ["FITOUT", "Fit-out", "line", "#A8508A", { dash: "dashdot" }],
      ["TBMLAUNCH", "TBM assembly / launch", "block", "#6A3D9A", { fill_pattern: "hatch" }]] },
};
PRESETS.other = { label: "Other linear asset", location_types: PRESETS.road.location_types, styles: PRESETS.road.styles };
// Colours given to new activity styles (imports), in order. Based on the Okabe-Ito colour-blind-safe set, darkened so
// each reads at 3:1 or better on white paper. Red is left out: it is kept for the app's own overlays (OVERLAY).
export const STYLE_PALETTE = ["#0072B2", "#B07D00", "#009E73", "#A8508A", "#2B8CC4", "#6A3D9A", "#737373", "#8C564B", "#1F8A86", "#404040", "#5E8C31"];
// The colour of the app's own overlays: playhead, logic links, chainage equations, new milestones, progress lines, pins
export const OVERLAY = "#C00000";
// Line types for styles, as SVG dash patterns
export const DASHES = { solid: "", dash: "10 6", dot: "2 4", dashdot: "10 4 2 4" };
// Chainage units: everything is stored in metres; these say how to show it.
export const UNIT_FACTOR = { m: 1, km: 1000, ft: 0.3048, mi: 1609.344 };
export const unitFactor = u => UNIT_FACTOR[u] || 1;
export const PAPER_MM = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841], Letter: [279, 216], Ledger: [432, 279], "ANSI D": [864, 559] };

export function makeStyle(code, name, kind = "line", colour = "#1F6E8C", extra = {}) {
  return { code, name, kind, colour, width: kind === "line" || kind === "bar" ? 3 : 1.5, dash: "solid", fill_opacity: kind === "block" || kind === "cut" || kind === "fill" ? 0.35 : 0.2,
    label: { show: true, text: "{name}", follow_slope: true, position: "mid", side: "above", size: 11, in_colour: false },
    footprint: { enabled: false, length_m: 0, lag_days: 0, opacity: 0.18 }, legend: true, ...extra };
}

function niceStep(span) {
  const raw = Math.max(span, 1) / 20, mag = 10 ** (String(Math.floor(raw)).length - 1);
  for (const m of [1, 2, 5, 10]) if (raw <= m * mag) return m * mag;
  return 10 * mag;
}

export function defaultPage() {
  return { paper: "A3", orientation: "landscape", margins_mm: { top: 10, right: 10, bottom: 10, left: 10 }, text_scale: 1,
    blocks: [
      { id: "title", kind: "title", x: 0, y: 0, w: 0.72, h: 0.07, text: "{title}", font_size: 22, bold: true, border: false },
      { id: "titleblock", kind: "titleblock", x: 0.72, y: 0, w: 0.28, h: 0.07, border: true },
      { id: "chart", kind: "chart", x: 0, y: 0.08, w: 0.82, h: 0.92, border: true },
      { id: "legend", kind: "legend", x: 0.83, y: 0.08, w: 0.17, h: 0.6, border: true },
      { id: "notes", kind: "text", title: "Notes", show_title: true, shrink: true, x: 0.83, y: 0.69, w: 0.17, h: 0.31, text: "", font_size: 9, border: true }] };
}

// ------------------------------------------------------------------ sheet templates
// Starting layouts offered when a sheet is added (the sheets themselves are further down: p.page and p.sheets).
const IMPERIAL_PAPER = { A3: "Ledger", A1: "ANSI D" };
const blk = (id, kind, x, y, w, hh, extra = {}) => ({ id, kind, x, y, w, h: hh, border: true, ...extra });
export const PAGE_TEMPLATES = {
  a3: { name: "chart sheet", paper: "A3", hint: "Title, title block, a large chart, legend and notes.", blocks: () => defaultPage().blocks },
  a1: { name: "client issue", paper: "A1", hint: "A drawing sheet: a large chart with the legend beside it, and a strip along the bottom with the title, summary, logo and title block.",
    blocks: () => [blk("chart", "chart", 0, 0, 0.84, 0.845), blk("legend", "legend", 0.85, 0, 0.15, 0.55),
      blk("notes", "text", 0.85, 0.56, 0.15, 0.285, { title: "Notes", show_title: true, shrink: true, text: "", font_size: 10 }),
      blk("title", "title", 0, 0.86, 0.4, 0.14, { text: "{title}\n{subtitle}", font_size: 28, bold: true }),
      blk("summary", "summary", 0.41, 0.86, 0.18, 0.14, { font_size: 10 }), blk("logo", "image", 0.6, 0.86, 0.1, 0.14, { brand_logo: true }),
      blk("titleblock", "titleblock", 0.71, 0.86, 0.29, 0.14)] },
  weekly: { name: "weekly", paper: "A3", hint: "A chart with the legend, a three-month calendar, notes for the week and the title block.",
    blocks: () => [blk("title", "title", 0, 0, 0.72, 0.07, { text: "{title} – weekly update", font_size: 20, bold: true, border: false }),
      blk("titleblock", "titleblock", 0.72, 0, 0.28, 0.07), blk("chart", "chart", 0, 0.08, 0.78, 0.92), blk("legend", "legend", 0.79, 0.08, 0.21, 0.4),
      blk("calendar", "calendar", 0.79, 0.49, 0.21, 0.24, { months: 3 }),
      blk("notes", "text", 0.79, 0.74, 0.21, 0.26, { title: "This week", show_title: true, shrink: true, text: "", font_size: 9 })] },
};
// Paper for a template, in the project's units (Ledger and ANSI D for feet and miles)
const tplPaper = (t, p) => (p && ["ft", "mi"].includes(p.chainage?.unit) ? IMPERIAL_PAPER[t.paper] || t.paper : t.paper);
export const templateName = (key, p) => { const t = PAGE_TEMPLATES[key] || PAGE_TEMPLATES.a3; return `${tplPaper(t, p)} ${t.name}`; };
// A fresh page layout from a template (a3, a1, weekly)
export function templatePage(key, p) {
  const t = PAGE_TEMPLATES[key] || PAGE_TEMPLATES.a3;
  return { ...defaultPage(), paper: tplPaper(t, p), blocks: t.blocks() };
}
// Where a new block of w × h (fractions of the printable area) fits without covering another block: the first free
// place, scanning left to right and top to bottom. If none is free, a smaller size is tried, then it is set just
// down and right of the last block so it can still be seen (overlap: true).
export function freeSpot(blocks, w = 0.25, hh = 0.15, gap = 0.01) {
  const hit = (x, y, bw, bh) => blocks.some(b => x < b.x + b.w + gap - 1e-9 && b.x < x + bw + gap - 1e-9 && y < b.y + b.h + gap - 1e-9 && b.y < y + bh + gap - 1e-9);
  const r3 = v => Math.round(v * 1000) / 1000;
  for (let k = 0; k < 4; k++) {
    const bw = r3(w * 0.75 ** k), bh = r3(hh * 0.75 ** k);
    for (let j = 0; j * 0.01 <= 1 - bh + 1e-9; j++) for (let i = 0; i * 0.01 <= 1 - bw + 1e-9; i++) if (!hit(i * 0.01, j * 0.01, bw, bh)) return { x: r3(i * 0.01), y: r3(j * 0.01), w: bw, h: bh };
  }
  const last = blocks.at(-1);
  return { x: r3(last ? Math.max(0, Math.min(1 - w, last.x + 0.03)) : 0), y: r3(last ? Math.max(0, Math.min(1 - hh, last.y + 0.03)) : 0), w, h: hh, overlap: true };
}
// Move a block by dx, dy (fractions of the printable area), kept on the sheet. Returns true if it moved.
export function nudgeBlock(b, dx, dy) {
  const r3 = v => Math.round(v * 1000) / 1000, x = r3(Math.min(1 - b.w, Math.max(0, b.x + dx))), y = r3(Math.min(1 - b.h, Math.max(0, b.y + dy)));
  if (x === b.x && y === b.y) return false;
  b.x = x; b.y = y; return true;
}

export function newProject(name = "Untitled", discipline = "rail", chStart = 0, chEnd = 10000, start = null, finish = null, unit = "km") {
  const preset = PRESETS[discipline] || PRESETS.rail, now = new Date();
  start = start || new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1)).toISOString().slice(0, 10);
  finish = finish || new Date(Date.UTC(now.getFullYear() + 1, now.getMonth(), 1)).toISOString().slice(0, 10);
  const ds = newId("ds_"), step = niceStep(chEnd - chStart);
  return {
    schema: SCHEMA_VERSION, id: newId("prj_"), name, discipline, rev: 0,
    meta: { title: name, subtitle: "", client: "", contract: "", revision: "A", author: "", data_date: "" },
    chainage: { start_m: chStart, end_m: chEnd, unit, format: unit === "ft" ? "station" : "decimal", prefix: unit === "ft" ? "STA" : unit === "mi" ? "MP" : "CH",
      decimals: unit === "km" ? 3 : unit === "mi" || unit === "ft" ? 2 : 0, major_m: step * 2, minor_m: step, reverse: false, snap_m: 10 },
    locale: { date_order: unit === "ft" || unit === "mi" ? "mdy" : "dmy" },
    time: { start, finish, px_per_day: 2, orientation: "down", week_start: unit === "ft" || unit === "mi" ? 0 : 1, week_labels: "project", shade_weekends: false, work_days_per_week: 7, tz: "Australia/Melbourne" },
    location_types: JSON.parse(JSON.stringify(preset.location_types)), location_rows: 4,
    styles: preset.styles.map(([c, n, k, col, x]) => makeStyle(c, n, k, col, x)),
    datasets: [{ id: ds, name: "Main", source: "manual" }],
    view: { main_dataset: ds, compare_dataset: null, compare_look: "dashed", text_scale: 1, label_declutter: true, window: null, current_view: null, show_footprints: true, show_labels: true, show_time_markers: true, show_location_grid: true,
      pause_on_shutdowns: false, corridor: corridorDefaults(), video: videoDefaults() },
    sections: [], locations: [], time_markers: [], activities: [], productivities: [], page: { ...defaultPage(), paper: unit === "ft" || unit === "mi" ? "Ledger" : "A3" }, p6: null, header_image: null, brand: null,
  };
}

// Video export settings: intro and outro cards, and music levels (the music file itself is chosen at export).
export function videoDefaults() {
  return { intro: { on: true, seconds: 4, bg: "white", title: "", subtitle: "", details: true },
    outro: { on: true, seconds: 3, bg: "white", line: "", details: true, content: "project", tagline: "" },
    music: { volume: 0.8, fade_in: 1, fade_out: 3, start_at: 0 } };
}

// Corridor view (crew playback) settings, kept with the project's other view settings.
export function corridorDefaults() {
  return { show: "both", lanes: null, stages: [], lookahead_days: 21, lane_height: 30, show_tags: true, chart_header: true };
}

export function makeActivity(dataset, code, name, start, finish, ch0_m, ch1_m, style, extra = {}) {
  return { id: newId("a_"), dataset, code, name, start, finish, ch0_m, ch1_m, style, wbs: "", notes: "", qty: null, qty_unit: "", rate: null, rate_unit: "",
    label: null, footprint: null, locked: false, p6: null, ...extra };
}

// Fill gaps in older or hand-edited documents so the UI can rely on every key.
export function normalise(p) {
  const base = newProject(p.name || "Untitled", p.discipline || "rail");
  for (const [k, v] of Object.entries(base)) if (!(k in p)) p[k] = v;
  if (!p.locale) p.locale = { date_order: "dmy" };
  for (const k of ["meta", "chainage", "time", "view"]) for (const [kk, vv] of Object.entries(base[k])) if (!(kk in p[k])) p[k][kk] = vv;
  const vd = videoDefaults();
  if (!p.view.video || typeof p.view.video !== "object") p.view.video = vd;
  for (const k of Object.keys(vd)) { p.view.video[k] = { ...vd[k], ...(p.view.video[k] || {}) }; }
  if (!p.view.corridor || typeof p.view.corridor !== "object") p.view.corridor = corridorDefaults();
  for (const [kk, vv] of Object.entries(corridorDefaults())) if (!(kk in p.view.corridor)) p.view.corridor[kk] = vv;
  if (!Array.isArray(p.view.corridor.stages)) p.view.corridor.stages = [];
  p.styles.forEach(s => {
    const ref = makeStyle(s.code || "X", s.name || "", s.kind || "line", s.colour || "#1F6E8C");
    for (const [kk, vv] of Object.entries(ref)) if (!(kk in s)) s[kk] = vv;
    for (const sub of ["label", "footprint"]) for (const [kk, vv] of Object.entries(ref[sub])) if (!(kk in s[sub])) s[sub][kk] = vv;
  });
  if (!p.page || typeof p.page !== "object" || !Array.isArray(p.page.blocks)) p.page = base.page;
  if (!p.datasets.length) p.datasets = base.datasets;
  if (!p.datasets.some(d => d.id === p.view.main_dataset)) p.view.main_dataset = p.datasets[0].id;
  normaliseSheets(p);
  // every sheet gets the page settings that older files lack (text size, margins)
  const dp = defaultPage();
  for (const pg of [p.page, ...(p.sheets || []).map(s => s.page)]) if (pg) for (const [kk, vv] of Object.entries(dp)) if (!(kk in pg)) pg[kk] = JSON.parse(JSON.stringify(vv));
  return sanitise(p);
}

// ------------------------------------------------------------------ sheets
// A project can hold several page layouts ("sheets"), printed in order. The sheet being edited always lives in
// p.page, so everything that reads p.page keeps working; p.sheets lists every sheet in order, and the entry for the
// active sheet has page: null (its layout is p.page). Projects without p.sheets have one sheet, p.page.
// This keeps one copy of each layout in the file and in undo snapshots (no shared objects to fall apart on restore).
export function normaliseSheets(p) {
  // files saved by an earlier build kept the other layouts in p.layouts (each page with an id, a name and an order):
  // they become sheets, in their order, with the layout that was in use as the active one
  if ("layouts" in p) {
    const old = [p.page, ...(Array.isArray(p.layouts) ? p.layouts : [])].filter(l => l && typeof l === "object" && Array.isArray(l.blocks));
    if (old.length > 1 && !(Array.isArray(p.sheets) && p.sheets.length)) {
      const ord = old.map((l, i) => [l, i]).sort((a, b) => num(a[0].order, 0) - num(b[0].order, 0) || a[1] - b[1]).map(x => x[0]);
      p.sheets = ord.map((l, i) => ({ id: safeId(l.id) || "sh" + (i + 1), name: String(l.name || `Sheet ${i + 1}`), page: l === p.page ? null : l }));
      p.sheet_active = (p.sheets.find(s => !s.page) || p.sheets[0]).id;
      for (const l of old) delete l.name;
    }
    for (const l of old) { delete l.id; delete l.order; }
    delete p.layouts;
  }
  if (!Array.isArray(p.sheets) || !p.sheets.length) { delete p.sheets; delete p.sheet_active; return p; }
  const seen = new Set();
  p.sheets = p.sheets.filter(s => s && typeof s === "object").map((s, i) => {
    let id = safeId(s.id) || "sh" + (i + 1); while (seen.has(id)) id += "_"; seen.add(id);
    return { id, name: String(s.name || `Sheet ${i + 1}`), page: s.page && typeof s.page === "object" && Array.isArray(s.page.blocks) ? s.page : null };
  });
  if (!p.sheets.length) { delete p.sheets; delete p.sheet_active; return p; }
  let act = p.sheets.find(s => s.id === p.sheet_active && !s.page) || p.sheets.find(s => !s.page);
  if (!act) { act = p.sheets.find(s => s.id === p.sheet_active) || p.sheets[0]; p.page = act.page; act.page = null; }
  for (const s of p.sheets) if (s !== act && !s.page) s.page = JSON.parse(JSON.stringify(p.page)); // a second "active" entry: give it a copy
  p.sheet_active = act.id;
  return p;
}
// Every sheet in order as { id, name, page, active }, without changing the project.
export function sheetList(p) {
  if (!Array.isArray(p.sheets) || !p.sheets.length) return [{ id: "sh1", name: String((p.page && p.page.name) || "Sheet 1"), page: p.page, active: true }];
  return p.sheets.map(s => ({ id: s.id, name: s.name, page: s.page || p.page, active: !s.page }));
}
// The project as it would draw for one sheet (p.page replaced); used for printing every sheet.
export const withSheet = (p, sheet) => (sheet.page === p.page ? p : { ...p, page: sheet.page });
// A sheet name not used yet: "A3 weekly", "A3 weekly (2)"…
function uniqueSheetName(list, base) {
  const used = new Set(list.map(s => String(s.name || "").toLowerCase()));
  let n = base, i = 2; while (used.has(n.toLowerCase())) n = `${base} (${i++})`;
  return n;
}
// A project with one sheet keeps that sheet's name in p.page.name (when it is not "Sheet 1"); with more it is in p.sheets.
function ensureSheets(p) {
  if (!Array.isArray(p.sheets) || !p.sheets.length) {
    p.sheets = [{ id: "sh1", name: String((p.page && p.page.name) || "Sheet 1"), page: null }]; p.sheet_active = "sh1";
    if (p.page) delete p.page.name;
  }
  return p.sheets;
}
export function switchSheet(p, id) {
  const list = ensureSheets(p), to = list.find(s => s.id === id), from = list.find(s => !s.page);
  if (!to || to === from) return p;
  from.page = p.page; p.page = to.page; to.page = null; p.sheet_active = to.id;
  return p;
}
// New sheet after the active one, made active. from: true = a copy of the active layout, false = the default layout,
// or a template key ("a3", "a1", "weekly") for a starter layout from PAGE_TEMPLATES (named after the template).
export function addSheet(p, name = null, from = true) {
  const list = ensureSheets(p), at = list.findIndex(s => !s.page), tpl = typeof from === "string";
  const page = tpl ? templatePage(from, p) : from ? JSON.parse(JSON.stringify(p.page)) : { ...defaultPage(), paper: p.page.paper, orientation: p.page.orientation };
  let n = list.length + 1, id = "sh" + n; while (list.some(s => s.id === id)) id = "sh" + ++n;
  const s = { id, name: name || (uniqueSheetName(list, tpl ? templateName(from, p) : `Sheet ${list.length + 1}`)), page };
  list.splice(at + 1, 0, s);
  return switchSheet(p, id);
}
export function removeSheet(p, id) {
  const list = p.sheets; if (!Array.isArray(list) || list.length < 2) return p;
  const i = list.findIndex(s => s.id === id); if (i < 0) return p;
  if (!list[i].page) switchSheet(p, list[i === 0 ? 1 : i - 1].id);
  list.splice(list.findIndex(s => s.id === id), 1);
  if (list.length === 1) { // back to the single-page form; the sheet keeps its name
    const n = list[0].name; delete p.sheets; delete p.sheet_active;
    if (n && n !== "Sheet 1") p.page.name = n; else delete p.page.name;
  }
  return p;
}
export function moveSheet(p, id, by) {
  const list = p.sheets; if (!Array.isArray(list)) return p;
  const i = list.findIndex(s => s.id === id), j = i + by; if (i < 0 || j < 0 || j >= list.length) return p;
  [list[i], list[j]] = [list[j], list[i]]; return p;
}

// ------------------------------------------------------------------ time spans
// A chart's time range: start and finish are "YYYY-MM-DD" (whole days; the finish day is drawn in full) or
// "YYYY-MM-DDTHH:MM" (exact; lets a sheet or saved view frame a possession to the hour).
export const hasTime = s => /T\d\d:\d\d/.test(String(s || ""));
export const timeEndMs = f => (hasTime(f) ? parseT(f) : parseT(f) + DAY);

// ------------------------------------------------------------------ sanitising
// A project file can come from anyone. Everything that goes into the chart drawing as an attribute (colours, ids,
// numbers, images) is checked here, so a crafted file cannot inject markup or script. Text is escaped where drawn.
const HEX6 = /^#[0-9a-f]{6}$/i, HEX3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const IMG = /^data:image\/(png|jpe?g|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=\s]*$/;
export const safeColour = (v, fb = null) => { if (typeof v !== "string") return fb; if (HEX6.test(v)) return v; const m = HEX3.exec(v); return m ? `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}` : fb; };
export const safeImage = v => (typeof v === "string" && IMG.test(v) ? v : null);
export const safeId = v => (v == null || v === "" ? v : String(v).replace(/[^\w.:-]/g, "_"));
const TIME = /^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/;
const num = (v, fb) => (v === "" || v == null || !Number.isFinite(+v) ? fb : +v);
const oneOf = (v, list, fb) => (list.includes(v) ? v : fb);
export function sanitise(p) {
  const arr = k => (Array.isArray(p[k]) ? p[k] : (p[k] = []));
  const c = p.chainage, t = p.time;
  for (const k of ["start_m", "end_m", "major_m", "minor_m", "snap_m", "repeat_days", "decimals"]) c[k] = num(c[k], k === "end_m" ? 1000 : 0);
  c.breaks = (c.breaks || []).map(b => ({ from_m: num(b.from_m, 0), to_m: num(b.to_m, 0) }));
  c.equations = (c.equations || []).map(e => ({ at_m: num(e.at_m, 0), value_m: num(e.value_m, 0) }));
  t.px_per_day = num(t.px_per_day, 2); t.work_days_per_week = num(t.work_days_per_week, 7);
  for (const s of arr("styles")) {
    s.colour = safeColour(s.colour, "#1F6E8C"); s.fill_colour = safeColour(s.fill_colour, null);
    s.kind = oneOf(s.kind, ["line", "bar", "block", "cut", "fill", "taper", "milestone"], "line");
    s.dash = oneOf(s.dash, Object.keys(DASHES), "solid"); s.fill_pattern = oneOf(s.fill_pattern, ["solid", "hatch", "crosshatch", "dots", "none"], "solid");
    s.marks = oneOf(s.marks, ["none", "tick", "arrow", "chevron", "cross", "dot", "flag"], "none");
    s.width = num(s.width, 2); s.fill_opacity = num(s.fill_opacity, 0.35); s.mark_spacing = num(s.mark_spacing, 22);
    if (s.label) { s.label.size = num(s.label.size, 11); s.label.colour = safeColour(s.label.colour, null); s.label.in_colour = !!s.label.in_colour; }
    if (s.footprint) for (const k of ["length_m", "lag_days", "opacity"]) s.footprint[k] = num(s.footprint[k], k === "opacity" ? 0.18 : 0);
  }
  for (const lt of arr("location_types")) { lt.id = safeId(lt.id); lt.colour = safeColour(lt.colour, "#5D6B70"); lt.row = num(lt.row, 1); }
  for (const l of arr("locations")) { l.id = safeId(l.id); l.type = safeId(l.type); l.colour = safeColour(l.colour, null); l.ch_m = num(l.ch_m, 0); l.to_m = num(l.to_m, null); l.row = num(l.row, null); l.pin_y = num(l.pin_y, null); }
  for (const s of arr("sections")) { s.id = safeId(s.id); s.from_m = num(s.from_m, 0); s.to_m = num(s.to_m, 0); }
  for (const m of arr("time_markers")) { m.id = safeId(m.id); m.colour = safeColour(m.colour, null); m.ch0_m = num(m.ch0_m, null); m.ch1_m = num(m.ch1_m, null); }
  for (const d of arr("datasets")) { d.id = safeId(d.id); d.lock_chainage = !!d.lock_chainage; }
  p.view.main_dataset = safeId(p.view.main_dataset); p.view.compare_dataset = safeId(p.view.compare_dataset) || null;
  for (const a of arr("activities")) {
    a.id = safeId(a.id); a.dataset = safeId(a.dataset); a.col = safeId(a.col) || null;
    a.ch0_m = num(a.ch0_m, 0); a.ch1_m = num(a.ch1_m, a.ch0_m); a.fin_ch0_m = num(a.fin_ch0_m, null); a.fin_ch1_m = num(a.fin_ch1_m, null);
    if (a.label) { if ("size" in a.label) a.label.size = num(a.label.size, null); if ("colour" in a.label) a.label.colour = safeColour(a.label.colour, null);
      for (const k of ["dx", "dy"]) if (k in a.label) { a.label[k] = num(a.label[k], 0); if (!a.label[k]) delete a.label[k]; } }
    if (a.links) a.links = a.links.map(l => ({ code: String(l.code ?? ""), type: oneOf(String(l.type || "FS").toUpperCase(), ["FS", "SS", "FF", "SF"], "FS"), lag_days: num(l.lag_days, 0) }));
  }
  for (const n of arr("notes")) { n.id = safeId(n.id); n.colour = safeColour(n.colour, "#18262B"); n.size = num(n.size, null); n.angle = num(n.angle, 0); n.ch_m = num(n.ch_m, 0); n.leader_ch_m = num(n.leader_ch_m, null); }
  for (const h of arr("hauls")) { h.id = safeId(h.id); h.colour = safeColour(h.colour, "#7F6000"); for (const k of ["from0_m", "from1_m", "to0_m", "to1_m"]) h[k] = num(h[k], null); h.from0_m ??= 0; h.to0_m ??= 0; }
  for (const pl of arr("progress_lines")) { pl.id = safeId(pl.id); pl.colour = safeColour(pl.colour, "#C00000"); pl.width = num(pl.width, null); pl.points = (pl.points || []).map(([d, m]) => [String(d), num(m, null)]); }
  for (const b of arr("bands")) { b.id = safeId(b.id); b.height = num(b.height, null); b.cut_colour = safeColour(b.cut_colour, null); b.fill_colour = safeColour(b.fill_colour, null); b.colours = (b.colours || []).map(x => safeColour(x, "#7F7F7F")); b.types = b.types ? b.types.map(safeId) : b.types; }
  for (const s of arr("side_cols")) { s.id = safeId(s.id); s.width = num(s.width, 90); s.side = oneOf(s.side, ["left", "right"], "left"); }
  for (const tr of arr("tracks")) tr.offset_px = num(tr.offset_px, 0);
  for (const v of arr("views")) { v.id = safeId(v.id); v.ch_from = num(v.ch_from, null); v.ch_to = num(v.ch_to, null); v.ppd = num(v.ppd, null); for (const k of ["t_from", "t_to"]) v[k] = TIME.test(String(v[k] || "")) ? String(v[k]) : null; }
  p.view.compare_look = oneOf(p.view.compare_look, ["dashed", "grey", "outline"], "dashed");
  p.view.text_scale = textScale(p.view.text_scale);
  p.view.window = cleanWindow(p.view.window); p.view.current_view = safeId(p.view.current_view) || null;
  if (p.resources) { for (const s of p.resources.series || []) { s.id = safeId(s.id); s.colour = safeColour(s.colour, "#7F7F7F"); } if (p.resources.panel) p.resources.panel.width = num(p.resources.panel.width, 150); }
  if (p.header_image) { p.header_image.data = safeImage(p.header_image.data); for (const k of ["height_px", "opacity", "nat_w", "nat_h", "ch_start_m", "ch_end_m"]) p.header_image[k] = num(p.header_image[k], k === "opacity" ? 1 : null); if (!p.header_image.data) p.header_image = null; }
  if (p.brand) { p.brand.logo = safeImage(p.brand.logo); p.brand.colour = safeColour(p.brand.colour, "#18262B"); p.brand.accent = safeColour(p.brand.accent, "#C00000"); p.brand.logo_w = num(p.brand.logo_w, 0); p.brand.logo_h = num(p.brand.logo_h, 0); }
  // every sheet: the one being edited (p.page) and the others in p.sheets
  const pages = [p.page, ...(Array.isArray(p.sheets) ? p.sheets.map(s => s && s.page) : [])].filter(pg => pg && typeof pg === "object");
  for (const pg of pages) {
    pg.text_scale = textScale(pg.text_scale);
    pg.paper = oneOf(pg.paper, Object.keys(PAPER_MM), "A3"); pg.orientation = oneOf(pg.orientation, ["landscape", "portrait"], "landscape");
    if (pg.margins_mm && typeof pg.margins_mm === "object") for (const k of ["top", "right", "bottom", "left"]) pg.margins_mm[k] = num(pg.margins_mm[k], 10);
    if (!Array.isArray(pg.blocks)) pg.blocks = [];
    for (const b of pg.blocks) { b.id = safeId(b.id); if (b.data) b.data = safeImage(b.data); for (const k of ["x", "y", "w", "h"]) b[k] = num(b[k], 0.1); b.font_size = num(b.font_size, null); b.ch_from = num(b.ch_from, null); b.ch_to = num(b.ch_to, null); }
  }
  for (const sg of (p.view.corridor && p.view.corridor.stages) || []) sg.colour = safeColour(sg.colour, null) || undefined;
  return p;
}

// ------------------------------------------------------------------ text size
// Chart text can be scaled from 90% to 150% (Chart layout for the screen and export, Page layout for the sheet).
// No chart text is drawn smaller than MIN_TEXT px, about 7 pt at full size.
export const MIN_TEXT = 8.5;
export const textScale = v => Math.min(1.5, Math.max(0.9, num(v, 1)));
export const TEXT_SIZES = [["0.9", "90%"], ["1", "100%"], ["1.1", "110%"], ["1.25", "125%"], ["1.5", "150%"]];
export const textPx = (size, scale = 1) => Math.max(MIN_TEXT, Math.round(size * textScale(scale) * 10) / 10);

// ------------------------------------------------------------------ colour checks: contrast on white, colour-blind clashes
const linC = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const linRgb = hex => { const c = safeColour(hex, "#000000"); return [1, 3, 5].map(i => linC(parseInt(c.slice(i, i + 2), 16))); };
const lumOf = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
// WCAG contrast ratio between two colours (1 to 21). Lines and labels want 3:1 or better against white paper.
export const contrastRatio = (a, b = "#FFFFFF") => { const x = lumOf(linRgb(a)), y = lumOf(linRgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const MIN_CONTRAST = 3;
// How a colour looks to people with red-green colour blindness (Viénot, Brettel and Mollon 1999, on linear RGB)
const CVD = { protan: [[0.11238, 0.88762, 0], [0.11238, 0.88762, 0], [0.00401, -0.00401, 1]], deutan: [[0.29275, 0.70725, 0], [0.29275, 0.70725, 0], [-0.02234, 0.02234, 1]] };
function labOf([r, g, b]) {
  const f = t => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const X = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), Y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), Z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * Y - 16, 500 * (X - Y), 200 * (Y - Z)];
}
// Colour difference (CIE76) as seen with normal vision, protanopia or deuteranopia. Under about 20 is hard to tell apart.
export function colourDistance(a, b, vision = "normal") {
  const m = CVD[vision], sim = c => (m ? m.map(r => Math.min(1, Math.max(0, r[0] * c[0] + r[1] * c[1] + r[2] * c[2]))) : c);
  const x = labOf(sim(linRgb(a))), y = labOf(sim(linRgb(b)));
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}
const lookOf = s => {
  const k = s.kind || "line", area = ["block", "cut", "fill", "taper"].includes(k);
  return [area ? "area" : k === "milestone" ? "milestone" : "line", area ? s.fill_pattern || "solid" : s.dash || "solid", area ? "" : s.marks || "none", area ? 0 : Math.round(Math.log((+s.width || 3) / 3) / Math.log(1.6))].join("|");
};
// Pairs of styles that people with red-green colour blindness (about 1 man in 12) may not tell apart: their colours
// look alike and they are drawn the same way (same line type, marks, width class or fill). Also flags styles whose
// colour looks like the red of the app's own overlays.
export function styleClashes(styles, { overlay = OVERLAY, limit = 20 } = {}) {
  const out = [], visions = ["normal", "protan", "deutan"];
  const worst = (a, b) => visions.map(v => [v, colourDistance(a, b, v)]).sort((x, y) => x[1] - y[1])[0];
  for (let i = 0; i < styles.length; i++) {
    const a = styles[i];
    for (let j = i + 1; j < styles.length; j++) {
      const b = styles[j]; if (lookOf(a) !== lookOf(b)) continue;
      const [vision, d] = worst(a.colour, b.colour); if (d < limit) out.push({ a: a.code, b: b.code, vision, distance: Math.round(d) });
    }
    // overlays have their own shapes (a line right across, arrows), so only a near match counts
    if (overlay) { const [vision, d] = worst(a.colour, overlay); if (d < limit * 0.6) out.push({ a: a.code, b: null, vision, distance: Math.round(d) }); }
  }
  return out;
}

// ------------------------------------------------------------------ the window on screen (saved views)
// Showing a saved view crops what is on screen to its stretch and dates. The crop is kept in p.view.window; the
// project's own chainage and dates are never changed by it, so "Whole project" always gets back to the full job.
// On screen the chart works in whole days: a view framed to the hour opens on the days that hold it (chart blocks on
// a sheet that use the view keep the exact hours). The window's "to" day is drawn in full, like the project finish.
const winFrom = t => (TIME.test(String(t || "")) ? String(t).slice(0, 10) : null);
const winTo = t => (!TIME.test(String(t || "")) ? null : hasTime(t) ? fmtT(timeEndMs(t) - 60000).slice(0, 10) : String(t));
function cleanWindow(w) {
  if (!w || typeof w !== "object") return null;
  const o = { ch_from: num(w.ch_from, null), ch_to: num(w.ch_to, null), t_from: winFrom(w.t_from), t_to: winTo(w.t_to), orientation: oneOf(w.orientation, ["down", "up"], null) };
  if (!(o.ch_from != null && o.ch_to > o.ch_from)) o.ch_from = o.ch_to = null;
  if (!(o.t_from && o.t_to && o.t_to >= o.t_from)) o.t_from = o.t_to = null;
  return o.ch_from == null && o.t_from == null && !o.orientation ? null : o;
}
// The project as it is drawn on screen: the same project, with the chainage and dates of the window in use.
export function onScreen(p) {
  const w = p && p.view && p.view.window; if (!w) return p;
  const c = w.ch_from != null && w.ch_to > w.ch_from ? { ...p.chainage, start_m: w.ch_from, end_m: w.ch_to } : p.chainage;
  const t = { ...p.time };
  if (w.t_from && w.t_to && w.t_to >= w.t_from) { t.start = w.t_from; t.finish = w.t_to; }
  if (w.orientation) t.orientation = w.orientation;
  return { ...p, chainage: c, time: t };
}
// A saved view of what is on screen now. ppd is the time zoom on screen, if known.
export function viewFromScreen(p, name, ppd = null) {
  const s = onScreen(p);
  return { id: newId("v_"), name, ch_from: s.chainage.start_m, ch_to: s.chainage.end_m, t_from: s.time.start, t_to: s.time.finish,
    hidden_styles: [...(p.view.hidden_styles || [])], orientation: s.time.orientation, dataset: p.view.main_dataset, ppd: ppd || null };
}
// Show a saved view, or the whole project when v is null. Only display settings change, never the project's extents.
export function showView(p, v) {
  if (!v) { p.view.window = null; p.view.current_view = null; return p; }
  const c = p.chainage, t = p.time;
  const w = cleanWindow({ ch_from: v.ch_from, ch_to: v.ch_to, t_from: v.t_from, t_to: v.t_to, orientation: v.orientation !== t.orientation ? v.orientation : null });
  // the parts of a view that match the whole project are no crop at all
  if (w && w.ch_from === c.start_m && w.ch_to === c.end_m) w.ch_from = w.ch_to = null;
  if (w && w.t_from === String(t.start).slice(0, 10) && w.t_to === String(t.finish).slice(0, 10)) w.t_from = w.t_to = null;
  p.view.window = cleanWindow(w);
  p.view.hidden_styles = [...(v.hidden_styles || [])];
  if (v.dataset && p.datasets.some(d => d.id === v.dataset)) p.view.main_dataset = v.dataset;
  p.view.current_view = v.id || null;
  return p;
}
// True when the screen shows less than the whole project
export const isCropped = p => !!(p && p.view && p.view.window && (p.view.window.ch_from != null || p.view.window.t_from != null));

// "YYYY-MM-DDTHH:MM" helpers on UTC milliseconds (wall-clock time, no zone)
export const parseT = s => { const [d, t = "00:00"] = String(s).trim().replace(" ", "T").split("T"); const [y, m, dd] = d.split("-").map(Number); const [hh, mm] = t.split(":").map(Number); return Date.UTC(y, m - 1, dd, hh || 0, mm || 0); };
export const fmtT = ms => new Date(ms).toISOString().slice(0, 16);
export const DAY = 864e5;

// ------------------------------------------------------------------ editing several activities at once
// Imported activities (P6, MS Project) keep their dates. A data set can also lock their chainage, so a stray drag
// cannot move them.
export const chainageLocked = (p, a) => !!(a && a.locked && (p.datasets.find(d => d.id === a.dataset) || {}).lock_chainage);
// Change display settings on many activities: style, data set, crew, line / track, label and footprint on or off,
// and a move along the chainage. Dates are never changed. Returns how many changed and how many were skipped.
export function bulkEdit(p, ids, ch = {}) {
  const set = new Set(ids), out = { changed: 0, skipped: 0 };
  const okStyle = ch.style && p.styles.some(s => s.code === ch.style), okDs = ch.dataset && p.datasets.some(d => d.id === ch.dataset), dm = +ch.shift_m || 0;
  for (const a of p.activities) {
    if (!set.has(a.id)) continue;
    if (dm && chainageLocked(p, a)) { out.skipped++; continue; }
    if (okStyle) a.style = ch.style;
    if (okDs) a.dataset = ch.dataset;
    if (ch.crew != null) a.crew = String(ch.crew);
    if (ch.track != null) a.track = String(ch.track);
    if (ch.label_show != null) a.label = { ...(a.label || {}), show: !!ch.label_show };
    if (ch.footprint != null) a.footprint = { ...(a.footprint || {}), enabled: !!ch.footprint };
    if (dm) { a.ch0_m += dm; a.ch1_m += dm; if (a.fin_ch0_m != null) a.fin_ch0_m += dm; if (a.fin_ch1_m != null) a.fin_ch1_m += dm; }
    out.changed++;
  }
  return out;
}
