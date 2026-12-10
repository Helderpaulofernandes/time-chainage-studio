// Page layout: paper, margins and placed blocks (title, title block, chart, legend, text). Used for print and export.
import { renderChart, renderLegend, geometry, PAPER, FONT as CHART_FONT } from "./render.js";
import { rowsOf } from "./extras.js";
import { esc, h, $, $$, download, niceDate, tms, clamp, uid, chToM, mToCh, lenFmt, DAY, MON } from "./util.js";
import { readImage, modal } from "./dialogs.js";
import { logoSvg, logoWidth } from "./brand.js";
import { TEXT_SIZES, PAGE_TEMPLATES, templateName, freeSpot, nudgeBlock, sheetList, withSheet, switchSheet, addSheet, removeSheet, moveSheet } from "./core/model.js";

export const PAPERS = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841], Letter: [279, 216], Ledger: [432, 279], "ANSI D": [864, 559] };
const UNITS_PER_MM = 3.5; // drawing units per millimetre inside placed blocks (sets text size on paper)
const FONT = CHART_FONT;

export function paperSize(pg) {
  const [a, b] = PAPERS[pg.paper] || PAPERS.A3;
  return pg.orientation === "portrait" ? [Math.min(a, b), Math.max(a, b)] : [Math.max(a, b), Math.min(a, b)];
}

// Fields that page text (text and title blocks, chart captions) can show: [token, name]. Typing "{" lists them.
export const PAGE_FIELDS = [["{title}", "Title"], ["{subtitle}", "Subtitle"], ["{project}", "Project name"], ["{company}", "Company (brand name)"],
  ["{client}", "Client"], ["{contract}", "Contract"], ["{revision}", "Revision"], ["{author}", "Prepared by"], ["{date}", "Today's date"],
  ["{dataset}", "Data set shown"], ["{scale}", "Chart scale"]];
const FIELD_VALUE = {
  title: (p, m) => m.title || p.name, subtitle: (p, m) => m.subtitle, project: p => p.name, company: p => (p.brand && p.brand.name) || "",
  client: (p, m) => m.client, contract: (p, m) => m.contract, revision: (p, m) => m.revision, author: (p, m) => m.author, date: () => niceDate(Date.now()),
  dataset: p => (p.datasets.find(d => d.id === p.view.main_dataset) || {}).name, scale: p => chartScale(p),
};
export function fillText(t, p) {
  const m = p.meta || {};
  return String(t || "").replace(/\{(\w+)\}/g, (x, k) => (FIELD_VALUE[k] ? FIELD_VALUE[k](p, m) ?? "" : x));
}

// Full page as SVG in millimetres.
export function renderPage(p, { selected = null, forPrint = false } = {}) {
  const pg = p.page, [PWmm, PHmm] = paperSize(pg), mg = pg.margins_mm;
  const AW = PWmm - mg.left - mg.right, AH = PHmm - mg.top - mg.bottom;
  let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PWmm} ${PHmm}" width="${PWmm}mm" height="${PHmm}mm" font-family="${FONT}">`;
  o += `<rect width="${PWmm}" height="${PHmm}" fill="#fff"/>`;
  if (!forPrint) o += `<rect x="${mg.left}" y="${mg.top}" width="${AW}" height="${AH}" fill="none" stroke="#9AA5A8" stroke-width=".2" stroke-dasharray="2 1.5"/>`;
  for (const b of pg.blocks) {
    const x = mg.left + b.x * AW, y = mg.top + b.y * AH, w = b.w * AW, hh = b.h * AH;
    const U = UNITS_PER_MM, iw = w * U, ih = hh * U;
    o += `<g data-block="${b.id}">`;
    if (b.kind === "chart") {
      const { svg } = renderChart(chartProject(p, b), { width: iw - 8, height: ih - 8, compact: iw < 1400, textScale: pg.text_scale || 1 });
      if (b.caption) o += `<text x="${x + 2}" y="${y + 4}" font-size="3" font-weight="700" fill="#18262B">${esc(fillText(b.caption, p))}</text>`;
      o += `<svg x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${hh - 2}" viewBox="0 0 ${iw - 8} ${ih - 8}" preserveAspectRatio="xMidYMid meet">${svg}</svg>`;
    } else if (b.kind === "legend") {
      const lg = renderLegend(p, { width: iw, size: b.font_size || 11 });
      const sc = Math.min(1, (ih - 16) / Math.max(1, lg.height));
      o += `<svg x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${hh - 4}" viewBox="0 0 ${(iw - 16) / sc} ${(ih - 16) / sc}">${lg.svg}</svg>`;
    } else if (b.kind === "image" && b.brand_logo) {
      if (p.brand && p.brand.logo) o += logoSvg(p.brand, x + 1, y + 1, w - 2, hh - 2, "center");
      else if (!forPrint) o += `<text x="${x + w / 2}" y="${y + hh / 2}" font-size="3" text-anchor="middle" fill="#9AA5A8">No brand logo yet: Project → Branding</text>`;
    } else if (b.kind === "image") {
      if (b.data) o += `<image href="${b.data}" x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${hh - 2}" preserveAspectRatio="xMidYMid meet"/>`;
      else if (!forPrint) o += `<text x="${x + w / 2}" y="${y + hh / 2}" font-size="3" text-anchor="middle" fill="#9AA5A8">Choose an image in the panel</text>`;
    } else if (b.kind === "titleblock") {
      const m = p.meta, cells = [["Project", m.title || p.name], ["Client", m.client], ["Contract", m.contract], ["Data set", (p.datasets.find(d => d.id === p.view.main_dataset) || {}).name],
        ["Revision", m.revision], ["Prepared by", m.author], ["Date", niceDate(Date.now())], ["Scale", chartScale(p) || `${pg.paper} ${pg.orientation}`]];
      // the brand logo takes a cell on the left of the title block
      const lw = p.brand && p.brand.logo ? Math.min(w * 0.3, logoWidth(p.brand, hh - 3) + 3) : 0;
      if (lw) { o += `<rect x="${x}" y="${y}" width="${lw}" height="${hh}" fill="#fff" stroke="#18262B" stroke-width=".2"/>` + logoSvg(p.brand, x + 1.5, y + 1.5, lw - 3, hh - 3, "center"); }
      const cols = 2, rows = Math.ceil(cells.length / cols), cw = (w - lw) / cols, rh = hh / rows;
      cells.forEach(([k, v], i) => {
        const cx = x + lw + (i % cols) * cw, cy = y + Math.floor(i / cols) * rh;
        o += `<rect x="${cx}" y="${cy}" width="${cw}" height="${rh}" fill="none" stroke="#18262B" stroke-width=".2"/>`;
        o += `<text x="${cx + 1.2}" y="${cy + Math.min(2.6, rh * .35)}" font-size="${Math.min(1.9, rh * .28)}" fill="#5D6B70" letter-spacing=".1">${esc(k.toUpperCase())}</text>`;
        o += `<text x="${cx + 1.2}" y="${cy + rh - Math.min(1.4, rh * .2)}" font-size="${Math.min(3.4, rh * .45)}" fill="#18262B">${esc(clip(v || "", cw / (Math.min(3.4, rh * .45) * .5)))}</text>`;
      });
    } else if (b.kind === "summary") {
      o += summaryBlock(p, b, x, y, w, hh);
    } else if (b.kind === "calendar") {
      o += calendarBlock(p, b, x, y, w, hh);
    } else {
      const L = layoutText(b, p, w, hh);
      let ty = y + PAD;
      if (L.head) {
        ty += L.headSize;
        o += `<text x="${x + PAD}" y="${ty}" font-size="${L.headSize}" font-weight="700" letter-spacing=".15" fill="#18262B">${esc(L.head)}</text>`;
        ty += L.headSize * 0.45;
        o += `<line x1="${x + PAD}" x2="${x + w - PAD}" y1="${ty}" y2="${ty}" stroke="#18262B" stroke-width=".2"/>`;
        ty += L.headSize * 0.35;
      }
      L.lines.forEach(ln => {
        ty += L.fsz * LINE;
        o += `<text x="${x + PAD}" y="${ty}" font-size="${L.fsz}" font-weight="${b.bold ? 700 : 400}" fill="#18262B" xml:space="preserve">${esc(ln)}</text>`;
      });
      if (L.hidden && !forPrint) o += `<text x="${x + w - PAD}" y="${y + hh - 1}" font-size="2.4" text-anchor="end" fill="#B13A3A">+${L.hidden} more lines</text>`;
      overflow[b.id] = L.hidden;
    }
    if (b.border) o += `<rect x="${x}" y="${y}" width="${w}" height="${hh}" fill="none" stroke="#18262B" stroke-width=".3"/>`;
    if (!forPrint) {
      o += `<rect class="blk" data-block="${b.id}" x="${x}" y="${y}" width="${w}" height="${hh}" fill="transparent" stroke="${selected === b.id ? PAPER.sel : "transparent"}" stroke-width=".8"/>`;
      if (selected === b.id) o += `<rect data-resize="${b.id}" x="${x + w - 3}" y="${y + hh - 3}" width="6" height="6" fill="${PAPER.sel}"/>`;
      o += `<text x="${x + 1}" y="${y - 1}" font-size="2.2" fill="#9AA5A8" pointer-events="none">${esc(blockName(b))}</text>`;
    }
    o += `</g>`;
  }
  return o + "</svg>";
}
const clip = (s, n) => (String(s).length > n ? String(s).slice(0, Math.max(1, Math.floor(n) - 1)) + "…" : String(s));

// ------------------------------------------------------------------ text blocks: heading, word wrap, shrink to fit
const PAD = 1.5, LINE = 1.25, PT = 0.3528; // mm padding, line spacing, mm per point
const overflow = {}; // block id -> lines that did not fit at the last draw
const KIND_NAMES = { text: "Text", title: "Title", legend: "Legend", titleblock: "Title block", chart: "Chart", image: "Image", summary: "Summary", calendar: "Calendar" };
export const blockName = b => (b.title || "").trim() || KIND_NAMES[b.kind] || b.kind;
let measureCtx = null;
function textWidthMm(s, sizeMm, bold) {
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  measureCtx.font = `${bold ? 700 : 400} 100px "IBM Plex Sans Condensed", "Arial Narrow", Arial, sans-serif`;
  return (measureCtx.measureText(s).width / 100) * sizeMm;
}
function wrap(text, maxMm, sizeMm, bold) {
  const out = [];
  for (const para of String(text).split("\n")) {
    if (!para.trim()) { out.push(""); continue; }
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const tryLine = line ? line + " " + word : word;
      if (textWidthMm(tryLine, sizeMm, bold) <= maxMm) { line = tryLine; continue; }
      if (line) out.push(line);
      // a single word wider than the block is broken across lines
      let w = word;
      while (textWidthMm(w, sizeMm, bold) > maxMm && w.length > 1) {
        let n = w.length - 1;
        while (n > 1 && textWidthMm(w.slice(0, n) + "-", sizeMm, bold) > maxMm) n--;
        out.push(w.slice(0, n) + "-"); w = w.slice(n);
      }
      line = w;
    }
    out.push(line);
  }
  return out;
}
export function layoutText(b, p, w, hh) {
  const showHead = b.kind === "text" && b.show_title !== false && (b.title || "").trim();
  const base = (b.font_size || 12) * PT;
  const maxW = Math.max(1, w - 2 * PAD);
  let fsz = base, lines, avail, headSize = 0;
  for (let i = 0; i < 40; i++) {
    headSize = showHead ? fsz * 1.1 : 0;
    avail = hh - 2 * PAD - (showHead ? headSize * 1.8 : 0);
    lines = wrap(fillText(b.text, p), maxW, fsz, b.bold);
    if (!b.shrink || lines.length * fsz * LINE <= avail || fsz <= 1.4) break;
    fsz *= 0.94;
  }
  const fit = Math.max(0, Math.floor(avail / (fsz * LINE)));
  return { head: showHead ? b.title.trim().toUpperCase() : "", headSize, fsz, lines: lines.slice(0, fit), hidden: Math.max(0, lines.length - fit),
    shrunkPt: Math.round((fsz / PT) * 10) / 10 };
}

// ------------------------------------------------------------------ page layout view controller
export function pageView(app) {
  const root = $("#page-view");
  let sel = null, selSheet = null, drag = null, zoom = 1; // zoom 1 = whole sheet fits the window
  // the selected block belongs to one sheet: drop it when another sheet is shown (undo, redo, another project) or it is gone
  function checkSel() {
    const act = app.p ? app.p.sheet_active || "sh1" : null;
    if (act !== selSheet) { sel = null; selSheet = act; }
    if (sel && !(app.p && app.p.page.blocks.some(b => b.id === sel))) sel = null;
  }
  // size the sheet on screen; keep the point under the cursor (or the centre) still when zooming
  // every sheet is drawn, one under the other, so the pages scroll like a PDF; the active sheet is the one edited
  const activeSvg = () => $("#page-canvas .page-sheet.active > svg");
  function size(anchor) {
    const [W, H] = paperSize(app.p.page), area = $("#page-canvas"), svg = activeSvg(); if (!svg) return;
    const r0 = svg.getBoundingClientRect(), a = area.getBoundingClientRect();
    const cx = anchor ? anchor.clientX : a.left + a.width / 2, cy = anchor ? anchor.clientY : a.top + a.height / 2;
    const fx = r0.width ? (cx - r0.left) / r0.width : .5, fy = r0.height ? (cy - r0.top) / r0.height : .5;
    const fit = Math.max(0.05, Math.min((area.clientWidth - 40) / W, (area.clientHeight - 40) / H)) * zoom;
    for (const sv of area.querySelectorAll(".page-sheet > svg")) { // each sheet at the same scale (mm to pixels)
      const [w, hh] = sv.getAttribute("viewBox").split(" ").slice(2).map(Number);
      sv.setAttribute("width", (w * fit).toFixed(0)); sv.setAttribute("height", (hh * fit).toFixed(0));
    }
    if (anchor !== undefined) { const r1 = svg.getBoundingClientRect(); area.scrollLeft += r1.left + fx * r1.width - cx; area.scrollTop += r1.top + fy * r1.height - cy; }
    const st = $("#st-cursor"); if (st && app.view === "page") st.textContent = `Page zoom ${Math.round(zoom * 100)}%`;
  }
  function draw() {
    checkSel();
    const area = $("#page-canvas"), sl = area.scrollLeft, stp = area.scrollTop, list = sheetList(app.p), many = list.length > 1;
    area.classList.toggle("many", many);
    const tabs = `<div class="sheet-tabs" role="tablist">` + list.map((s, i) => `<button type="button" role="tab" class="sheet-tab${s.active ? " active" : ""}" data-tab="${esc(s.id)}" aria-selected="${s.active}">${i + 1}. ${esc(s.name)}</button>`).join("")
      + `<button type="button" class="sheet-tab add" data-tab-add="1" title="New sheet: a copy of the one being edited">+</button></div>`;
    area.innerHTML = tabs + list.map((s, i) => `<div class="page-sheet${s.active ? " active" : ""}" data-sheet="${esc(s.id)}">`
      + (many ? `<div class="sheet-tag">${i + 1}. ${esc(s.name)}${s.active ? "" : " · click to edit"}</div>` : "")
      // other sheets draw as printed (no guides or handles); only the active one can be edited
      + renderPage(withSheet(app.p, s), s.active ? { selected: sel } : { forPrint: true }) + `</div>`).join("");
    size(); area.scrollLeft = sl; area.scrollTop = stp;
    side(); trackScroll();
  }
  // the tab of the sheet most in view is underlined while scrolling; the edited sheet's tab stays filled
  function trackScroll() {
    const area = $("#page-canvas"), top = area.getBoundingClientRect().top + 60; let best = null, bd = Infinity;
    for (const el of area.querySelectorAll(".page-sheet")) { const r = el.getBoundingClientRect(), d = r.top <= top && r.bottom > top ? 0 : Math.abs(r.top - top); if (d < bd) { bd = d; best = el.dataset.sheet; } }
    for (const t of area.querySelectorAll(".sheet-tab[data-tab]")) t.classList.toggle("inview", t.dataset.tab === best);
  }
  $("#page-canvas").addEventListener("scroll", () => requestAnimationFrame(trackScroll), { passive: true });
  function showActive() {
    const area = $("#page-canvas"), el = $("#page-canvas .page-sheet.active"), bar = $("#page-canvas .sheet-tabs");
    if (el && $$("#page-canvas .page-sheet").length > 1) area.scrollTo({ top: area.scrollTop + el.getBoundingClientRect().top - area.getBoundingClientRect().top - (bar ? bar.offsetHeight : 0) - 8, behavior: "smooth" });
  }
  function zoomBy(f, e) { const z = clamp(zoom * f, 0.25, 10); if (z === zoom) return; zoom = z; size(e || null); }
  function fit() { zoom = 1; size(); }
  const say = t => { const l = $("#page-live"); if (l) l.textContent = t; const st = $("#st-cursor"); if (st) st.textContent = t; };
  const where = b => `${blockName(b)}: left ${+(b.x * 100).toFixed(1)}%, top ${+(b.y * 100).toFixed(1)}%`;
  // ---- sheets: switch, add (a copy, or a starter template), rename, move, delete. Each is one undo step.
  const sheetName = id => (sheetList(app.p).find(s => s.id === id) || {}).name || "sheet";
  function sheetAct(label, f, after) {
    app.commit(label); f(); sel = null; app.changed(false); draw(); showActive(); if (after) after();
  }
  function showSheet(id) {
    if (sheetList(app.p).find(s => s.active)?.id === id) return showActive(); // already edited: just scroll to it
    sheetAct(`Show sheet ${sheetName(id)}`, () => switchSheet(app.p, id));
  }
  const addCopy = () => sheetAct("Add sheet", () => addSheet(app.p), () => say(`Added ${sheetName(app.p.sheet_active)}, a copy of the sheet before it.`));
  function newSheet() {
    const opts = [["copy", `A copy of "${sheetName(sheetList(app.p).find(s => s.active).id)}"`, "The same paper, blocks and settings as the sheet being edited."],
      ...Object.keys(PAGE_TEMPLATES).map(k => [k, templateName(k, app.p), PAGE_TEMPLATES[k].hint])];
    let pick = "copy";
    const name = h("input", { id: "ns-name", placeholder: "Leave blank for a name from the choice above" });
    modal({ title: "New sheet", body: box => box.append(
      h("fieldset", {}, h("legend", {}, "Start from"), ...opts.map(([k, t, hint]) => h("div", {},
        h("label", { class: "chk" }, h("input", { type: "radio", name: "ns-from", value: k, checked: k === pick, onchange: () => { pick = k; } }), " " + t),
        h("p", { class: "hint", style: "margin-left:22px" }, hint)))),
      lbl("Name", name)),
    buttons: [{ label: "Cancel" }, { label: "Create", primary: true, onClick: ({ close }) => {
      close();
      sheetAct("Add sheet", () => addSheet(app.p, name.value.trim() || null, pick === "copy" ? true : pick),
        () => app.toast(`Added the sheet "${sheetName(app.p.sheet_active)}". It is the one being edited now.`, { undo: true }));
    } }] });
  }
  function renameSheet(id, v) {
    const s = (app.p.sheets || []).find(x => x.id === id); v = String(v || "").trim();
    if (!s || !v || v === s.name) return draw();
    sheetAct(`Rename sheet ${s.name}`, () => { s.name = v.slice(0, 120); });
  }
  function deleteSheet(id) {
    const n = sheetName(id); if (sheetList(app.p).length < 2) return;
    sheetAct(`Delete sheet ${n}`, () => removeSheet(app.p, id), () => app.toast(`Deleted the sheet "${n}".`, { undo: true }));
  }
  // ---- blocks: add in the next free space, delete, and move with the keys
  function addBlock(k) {
    const pg = app.p.page, [w, hh] = ADD_SIZE[k], spot = freeSpot(pg.blocks, w, hh);
    app.commit(`Add ${KIND_NAMES[k].toLowerCase()}`);
    const nb = { id: uid("b"), kind: k, ...spot, text: k === "text" ? "Text" : "", font_size: k === "summary" ? 9 : 11, border: true, ...(k === "calendar" ? { months: 3 } : {}) };
    delete nb.overlap; pg.blocks.push(nb); sel = nb.id; app.changed(false); draw();
    if (spot.overlap) app.toast(`There was no free space, so the new ${KIND_NAMES[k].toLowerCase()} overlaps another block. Drag it, or select it and use the arrow keys.`);
    else say(`Added ${where(nb)}`);
  }
  function delBlock(b) {
    const pg = app.p.page; app.commit(`Delete ${blockName(b)}`);
    pg.blocks = pg.blocks.filter(x => x !== b); sel = null; app.changed(false); draw();
    app.toast(`Deleted ${blockName(b)}.`, { undo: true });
  }
  let nudge = null;
  const canvas = $("#page-canvas");
  canvas.addEventListener("keydown", e => {
    if (!app.p || app.view !== "page" || e.ctrlKey || e.metaKey || e.altKey || e.target.closest(".sheet-tabs")) return; // keys on a tab are the tab's own
    checkSel();
    const pg = app.p.page, b = pg.blocks.find(x => x.id === sel), done = () => { e.preventDefault(); e.stopPropagation(); };
    if (e.key === "]" || e.key === "[") { // next or previous block
      if (!pg.blocks.length) return say("This sheet has no blocks.");
      const i = pg.blocks.indexOf(b), n = pg.blocks.length, nb = pg.blocks[i < 0 ? (e.key === "]" ? 0 : n - 1) : (i + (e.key === "]" ? 1 : n - 1)) % n];
      done(); sel = nb.id; draw(); say(where(nb)); return;
    }
    if (!b) return; // with no block selected the arrow keys scroll the sheet
    if (e.key === "Escape") { done(); sel = null; draw(); say("No block selected."); return; }
    if (e.key === "Delete" || e.key === "Backspace") { done(); delBlock(b); return; }
    if (e.key === "Enter") { done(); $("#pg-blk-first")?.focus(); return; }
    const step = e.shiftKey ? 0.05 : 0.005, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    done();
    if (!nudgeBlock({ ...b }, ...d)) return say(`${blockName(b)} is at the edge of the sheet.`);
    if (!nudge || nudge.id !== b.id || nudge.top !== app.undoS.at(-1)) { app.commit(`Move ${blockName(b)}`); nudge = { id: b.id }; }
    clearTimeout(nudge.t); nudge.t = setTimeout(() => (nudge = null), 1500);
    nudgeBlock(b, ...d); nudge.top = app.undoS.at(-1); app.changed(false); draw(); say(where(b));
  });
  function side() {
    const pg = app.p.page, panel = $("#page-side"); panel.innerHTML = "";
    const set = (k, v) => { app.commit(); pg[k] = v; app.changed(false); draw(); };
    sheetsPanel(panel);
    panel.append(h("h3", {}, "Page setup"),
      lbl("Paper", selEl(Object.keys(PAPERS), pg.paper, v => set("paper", v))),
      lbl("Orientation", selEl(["landscape", "portrait"], pg.orientation, v => set("orientation", v))),
      h("div", { class: "row2" }, ...["top", "right", "bottom", "left"].map(k => lbl(`Margin ${k} (mm)`, numEl(pg.margins_mm[k], v => { app.commit(); pg.margins_mm[k] = v; app.changed(false); draw(); })))),
      lbl("Chart text size", selKV(TEXT_SIZES, String(pg.text_scale || 1), v => set("text_scale", +v))),
      h("p", { class: "hint" }, "Makes all text in the chart blocks bigger. Use 125% or more if the sheet will be printed smaller, for example A3 on A4."));
    const b = pg.blocks.find(x => x.id === sel);
    panel.append(h("h3", {}, b ? `Block: ${blockName(b)}` : "Blocks"));
    if (!b) panel.append(h("p", { class: "hint" }, "Click a block on the page to move it, resize it from its corner, or edit it here. With the sheet selected, ] and [ pick the next or previous block, the arrow keys move it and Delete removes it. In text, type { to add a field such as the title, date or scale."));
    if (b) {
      const upd = (k, v) => { app.commit(); b[k] = v; app.changed(false); draw(); };
      const left = numEl(+(b.x * 100).toFixed(1), v => upd("x", clamp(v / 100, 0, 1))); left.id = "pg-blk-first";
      panel.append(h("div", { class: "row2" },
        lbl("Left (%)", left), lbl("Top (%)", numEl(+(b.y * 100).toFixed(1), v => upd("y", clamp(v / 100, 0, 1)))),
        lbl("Width (%)", numEl(+(b.w * 100).toFixed(1), v => upd("w", clamp(v / 100, 0.02, 1)))), lbl("Height (%)", numEl(+(b.h * 100).toFixed(1), v => upd("h", clamp(v / 100, 0.02, 1))))),
        h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!b.border, onchange: e => upd("border", e.target.checked) }), " Border"));
      panel.append(lbl("Name", h("input", { value: b.title || "", placeholder: KIND_NAMES[b.kind] || b.kind, onchange: e => upd("title", e.target.value) })));
      if (b.kind === "text") panel.append(h("label", { class: "chk" }, h("input", { type: "checkbox", checked: b.show_title !== false, onchange: e => upd("show_title", e.target.checked) }), " Show the name as a heading in the block"));
      if (b.kind === "text" || b.kind === "title") {
        panel.append(lbl("Text", fieldBox("textarea", { rows: 8, id: "pg-text" }, b.text || "", v => upd("text", v))),
          h("div", { class: "row2" }, lbl("Font size (pt)", numEl(b.font_size || 12, v => upd("font_size", v))), h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!b.bold, onchange: e => upd("bold", e.target.checked) }), " Bold")),
          h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!b.shrink, onchange: e => upd("shrink", e.target.checked) }), " Shrink text to fit the block"));
        const pg2 = app.p.page, [W2, H2] = paperSize(pg2), mg = pg2.margins_mm;
        const L = layoutText(b, app.p, b.w * (W2 - mg.left - mg.right), b.h * (H2 - mg.top - mg.bottom));
        panel.append(h("p", { class: L.hidden ? "msg err" : "hint" }, L.hidden
          ? `${L.hidden} line${L.hidden > 1 ? "s don't" : " doesn't"} fit. Make the block taller, the text smaller, or tick Shrink text to fit.`
          : b.shrink && L.shrunkPt < (b.font_size || 12) ? `Text shrunk to ${L.shrunkPt} pt to fit.` : "Text wraps to the block width. Start a new line with Enter."));
      }
      if (b.kind === "legend") panel.append(lbl("Text size", numEl(b.font_size || 11, v => upd("font_size", v))));
      if (b.kind === "chart") {
        const p = app.p, vw = b.view_id ? (p.views || []).find(v => v.id === b.view_id) : null;
        panel.append(h("p", { class: "hint" }, "Each chart block can show its own stretch and data set, so one sheet can hold the whole scope and regional close-ups."),
          lbl("Saved view", selKV([["", "None (set the stretch here)"], ...(p.views || []).map(v => [v.id, v.name])], vw ? b.view_id : "", v => upd("view_id", v || null))),
          h("div", { class: "row2" }, lbl("From (blank = project start)", h("input", { value: b.ch_from == null ? "" : mToCh(p, b.ch_from), disabled: !!vw, onchange: e => upd("ch_from", e.target.value === "" ? null : chToM(p, e.target.value)) })),
            lbl("To (blank = project end)", h("input", { value: b.ch_to == null ? "" : mToCh(p, b.ch_to), disabled: !!vw, onchange: e => upd("ch_to", e.target.value === "" ? null : chToM(p, e.target.value)) }))),
          vw ? h("p", { class: "hint" }, `The saved view "${vw.name}" sets the stretch and dates. Choose None to set From and To here.`) : null,
          lbl("Data set shown", selKV([["", "The one on screen"], ...p.datasets.map(d => [d.id, d.name])], b.dataset || "", v => upd("dataset", v || null))),
          lbl("Caption", fieldBox("input", { id: "pg-caption", placeholder: "e.g. Northern region" }, b.caption || "", v => upd("caption", v))),
          h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!b.no_bands, onchange: e => upd("no_bands", e.target.checked) }), " Leave out the bands"),
          h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!b.no_side, onchange: e => upd("no_side", e.target.checked) }), " Leave out side columns and the resource panel"));
      }
      if (b.kind === "summary") {
        const on = new Set(b.metrics || SUMMARY_DEFAULT);
        panel.append(h("p", { class: "hint" }, "Totals worked out from the project. Tick what to show."),
          ...Object.entries(SUMMARY).map(([k, d]) => h("label", { class: "chk" }, h("input", { type: "checkbox", checked: on.has(k), onchange: e => { e.target.checked ? on.add(k) : on.delete(k); upd("metrics", [...on]); } }), " " + d.name)),
          lbl("Text size (pt)", numEl(b.font_size || 9, v => upd("font_size", v))));
      }
      if (b.kind === "calendar") {
        panel.append(h("p", { class: "hint" }, "Months of the programme with non-working days (from the working days per week) and stand-downs shaded."),
          h("div", { class: "row2" }, lbl("First month", h("input", { type: "month", value: (b.from || app.p.time.start || "").slice(0, 7), onchange: e => upd("from", e.target.value) })),
            lbl("Months", numEl(b.months || 12, v => upd("months", clamp(Math.round(v), 1, 48))))));
      }
      if (b.kind === "image") panel.append(h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!b.brand_logo, onchange: e => upd("brand_logo", e.target.checked) }), " Use the project's brand logo (changes with the branding)"));
      if (b.kind === "image" && !b.brand_logo) panel.append(lbl("Image (logo, key plan…)", h("input", { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp,image/svg+xml",
        onchange: async e => { try { const im = await readImage(e.target.files[0]); upd("data", im.data); } catch (err) { app.toast(err.message, { kind: "err" }); } } })));
      panel.append(h("div", { class: "btns" }, h("button", { type: "button", class: "danger", onclick: () => delBlock(b) }, "Delete block")));
    }
    panel.append(h("h3", {}, "Add a block"), h("div", { class: "btns" },
      ...Object.keys(ADD_SIZE).map(k => h("button", { type: "button", onclick: () => addBlock(k) }, `Add ${KIND_NAMES[k].toLowerCase()}`))),
      h("p", { class: "hint" }, "A new block goes in the first free space on the sheet."));
    panel.append(h("h3", {}, "Output"), h("div", { class: "btns" },
      h("button", { type: "button", class: "primary", onclick: () => printPage(app.p) }, sheetList(app.p).length > 1 ? `Print all ${sheetList(app.p).length} sheets…` : "Print…"),
      sheetList(app.p).length > 1 ? h("button", { type: "button", onclick: () => printPage(app.p, { only: "active" }) }, "Print this sheet…") : null,
      h("button", { type: "button", onclick: () => download(`${slug(app.p.name)}.svg`, renderPage(app.p, { forPrint: true }), "image/svg+xml") }, "Export SVG"),
      h("button", { type: "button", onclick: () => exportPng(app.p) }, "Export PNG")),
      h("p", { class: "hint" }, "To make a PDF, choose Print and pick “Save as PDF” as the printer: every sheet goes into the one PDF, one sheet per page. Sheets of different paper sizes print on the first sheet's size. Export SVG / PNG save the sheet shown."));
  }
  // Sheets: several page layouts in one project, printed in order. Each sheet's chart blocks can show their own saved
  // view, so a sheet can hold the whole programme by the week and the next one a possession by the hour.
  function sheetsPanel(panel) {
    const list = sheetList(app.p), cur = list.find(s => s.active), n = list.length;
    const pick = selKV(list.map((s, i) => [s.id, `${i + 1}. ${s.name}`]), cur.id, id => showSheet(id));
    pick.setAttribute("aria-label", "Sheet being edited");
    panel.append(h("h3", {}, `Sheets (${n})`), lbl("Sheet shown", pick));
    if (n > 1) panel.append(lbl("Sheet name", h("input", { value: cur.name, onchange: e => renameSheet(cur.id, e.target.value) })));
    panel.append(h("div", { class: "btns" },
      h("button", { type: "button", title: "A new sheet after this one, starting as a copy of this layout", onclick: addCopy }, "New sheet (copy)"),
      h("button", { type: "button", title: "A new sheet from a copy of this one or a starter layout: A3 chart sheet, A1 client issue, weekly update", onclick: newSheet }, "New sheet from…"),
      n > 1 ? h("button", { type: "button", onclick: () => sheetAct(`Move sheet ${cur.name} up`, () => moveSheet(app.p, cur.id, -1)), disabled: list[0].id === cur.id }, "Move up") : null,
      n > 1 ? h("button", { type: "button", onclick: () => sheetAct(`Move sheet ${cur.name} down`, () => moveSheet(app.p, cur.id, 1)), disabled: list[n - 1].id === cur.id }, "Move down") : null,
      n > 1 ? h("button", { type: "button", class: "danger", onclick: () => deleteSheet(cur.id) }, "Delete sheet") : null));
    panel.append(h("p", { class: "hint" }, n > 1 ? "Each chart block can show a saved view (Chart → Saved views), so each sheet can have its own dates and timescale, down to the hour."
      : "Add a sheet to keep more than one page in the project, for example an A1 client issue and an A3 weekly update. Print puts every sheet in one PDF."));
  }
  // a tab chosen with the keyboard (Enter or Space) arrives as a click with no pointer: do what a pointer press does
  root.addEventListener("click", e => { const tab = !e.detail && e.target.closest(".sheet-tab"); if (tab) { if (tab.dataset.tabAdd) addCopy(); else showSheet(tab.dataset.tab); } });
  function pt(e) { const svg = activeSvg(), r = svg.getBoundingClientRect(), [W, H] = paperSize(app.p.page); return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H }; }
  root.addEventListener("pointerdown", e => {
    const tab = e.target.closest(".sheet-tab");
    if (tab) { if (tab.dataset.tabAdd) addCopy(); else showSheet(tab.dataset.tab); return; } // tabs: jump to a sheet (and edit it), or add one
    const sh = e.target.closest(".page-sheet");
    if (sh && !sh.classList.contains("active")) { // a click on another sheet makes it the one edited
      const y0 = sh.getBoundingClientRect().top; app.commit(`Show sheet ${sheetName(sh.dataset.sheet)}`); switchSheet(app.p, sh.dataset.sheet); sel = null; app.changed(false); draw();
      const nw = $(`#page-canvas .page-sheet[data-sheet="${CSS.escape(sh.dataset.sheet)}"]`); if (nw) $("#page-canvas").scrollTop += nw.getBoundingClientRect().top - y0;
      return;
    }
    const rs = e.target.closest("[data-resize]"), bl = e.target.closest("[data-block]");
    if (e.target.closest("#page-canvas")) canvas.focus({ preventScroll: true }); // so the arrow keys and Delete act on the sheet
    if (!rs && !bl) { if (e.target.closest("#page-canvas")) { sel = null; draw(); } return; }
    const id = (rs || bl).dataset.resize || (rs || bl).dataset.block, b = app.p.page.blocks.find(x => x.id === id);
    sel = id; drag = { b, mode: rs ? "size" : "move", p0: pt(e), orig: { ...b }, snap: app.snap() };
    try { e.target.setPointerCapture?.(e.pointerId); } catch (err) { /* pointer already gone */ } draw();
  });
  root.addEventListener("pointermove", e => {
    if (!drag) return;
    const pg = app.p.page, [W, H] = paperSize(pg), AW = W - pg.margins_mm.left - pg.margins_mm.right, AH = H - pg.margins_mm.top - pg.margins_mm.bottom;
    const q = pt(e), dx = (q.x - drag.p0.x) / AW, dy = (q.y - drag.p0.y) / AH, b = drag.b, o = drag.orig, snap = v => Math.round(v * 200) / 200;
    if (drag.mode === "move") { b.x = snap(clamp(o.x + dx, 0, 1 - b.w)); b.y = snap(clamp(o.y + dy, 0, 1 - b.h)); }
    else { b.w = snap(clamp(o.w + dx, .03, 1 - b.x)); b.h = snap(clamp(o.h + dy, .03, 1 - b.y)); }
    // move the block's drawing (or its outline when resizing) instead of redrawing the whole page on every mouse move
    const svg = activeSvg(), g = svg && svg.querySelector(`g[data-block="${b.id}"]`);
    if (!g) return draw();
    if (drag.mode === "move") g.setAttribute("transform", `translate(${((b.x - o.x) * AW).toFixed(2)},${((b.y - o.y) * AH).toFixed(2)})`);
    else {
      const r = g.querySelector("rect.blk"), hd = g.querySelector("[data-resize]"), x = +r.getAttribute("x"), y = +r.getAttribute("y");
      r.setAttribute("width", b.w * AW); r.setAttribute("height", b.h * AH); r.setAttribute("stroke-dasharray", "2 1");
      if (hd) { hd.setAttribute("x", x + b.w * AW - 3); hd.setAttribute("y", y + b.h * AH - 3); }
    }
  });
  root.addEventListener("pointerup", () => { if (drag) { app.pushUndo(drag.snap); drag = null; app.changed(false); draw(); } });
  return { draw, zoomBy, fit };
}

// Starting size of each kind of new block (fractions of the printable area), in the order of the Add buttons
const ADD_SIZE = { text: [0.2, 0.12], title: [0.4, 0.07], image: [0.12, 0.12], legend: [0.17, 0.3], titleblock: [0.28, 0.08], chart: [0.4, 0.4], summary: [0.18, 0.16], calendar: [0.21, 0.24] };

// A text box (or text area) with a list of page fields. Typing "{" opens the list and the letters after it narrow
// it; Up and Down pick, Enter or Tab puts the field in, Esc closes the list. "Insert field ▾" opens the whole list.
// Focus stays in the box all the time, so the box saves as usual when it loses focus.
let fieldSeq = 0;
function fieldBox(tag, attrs, value, on) {
  const el = h(tag, { ...attrs, onchange: e => on(e.target.value) }, tag === "textarea" ? value : null);
  if (tag !== "textarea") el.value = value;
  const lid = `pf-list-${++fieldSeq}`, list = h("div", { class: "menu-list pop fieldpick", id: lid, role: "listbox", "aria-label": "Fields", hidden: true });
  el.setAttribute("aria-autocomplete", "list"); el.setAttribute("aria-controls", lid); el.setAttribute("aria-expanded", "false");
  let from = null, items = [], cur = 0; // from: where the "{" is, or -1 when opened with the button
  const close = () => { list.hidden = true; from = null; el.setAttribute("aria-expanded", "false"); el.removeAttribute("aria-activedescendant"); };
  const mark = i => { cur = i; items.forEach((it, j) => it.setAttribute("aria-selected", j === i)); if (items[i]) { el.setAttribute("aria-activedescendant", items[i].id); items[i].scrollIntoView({ block: "nearest" }); } };
  const fill = () => {
    const q = from >= 0 ? el.value.slice(from + 1, el.selectionStart).toLowerCase() : "";
    if (from >= 0 && (el.selectionStart <= from || !/^\w*$/.test(q))) return close();
    const shown = PAGE_FIELDS.filter(([tok, name]) => !q || tok.slice(1).startsWith(q) || name.toLowerCase().includes(q));
    if (!shown.length) return close();
    list.innerHTML = ""; items = shown.map(([tok, name], i) => h("div", { class: "opt", role: "option", id: `${lid}-${i}`, "data-tok": tok,
      onpointerdown: e => { e.preventDefault(); put(tok); } }, h("span"), h("span", {}, name), h("kbd", {}, tok)));
    list.append(...items); list.hidden = false; el.setAttribute("aria-expanded", "true"); mark(0);
  };
  const put = tok => {
    const at = el.selectionStart, a = from >= 0 ? el.value.slice(0, from) : el.value.slice(0, at), b = el.value.slice(at);
    el.value = a + tok + b; const caret = a.length + tok.length; close(); on(el.value);
    // the panel is drawn again after a change, so find the box again by its id
    setTimeout(() => { const x = attrs.id && document.getElementById(attrs.id); if (x) { x.focus(); x.setSelectionRange(caret, caret); } }, 0);
  };
  el.addEventListener("input", e => {
    const i = el.selectionStart;
    if (e.data === "{" && el.value[i - 1] === "{") { from = i - 1; fill(); } else if (from === -1) close(); else if (from != null) fill();
  });
  el.addEventListener("keydown", e => {
    if (list.hidden) return;
    const n = items.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); mark((cur + (e.key === "ArrowDown" ? 1 : n - 1)) % n); }
    else if (e.key === "Home" || e.key === "End") { e.preventDefault(); mark(e.key === "Home" ? 0 : n - 1); }
    else if (e.key === "Enter" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); put(items[cur].dataset.tok); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
  });
  el.addEventListener("blur", close);
  el.addEventListener("click", () => from != null && fill());
  const btn = h("button", { type: "button", class: "small", title: "Add a field such as the title, date or scale", onpointerdown: e => e.preventDefault(),
    onclick: () => { el.focus(); from = -1; fill(); } }, "Insert field ▾");
  return h("div", { class: "tok-row field-row" + (tag === "textarea" ? " area" : "") }, el, h("div", { class: "pop-wrap" }, btn, list));
}

const lbl = (t, input) => h("label", { class: "fld" }, h("span", {}, t), input);
const selKV = (opts, v, on) => { const s = h("select", { onchange: e => on(e.target.value) }); opts.forEach(([k, t]) => s.append(h("option", { value: k }, t))); s.value = v; return s; };
const selEl = (opts, v, on) => { const s = h("select", { onchange: e => on(e.target.value) }); opts.forEach(o => s.append(h("option", { value: o }, o))); s.value = v; return s; };
const numEl = (v, on) => h("input", { type: "number", step: "any", value: v, onchange: e => { const n = parseFloat(e.target.value); if (!isNaN(n)) on(n); } });
const slug = s => String(s).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") || "time_chainage";

export function printPage(p, { only = null } = {}) {
  const sheets = sheetList(p).filter(s => only !== "active" || s.active);
  const [W, H] = paperSize(sheets[0].page);
  let st = $("#print-page-size");
  if (!st) { st = h("style", { id: "print-page-size" }); document.head.append(st); }
  st.textContent = `@page { size: ${W}mm ${H}mm; margin: 0; }`;
  const pr = $("#print-root");
  pr.innerHTML = printSheets(p, sheets);
  window.print();
}
// Every sheet as its own page, in order (one SVG per sheet, a page break after each).
export function printSheets(p, sheets = sheetList(p)) {
  return sheets.map(s => `<div class="print-sheet">${renderPage(withSheet(p, s), { forPrint: true })}</div>`).join("");
}

export async function exportPng(p, dpi = 200) {
  const [W, H] = paperSize(p.page), svg = renderPage(p, { forPrint: true });
  const pxW = Math.round(W / 25.4 * dpi), pxH = Math.round(H / 25.4 * dpi);
  const img = new Image();
  const url = URL.createObjectURL(new Blob([svg.replace(`width="${W}mm" height="${H}mm"`, `width="${pxW}" height="${pxH}"`)], { type: "image/svg+xml" }));
  await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
  const cv = h("canvas", { width: pxW, height: pxH }); const ctx = cv.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, pxW, pxH); ctx.drawImage(img, 0, 0, pxW, pxH);
  URL.revokeObjectURL(url);
  cv.toBlob(b => download(`${slug(p.name)}.png`, b, "image/png"), "image/png");
}

// ------------------------------------------------------------------ chart blocks, scale, summary and calendar
// A chart block can show its own stretch of chainage and its own data set. When it uses a saved view, the view
// sets the stretch and dates, and the block's own From and To are not used (the panel greys them out).
export function chartProject(p, b) {
  if (b.ch_from == null && b.ch_to == null && !b.dataset && !b.no_bands && !b.no_side && !b.view_id) return p;
  const v = b.view_id ? (p.views || []).find(x => x.id === b.view_id) : null;
  // a view framed to the hour ("…T04:30") keeps its hours here, so each sheet can have its own timescale
  if (v) p = { ...p, time: { ...p.time, start: v.t_from || p.time.start, finish: v.t_to || p.time.finish, orientation: v.orientation || p.time.orientation },
    view: { ...p.view, hidden_styles: v.hidden_styles || [] } };
  let c = v ? { ...p.chainage, start_m: v.ch_from ?? p.chainage.start_m, end_m: v.ch_to ?? p.chainage.end_m }
    : { ...p.chainage, start_m: b.ch_from ?? p.chainage.start_m, end_m: b.ch_to ?? p.chainage.end_m };
  if (!(c.end_m > c.start_m)) c = p.chainage;
  return { ...p, chainage: c, bands: b.no_bands ? [] : p.bands, side_cols: b.no_side ? (p.side_cols || []).map(c => ({ ...c, show: false })) : p.side_cols,
    resources: b.no_side && p.resources ? { ...p.resources, panel: { ...(p.resources.panel || {}), show: false } } : p.resources,
    view: { ...p.view, main_dataset: b.dataset || p.view.main_dataset, compare_dataset: b.dataset ? null : p.view.compare_dataset } };
}
// "Approx. scale at A3: 10 mm = 200 m", from the first chart block on the page
export function chartScale(p) {
  const pg = p.page, b = (pg.blocks || []).find(x => x.kind === "chart"); if (!b) return "";
  const [PWmm] = paperSize(pg), mg = pg.margins_mm, wmm = b.w * (PWmm - mg.left - mg.right) - 2, iw = b.w * (PWmm - mg.left - mg.right) * UNITS_PER_MM;
  const q = chartProject(p, b), G = geometry(q, { width: iw - 8, height: 1000, compact: iw < 1400 });
  const live = Math.abs(q.chainage.end_m - q.chainage.start_m) - G.breaks.reduce((n, [a, c]) => n + (c - a), 0);
  const gridMm = (G.PW - G.breaks.length * (G.compact ? 12 : 18)) / (iw - 8) * wmm; if (!(gridMm > 0) || !(live > 0)) return "";
  const per10 = live / gridMm * 10, mag = 10 ** Math.floor(Math.log10(per10)), nice = [1, 2, 2.5, 5, 10].map(k => k * mag).reduce((a, c) => (Math.abs(c - per10) < Math.abs(a - per10) ? c : a));
  return `Approx. ${pg.paper}: 10 mm = ${lenFmt(p, nice)}`;
}

const SUMMARY = {
  span: { name: "Programme start and finish" }, count: { name: "Number of activities" }, length: { name: "Length of work by style" },
  qty: { name: "Quantities by unit" }, locations: { name: "Locations by type" }, bands: { name: "Totals from quantity bands" },
};
const SUMMARY_DEFAULT = ["span", "count", "qty", "bands"];
export function summaryRows(p, metrics = SUMMARY_DEFAULT) {
  const acts = p.activities.filter(a => a.dataset === p.view.main_dataset), rows = [];
  const S = Object.fromEntries(p.styles.map(s => [s.code, s]));
  for (const k of metrics) {
    if (k === "span" && acts.length) { rows.push(["Start", niceDate(Math.min(...acts.map(a => tms(a.start))))], ["Finish", niceDate(Math.max(...acts.map(a => tms(a.finish))) - 6e4)]); }
    if (k === "count") rows.push(["Activities", acts.length.toLocaleString()]);
    if (k === "length") { const m = new Map(); acts.forEach(a => { const st = S[a.style]; if (!st || st.kind === "milestone") return; m.set(st.name, (m.get(st.name) || 0) + Math.abs(a.ch1_m - a.ch0_m)); }); [...m].sort((a, b) => b[1] - a[1]).forEach(([n, v]) => v > 0 && rows.push([n, lenFmt(p, v)])); }
    if (k === "qty") { const m = new Map(); acts.forEach(a => { if (a.qty && a.qty_unit) m.set(a.qty_unit, (m.get(a.qty_unit) || 0) + +a.qty); }); m.forEach((v, u) => rows.push([`Total ${u}`, Math.round(v).toLocaleString()])); }
    if (k === "locations") { const m = new Map(); p.locations.forEach(l => { const t = p.location_types.find(x => x.id === l.type); const n = t ? t.name : l.type; m.set(n, (m.get(n) || 0) + 1); }); m.forEach((v, n) => rows.push([n, String(v)])); }
    if (k === "bands") for (const b of p.bands || []) { if (b.kind !== "quantities") continue; const r = rowsOf(b.data), head = r[0] && isNaN(+r[0][0]) ? r[0] : null;
      const body = head ? r.slice(1) : r, n = Math.max(0, ...body.map(x => x.length)) - 2;
      for (let i = 0; i < n; i++) { const tot = body.reduce((s2, x) => s2 + (+String(x[i + 2] || "").replace(/,/g, "") || 0), 0); if (tot) rows.push([`Total ${head ? head[i + 2] : "qty " + (i + 1)}`, Math.round(tot).toLocaleString()]); } }
  }
  return rows;
}
function summaryBlock(p, b, x, y, w, hh) {
  const rows = summaryRows(p, b.metrics || SUMMARY_DEFAULT), fs = (b.font_size || 9) * PT, title = (b.title || "Summary").toUpperCase();
  let o = `<text x="${x + PAD}" y="${y + PAD + fs * 1.1}" font-size="${fs * 1.1}" font-weight="700" letter-spacing=".15" fill="#18262B">${esc(title)}</text>`;
  let ty = y + PAD + fs * 1.1 + fs * 0.8;
  o += `<line x1="${x + PAD}" x2="${x + w - PAD}" y1="${ty - fs * 0.4}" y2="${ty - fs * 0.4}" stroke="#18262B" stroke-width=".2"/>`;
  for (const [k, v] of rows) { ty += fs * LINE; if (ty > y + hh - PAD) break;
    o += `<text x="${x + PAD}" y="${ty}" font-size="${fs}" fill="#5D6B70">${esc(k)}</text><text x="${x + w - PAD}" y="${ty}" font-size="${fs}" font-weight="600" text-anchor="end" fill="#18262B">${esc(v)}</text>`; }
  return o;
}
function calendarBlock(p, b, x, y, w, hh) {
  const from = (b.from || p.time.start || "").slice(0, 7) || new Date().toISOString().slice(0, 7), n = b.months || 12;
  const [fy, fm] = from.split("-").map(Number), wd = p.time.work_days_per_week || 7, ws = p.time.week_start ?? 1;
  const off = d => { const k = new Date(d).getUTCDay(); return (wd <= 5.5 && (k === 0 || k === 6)) || (wd < 7 && wd > 5.5 && k === 0); };
  const sd = (p.time_markers || []).filter(m => m.kind === "shutdown" && m.finish && m.ch0_m == null).map(m => [tms(m.start), tms(m.finish)]);
  const cols = Math.max(1, Math.round(Math.sqrt(n * (w / hh) * 0.9))), rows = Math.ceil(n / cols), cw = (w - 2) / cols, ch = (hh - 2) / rows;
  const cell = Math.min(cw / 7.6, ch / 8.4), fs = cell * 0.55;
  let o = "";
  for (let i = 0; i < n; i++) {
    const mx = x + 1 + (i % cols) * cw + (cw - cell * 7) / 2, my = y + 1 + Math.floor(i / cols) * ch + cell * 0.2, m0 = Date.UTC(fy, fm - 1 + i, 1), dt = new Date(m0);
    o += `<text x="${mx + cell * 3.5}" y="${my + cell * 0.8}" font-size="${fs * 1.15}" font-weight="700" text-anchor="middle" fill="#18262B">${MON[dt.getUTCMonth()]} ${dt.getUTCFullYear()}</text>`;
    const lead = (dt.getUTCDay() - ws + 7) % 7, days = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0)).getUTCDate();
    for (let d = 0; d < days; d++) {
      const k = lead + d, cx = mx + (k % 7) * cell, cy = my + cell * 1.2 + Math.floor(k / 7) * cell, t = m0 + d * DAY;
      const stood = sd.some(([a, c]) => t >= a && t < c), fill = stood ? "#E06666" : off(t) ? "#F4CCCC" : "#FFFFFF";
      o += `<rect x="${cx}" y="${cy}" width="${cell * 0.94}" height="${cell * 0.94}" fill="${fill}" stroke="#C9D2D2" stroke-width=".1"/><text x="${cx + cell * 0.47}" y="${cy + cell * 0.66}" font-size="${fs * 0.85}" text-anchor="middle" fill="#18262B">${d + 1}</text>`;
    }
  }
  return o;
}
