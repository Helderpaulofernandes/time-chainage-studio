// Time-Chainage Studio front end: menus, chart interaction, side panels, undo and autosave.
import { api } from "./api.js";
import { renderChart, renderLegend, geometry, styleMap, activeAt, playDynamic, resetProgress, MARKS, FILLS, AREA, triPath } from "./render.js";
import { actGeo, actsInBox, hoverInfo, cursorText, stepAct, nudgeFor, axisAt, TIMESCALES, timescaleOf, scaleText, roveIndex } from "./extras.js";
import { renderCorridor, corridorDynamic, corridorCfg } from "./corridor.js";
import { DAY, tms, tstr, dstr, niceDate, niceFinish, chFmt, chToM, mToCh, chLabel, lenFmt, chIsStation, lenUnit, lenFromM, setDateOrder, esc, $, $$, h, uid, clamp, download, debounce, DOW, LABEL_FIELDS, insertToken, resetTextWidths } from "./util.js";
// chainage inputs: text boxes on station projects ("12+34.56"), number boxes otherwise
const chAttrs = (p, extra = {}) => (chIsStation(p) ? { type: "text", inputmode: "decimal", placeholder: p.chainage.unit === "ft" ? "12+34.56" : "12+345", ...extra } : { type: "number", step: "any", ...extra });
const chName = p => (chIsStation(p) ? "station" : `chainage (${p.chainage.unit})`);
import * as D from "./dialogs.js";
import * as PN from "./panels.js";
import { onScreen, isCropped, contrastRatio, MIN_CONTRAST, styleClashes, DASHES, bulkEdit, chainageLocked, timeEndMs } from "./core/model.js";
import { defaultBrand, projectCopy } from "./brand.js";
import { pageView, printPage, exportPng, renderPage } from "./page.js";

// Undo snapshots: images (header image, logos, image blocks) are kept once and referred to by a token, so a 3 MB
// aerial photo is not copied into every one of the 80 undo steps.
const IMGS = new Map(), IMG_BY = new Map();
const snapshot = p => JSON.stringify(p, (k, v) => {
  if (typeof v !== "string" || v.length < 4096 || !v.startsWith("data:")) return v;
  let id = IMG_BY.get(v); if (!id) { id = "@@img:" + (IMGS.size + 1); IMG_BY.set(v, id); IMGS.set(id, v); } return id;
});
const restore = s => JSON.parse(s, (k, v) => (typeof v === "string" && v.startsWith("@@img:") ? IMGS.get(v) ?? null : v));
// Each undo step keeps a short label ("Move A1020") so Undo can say what it undid.
const app = {
  p: null, sel: null, drawStyle: "", mode: "select", view: "chart", xZoom: 1, ppd: null, undoS: [], redoS: [], presets: null, saveState: "",
  commit(label = "") { this.pushUndo(this.snap(), label); if (this.offerSave) { this.offerSave = false; setTimeout(offerSave, 0); } },
  snap() { return snapshot(this.p); },
  pushUndo(s, label = "") { this.undoS.push({ s, label }); if (this.undoS.length > 80) this.undoS.shift(); this.redoS = []; },
  changed(rerender = true) { resetProgress(this.p); this.saveState = "Unsaved changes"; status(); save(); if (rerender) render(); },
  open(p, fresh = false) { if (play.on) playClose(true); setDateOrder((p.locale || {}).date_order); this.p = p;
    if (fresh && !p.brand) { const db = defaultBrand(); if (db) { p.brand = projectCopy(db); setTimeout(() => this.p === p && this.changed(), 0); } } this.rev = p.rev || 0; this.stale = false; this.file = null; this.offerSave = !!fresh; refreshFile(); this.sel = null; Object.values(picks).forEach(s => s.clear()); this.undoS = []; this.redoS = []; try { localStorage.setItem("tcs-last", p.id); } catch (e) { /* storage blocked */ } this.saveState = "Saved"; banner(null); loadZoom(); render(); },
  // replace the open project with a newer copy of itself (import into it, sync): one undo step, history kept
  load(p, label = "") { this.commit(label); setDateOrder((p.locale || {}).date_order); this.p = p; this.rev = p.rev || 0; validSel(); this.saveState = "Saved"; render(); },
  // time zoom on screen (px per day); null = the project's scale. Kept per user in this browser, never in the project.
  setZoom(v) { this.ppd = v > 0 ? +clamp(v, 0.05, 40).toFixed(3) : null; keepZoom(); },
  rev: 0, stale: false, // server revision of the copy this window last read or saved; undo never changes it
  toast,
};
window.tcs = app; // handy for debugging from the console

const save = debounce(async () => {
  if (!app.p || app.stale) return;
  try {
    app.saveState = "Saving…"; status();
    app.p.rev = app.rev;
    const s = await api.save(app.p);
    app.rev = app.p.rev = s.rev;
    const t = new Date().toLocaleTimeString().slice(0, 5), f = s._file || {};
    if (s.file_conflict) { app.saveState = `Saved in this browser ${t}; not written to the file`; banner(s.file_conflict, { label: "Reload from file", fn: reloadFile }, true); }
    else if (f.saved) app.saveState = `Saved to ${f.name} ${t}`;
    else if (f.needsPermission) { app.saveState = `Saved in this browser ${t}`; app.file = { name: f.name, permission: "prompt" }; }
    else if (f.error) app.saveState = `Saved in this browser ${t}; file error: ${f.error}`;
    else app.saveState = `Saved in this browser ${t}`;
    status();
  } catch (e) {
    if (e.status === 409) {
      app.stale = true;
      app.saveState = "Not saved: changed in another window. Reload the page (F5).";
      banner("This project was changed in another window, so changes made here are not being saved. Reload to get the latest version.", { label: "Reload", fn: () => location.reload() });
    } else app.saveState = "Not saved: " + e.message;
    status();
  }
}, 700);

function undo() { if (!app.undoS.length) return; const e = app.undoS.pop(); app.redoS.push({ s: app.snap(), label: e.label }); app.p = restore(e.s); validSel(); app.changed(); toast(e.label ? "Undone: " + e.label : "Undone"); }
function redo() { if (!app.redoS.length) return; const e = app.redoS.pop(); app.undoS.push({ s: app.snap(), label: e.label }); app.p = restore(e.s); validSel(); app.changed(); toast(e.label ? "Redone: " + e.label : "Redone"); }
function validSel() { if (app.sel && !findSel()) app.sel = null; }
function findSel() { const s = app.sel; return s ? findItem(s.kind, s.id) : null; }
function findItem(kind, id) {
  const p = app.p; if (!p) return null;
  const list = { act: p.activities, loc: p.locations, mk: p.time_markers, style: p.styles, ds: p.datasets, note: p.notes || [], haul: p.hauls || [] }[kind] || [];
  return list.find(x => (kind === "style" ? x.code : x.id) === id) || null;
}
// Messages. Shown inside an open dialog when there is one (a dialog sits above the page, so the message would be hidden
// behind it). Read out by screen readers. Longer messages stay longer; errors stay until closed.
// o: { kind: "err", undo: true (adds an Undo button), after (runs after that Undo, e.g. to redraw a dialog), action: { label, fn }, persist }
// The Undo button undoes only the change the message is about: after a later change it says so and does nothing.
const toastEl = $("#toast"); let tt;
function toast(msg, o = {}) {
  const t = toastEl, err = o.kind === "err", top = app.undoS.at(-1);
  const act = o.undo ? { label: "Undo", fn: () => {
    if (!top || app.undoS.at(-1) !== top) return toast("This message is about an earlier change, so Undo here does nothing now. Use Undo in the toolbar to step back.");
    undo(); if (o.after) o.after();
  } } : o.action;
  ($$("dialog[open]").at(-1) || document.body).append(t);
  t.className = "toast" + (err ? " err" : ""); t.setAttribute("role", err ? "alert" : "status"); t.setAttribute("aria-live", err ? "assertive" : "polite");
  const hide = () => { clearTimeout(tt); t.hidden = true; };
  t.textContent = ""; t.append(h("span", {}, msg));
  if (act) t.append(h("button", { type: "button", class: "small", onclick: () => { hide(); act.fn(); } }, act.label));
  const stay = err || o.persist;
  if (stay || act) t.append(h("button", { type: "button", class: "x", "aria-label": "Close message", onclick: hide }, "×"));
  t.hidden = false; clearTimeout(tt);
  if (!stay) tt = setTimeout(hide, toastMs(msg, !!act));
}
// about 1 s per 15 characters, at least 3.2 s (8 s with a button), at most 15 s
const toastMs = (msg, withButton) => Math.min(15000, Math.max(withButton ? 8000 : 3200, 1500 + String(msg).length * 65));
// A bar across the top of the app for problems that need action (save conflicts). Stays until dealt with.
function banner(msg, act, closable = false) {
  const b = $("#banner"); if (!b) return;
  b.hidden = !msg; b.textContent = ""; if (!msg) return;
  b.append(h("span", {}, msg));
  if (act) b.append(h("button", { type: "button", class: "small primary", onclick: () => { if (closable) b.hidden = true; act.fn(); } }, act.label));
  if (closable) b.append(h("button", { type: "button", class: "x", "aria-label": "Close", onclick: () => (b.hidden = true) }, "×"));
}

// ------------------------------------------------------------------ menus
// small settings kept in this browser (not in the project)
function stored(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function store(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage blocked */ } }
// View > Theme: the app follows the system unless you pick Light or Dark. The chart itself stays paper white.
const THEMES = [["system", "Same as the system"], ["light", "Light"], ["dark", "Dark"]];
function theme() { const t = stored("tcs-theme"); return t === "light" || t === "dark" ? t : "system"; }
function setTheme(v) { if (v === "light" || v === "dark") document.documentElement.dataset.theme = v; else delete document.documentElement.dataset.theme; store("tcs-theme", v); }
// Each command has one home. Items: [label, key, fn, checked?, "radio"?] (a show/hide tick, or one of a set),
// [label, "", [sub items]] (a sub-menu) or "-".
const MENU = {
  File: [["New project…", "Ctrl+N", () => D.projectSetup(app, "new")], ["New from example…", "", () => D.examples(app)], "-",
    ["Open…", "Ctrl+O", () => D.openProject(app)], ["Open file…", "", () => openFromPc()], "-",
    ["Save to a file on my PC…", "", () => need() && linkFile()], ["Reload from file", "", () => need() && reloadFile()], ["Download a copy (.json)", "", () => need() && exportFile("json")], ["Duplicate project", "", () => need() && api.duplicate(app.p.id).then(p => { app.open(p); toast("Copy opened"); })], "-",
    ["Import programme…", "", () => importProgramme()],
    ["Export", "", [["P6 XER (main data set)", "", () => need() && exportFile("xer", app.p.view.main_dataset)], ["TurboChart (.tchart)", "", () => need() && exportFile("tchart")],
      ["Chart as SVG", "", () => need() && exportChartSvg()], ["Page as PNG", "", () => need() && exportPng(app.p)], ["Playback video…", "", () => need() && openVideo()]]], "-",
    ["Page layout…", "Ctrl+L", () => need() && setView("page")], ["Print…", "Ctrl+P", () => need() && printPage(app.p)]],
  Edit: [["Undo", "Ctrl+Z", undo], ["Redo", "Ctrl+Y", redo], "-", ["Duplicate selection", "Ctrl+D", () => dupSel()], ["Delete selection", "Del", () => delSel()]],
  View: [["Saved views…", "", () => need() && PN.viewsDialog(app)], ["Show the whole project", "", () => need() && PN.pickView(app, "")], "-",
    ["Labels", "", () => toggle("show_labels"), () => app.p?.view.show_labels !== false], ["Footprints", "", () => toggle("show_footprints"), () => app.p?.view.show_footprints !== false],
    ["Logic links (from P6)", "", () => { app.p.view.show_links = !app.p.view.show_links; app.changed(); }, () => !!app.p?.view.show_links],
    ["Crew steps", "", () => { app.p.view.show_crews = !app.p.view.show_crews; app.changed(); }, () => !!app.p?.view.show_crews],
    ["Time markers", "", () => toggle("show_time_markers"), () => app.p?.view.show_time_markers !== false], ["Location grid", "", () => toggle("show_location_grid"), () => app.p?.view.show_location_grid !== false], "-",
    ["Chart", "", () => setView("chart")], ["Page layout", "", () => need() && setView("page")], ["Play the programme", "", () => need() && playOpen()], ["Corridor view settings…", "", () => need() && D.corridorSettings(app)], "-",
    ["Zoom time in", "Ctrl+=", () => zoomT(1.25)], ["Zoom time out", "Ctrl+-", () => zoomT(0.8)],
    ["Zoom chainage in", "Ctrl+Shift+wheel", () => zoomX(1.5)], ["Zoom chainage out", "", () => zoomX(1 / 1.5)],
    ["Fit to the window", "", () => fitBoth()], ["Fit time", "", () => fitTime()], ["Fit chainage", "", () => fitChainage()], "-",
    ["Side panel", "Ctrl+B", () => need() && setPanel(!panelShown(), true), () => !!app.p && panelShown()],
    ["Theme", "", THEMES.map(([k, name]) => [name, "", () => setTheme(k), () => theme() === k, "radio"])]],
  Insert: [["Activity", "", () => need() && insertAct()], ["Location marker", "", () => need() && insertLoc()], ["Time marker", "", () => need() && insertMk()], ["Text note", "", () => need() && insertNote()], ["Haul arrow", "", () => need() && insertHaul()], ["Sections…", "", () => need() && D.sectionsDialog(app)], ["Activity style", "", () => need() && insertStyle()]],
  Data: [["Sync from P6 (XER)…", "", () => need() && D.p6Dialog(app, "sync")], ["Data sets", "", () => need() && tab("ds")], "-",
    ["Rate sheet to a sketch data set…", "", () => need() && PN.rateSheetDialog(app)], ["Resource histogram…", "", () => need() && PN.resourcesDialog(app)], ["Progress lines (as built)…", "", () => need() && PN.progressDialog(app)], ["Productivity library", "", () => need() && D.productivities(app)]],
  Project: [["Project setup…", "", () => need() && D.projectSetup(app, "edit")], ["Chart layout and axes…", "", () => need() && PN.chartLayout(app)], ["Bands above and below the chart…", "", () => need() && PN.bandsDialog(app)], ["Header image…", "", () => need() && D.headerImage(app)], ["Branding…", "", () => need() && D.brandDialog(app)], ["Activity styles", "", () => need() && tab("styles")], ["Locations and types", "", () => need() && tab("locs")]],
  Help: [["Keyboard shortcuts", "", () => shortcuts()], ["Source code on GitHub", "", () => window.open("https://github.com/Helderpaulofernandes/time-chainage-studio", "_blank")]],
};
function need() { if (!app.p) { toast("Open or create a project first."); return false; } return true; }
// One picker for P6, Microsoft Project, Excel, TurboChart and project files. MS Project import goes into the open
// project, or into a new one (made only when Import is pressed) when none is open.
function importProgramme() { D.importProgramme(app, f => PN.msProjectDialog(app, f)); }
async function exportFile(kind, datasetId) { const f = await api.exportFile(app.p, kind, datasetId); download(f.name, f.blob); }

// ---- linked file on the user's PC (Chrome / Edge): every save is written to it
async function refreshFile() {
  const p = app.p; if (!p) return;
  app.file = api.filesSupported ? await api.fileStatus(p.id) : null;
  status();
}
// A new project is kept in this browser only. The status bar says so; on the first real edit (an undo step) the app
// also offers, once, to save it to a file. It waits for any other message to go first.
function offerSave(n = 0) {
  if (!app.p || app.file || !api.filesSupported) return;
  if (!toastEl.hidden && n < 20) return setTimeout(() => offerSave(n + 1), 1000);
  toast("This project is kept in this browser only. Save it to a file on your PC (for example in OneDrive) and every change is written there too.", { action: { label: "Save to a file…", fn: linkFile } });
}
async function linkFile() {
  if (!api.filesSupported) { toast("This browser cannot save straight to a file. Use File → Download a copy instead, or open the app in Edge or Chrome."); return; }
  try { const r = await api.linkNewFile(app.p); app.file = { name: r.name, permission: "granted" }; app.saveState = `Saved to ${r.name}`; status(); toast(`Changes now save to ${r.name} automatically.`); }
  catch (e) { if (e.name !== "AbortError") toast(e.message, { kind: "err" }); }
}
async function openFromPc() {
  if (!api.filesSupported) return D.importJson(app);
  try { const p = await api.openFile(); app.open(p); toast("Opened. Changes save back to that file automatically."); }
  catch (e) { if (e.name !== "AbortError") toast(e.message, { kind: "err" }); }
}
async function reconnectFile() {
  if (await api.reconnect(app.p.id)) { app.file.permission = "granted"; app.changed(false); toast(`Saving to ${app.file.name} again.`); }
}
async function reloadFile() {
  if (!app.file) return toast("This project is not linked to a file. Use File → Save to a file on my PC first.");
  try { app.open(await api.reloadFromFile(app.p.id)); toast(`Reloaded from ${app.file ? app.file.name : "the file"}.`); } catch (e) { toast(e.message, { kind: "err" }); }
}
function toggle(k) { app.p.view[k] = app.p.view[k] === false; app.changed(); }

function buildMenus() {
  const bar = $("#menubar"); bar.innerHTML = "";
  // show/hide ticks are menuitemcheckbox with aria-checked; a sub-menu (Export ▸) opens to the side
  const fillList = (list, items) => { list.innerHTML = ""; items.forEach(it => {
    if (it === "-") return list.append(h("hr"));
    const [label, key, fn, checked, kind] = it;
    if (Array.isArray(fn)) {
      const sub = h("div", { class: "menu-list sub", role: "menu", "aria-label": label, hidden: true }), wrap = h("div", { class: "menu-sub" });
      const btn = h("button", { type: "button", role: "menuitem", "aria-haspopup": "true", "aria-expanded": "false", onclick: e => { e.stopPropagation(); subOpen(wrap, sub.hidden); } },
        h("span", { class: "chk-mark" }), h("span", {}, label), h("kbd", {}, "▸"));
      fillList(sub, fn); wrap.append(btn, sub);
      wrap.addEventListener("mouseenter", () => subOpen(wrap, true)); wrap.addEventListener("mouseleave", () => subOpen(wrap, false));
      return list.append(wrap);
    }
    const on = checked ? checked() : null;
    list.append(h("button", { type: "button", role: checked ? (kind === "radio" ? "menuitemradio" : "menuitemcheckbox") : "menuitem", "aria-checked": checked ? String(on) : null, onclick: () => { closeMenus(); fn(); } },
      h("span", { class: "chk-mark", "aria-hidden": "true" }, on ? "✓" : ""), h("span", {}, label), h("kbd", {}, key)));
  }); };
  Object.entries(MENU).forEach(([name, items]) => {
    const btn = h("button", { type: "button", class: "menu-btn", "aria-haspopup": "true", "aria-expanded": "false" }, name);
    const list = h("div", { class: "menu-list", role: "menu", "aria-label": name, hidden: true });
    const fill = () => fillList(list, items);
    btn.addEventListener("click", e => { e.stopPropagation(); const open = list.hidden; closeMenus(); if (open) { fill(); list.hidden = false; btn.setAttribute("aria-expanded", "true"); } });
    btn.addEventListener("mouseenter", () => { if ($$("#menubar .menu-list").some(l => !l.hidden) && list.hidden) { closeMenus(); fill(); list.hidden = false; btn.setAttribute("aria-expanded", "true"); } });
    bar.append(h("div", { class: "menu" }, btn, list));
  });
  // keyboard: ↓ / Enter opens a menu, ↑ ↓ Home End move, → opens a sub-menu, ← closes it or switches menus, Esc closes
  bar.addEventListener("keydown", e => {
    const btns = $$(".menu-btn", bar), menu = e.target.closest(".menu"); if (!menu) return;
    const btn = $(".menu-btn", menu), cur = e.target.closest(".menu-list") || $(".menu-list", menu);
    const items = $$(":scope > [role^=menuitem], :scope > .menu-sub > [role=menuitem]", cur), i = items.indexOf(e.target), bi = btns.indexOf(btn);
    const inSub = cur.classList.contains("sub"), subWrap = e.target.parentElement?.classList.contains("menu-sub") && !inSub ? e.target.parentElement : null;
    const open = b => { b.click(); if (!$(".menu-list", b.parentNode).hidden) $("[role^=menuitem]", b.parentNode)?.focus(); };
    if (e.key === "Escape") { e.preventDefault(); if (inSub) { subOpen(cur.parentElement, false); $("[role=menuitem]", cur.parentElement).focus(); } else { closeMenus(); btn.focus(); } }
    else if (e.target === btn && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); const l = $(".menu-list", menu); if (l.hidden) open(btn); else $("[role^=menuitem]", l)?.focus(); }
    else if (i >= 0 && roveIndex(e.key, i, items.length, false, true) >= 0) { e.preventDefault(); items[roveIndex(e.key, i, items.length, false, true)].focus(); }
    else if (subWrap && (e.key === "ArrowRight" || e.key === "Enter" || e.key === " ")) { e.preventDefault(); subOpen(subWrap, true); $(".sub [role^=menuitem]", subWrap)?.focus(); }
    else if (inSub && e.key === "ArrowLeft") { e.preventDefault(); subOpen(cur.parentElement, false); $("[role=menuitem]", cur.parentElement).focus(); }
    else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault(); const nb = btns[(bi + (e.key === "ArrowRight" ? 1 : -1) + btns.length) % btns.length];
      if ($(".menu-list", menu).hidden) nb.focus(); else { closeMenus(); open(nb); }
    }
  });
}
function subOpen(wrap, on) { const sub = $(".sub", wrap); sub.hidden = !on; $("[role=menuitem]", wrap).setAttribute("aria-expanded", String(on)); }
function closeMenus() { $$("#menubar .menu-list").forEach(l => (l.hidden = true)); $$(".menu-btn").forEach(b => b.setAttribute("aria-expanded", "false")); }
document.addEventListener("click", e => { if (!e.target.closest(".menu")) closeMenus(); });

function shortcuts() {
  D.modal({ title: "Keyboard shortcuts", body: el => el.append(h("table", { class: "grid-tbl" }, h("tbody", {}, [
    ["V", "Select and drag"], ["D", "Draw activity"], ["Shift or Ctrl + click", "Add an activity to the selection"], ["Drag on empty grid", "Select the activities inside the box"], ["Double-click", "Open the properties"], ["Right-click", "Menu for the object, or add something at that point"], ["Del", "Delete selection"], ["Ctrl+Z / Ctrl+Y", "Undo / redo"], ["Ctrl+D", "Duplicate selection"],
    ["] / [", "Next / previous activity on the chart"], ["Arrow keys (chart)", "Move the selected activity or note: left and right along the chainage, up and down by a day"], ["Shift + arrow keys", "Move further (10 steps, or a week)"], ["Enter (chart)", "Open the properties of the selection"],
    ["Double-click a scale", "Settings for that axis: the date columns, or the chainage ticks"],
    ["Ctrl + mouse wheel", "Zoom time at the mouse (on the page layout: zoom the sheet)"], ["Ctrl+Shift + mouse wheel", "Zoom chainage at the mouse"], ["Ctrl+ = / Ctrl+ −", "Zoom in / out"], ["Shift + mouse wheel", "Scroll across chainage"], ["Esc", "Clear selection (on a small screen: close the panel)"],
    ["Ctrl+B", "Show or hide the side panel"], ["Arrow keys (lists and tabs)", "Move between rows or tabs; Enter or Space picks a row"], ["Enter (in a dialog)", "Run the main button, such as Apply"], ["Ctrl+L", "Page layout"], ["] or [ (page layout)", "Select the next or previous block"], ["Arrow keys (page layout)", "Move the selected block; Shift for a bigger step"], ["Del (page layout)", "Delete the selected block"], ["{ (page text)", "List the fields, such as {title}, {date} and {scale}"], ["Ctrl+P", "Print"]]
    .map(([k, v]) => h("tr", {}, h("td", {}, h("kbd", {}, k)), h("td", {}, v)))))), buttons: [{ label: "Close" }] });
}

// ------------------------------------------------------------------ views
function setView(v) {
  app.view = v; $("#chart-view").hidden = v !== "chart"; $("#page-view").hidden = v !== "page";
  $$("#viewtabs button").forEach(b => b.setAttribute("aria-pressed", b.dataset.view === v));
  if (v === "page") pv.draw(); else { $("#st-cursor").textContent = ""; render(); }
}
const pv = pageView(app);

function render() {
  const p = app.p;
  $("#empty").hidden = !!p; $("#workspace").hidden = !p;
  if (!p) { status(); recent(); return; }
  document.title = `${p.name} · Time-Chainage Studio`;
  $("#proj-name").textContent = p.name;
  const bl = $("#brand-logo"); if (p.brand && p.brand.logo) { bl.src = p.brand.logo; bl.alt = p.brand.name || "Logo"; bl.hidden = false; } else bl.hidden = true;
  // dataset pickers
  const ds = $("#ds-main"), cmp = $("#ds-cmp");
  ds.innerHTML = ""; cmp.innerHTML = "";
  cmp.append(h("option", { value: "" }, "None"));
  p.datasets.forEach(d => { ds.append(h("option", { value: d.id }, d.name)); cmp.append(h("option", { value: d.id }, d.name)); });
  ds.value = p.view.main_dataset; cmp.value = p.view.compare_dataset || "";
  timescalePicker(); viewPicker(); drawStylePicker();
  if (app.view === "page") pv.draw(); else drawChart();
  panel(); status();
}

// the first screen's list of projects kept in this browser (most recent first)
async function recent() {
  const ul = $("#e-recent"); let list = [];
  try { list = await api.list(); } catch (e) { /* storage blocked */ }
  ul.textContent = "";
  if (!list.length) return ul.append(h("li", { class: "hint" }, "No saved projects in this browser yet."));
  list.slice(0, 5).forEach(x => ul.append(h("li", {}, h("button", { type: "button", class: "link", onclick: async () => { try { app.open(await api.get(x.id)); } catch (e) { toast(e.message, { kind: "err" }); } } }, x.name),
    h("small", { class: "hint" }, " " + (x.modified ? new Date(x.modified).toLocaleDateString() : "")))));
  if (list.length > 5) ul.append(h("li", {}, h("button", { type: "button", class: "link", onclick: () => D.openProject(app) }, `All ${list.length} projects…`)));
}

let G = null, COR = null;
// What playback shows: the chart, the corridor view, or both (the corridor above the chart)
const corMode = () => (play.on && app.p ? corridorCfg(app.p).show || "both" : "chart");
function drawChart() {
  const box = $("#chart-scroll"), svg = $("#chart"), wrap = $("#corridor-wrap"), mode = corMode();
  wrap.hidden = mode === "chart"; box.hidden = mode === "corridor"; $("#chart-view").classList.toggle("cor-only", mode === "corridor");
  $$("#pb-mode button").forEach(b => b.setAttribute("aria-pressed", b.dataset.show === mode));
  const width = Math.max(700, ((mode === "corridor" ? wrap.clientWidth : box.clientWidth) - 2) * app.xZoom);
  if (mode !== "chart") {
    const r = renderCorridor(onScreen(app.p), { width, playTime: play.t }), cs = $("#corridor");
    COR = r.C; cs.setAttribute("viewBox", `0 0 ${r.width} ${r.height}`); cs.setAttribute("width", r.width); cs.setAttribute("height", r.height); cs.innerHTML = r.svg;
    wrap.scrollLeft = box.scrollLeft;
  } else COR = null;
  const noHeader = play.on && corridorCfg(app.p).chart_header === false, hb = $("#pb-header"), hdr = corridorCfg(app.p).chart_header !== false;
  hb.setAttribute("aria-checked", String(hdr)); $(".chk-mark", hb).textContent = hdr ? "✓" : "";
  const r = renderChart(onScreen(app.p), { width, ppd: screenPpd(), selection: play.on ? null : app.sel, picked: play.on ? null : livePicks(), interactive: true, playTime: play.on ? play.t : null, noHeader });
  G = r.G;
  svg.setAttribute("viewBox", `0 0 ${G.W} ${G.H}`); svg.setAttribute("width", G.W); svg.setAttribute("height", G.H);
  svg.innerHTML = r.svg;
  svg.classList.toggle("draw", app.mode === "draw");
}

function status() {
  const p = app.p;
  $("#st-save").textContent = p ? app.saveState : "";
  $("#st-count").textContent = p ? `${p.activities.filter(a => a.dataset === p.view.main_dataset).length} activities in view · ${p.activities.length} total` : "";
  $("#b-undo").disabled = !app.undoS.length; $("#b-redo").disabled = !app.redoS.length;
  $("#st-scale").textContent = p && app.view === "chart" ? scaleText(screenPpd(), app.xZoom) : "";
  const fe = $("#st-file"); fe.innerHTML = "";
  if (p && app.file) fe.append(app.file.permission === "granted" ? h("span", { title: "Every change is saved to this file" }, "File: " + app.file.name)
    : h("button", { type: "button", class: "small primary", onclick: reconnectFile, title: "The browser needs your OK again before it writes to the file" }, `Keep saving to ${app.file.name}`));
  else if (p) fe.append(h("span", { class: "st-local", title: "Not in a file yet. Clearing the browser's data would remove it." }, "Kept in this browser only – "),
    api.filesSupported ? h("button", { type: "button", class: "link", onclick: linkFile }, "Save to file…") : h("button", { type: "button", class: "link", onclick: () => exportFile("json") }, "Download a copy"));
}

// Zoom keeps the date (or chainage) under the mouse where it is; without a mouse position it keeps the middle of the window.
function anchorOf(e) {
  const box = $("#chart-scroll"), b = box.getBoundingClientRect(), r = $("#chart").getBoundingClientRect();
  const cx = e ? e.clientX : b.left + b.width / 2, cy = e ? e.clientY : b.top + b.height / 2;
  return { box, cx, cy, t: G ? G.Yi(cy - r.top) : null, m: G ? G.Xi(cx - r.left) : null };
}
function zoomT(f, e) {
  if (!need()) return;
  if (app.view === "page") return pv.zoomBy(f, e);
  const v = +clamp(screenPpd() * f, 0.05, 40).toFixed(3); if (v === screenPpd()) return;
  const a = app.view === "chart" ? anchorOf(e) : null;
  app.setZoom(v); render();
  if (a && a.t != null && G) a.box.scrollTop += $("#chart").getBoundingClientRect().top + G.Y(a.t) - a.cy;
}
function zoomX(f, e) {
  if (!need()) return;
  if (app.view === "page") return pv.zoomBy(f, e);
  const z = clamp(app.xZoom * f, 1, 20); if (z === app.xZoom) return;
  const a = anchorOf(e); app.xZoom = z; keepZoom(); render();
  if (a.m != null && G) a.box.scrollLeft += $("#chart").getBoundingClientRect().left + G.X(a.m) - a.cx;
}
function fitTime() {
  if (!need()) return;
  if (app.view === "page") return pv.fit();
  const box = $("#chart-scroll");
  const g = geometry(onScreen(app.p), { width: box.clientWidth, height: box.clientHeight - 4 });
  app.setZoom(g.ppd); render();
}
function fitChainage() {
  if (!need()) return;
  if (app.view === "page") return pv.fit();
  app.xZoom = 1; keepZoom(); render(); $("#chart-scroll").scrollLeft = 0;
}
// Fit (toolbar): the whole period and the whole chainage in the window
function fitBoth() {
  if (!need()) return;
  if (app.view === "page") return pv.fit();
  app.xZoom = 1; keepZoom(); fitTime(); const b = $("#chart-scroll"); b.scrollLeft = 0; b.scrollTop = 0;
}
// The toolbar's timescale: Days, Weeks, Months, Quarters, or Custom (shows the px per day box)
let customScale = false;
function timescalePicker() {
  const s = $("#t-scale"), v = screenPpd(), cur = timescaleOf(v);
  s.innerHTML = ""; TIMESCALES.forEach(([k, , name]) => s.append(h("option", { value: k }, name)));
  s.append(h("option", { value: "custom" }, cur === "custom" ? `Custom (${+v.toFixed(2)} px a day)` : "Custom…"));
  s.value = cur; $("#ppd").value = v; if (cur !== "custom") customScale = false;
  $("#ppd-wrap").hidden = cur !== "custom" && !customScale;
}
// Double-clicking an axis opens its settings: the date columns (Chart layout) or the chainage ticks (Project setup)
function openAxis(ax) { if (ax === "time") PN.chartLayout(app, { focus: "time" }); else D.projectSetup(app, "edit", { focus: "ps-maj" }); }
let lastAxis = null;
function axisDouble(ax, e) {
  const now = performance.now(), l = lastAxis; lastAxis = { ax, t: now, x: e.clientX, y: e.clientY };
  if (!l || l.ax !== ax || now - l.t > 450 || Math.hypot(e.clientX - l.x, e.clientY - l.y) > 6) return false;
  lastAxis = null; return true;
}
// Screen zoom (and the style for drawing) is per user and per project, kept in this browser: it is not saved in the project, its file or undo.
const zoomKey = () => "tcs-zoom:" + (app.p && app.p.id);
const screenPpd = () => app.ppd || (app.p ? app.p.time.px_per_day : 2);
function loadZoom() {
  let z = null; try { z = JSON.parse(localStorage.getItem(zoomKey()) || "null"); } catch (e) { /* storage blocked */ }
  app.ppd = z && z.ppd > 0 ? z.ppd : null; app.xZoom = z && z.x >= 1 ? Math.min(20, z.x) : 1; app.drawStyle = (z && typeof z.draw === "string" && z.draw) || "";
}
function keepZoom() { if (!app.p) return; try { localStorage.setItem(zoomKey(), JSON.stringify({ ppd: app.ppd, x: app.xZoom, draw: app.drawStyle })); } catch (e) { /* storage blocked */ } }
// The toolbar's view picker: whole project, or a saved view (which only crops what is on screen)
function viewPicker() {
  const p = app.p, s = $("#view-pick"), crop = isCropped(p), views = p.views || [], cur = views.find(v => v.id === p.view.current_view);
  s.innerHTML = "";
  s.append(h("option", { value: "" }, "Whole project"), ...views.map(v => h("option", { value: v.id }, v.name)));
  if (crop && !cur) s.append(h("option", { value: "@custom" }, "Cropped view (not saved)"));
  s.append(h("option", { value: "@manage" }, "Manage saved views…"));
  s.value = cur ? cur.id : crop ? "@custom" : "";
  $("#view-crop").hidden = !crop; $("#view-whole").hidden = !crop;
}
// The toolbar's style for new activities: the last style used, or the one picked in the Styles tab.
// "Automatic" is the old way: a line for a drag, a block for a click.
function drawStylePicker() {
  const p = app.p, s = $("#draw-style"); if (!s) return;
  if (app.drawStyle && !p.styles.some(x => x.code === app.drawStyle)) app.drawStyle = "";
  s.innerHTML = ""; s.append(h("option", { value: "" }, "Automatic"), ...p.styles.map(x => h("option", { value: x.code }, `${x.code} – ${x.name}`)));
  s.value = app.drawStyle;
}
function setDrawStyle(code) { if (!app.p || code === app.drawStyle) return; app.drawStyle = code || ""; keepZoom(); const s = $("#draw-style"); if (s) s.value = app.drawStyle; }
// Show an object: zoom so it fills about 60% of the window, then scroll it to the middle. Screen zoom only.
function zoomTo({ m0, m1, t0, t1 }) {
  if (!need() || app.view !== "chart") return;
  const box = $("#chart-scroll"), sc = onScreen(app.p).chainage;
  if (t0 != null && t1 != null && t1 - t0 > DAY / 24) app.setZoom(clamp(box.clientHeight * 0.6 / ((t1 - t0) / DAY), 0.05, 40));
  if (m0 != null && m1 != null && Math.abs(m1 - m0) > 0) { app.xZoom = clamp(0.6 * Math.abs(sc.end_m - sc.start_m) / Math.abs(m1 - m0), 1, 20); keepZoom(); }
  render(); if (!G) return;
  if (t0 != null) box.scrollTop = Math.max(0, G.Y(((t0 + (t1 ?? t0)) / 2)) - box.clientHeight / 2);
  if (m0 != null) box.scrollLeft = Math.max(0, G.X((m0 + (m1 ?? m0)) / 2) - box.clientWidth / 2);
}
function boundsOf(kind, it) {
  if (kind === "act") return { m0: Math.min(it.ch0_m, it.ch1_m), m1: Math.max(it.ch0_m, it.ch1_m), t0: tms(it.start), t1: tms(it.finish) };
  if (kind === "mk") return { m0: it.ch0_m, m1: it.ch1_m ?? it.ch0_m, t0: tms(it.start), t1: it.finish ? tms(it.finish) : tms(it.start) };
  if (kind === "loc") return { m0: it.ch_m, m1: it.to_m ?? it.ch_m };
  if (kind === "note") return { m0: it.ch_m, m1: it.ch_m, t0: tms(it.at), t1: tms(it.at) };
  if (kind === "haul") return { m0: Math.min(it.from0_m, it.to0_m), m1: Math.max(it.from1_m ?? it.from0_m, it.to1_m ?? it.to0_m), t0: tms(it.at), t1: tms(it.at) };
  return {};
}
function zoomToActs(ids) {
  const acts = app.p.activities.filter(a => ids.includes(a.id)); if (!acts.length) return;
  zoomTo({ m0: Math.min(...acts.map(a => Math.min(a.ch0_m, a.ch1_m))), m1: Math.max(...acts.map(a => Math.max(a.ch0_m, a.ch1_m))), t0: Math.min(...acts.map(a => tms(a.start))), t1: Math.max(...acts.map(a => tms(a.finish))) });
}

// ------------------------------------------------------------------ chart interaction
const svgEl = $("#chart");
let drag = null;
const pt = e => { const r = svgEl.getBoundingClientRect(); return { x: (e.clientX - r.left) * (G.W / r.width), y: (e.clientY - r.top) * (G.H / r.height) }; };
const inGrid = q => G && q.x >= G.L && q.x <= G.R && q.y >= G.top && q.y <= G.top + G.GH;
const snapM = m => { const s = +app.p.chainage.snap_m || 0; return s > 0 ? Math.round(m / s) * s : m; };
const snapT = ms => Math.round(ms / (DAY / (G.ppd >= 24 ? 24 : G.ppd >= 6 ? 4 : 1))) * (DAY / (G.ppd >= 24 ? 24 : G.ppd >= 6 ? 4 : 1));

svgEl.addEventListener("pointerdown", e => {
  if (e.button !== 0 || !app.p || play.on) return;
  closeCtx();
  if (document.activeElement !== svgEl) svgEl.focus({ preventScroll: true }); // so the arrow keys work after a click
  const q = pt(e);
  if (app.mode === "draw") { if (!inGrid(q)) return; drag = { type: "draw", q0: q, q1: q }; svgEl.setPointerCapture(e.pointerId); return; }
  if (!(e.shiftKey || e.ctrlKey || e.metaKey) && isDoubleClick(e)) { e.preventDefault(); return; } // double-click: open the properties
  const ax = !objAt(e.target) && !e.target.closest("[data-hdr]") ? axisAt(G, q.x, q.y) : null;
  if (ax && axisDouble(ax, e)) { e.preventDefault(); openAxis(ax); return; } // double-click on a scale: its settings
  const hd = e.target.closest("[data-h]"), ac = e.target.closest("[data-act]"), mk = e.target.closest("[data-mk]"), lc = e.target.closest("[data-loc]");
  const nt = e.target.closest("[data-note]"), hl = e.target.closest("[data-haul]"), add = e.shiftKey || e.ctrlKey || e.metaKey;
  // Shift or Ctrl + click adds an activity to the selection (or takes it out)
  if (add && ac) return togglePick(ac.dataset.act);
  if (nt) { const n = (app.p.notes || []).find(x => x.id === nt.dataset.note); chartSelect("note", n.id); drag = { type: "note", n, q0: q, orig: { ...n }, snap: app.snap(), moved: false, label: "Move note" }; svgEl.setPointerCapture(e.pointerId); return; }
  if (hl) return chartSelect("haul", hl.dataset.haul);
  if (hd && app.sel?.kind === "act") return startDrag(e, "end", app.sel.id, q, +hd.dataset.h);
  const lb = e.target.closest("[data-lab]");
  if (lb) { // dragging a label moves only the label; the offset is kept with the activity
    const a = app.p.activities.find(x => x.id === lb.dataset.lab); if (!a) return;
    chartSelect("act", a.id); drag = { type: "label", id: a.id, el: lb, q0: q, dx0: +(a.label?.dx) || 0, dy0: +(a.label?.dy) || 0, snap: app.snap(), moved: false, label: `Move label of ${a.code}` };
    svgEl.setPointerCapture(e.pointerId); return;
  }
  // dragging one of several selected activities moves them all along the chainage (their dates stay)
  if (ac && livePicks().size > 1 && livePicks().has(ac.dataset.act)) return startGroupDrag(e, q);
  if (ac) { chartSelect("act", ac.dataset.act); return startDrag(e, "move", ac.dataset.act, q); }
  if (mk) return chartSelect("mk", mk.dataset.mk);
  if (lc) return chartSelect("loc", lc.dataset.loc);
  if (e.target.closest("[data-hdr]")) return D.headerImage(app);
  // empty grid: drag a box to select the activities inside it
  if (inGrid(q)) { drag = { type: "box", q0: q, q1: q, add, moved: false }; svgEl.setPointerCapture(e.pointerId); return; }
  clearSel();
});
function startDrag(e, type, id, q, end) {
  const a = app.p.activities.find(x => x.id === id); if (!a) return;
  drag = { type, id, q0: q, end, orig: { ...a }, snap: app.snap(), moved: false, label: `${type === "move" ? "Move" : "Stretch"} ${a.code}` };
  svgEl.setPointerCapture(e.pointerId);
}
function startGroupDrag(e, q) {
  const ids = [...livePicks()], free = ids.filter(id => !chainageLocked(app.p, app.p.activities.find(a => a.id === id)));
  drag = { type: "group", ids: free, locked: ids.length - free.length, q0: q, dm: 0, snap: app.snap(), moved: false, label: `Move ${ids.length} activities` };
  svgEl.setPointerCapture(e.pointerId);
}
// ---- selection: one object (app.sel), or several activities (the same set as the tick boxes in the Activities list)
function livePicks() { const pk = picks.act; if (app.p) [...pk].forEach(i => { if (!app.p.activities.some(a => a.id === i)) pk.delete(i); }); return pk; }
function chartSelect(kind, id) { picks.act.clear(); select(kind, id, true); }
function clearSel() { const had = app.sel || picks.act.size; app.sel = null; picks.act.clear(); if (had) render(); }
function togglePick(id) {
  const pk = livePicks();
  if (app.sel?.kind === "act" && !pk.size) pk.add(app.sel.id);
  pk.has(id) ? pk.delete(id) : pk.add(id);
  if (pk.size === 1) { app.sel = { kind: "act", id: [...pk][0] }; pk.clear(); } else app.sel = null;
  if (curTab !== "acts") curTab = "props";
  tab(curTab); drawChart();
}
function setPicks(ids, add) {
  const pk = livePicks(); if (!add) pk.clear();
  if (add && app.sel?.kind === "act") pk.add(app.sel.id);
  ids.forEach(i => pk.add(i));
  if (pk.size === 1) { app.sel = { kind: "act", id: [...pk][0] }; pk.clear(); } else app.sel = null;
  if (curTab !== "acts") curTab = "props";
  tab(curTab); drawChart();
  if (ids.length) $("#st-cursor").textContent = `${pk.size || 1} activit${(pk.size || 1) === 1 ? "y" : "ies"} selected`;
}
svgEl.addEventListener("pointermove", e => {
  if (!app.p || !G) return;
  const q = pt(e); readout(q);
  if (!drag) return hoverTip(e);
  hoverTip(null);
  if (drag.type === "draw") { drag.q1 = q; const rb = $("#rb"); Object.entries({ x1: drag.q0.x, y1: drag.q0.y, x2: q.x, y2: q.y }).forEach(([k, v]) => rb.setAttribute(k, v)); rb.removeAttribute("display"); return; }
  if (drag.type === "note") {
    if (Math.abs(q.x - drag.q0.x) + Math.abs(q.y - drag.q0.y) > 3) drag.moved = true; if (!drag.moved) return;
    const n = drag.n, o = drag.orig; n.ch_m = o.ch_m + snapM(G.Xi(q.x) - G.Xi(drag.q0.x)); n.at = tstr(tms(o.at) + snapT(G.Yi(q.y) - G.Yi(drag.q0.y)));
    // only the note moves while dragging; the chart is redrawn once on release
    const el = svgEl.querySelector(`[data-note="${n.id}"]`); if (!el) return drawChart();
    el.setAttribute("transform", `translate(${(G.X(n.ch_m) - G.X(o.ch_m)).toFixed(1)},${(G.Y(tms(n.at)) - G.Y(tms(o.at))).toFixed(1)})`); return;
  }
  if (drag.type === "label") {
    if (Math.abs(q.x - drag.q0.x) + Math.abs(q.y - drag.q0.y) > 3) drag.moved = true; if (!drag.moved) return;
    // only the label moves while dragging (select() may have redrawn the chart, so find it again)
    if (!drag.el.isConnected) { drag.el = svgEl.querySelector(`[data-lab="${drag.id}"]`); drag.tf = null; } const el = drag.el; if (!el) return;
    if (drag.tf == null) drag.tf = el.getAttribute("transform") || "";
    el.setAttribute("transform", `translate(${(q.x - drag.q0.x).toFixed(1)},${(q.y - drag.q0.y).toFixed(1)}) ${drag.tf}`); return;
  }
  if (drag.type === "box") {
    drag.q1 = q; if (Math.abs(q.x - drag.q0.x) + Math.abs(q.y - drag.q0.y) > 4) drag.moved = true; if (!drag.moved) return;
    const sb = $("#sb"); if (!sb) return;
    Object.entries({ x: Math.min(q.x, drag.q0.x), y: Math.min(q.y, drag.q0.y), width: Math.abs(q.x - drag.q0.x), height: Math.abs(q.y - drag.q0.y) }).forEach(([k, v]) => sb.setAttribute(k, v.toFixed(1)));
    sb.removeAttribute("display"); return;
  }
  if (drag.type === "group") {
    if (Math.abs(q.x - drag.q0.x) > 4) drag.moved = true; if (!drag.moved) return;
    if (!drag.ids.length) return lockNote(null, true);
    drag.dm = snapM(G.Xi(q.x) - G.Xi(drag.q0.x)); const dx = (G.X(G.Xi(drag.q0.x) + drag.dm) - drag.q0.x).toFixed(1);
    // only the selected activities move while dragging; the chart is redrawn once on release
    drag.ids.forEach(id => svgEl.querySelectorAll(`[data-act="${id}"]`).forEach(el => { el.dataset.tf0 ??= el.getAttribute("transform") || ""; el.setAttribute("transform", `translate(${dx},0) ${el.dataset.tf0}`); }));
    $("#st-cursor").textContent = `Move ${drag.ids.length} activities by ${lenFmt(app.p, drag.dm)} along the chainage${drag.locked ? ` (${drag.locked} locked, not moved)` : ""}`; return;
  }
  const a = app.p.activities.find(x => x.id === drag.id), o = drag.orig; if (!a) return;
  // imported bars need a longer drag before they move, so a click to select them does not shift their chainage
  const ddx = Math.abs(q.x - drag.q0.x), ddy = Math.abs(q.y - drag.q0.y);
  if (ddx + ddy > (a.locked ? 10 : 3)) drag.moved = true;
  if (!drag.moved) return;
  if (a.locked) {
    const fixed = chainageLocked(app.p, a);
    svgEl.dataset.cur = fixed || ddy > ddx ? "no" : "ew"; // a no-entry cursor when the drag is up or down
    if (fixed) return lockNote(a, true);
    if (ddy > ddx * 1.5 && ddy > 12) lockNote(a);
  }
  // an up-or-down drag on an imported bar moves nothing (its dates are locked), not even a little chainage
  const dM = a.locked && ddy > ddx ? 0 : snapM(G.Xi(q.x) - G.Xi(drag.q0.x)), dT = a.locked ? 0 : snapT(G.Yi(q.y) - G.Yi(drag.q0.y));
  if (drag.type === "move") { a.ch0_m = o.ch0_m + dM; a.ch1_m = o.ch1_m + dM; a.start = tstr(tms(o.start) + dT); a.finish = tstr(tms(o.finish) + dT); }
  else if (drag.end === 0) { a.ch0_m = o.ch0_m + dM; a.start = tstr(Math.min(tms(o.start) + dT, tms(a.finish))); }
  else { a.ch1_m = o.ch1_m + dM; a.finish = tstr(Math.max(tms(o.finish) + dT, tms(a.start))); }
  dragPreview(a);
});
// Said once per session: why an imported bar does not move up or down (or at all, when its chainage is locked)
const lockSaid = { dates: false, chainage: false };
function lockNote(a, chainage = false) {
  if (chainage) { if (lockSaid.chainage) return; lockSaid.chainage = true;
    return toast("Chainage is locked for imported activities in this data set. To move them, untick \"Lock chainage on imported activities\" in the Data sets tab."); }
  if (lockSaid.dates) return; lockSaid.dates = true;
  toast(`Dates come from ${a?.ms ? "Microsoft Project" : "P6"}. Only chainage can move here.`);
}
// Hover details for every object on the chart (the on-screen chart carries no <title>, to keep it light)
let tipEl = null, tipId = null;
const TIP_KINDS = [["act", "data-act"], ["mk", "data-mk"], ["loc", "data-loc"], ["note", "data-note"], ["haul", "data-haul"]];
function hoverTip(e) {
  const t = e && !play.on && e.target.closest ? e.target : null;
  let kind = null, id = null;
  if (t) for (const [k, attr] of TIP_KINDS) { const el = t.closest(`[${attr}]`); if (el) { kind = k; id = el.getAttribute(attr); break; } }
  if (!kind || $(".ctx")) { if (tipEl) tipEl.hidden = true; tipId = null; return; }
  if (!tipEl) { tipEl = h("div", { class: "tip", role: "tooltip" }); document.body.append(tipEl); }
  if (tipId !== kind + id) {
    const info = hoverInfo(app.p, kind, findItem(kind, id)); if (!info) return;
    tipId = kind + id; tipEl.textContent = "";
    tipEl.append(h("b", {}, info.title), ...info.lines.filter(Boolean).flatMap(l => [h("br"), l]), info.tag ? h("div", { class: "tip-tag" }, info.tag) : "");
  }
  tipEl.hidden = false; tipEl.style.left = Math.min(innerWidth - 300, e.clientX + 14) + "px";
  const th = tipEl.offsetHeight; tipEl.style.top = (e.clientY + 16 + th > innerHeight - 4 ? Math.max(4, e.clientY - th - 10) : e.clientY + 16) + "px"; // above the mouse near the bottom
}
svgEl.addEventListener("pointerleave", () => hoverTip(null));

// While dragging, the activity is drawn as a light preview over a dimmed original, instead of redrawing the whole
// chart on every mouse move (slow on big programmes). The full redraw happens once on release.
function dragPreview(a) {
  const ov = svgEl.querySelector("#ov"); if (!ov) return drawChart();
  if (!drag.dimmed) { svgEl.querySelectorAll(`[data-act="${a.id}"]`).forEach(el => (el.style.opacity = ".2")); drag.dimmed = true; }
  let pv = ov.querySelector("#dragpv"); if (!pv) { pv = document.createElementNS("http://www.w3.org/2000/svg", "g"); pv.id = "dragpv"; ov.append(pv); }
  const st = styleMap(app.p)[a.style] || {}, col = st.colour || "#5D6B70", g = actGeo(app.p, G, a), k = st.kind || "line", f = v => v.toFixed(1);
  const ya = Math.min(g.y0, g.y1), hh = Math.max(2, Math.abs(g.y1 - g.y0)), xa = Math.min(g.x0, g.x1), w = Math.max(4, Math.abs(g.x1 - g.x0));
  const paint = `fill="${col}" fill-opacity=".3" stroke="${col}" stroke-width="2" stroke-dasharray="5 3"`;
  pv.innerHTML = k === "milestone" ? `<path d="M${f(g.x0)} ${f(g.y0 - 7)}l7 7l-7 7l-7 -7z" ${paint}/>`
    : k === "taper" ? `<polygon points="${f(g.x0)},${f(g.y0)} ${f(g.x1)},${f(g.y0)} ${f(G.X(a.fin_ch1_m ?? a.ch1_m) + g.dx)},${f(g.y1)} ${f(G.X(a.fin_ch0_m ?? a.ch0_m) + g.dx)},${f(g.y1)}" ${paint}/>`
    : k === "cut" || k === "fill" ? `<path d="${triPath(k, xa, ya, w, hh)}" ${paint}/>`
    : AREA.has(k) ? `<rect x="${f(xa)}" y="${f(ya)}" width="${f(w)}" height="${f(hh)}" ${paint}/>`
    : `<line x1="${f(g.x0)}" y1="${f(g.y0)}" x2="${f(g.x1)}" y2="${f(g.y1)}" stroke="${col}" stroke-width="${Math.max(3, st.width || 3)}" stroke-linecap="round" stroke-opacity=".8"/>`;
  const hs = svgEl.querySelectorAll("[data-h]");
  if (hs.length === 2) { hs[0].setAttribute("cx", g.x0); hs[0].setAttribute("cy", g.y0); hs[1].setAttribute("cx", g.x1); hs[1].setAttribute("cy", g.y1); }
  $("#st-cursor").textContent = `${a.code} · ${chFmt(app.p, a.ch0_m)} – ${chFmt(app.p, a.ch1_m)} · ${niceDate(tms(a.start))} – ${niceFinish(tms(a.finish))}`;
}
svgEl.addEventListener("pointerup", e => {
  delete svgEl.dataset.cur;
  if (!drag) return; const d = drag; drag = null;
  if (d.type === "label") {
    if (!d.moved) return;
    const a = app.p.activities.find(x => x.id === d.id), q = pt(e); if (!a) return;
    const dx = Math.round(d.dx0 + q.x - d.q0.x), dy = Math.round(d.dy0 + q.y - d.q0.y);
    a.label = { ...(a.label || {}), dx, dy }; if (!dx) delete a.label.dx; if (!dy) delete a.label.dy;
    app.pushUndo(d.snap, d.label); app.changed(); return;
  }
  if (d.type === "box") {
    $("#sb")?.setAttribute("display", "none");
    if (!d.moved) return d.add ? undefined : clearSel(); // a click on empty grid clears the selection
    const p = onScreen(app.p), acts = p.activities.filter(a => a.dataset === p.view.main_dataset);
    return setPicks(actsInBox(p, G, acts, { x0: d.q0.x, y0: d.q0.y, x1: d.q1.x, y1: d.q1.y }), d.add);
  }
  if (d.type === "group") {
    if (!d.moved || !d.dm || !d.ids.length) { if (d.moved) drawChart(); return; }
    app.pushUndo(d.snap, d.label); const r = bulkEdit(app.p, d.ids, { shift_m: d.dm }); app.changed();
    toast(`Moved ${r.changed} activities by ${lenFmt(app.p, d.dm)}.${d.locked ? ` ${d.locked} with locked chainage stayed put.` : ""}`, { undo: true }); return;
  }
  if (d.type === "draw") {
    $("#rb")?.setAttribute("display", "none");
    let c0 = snapM(G.Xi(d.q0.x)), c1 = snapM(G.Xi(d.q1.x)), t0 = snapT(G.Yi(d.q0.y)), t1 = snapT(G.Yi(d.q1.y));
    const tiny = Math.hypot(d.q1.x - d.q0.x, d.q1.y - d.q0.y) < 6;
    const sc = onScreen(app.p).chainage;
    if (tiny) { const half = Math.max(sc.snap_m || 0, (sc.end_m - sc.start_m) / 300); c0 -= half; c1 += half; t1 = t0 + 7 * DAY; }
    if (t1 < t0) { [t0, t1] = [t1, t0]; [c0, c1] = [c1, c0]; }
    if (t1 - t0 < DAY / 24) t1 = t0 + DAY;
    // the style chosen on the toolbar; "Automatic" is a line for a drag and a block for a click
    const st = app.p.styles.find(s => s.code === app.drawStyle) || app.p.styles.find(s => s.kind === (tiny ? "block" : "line")) || app.p.styles[0];
    const a = newAct({ ch0_m: c0, ch1_m: c1, start: tstr(t0), finish: tstr(t1), style: st?.code || "ACT" });
    app.commit("Draw " + a.code);
    app.p.activities.push(a); picks.act.clear(); app.sel = { kind: "act", id: a.id };
    if (drawOnce()) setMode("select");
    tab("props"); app.changed();
    setTimeout(() => { const f = $("#pp-name"); f?.focus(); f?.select(); }, 30);
    return;
  }
  if (!d.moved) return;
  const a = app.p.activities.find(x => x.id === d.id);
  if (a && d.orig && ["ch0_m", "ch1_m", "start", "finish"].every(k => a[k] === d.orig[k])) return drawChart(); // nothing changed: no undo step
  app.pushUndo(d.snap, d.label); app.changed();
});
svgEl.addEventListener("pointerleave", () => { $("#xv")?.setAttribute("display", "none"); $("#xh")?.setAttribute("display", "none"); });
// Ctrl + wheel (and trackpad pinch) zooms the chart or the page, never the browser.
// Over the chart or page the point under the mouse stays put; Ctrl+Shift+wheel zooms chainage.
window.addEventListener("wheel", e => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  if (!app.p || $("dialog[open]")) return;
  const d = e.deltaY || e.deltaX, f = Math.exp(-clamp(d, -120, 120) * 0.0013);
  const over = e.target.closest?.("#chart-scroll, #page-canvas") ? e : undefined;
  if (e.shiftKey && app.view === "chart") zoomX(f, over); else zoomT(f, over);
}, { passive: false });

function readout(q) {
  const xv = $("#xv"), xh = $("#xh"); if (!xv) return;
  if (!inGrid(q)) { xv.setAttribute("display", "none"); xh.setAttribute("display", "none"); $("#st-cursor").textContent = ""; return; }
  ["x1", "x2"].forEach(k => xv.setAttribute(k, q.x)); ["y1", "y2"].forEach(k => xh.setAttribute(k, q.y));
  xv.removeAttribute("display"); xh.removeAttribute("display");
  $("#st-cursor").textContent = cursorText(app.p, G.Xi(q.x), G.Yi(q.y), G.ppd);
}

// Draw mode: a fixed line in the status bar says what to do (no repeated message)
const drawOnce = () => { try { return localStorage.getItem("tcs-draw-once") === "1"; } catch (e) { return false; } };
function setMode(m) { app.mode = m; $$("#tools button[data-mode]").forEach(b => b.setAttribute("aria-pressed", b.dataset.mode === m)); svgEl.classList.toggle("draw", m === "draw");
  const sm = $("#st-mode"); if (sm) sm.hidden = m !== "draw"; const once = $("#draw-once"); if (once) once.checked = drawOnce(); }

// ---- right-click menu and double-click
const OBJ = [["act", "data-act"], ["mk", "data-mk"], ["loc", "data-loc"], ["note", "data-note"], ["haul", "data-haul"]];
function objAt(target) { for (const [k, attr] of OBJ) { const el = target.closest?.(`[${attr}]`); if (el) return { kind: k, id: el.getAttribute(attr) }; } return null; }
let ctxEl = null;
function closeCtx() { if (ctxEl) { ctxEl.remove(); ctxEl = null; } }
// items: [label, fn] or [label, [sub items]] (opens a list in place, with a way back) or "-"
function ctxMenu(x, y, items, title) {
  closeCtx(); hoverTip(null);
  ctxEl = h("div", { class: "menu-list ctx", role: "menu", "aria-label": title || "Chart menu" });
  const fill = (list, back) => {
    ctxEl.textContent = "";
    if (title) ctxEl.append(h("div", { class: "ctx-title" }, title));
    if (back) ctxEl.append(h("button", { type: "button", role: "menuitem", onclick: () => fill(items) }, h("span"), h("span", {}, "‹ Back"), h("kbd")));
    list.forEach(it => {
      if (it === "-") return ctxEl.append(h("hr"));
      const [label, act, on] = it, sub = Array.isArray(act);
      ctxEl.append(h("button", { type: "button", role: "menuitem", disabled: !act, onclick: () => { if (sub) fill(act, true); else { closeCtx(); act(); } } },
        h("span", { class: "chk-mark" }, on ? "✓" : ""), h("span", {}, label), h("kbd", {}, sub ? "▸" : "")));
    });
    // keep the menu inside the window (a style list can be long)
    const r = ctxEl.getBoundingClientRect();
    ctxEl.style.left = Math.max(4, Math.min(x, innerWidth - r.width - 8)) + "px"; ctxEl.style.top = Math.max(4, Math.min(y, innerHeight - r.height - 8)) + "px";
    $("[role=menuitem]:not([disabled])", ctxEl)?.focus();
  };
  document.body.append(ctxEl); fill(items);
  ctxEl.addEventListener("keydown", e => {
    const its = $$("[role=menuitem]:not([disabled])", ctxEl), i = its.indexOf(document.activeElement);
    e.stopPropagation(); // the chart's own keys (V, D, Del, Esc) do not act while the menu is open
    if (e.key === "Escape") { e.preventDefault(); closeCtx(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); its[(i + 1) % its.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); its[(i - 1 + its.length) % its.length]?.focus(); }
  });
}
document.addEventListener("pointerdown", e => { if (ctxEl && !ctxEl.contains(e.target)) closeCtx(); }, true);
addEventListener("blur", closeCtx); $("#chart-scroll").addEventListener("scroll", closeCtx);
// Change style / move to data set for one activity or several
function styleItems(ids) { const p = app.p, cur = ids.length === 1 ? p.activities.find(a => a.id === ids[0])?.style : null;
  return p.styles.map(s => [`${s.code} – ${s.name}`, () => bulkSet(ids, { style: s.code }, `Style ${s.code}`), s.code === cur]); }
function dsItems(ids) { const p = app.p, cur = ids.length === 1 ? p.activities.find(a => a.id === ids[0])?.dataset : null;
  return p.datasets.map(d => [d.name, () => bulkSet(ids, { dataset: d.id }, `Move to "${d.name}"`), d.id === cur]); }
function bulkSet(ids, ch, what) {
  if (!ids.length) return;
  app.commit(`${what} (${ids.length === 1 ? itemName("act", app.p.activities.find(a => a.id === ids[0])) : ids.length + " activities"})`);
  const r = bulkEdit(app.p, ids, ch); app.changed();
  const gone = ch.dataset && ch.dataset !== app.p.view.main_dataset ? " They are no longer shown, as the chart shows another data set." : "";
  toast(`${what}: ${r.changed} activit${r.changed === 1 ? "y" : "ies"} changed.${r.skipped ? ` ${r.skipped} with locked chainage stayed put.` : ""}${gone}`, { undo: true });
}
function openProps(kind, id) {
  if (!panelShown()) setPanel(true); // a hidden panel on a wide screen opens too, so the command has a visible result
  if (kind === "act" && livePicks().size > 1 && livePicks().has(id)) { app.sel = null; tab("props"); }
  else { chartSelect(kind, id); }
  setTimeout(() => $("#panel-body")?.querySelector("input:not([disabled]):not([type=checkbox]), select:not([disabled]), textarea")?.focus(), 30);
}
// Double-click is caught on the second press: the chart is redrawn after the first click selects the object, so the
// browser's own dblclick event does not reach it.
let lastDown = null;
function isDoubleClick(e) {
  const o = objAt(e.target), now = performance.now(), l = lastDown;
  lastDown = o ? { ...o, t: now, x: e.clientX, y: e.clientY } : null;
  if (!o || !l || l.kind !== o.kind || l.id !== o.id || now - l.t > 450 || Math.hypot(e.clientX - l.x, e.clientY - l.y) > 6) return false;
  lastDown = null; openProps(o.kind, o.id); return true;
}
svgEl.addEventListener("contextmenu", e => {
  if (!app.p || play.on || !G) return;
  e.preventDefault(); drag = null;
  const q = pt(e), o = objAt(e.target);
  if (o) {
    const it = findItem(o.kind, o.id); if (!it) return;
    const pk = livePicks();
    if (o.kind === "act" && pk.size > 1 && pk.has(o.id)) { // several selected: act on all of them
      const ids = [...pk];
      return ctxMenu(e.clientX, e.clientY, [["Edit them together", () => openProps("act", o.id)], ["Change style", styleItems(ids)], ["Move to data set", dsItems(ids)],
        ["Zoom to these", () => zoomToActs(ids)], "-", [`Delete ${ids.length} activities`, () => deleteItems("act", ids)]], `${ids.length} activities selected`);
    }
    if (!(app.sel?.kind === o.kind && app.sel.id === o.id)) chartSelect(o.kind, o.id);
    const base = [["Properties", () => openProps(o.kind, o.id)], ["Duplicate", () => dupSel()], ["Delete", () => delSel()]];
    const more = o.kind === "act" ? [["Change style", styleItems([o.id])], ["Move to data set", dsItems([o.id])]] : [];
    return ctxMenu(e.clientX, e.clientY, [...base, ...(more.length ? ["-", ...more] : []), "-", ["Zoom to this", () => zoomTo(boundsOf(o.kind, it))]], o.kind === "act" ? `${it.code} ${it.name}` : hoverInfo(app.p, o.kind, it)?.title);
  }
  if (!inGrid(q)) return;
  const at = { m: snapM(G.Xi(q.x)), t: snapT(G.Yi(q.y)) };
  ctxMenu(e.clientX, e.clientY, [["Add activity here", () => insertAct(at)], ["Add time marker here", () => insertMk(at)], ["Add note here", () => insertNote(at)]], `${chLabel(app.p, at.m)} · ${niceDate(at.t)}`);
});

// ---- keyboard on the chart: ] and [ go to the next or previous activity; the arrow keys move the selection
// (along the chainage, or by a day; Shift for a bigger step). A run of presses on one selection is one undo step.
let nudge = null;
const announce = t => { const l = $("#chart-live"); if (l) l.textContent = t; };
const actText = a => `${a.code} · ${chFmt(app.p, a.ch0_m)} – ${chFmt(app.p, a.ch1_m)} · ${niceDate(tms(a.start))} – ${niceFinish(tms(a.finish))}`;
function revealAct(id) {
  const a = app.p.activities.find(x => x.id === id); if (!a || !G) return;
  const box = $("#chart-scroll"), g = actGeo(app.p, G, a), ya = Math.min(g.y0, g.y1), yb = Math.max(g.y0, g.y1), xa = Math.min(g.x0, g.x1), xb = Math.max(g.x0, g.x1);
  if (ya < box.scrollTop + 16 || yb > box.scrollTop + box.clientHeight - 16) box.scrollTop = Math.max(0, ya - box.clientHeight / 3);
  if (xb < box.scrollLeft + 16 || xa > box.scrollLeft + box.clientWidth - 16) box.scrollLeft = Math.max(0, xa - box.clientWidth / 3);
}
function stepSel(dir) {
  const cur = app.sel?.kind === "act" ? app.sel.id : null, id = stepAct(onScreen(app.p), cur, dir);
  if (!id) return announce("There are no activities on the chart.");
  chartSelect("act", id); revealAct(id);
  const a = findItem("act", id); $("#st-cursor").textContent = actText(a); announce(`${a.name}. ${actText(a)}`);
}
// returns true when the key applied to the selection (so the chart does not scroll)
function nudgeSel(e) {
  const p = app.p, d = nudgeFor(onScreen(p), e.key, e.shiftKey); if (!d) return false; // the arrows follow the chart as drawn (a view can flip time)
  const pk = livePicks(), s = app.sel, ids = pk.size > 1 ? [...pk] : s?.kind === "act" ? [s.id] : null, note = !ids && s?.kind === "note" ? findSel() : null;
  if (!ids && !note) return false;
  const acts = ids ? p.activities.filter(a => ids.includes(a.id)) : [];
  if (ids && d.dt) { // dates: one manual activity at a time; dates from P6 or Microsoft Project stay as they are
    if (acts.length > 1) { const t = "A group moves only along the chainage. Select one activity to change its dates."; $("#st-cursor").textContent = t; announce(t); return true; }
    if (acts[0]?.locked) { lockNote(acts[0]); return true; }
  }
  if (ids && d.dm && acts.every(a => chainageLocked(p, a))) { lockNote(acts[0], true); return true; }
  const key = ids ? ids.join(",") : "n" + note.id;
  if (!nudge || nudge.key !== key || nudge.top !== app.undoS.at(-1)) {
    app.commit(`Move ${ids ? (ids.length === 1 ? acts[0]?.code : ids.length + " activities") : "note"}`); nudge = { key };
  }
  clearTimeout(nudge.t); nudge.t = setTimeout(() => (nudge = null), 1500);
  if (note) { if (d.dm) note.ch_m += d.dm; else note.at = tstr(tms(note.at) + d.dt); }
  else if (d.dm) bulkEdit(p, ids, { shift_m: d.dm });
  else { const a = acts[0]; a.start = tstr(tms(a.start) + d.dt); a.finish = tstr(tms(a.finish) + d.dt); }
  nudge.top = app.undoS.at(-1); app.changed();
  const t = note ? `Note · ${chFmt(p, note.ch_m)} · ${niceDate(tms(note.at))}` : acts.length === 1 ? actText(acts[0]) : `${acts.length} activities moved ${lenFmt(p, Math.abs(d.dm))} towards the ${d.dm > 0 ? "end" : "start"} of the chainage`;
  $("#st-cursor").textContent = t; announce(t);
  if (ids && ids.length === 1) revealAct(ids[0]);
  return true;
}
svgEl.addEventListener("keydown", e => {
  if (!app.p || play.on || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key.startsWith("Arrow")) { if (nudgeSel(e)) e.preventDefault(); return; } // with nothing selected, the arrows scroll the chart
  if (e.key === "Enter") {
    const pk = livePicks();
    if (pk.size > 1) { e.preventDefault(); openProps("act", [...pk][0]); } else if (app.sel) { e.preventDefault(); openProps(app.sel.kind, app.sel.id); }
  }
});

document.addEventListener("keydown", e => {
  const tag = e.target.tagName; const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  if (mod && k === "b" && !$("dialog[open]")) { e.preventDefault(); if (app.p) setPanel(!panelShown(), true); return; }
  if (k === "escape" && narrow() && drawerOn && !$("dialog[open]") && !$(".menu-list.pop:not([hidden])")) { e.preventDefault(); setPanel(false); return; }
  if (mod && k === "n") { e.preventDefault(); D.projectSetup(app, "new"); return; }
  if (mod && k === "o") { e.preventDefault(); D.openProject(app); return; }
  if (mod && k === "p" && app.p) { e.preventDefault(); printPage(app.p); return; }
  if (mod && k === "l" && app.p) { e.preventDefault(); setView(app.view === "page" ? "chart" : "page"); return; }
  if (mod && (k === "=" || k === "+" || k === "-")) { // never zoom the browser
    e.preventDefault(); if (!$("dialog[open]")) zoomT(k === "-" ? 0.8 : 1.25); return;
  }
  if (typing || $("dialog[open]")) return;
  if (mod && k === "z") { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
  if (mod && k === "y") { e.preventDefault(); redo(); return; }
  if (mod && k === "d") { e.preventDefault(); dupSel(); return; }
  if (mod) return;
  if ((e.key === "]" || e.key === "[") && app.p && app.view === "chart" && !play.on) { e.preventDefault(); stepSel(e.key === "]" ? 1 : -1); return; }
  if ((k === "delete" || k === "backspace") && app.view === "chart" && (app.sel || livePicks().size > 1)) { e.preventDefault(); delSel(); }
  if (play.on && k === " ") { e.preventDefault(); playToggle(); return; }
  if (k === "escape" && play.on) { playClose(); return; }
  if (k === "escape") { closeCtx(); app.sel = null; picks.act.clear(); setMode("select"); render(); }
  if (k === "v") setMode("select"); if (k === "d") setMode("draw");
});

// ------------------------------------------------------------------ create / delete
function newAct(x) {
  return { id: uid("a_"), dataset: app.p.view.main_dataset, code: nextCode(), name: "New activity", wbs: "", notes: "", qty: null, qty_unit: "", rate: null, rate_unit: "",
    label: null, footprint: null, locked: false, p6: null, ...x };
}
function nextCode() { const n = app.p.activities.filter(a => /^A\d+$/.test(a.code)).map(a => +a.code.slice(1)); return "A" + String((n.length ? Math.max(...n) : 1000) + 10); }
// at: { m, t } from the right-click menu ("Add activity here"); otherwise in the middle of the screen
const atPt = at => (at && at.m != null && at.t != null ? at : null);
function insertAct(at) {
  const p = app.p, s = onScreen(p), w = atPt(at), span = (s.chainage.end_m - s.chainage.start_m) / 6, mid = w ? w.m + span / 2 : (s.chainage.start_m + s.chainage.end_m) / 2, t0 = w ? w.t : tms(s.time.start) + 7 * DAY;
  const st = p.styles.find(x => x.code === app.drawStyle) || p.styles[0];
  app.commit("Add activity"); const a = newAct({ ch0_m: mid - span / 2, ch1_m: mid + span / 2, start: tstr(t0), finish: tstr(t0 + 28 * DAY), style: st?.code || "ACT" });
  p.activities.push(a); picks.act.clear(); select("act", a.id, !!w); app.changed();
}
function insertLoc() { const p = app.p, s = onScreen(p); app.commit("Add location"); const l = { id: uid("l_"), name: "New location", ch_m: (s.chainage.start_m + s.chainage.end_m) / 2, to_m: null, type: p.location_types[0]?.id || "other", row: null, label: true, grid: false, notes: "" };
  p.locations.push(l); select("loc", l.id); app.changed(); }
function insertMk(at) { const p = app.p, s = onScreen(p), w = atPt(at); app.commit("Add time marker"); const m = { id: uid("t_"), label: "Milestone", kind: "milestone", start: w ? tstr(w.t) : s.time.start + "T00:00", finish: null, ch0_m: null, ch1_m: null, colour: "#C00000" };
  p.time_markers.push(m); select("mk", m.id, !!w); app.changed(); }
function insertNote(at) { const p = app.p, s = onScreen(p), w = atPt(at); app.commit("Add note"); p.notes ||= [];
  const n = { id: uid("n_"), text: "Note", ch_m: w ? w.m : (s.chainage.start_m + s.chainage.end_m) / 2, at: w ? tstr(w.t) : tstr(tms(s.time.start) + 30 * DAY), angle: 0, size: null, colour: "#18262B", box: false, bold: false };
  p.notes.push(n); select("note", n.id, true); app.changed(); setTimeout(() => { const f = $("#pp-note"); f?.focus(); f?.select(); }, 30); }
function insertHaul() { const p = app.p, s = onScreen(p), c = s.chainage, L = c.end_m - c.start_m; app.commit("Add haul arrow"); p.hauls ||= [];
  const hl = { id: uid("h_"), from0_m: c.start_m + L * 0.2, from1_m: c.start_m + L * 0.3, to0_m: c.start_m + L * 0.6, to1_m: c.start_m + L * 0.7, at: tstr(tms(s.time.start) + 60 * DAY), label: "Haul", colour: "#7F6000" };
  p.hauls.push(hl); select("haul", hl.id); app.changed(); }
function insertStyle() { const p = app.p; app.commit("Add style"); let code = "STYLE" + (p.styles.length + 1); while (p.styles.some(s => s.code === code)) code += "_";
  p.styles.push({ code, name: "New style", kind: "line", colour: "#1F6E8C", width: 3, dash: "solid", fill_opacity: 0.3, legend: true,
    label: { show: true, text: "{name}", follow_slope: true, position: "mid", side: "above", size: 11, in_colour: false }, footprint: { enabled: false, length_m: 0, lag_days: 0, opacity: 0.18 } });
  select("style", code); app.changed(); }
function delSel() {
  const pk = livePicks();
  if (pk.size > 1 && (!app.sel || (app.sel.kind === "act" && pk.has(app.sel.id)))) return deleteItems("act", [...pk]);
  const s = app.sel, it = findSel(); if (!s || !it) return;
  if (s.kind === "style" && app.p.activities.some(a => a.style === s.id)) return toast("That style is still used by activities. Move them to another style first.");
  if (s.kind === "ds") return toast("Delete data sets from the Data sets tab.");
  const what = itemName(s.kind, it);
  app.commit("Delete " + what);
  const key = { act: "activities", loc: "locations", mk: "time_markers", style: "styles", note: "notes", haul: "hauls" }[s.kind];
  app.p[key] = app.p[key].filter(x => x !== it); app.sel = null; app.changed(); toast(`Deleted ${what}.`, { undo: true });
}
// a short name for an item, for messages and undo labels
function itemName(kind, it) {
  if (!it) return "item";
  return { act: () => `${it.code}`, loc: () => `location "${it.name}"`, mk: () => `marker "${it.label}"`, style: () => `style ${it.code}`, note: () => "note", haul: () => "haul arrow", ds: () => `data set "${it.name}"` }[kind]?.() || "item";
}
function dupSel() {
  const s = app.sel, it = findSel(); if (!s || !it || !["act", "loc", "mk", "note", "haul"].includes(s.kind)) return;
  app.commit("Duplicate " + itemName(s.kind, it)); const c = JSON.parse(JSON.stringify(it)); c.id = uid(s.kind[0] + "_");
  if (s.kind === "act") { c.code = nextCode(); c.locked = false; c.p6 = null; c.start = tstr(tms(c.start) + 7 * DAY); c.finish = tstr(tms(c.finish) + 7 * DAY); app.p.activities.push(c); }
  if (s.kind === "loc") { c.name += " (copy)"; app.p.locations.push(c); }
  if (s.kind === "mk") { c.label += " (copy)"; app.p.time_markers.push(c); }
  if (s.kind === "note") { c.at = tstr(tms(c.at) + 14 * DAY); app.p.notes.push(c); }
  if (s.kind === "haul") { c.at = tstr(tms(c.at) + 14 * DAY); app.p.hauls.push(c); }
  app.sel = { kind: s.kind, id: c.id }; app.changed();
}

// ------------------------------------------------------------------ side panel
// Width (drag the grip on its left edge, or arrow keys on it), hide and show (Panel, Ctrl+B), and on narrow screens a
// drawer over the chart that opens when something is selected. Width and hidden are kept in this browser.
const narrow = () => matchMedia("(max-width: 1000px)").matches;
let panelOn = stored("tcs-panel") !== "0", drawerOn = false;
function panelShown() { return narrow() ? drawerOn : panelOn; }
function setPanel(on, focus = false) {
  if (narrow()) drawerOn = on; else { panelOn = on; store("tcs-panel", on ? "1" : "0"); }
  const inside = $("#side-panel").contains(document.activeElement);
  applyPanel();
  if (on && focus) $("#ptabs [aria-selected=true]")?.focus(); else if (!on && inside) $("#b-panel").focus();
}
function applyPanel() {
  const on = panelShown(), main = $(".main"), was = !main.classList.contains("no-panel");
  main.classList.toggle("no-panel", !on); $("#side-panel").inert = !on; $("#b-panel").setAttribute("aria-expanded", String(on));
  if (was !== on && !narrow() && app.p && app.view === "chart") drawChart(); // the chart is wider or narrower now
}
function revealPanel() { if (narrow() && !drawerOn) { drawerOn = true; applyPanel(); } }
const PANEL_W = [280, 760];
function setPanelW(w, keep = true) {
  w = Math.round(clamp(w, PANEL_W[0], Math.max(PANEL_W[0], Math.min(PANEL_W[1], innerWidth * 0.6))));
  $(".main").style.setProperty("--panel-w", w + "px"); const g = $("#panel-grip"); g.setAttribute("aria-valuenow", w);
  if (keep) store("tcs-panel-w", w); return w;
}
function wirePanel() {
  const g = $("#panel-grip"), pw = () => $("#side-panel").getBoundingClientRect().width;
  g.setAttribute("aria-valuemin", PANEL_W[0]); g.setAttribute("aria-valuemax", PANEL_W[1]);
  setPanelW(+stored("tcs-panel-w") || 380, false);
  const done = () => { if (app.p && app.view === "chart") drawChart(); };
  g.addEventListener("pointerdown", e => {
    e.preventDefault(); g.setPointerCapture(e.pointerId); const x0 = e.clientX, w0 = pw();
    const mv = ev => setPanelW(w0 - (ev.clientX - x0)), up = () => { g.removeEventListener("pointermove", mv); g.removeEventListener("pointerup", up); done(); };
    g.addEventListener("pointermove", mv); g.addEventListener("pointerup", up);
  });
  g.addEventListener("keydown", e => { if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return; e.preventDefault(); setPanelW(pw() + (e.key === "ArrowLeft" ? 40 : -40)); done(); });
  $("#b-panel").onclick = () => need() && setPanel(!panelShown(), true);
  $("#panel-hide").onclick = () => setPanel(false);
  // tabs: one tab stop; Left, Right, Home and End move between them and show them
  $$("#ptabs [role=tab]").forEach(b => b.addEventListener("click", () => tab(b.dataset.tab)));
  $("#ptabs").addEventListener("keydown", e => {
    const ts = $$("#ptabs [role=tab]"), j = roveIndex(e.key, ts.indexOf(e.target), ts.length, true, true); if (j < 0) return;
    e.preventDefault(); ts[j].focus(); tab(ts[j].dataset.tab);
  });
  matchMedia("(max-width: 1000px)").addEventListener("change", () => { drawerOn = false; applyPanel(); });
  applyPanel();
}
let curTab = "props";
function syncTabs() {
  $$("#ptabs [role=tab]").forEach(b => { const on = b.dataset.tab === curTab; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
  $("#panel-body").setAttribute("aria-labelledby", "tab-" + curTab);
}
function tab(t) { curTab = t; syncTabs(); if (t !== "props" || app.sel || picks.act.size) revealPanel(); panel(); }
// A pick on the chart opens Properties. A pick in a list keeps the list on screen, with the item's properties below it.
const LIST_TAB = { act: "acts", loc: "locs", mk: "mks", style: "styles" };
function select(kind, id, fromChart = false) {
  app.sel = { kind, id };
  if (kind === "style") { curTab = "styles"; setDrawStyle(id); } else if (kind === "ds") curTab = "ds"; else if (fromChart || curTab !== LIST_TAB[kind]) curTab = "props";
  syncTabs(); revealPanel(); render();
}

// The panel is rebuilt after every change; each tab keeps its scroll position (and its list's) across rebuilds.
const scrollMem = {}; let shownTab = null;
function panel() {
  const box = $("#panel-body"); if (!box || !app.p) return;
  if (shownTab) scrollMem[shownTab] = { body: box.scrollTop, list: $(".list", box)?.scrollTop || 0 };
  box.innerHTML = "";
  ({ props: propsPanel, acts: actsPanel, styles: stylesPanel, locs: locsPanel, mks: mksPanel, ds: dsPanel }[curTab] || propsPanel)(box);
  shownTab = curTab; const m = scrollMem[curTab];
  if (m) { const l = $(".list", box); if (l) l.scrollTop = m.list; box.scrollTop = m.body; }
  // keep the selected row in sight
  const on = $(".list tr.on", box), l = on && on.closest(".list");
  if (l && (on.offsetTop < l.scrollTop || on.offsetTop > l.scrollTop + l.clientHeight - on.offsetHeight)) l.scrollTop = on.offsetTop - l.clientHeight / 3;
  // a row picked with the keyboard keeps the focus after the panel is rebuilt
  if (keyRow != null) { const tr = $$(".list tr[data-id]", box).find(t => t.dataset.id === keyRow); keyRow = null; if (tr) { $$(".list tr[data-id]", box).forEach(x => (x.tabIndex = -1)); tr.tabIndex = 0; tr.focus(); } }
}
// List rows: one tab stop per list; Up, Down, Home and End move; Enter or Space picks the row.
let keyRow = null;
function rowKeys(r, onClick) {
  return { "data-id": r.id, tabindex: -1, "aria-selected": r.on ? "true" : "false", onclick: () => onClick(r), onkeydown: e => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); keyRow = r.id; onClick(r); if (keyRow != null && e.currentTarget.isConnected) keyRow = null; return; }
    const rows = $$(":scope > tr[data-id]", e.currentTarget.parentNode), j = roveIndex(e.key, rows.indexOf(e.currentTarget), rows.length); if (j < 0) return;
    e.preventDefault(); rows.forEach(x => (x.tabIndex = -1)); rows[j].tabIndex = 0; rows[j].focus();
  } };
}
// role=grid so that screen readers report which row is selected (aria-selected is not read on a plain table)
const rowStop = tbl => { tbl.setAttribute("role", "grid"); const trs = $$("tbody > tr[data-id]", tbl); (trs.find(t => t.classList.contains("on")) || trs[0])?.setAttribute("tabindex", "0"); return tbl; };
// A list with the selected item's properties below it, split by a bar that can be dragged (or moved with the arrow keys)
const listH = () => { try { return +localStorage.getItem("tcs-list-h") || 0; } catch (e) { return 0; } };
function splitBelow(box, detail) {
  const list = $$(".list", box).at(-1); if (!list) return;
  const hgt = listH(); if (hgt) list.style.maxHeight = hgt + "px";
  const max = () => Math.round(innerHeight * 0.8);
  const set = v => { v = Math.round(clamp(v, 80, max())); list.style.maxHeight = v + "px"; bar.setAttribute("aria-valuenow", v); bar.setAttribute("aria-valuemax", max()); try { localStorage.setItem("tcs-list-h", v); } catch (e) { /* storage blocked */ } };
  const bar = h("div", { class: "split-bar", role: "separator", "aria-orientation": "horizontal", "aria-label": "Height of the list. Drag, or use the up and down arrow keys.", tabindex: 0,
    "aria-valuemin": 80, "aria-valuemax": max(),
    onkeydown: e => { if (e.key === "ArrowUp" || e.key === "ArrowDown") { e.preventDefault(); set(list.getBoundingClientRect().height + (e.key === "ArrowUp" ? -40 : 40)); } } });
  bar.addEventListener("pointerdown", e => {
    e.preventDefault(); bar.setPointerCapture(e.pointerId); const y0 = e.clientY, h0 = list.getBoundingClientRect().height;
    const mv = ev => set(h0 + ev.clientY - y0), up = () => { bar.removeEventListener("pointermove", mv); bar.removeEventListener("pointerup", up); };
    bar.addEventListener("pointermove", mv); bar.addEventListener("pointerup", up);
  });
  list.after(bar); bar.setAttribute("aria-valuenow", Math.round(list.getBoundingClientRect().height));
  const d = h("div", { class: "split-detail" }); bar.after(d); detail(d);
}
const F = (label, input, hint) => h("label", { class: "fld" }, h("span", {}, label), input, hint ? h("small", {}, hint) : null);
const I = (value, on, attrs = {}) => h("input", { value: value ?? "", ...attrs, onchange: e => on(attrs.type === "checkbox" ? e.target.checked : e.target.value) });
const C = (checked, on, text) => h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!checked, onchange: e => on(e.target.checked) }), " " + text);
const S = (opts, value, on) => { const s = h("select", { onchange: e => on(e.target.value) }); opts.forEach(([v, t]) => s.append(h("option", { value: v }, t))); s.value = value ?? ""; return s; };
const edit = (obj, key, conv = x => x) => v => { app.commit("Edit " + (app.sel ? itemName(app.sel.kind, findSel()) : "project")); obj[key] = conv(v); app.changed(); };
const num = v => (v === "" || v == null || isNaN(+v) ? null : +v);
const toMs = v => tms(v);
// Property panels: a header bar that stays at the top with Duplicate and Delete, and sections that open and close.
// Which sections are open is kept in this browser.
const dupDel = (delLabel = "Delete", dup = true) => [dup ? h("button", { type: "button", class: "small", onclick: dupSel }, "Duplicate") : null, h("button", { type: "button", class: "small danger", onclick: delSel }, delLabel)];
const propHead = (title, tag, actions = dupDel()) => h("div", { class: "edithead bar" }, h("h3", { title }, title), tag || null, h("div", { class: "btns" }, ...actions));
const openSecs = () => { try { return JSON.parse(stored("tcs-psec") || "{}") || {}; } catch (e) { return {}; } };
function sec(key, title, defOpen, ...kids) {
  const o = openSecs(), d = h("details", { class: "psec", open: key in o ? !!o[key] : defOpen }, h("summary", {}, title), ...kids);
  d.addEventListener("toggle", () => { const m = openSecs(); if (m[key] === d.open) return; m[key] = d.open; store("tcs-psec", JSON.stringify(m)); });
  return d;
}
// Label text with an "Insert field ▾" picker for {name}, {code}… (shared by the activity and style panels)
function tokenField(value, on, id) {
  const inp = h("input", { value: value ?? "", id, onchange: e => on(e.target.value) });
  let caret = null; ["keyup", "click", "select", "blur"].forEach(ev => inp.addEventListener(ev, () => (caret = inp.selectionStart)));
  const btn = h("button", { type: "button", class: "small", "aria-haspopup": "menu", "aria-expanded": "false", title: "Add a field such as the name, dates or rate" }, "Insert field ▾");
  const menu = h("div", { class: "menu-list pop", role: "menu", "aria-label": "Fields", hidden: true },
    LABEL_FIELDS.map(([tok, name]) => h("button", { type: "button", role: "menuitem", "data-tok": tok }, h("span"), h("span", {}, name), h("kbd", {}, tok))));
  popMenu(btn, menu, it => {
    const r = insertToken(inp.value, it.dataset.tok, caret); inp.value = r.text; on(r.text);
    setTimeout(() => { const i = $("#" + id); if (i) { i.focus(); i.setSelectionRange(r.caret, r.caret); } }, 30);
  });
  return h("div", { class: "tok-row" }, inp, h("div", { class: "pop-wrap" }, btn, menu));
}

function propsPanel(box) {
  const it = findSel(), p = app.p;
  if (!it && livePicks().size > 1) return bulkProps(box, [...livePicks()]);
  if (!it) { box.append(h("p", { class: "hint" }, "Select an activity, location marker or time marker on the chart to edit it here. Shift or Ctrl + click, or drag a box on empty grid, to select several activities. Choose Draw activity (D) and drag on the grid to add one.")); summary(box); return; }
  const k = app.sel.kind;
  if (k === "act") return actProps(box, it);
  if (k === "loc") return locProps(box, it);
  if (k === "mk") return mkProps(box, it);
  if (k === "style") return styleProps(box, it);
  if (k === "note") return noteProps(box, it);
  if (k === "haul") return haulProps(box, it);
}
function noteProps(box, n) {
  const p = app.p;
  box.append(propHead("Text note"), h("p", { class: "hint" }, "Drag the note on the chart, or use the arrow keys, to move it."), h("div", { class: "fgrid" },
    h("div", { class: "full" }, F("Text", I(n.text, edit(n, "text"), { id: "pp-note" }))),
    F(chName(p)[0].toUpperCase() + chName(p).slice(1), I(mToCh(p, n.ch_m), v => { const m = chToM(p, v); if (m != null) edit(n, "ch_m")(m); }, chAttrs(p))),
    F("Date", I((n.at || "").slice(0, 16), edit(n, "at"), { type: "datetime-local" })),
    F("Angle (degrees)", I(n.angle || 0, edit(n, "angle", v => +v || 0), { type: "number", step: "1" })), F("Size", I(n.size || "", edit(n, "size", num), { type: "number", min: 6, placeholder: "auto" })),
    F("Colour", I(n.colour || "#18262B", edit(n, "colour"), { type: "color" })), h("span"),
    C(n.box, edit(n, "box"), "White box behind"), C(n.bold, edit(n, "bold"), "Bold"),
    F(`Leader to ${chName(p)}`, I(mToCh(p, n.leader_ch_m), v => edit(n, "leader_ch_m")(v === "" ? null : chToM(p, v)), chAttrs(p, { placeholder: "none" }))),
    F("Leader to date", I((n.leader_at || "").slice(0, 16), v => edit(n, "leader_at")(v || null), { type: "datetime-local" }))));
}
function haulProps(box, hl) {
  const p = app.p, chI = k => I(mToCh(p, hl[k]), v => { const m = chToM(p, v); if (m != null) edit(hl, k)(m); }, chAttrs(p));
  box.append(propHead("Haul arrow"), h("p", { class: "hint" }, "A curved arrow from where material is dug (cut) to where it is placed (fill), labelled with the volume."), h("div", { class: "fgrid" },
    h("div", { class: "full" }, F("Label", I(hl.label, edit(hl, "label")))),
    F("From (start)", chI("from0_m")), F("From (end)", chI("from1_m")), F("To (start)", chI("to0_m")), F("To (end)", chI("to1_m")),
    F("Date", I((hl.at || "").slice(0, 16), edit(hl, "at"), { type: "datetime-local" })), F("Colour", I(hl.colour || "#7F6000", edit(hl, "colour"), { type: "color" }))));
}
function summary(box) {
  const p = app.p, lg = renderLegend(p, { size: 11, title: "Legend" });
  box.append(h("h3", {}, p.meta.title || p.name), h("p", { class: "hint" }, p.meta.subtitle || ""),
    h("div", { class: "legend-box", html: `<svg viewBox="0 0 240 ${lg.height}" width="100%" height="${lg.height}">${lg.svg}</svg>` }));
}

function actProps(box, a) {
  const p = app.p, sm = styleMap(p), st = sm[a.style] || {};
  const s = tms(a.start), f = tms(a.finish), dur = (f - s) / DAY, fixed = chainageLocked(p, a), chA = chAttrs(p, fixed ? { disabled: true } : {});
  box.append(propHead(a.code + " · " + a.name, a.locked ? h("span", { class: "tag p6" }, a.ms ? "from MS Project" : "from P6") : h("span", { class: "tag" }, "manual")));
  if (a.locked && a.ms) box.append(h("p", { class: "hint" }, "Dates come from Microsoft Project. Change them there and import again."));
  else if (a.locked) box.append(h("p", { class: "hint" }, `Dates come from P6${a.p6?.task_code ? " (" + a.p6.task_code + ")" : ""}. Change them in P6 and use Data → Sync from P6. Chainage, style, label and footprint can be changed here and exported back to P6 as user-defined fields.`));
  if (fixed) box.append(h("p", { class: "hint" }, "Chainage is locked for imported activities in this data set. To change it, untick \"Lock chainage on imported activities\" in the Data sets tab."));
  else if (a.locked) box.append(h("p", { class: "hint" }, "On the chart this bar moves only sideways, along the chainage."));
  const dt = v => (v || "").slice(0, 16);
  box.append(h("div", { class: "fgrid" },
    F("Activity ID", I(a.code, edit(a, "code"), { disabled: a.locked })), F("Data set", S(p.datasets.map(d => [d.id, d.name]), a.dataset, edit(a, "dataset"))),
    h("div", { class: "full" }, F("Name", I(a.name, edit(a, "name"), { id: "pp-name", disabled: a.locked }))),
    F("Style", S(p.styles.map(x => [x.code, `${x.code} – ${x.name}`]), a.style, edit(a, "style"))), F("WBS / group", I(a.wbs, edit(a, "wbs"))),
    F("Crew", I(a.crew || "", edit(a, "crew"), { placeholder: "for crew steps" })), F("Line / track", I(a.track || "", edit(a, "track"), { placeholder: "Up, Down, Main…" })),
    (p.side_cols || []).length ? F("Side column", S([["", "On the chart"], ...p.side_cols.map(s => [s.id, s.name])], a.col || "", v => edit(a, "col")(v || null))) : null));
  box.append(sec("act-dates", "Dates and chainage", true, h("div", { class: "fgrid" },
    F("Start", I(dt(a.start), edit(a, "start"), { type: "datetime-local", disabled: a.locked })), F("Finish", I(dt(a.finish), v => { if (tms(v) < s) return toast("The finish must be after the start."); edit(a, "finish")(v); }, { type: "datetime-local", disabled: a.locked })),
    F("Duration (days)", I(+dur.toFixed(2), v => { const n = num(v); if (n == null || n < 0) return; edit(a, "finish")(tstr(s + n * DAY)); }, { type: "number", step: "0.5", min: 0, disabled: a.locked })),
    h("span"),
    F(`From ${chName(p)}`, I(mToCh(p, a.ch0_m), v => { const m = chToM(p, v); if (m != null) edit(a, "ch0_m")(m); }, chA)),
    F(`To ${chName(p)}`, I(mToCh(p, a.ch1_m), v => { const m = chToM(p, v); if (m != null) edit(a, "ch1_m")(m); }, chA)),
    ...(st.kind === "taper" ? [F(`At the finish: from`, I(mToCh(p, a.fin_ch0_m ?? a.ch0_m), v => { const m = chToM(p, v); if (m != null) edit(a, "fin_ch0_m")(m); }, chA)),
      F(`At the finish: to`, I(mToCh(p, a.fin_ch1_m ?? a.ch1_m), v => { const m = chToM(p, v); if (m != null) edit(a, "fin_ch1_m")(m); }, chA))] : []))));
  // productivity
  const len = Math.abs(a.ch1_m - a.ch0_m), lu = lenUnit(p), L = lenFromM(p, len);
  box.append(sec("act-prod", "Productivity", false, h("div", { class: "fgrid" },
    F("Quantity", I(a.qty, edit(a, "qty", num), { type: "number", step: "any" })), F("Unit", I(a.qty_unit, edit(a, "qty_unit"), { placeholder: `${lu}, sleepers, t…` })),
    F("Rate per working day", I(a.rate, edit(a, "rate", num), { type: "number", step: "any" })), F("Rate unit", I(a.rate_unit, edit(a, "rate_unit"), { placeholder: `${lu}/day` }))),
    h("p", { class: "hint" }, `Shown: ${Math.round(L).toLocaleString()} ${lu} over ${dur.toFixed(1)} days = ${dur > 0 ? Math.round(L / dur).toLocaleString() : "–"} ${lu}/day. Working days per week: ${p.time.work_days_per_week}.`),
    h("div", { class: "btns" },
      h("button", { type: "button", disabled: a.locked || !a.qty || !a.rate, onclick: () => { const wd = (a.qty / a.rate) * 7 / (p.time.work_days_per_week || 7); edit(a, "finish")(tstr(s + wd * DAY)); toast(`Finish set from rate: ${wd.toFixed(1)} calendar days.`); } }, "Set finish from rate"),
      h("button", { type: "button", onclick: () => { app.commit(); a.qty = Math.round(L); a.qty_unit = lu; a.rate = dur > 0 ? +(L / dur * 7 / (p.time.work_days_per_week || 7)).toFixed(1) : null; a.rate_unit = `${lu}/day`; app.changed(); } }, "Rate from the line"))));
  // label override
  const lab = { ...(st.label || {}), ...(a.label || {}) };
  const setLab = (k2, v) => { app.commit(); a.label = { ...(a.label || {}), [k2]: v }; app.changed(); };
  box.append(sec("act-label", "Label", false, h("div", { class: "fgrid" },
    h("div", { class: "full" }, F("Text", tokenField(lab.text, v => setLab("text", v), "pp-lab"), "Type text, or add a field with Insert field.")),
    F("Position", S([["start", "Start"], ["mid", "Middle"], ["end", "End"]], lab.position, v => setLab("position", v))),
    F("Side", S([["above", "Above the line"], ["below", "Below the line"]], lab.side, v => setLab("side", v))),
    F("Size", I(lab.size, v => setLab("size", num(v) || 11), { type: "number", min: 6, max: 30 })), h("span"),
    C(lab.show !== false, v => setLab("show", v), "Show label"), C(lab.follow_slope !== false, v => setLab("follow_slope", v), "Follow the slope of the line"),
    C(!!lab.in_colour, v => setLab("in_colour", v), "Label in style colour"), h("span")),
    h("p", { class: "hint" }, "Drag the label on the chart to move it. Labels are moved apart on their own unless you have dragged them."),
    h("div", { class: "btns" },
      a.label && (a.label.dx || a.label.dy) ? h("button", { type: "button", class: "small", onclick: () => { app.commit(`Reset label of ${a.code}`); delete a.label.dx; delete a.label.dy; app.changed(); } }, "Put the label back") : null,
      a.label ? h("button", { type: "button", class: "small", onclick: () => { app.commit(); a.label = null; app.changed(); } }, "Use the style's label settings") : null)));
  // footprint override
  const fp = { ...(st.footprint || {}), ...(a.footprint || {}) };
  const setFp = (k2, v) => { app.commit(); a.footprint = { ...(a.footprint || {}), [k2]: v }; app.changed(); };
  box.append(sec("act-fp", "Footprint", false, h("p", { class: "hint" }, "The area the work occupies as it moves: a length behind the work front, and/or days the site stays occupied after the front passes."),
    h("div", { class: "fgrid" }, C(fp.enabled, v => setFp("enabled", v), "Show footprint"), h("span"),
      F("Length behind front (m)", I(fp.length_m, v => setFp("length_m", num(v) || 0), { type: "number", step: "any", min: 0 })),
      F("Occupied after (days)", I(fp.lag_days, v => setFp("lag_days", num(v) || 0), { type: "number", step: "any", min: 0 })),
      F("Opacity", I(fp.opacity, v => setFp("opacity", clamp(num(v) ?? 0.18, 0, 1)), { type: "number", step: "0.05", min: 0, max: 1 }))),
    a.footprint ? h("button", { type: "button", class: "small", onclick: () => { app.commit(); a.footprint = null; app.changed(); } }, "Use the style's footprint") : null));
  box.append(sec("act-notes", "Notes", !!a.notes, h("textarea", { rows: 3, "aria-label": "Notes", onchange: e => edit(a, "notes")(e.target.value) }, a.notes || "")));
}

// Several activities selected (Shift or Ctrl + click, a box on the chart, or the tick boxes in the Activities list).
// Only how they are shown changes: style, data set, crew, line, label, footprint and chainage. Dates stay as they are.
function bulkProps(box, ids) {
  const p = app.p, acts = p.activities.filter(a => ids.includes(a.id)), lu = lenUnit(p), nLocked = acts.filter(a => a.locked).length;
  const same = k => { const v = acts[0]?.[k] ?? ""; return acts.every(a => (a[k] ?? "") === v) ? v : ""; };
  const mixed = k => (same(k) === "" && acts.some(a => a[k]) ? "Mixed: choose one" : "Choose…");
  const mv = h("input", { type: "number", step: "any", placeholder: "e.g. 250 or -250", "aria-label": `Distance in ${lu}` });
  const move = () => { const v = num(mv.value); if (!v) return toast("Type a distance first. Use a minus sign to move towards the start."); bulkSet(ids, { shift_m: lu === "ft" ? v * 0.3048 : v }, `Move by ${lenFmt(p, lu === "ft" ? v * 0.3048 : v)}`); };
  box.append(h("div", { class: "edithead" }, h("h3", {}, `${acts.length} activities selected`)),
    h("p", { class: "hint" }, `Changes apply to all of them. Dates are not changed.${nLocked ? ` ${nLocked} of them come from P6 or Microsoft Project.` : ""} Drag one of them on the chart to move them all along the chainage.`),
    h("div", { class: "fgrid" },
      F("Style", S([["", mixed("style")], ...p.styles.map(x => [x.code, `${x.code} – ${x.name}`])], same("style"), v => v && bulkSet(ids, { style: v }, `Style ${v}`))),
      F("Data set", S([["", mixed("dataset")], ...p.datasets.map(d => [d.id, d.name])], same("dataset"), v => v && bulkSet(ids, { dataset: v }, `Move to "${p.datasets.find(d => d.id === v)?.name}"`))),
      F("Crew", I(same("crew"), v => bulkSet(ids, { crew: v.trim() }, "Crew"), { placeholder: acts.some(a => a.crew) ? "mixed" : "none" })),
      F("Line / track", I(same("track"), v => bulkSet(ids, { track: v.trim() }, "Line / track"), { placeholder: acts.some(a => a.track) ? "mixed" : "none" })),
      F("Labels", S([["", "Choose…"], ["show", "Show"], ["hide", "Hide"]], "", v => v && bulkSet(ids, { label_show: v === "show" }, v === "show" ? "Show labels" : "Hide labels"))),
      F("Footprints", S([["", "Choose…"], ["show", "Show"], ["hide", "Hide"]], "", v => v && bulkSet(ids, { footprint: v === "show" }, v === "show" ? "Show footprints" : "Hide footprints"))),
      F(`Move along the chainage (${lu})`, mv), h("div", { class: "btns end" }, h("button", { type: "button", onclick: move }, "Move"))),
    h("div", { class: "btns" },
      h("button", { type: "button", onclick: () => zoomToActs(ids) }, "Zoom to these"),
      h("button", { type: "button", onclick: () => clearSel() }, "Clear selection"),
      h("button", { type: "button", class: "danger", onclick: () => deleteItems("act", ids) }, `Delete ${acts.length} activities`)));
}
// A short dialog to pick one value for the ticked rows (Set style…, Move to data set…)
function pickFor(ids, title, label, opts, ch) {
  if (!ids.length) return;
  const s = S(opts, opts[0]?.[0], () => {});
  D.modal({ title, body: el => el.append(h("p", {}, `For the ${ids.length} selected activit${ids.length === 1 ? "y" : "ies"}. Dates are not changed.`), F(label, s)),
    buttons: [{ label: "Cancel" }, { label: "Apply", primary: true, onClick: ({ close }) => { close(); const v = s.value; bulkSet(ids, ch(v), `${label} ${opts.find(o => o[0] === v)?.[1] || v}`); } }] });
}
function locProps(box, l) {
  const p = app.p;
  box.append(propHead("Location marker"), h("div", { class: "fgrid" },
    h("div", { class: "full" }, F("Name", I(l.name, edit(l, "name")))),
    F(chName(p)[0].toUpperCase() + chName(p).slice(1), I(mToCh(p, l.ch_m), v => { const m = chToM(p, v); if (m != null) edit(l, "ch_m")(m); }, chAttrs(p))),
    F(`To (optional)`, I(mToCh(p, l.to_m), v => edit(l, "to_m")(v === "" ? null : chToM(p, v)), chAttrs(p, { placeholder: "point" }))),
    F("Type", S(p.location_types.map(t => [t.id, t.name]), l.type, edit(l, "type"))),
    F("Row", S([["", "Type default"], ...Array.from({ length: p.location_rows }, (_, i) => [String(i + 1), `Row ${i + 1}`])], l.row ? String(l.row) : "", v => edit(l, "row")(v ? +v : null))),
    C(l.label, edit(l, "label"), "Show label"), C(l.grid ?? (p.location_types.find(t => t.id === l.type) || {}).grid, edit(l, "grid"), "Line down the grid"),
    C(l.pin, edit(l, "pin"), "Pin on the header image"), F("Pin height (% down the image)", I(Math.round((l.pin_y ?? 0.6) * 100), v => edit(l, "pin_y")(clamp((+v || 60) / 100, 0.05, 1)), { type: "number", min: 5, max: 100 })),
    h("div", { class: "full" }, F("Notes", I(l.notes, edit(l, "notes"))))));
}

function mkProps(box, m) {
  const p = app.p;
  box.append(propHead("Time marker"), h("div", { class: "fgrid" },
    h("div", { class: "full" }, F("Label", I(m.label, edit(m, "label")))),
    F("Kind", S([["milestone", "Milestone"], ["band", "Band (access, interface)"], ["shutdown", "Stand-down / shutdown"], ["possession", "Possession"], ["restriction", "Restriction"]], m.kind, edit(m, "kind"))),
    F("Colour", I(m.colour || "#808080", edit(m, "colour"), { type: "color" })),
    F("Milestone label", S([["", "Beside the diamond, dashed line"], ["boxed", "In a box in the middle, solid line"]], m.label_style || "", edit(m, "label_style"))), h("span"),
    F("Start", I((m.start || "").slice(0, 16), edit(m, "start"), { type: "datetime-local" })), F("Finish", I((m.finish || "").slice(0, 16), v => edit(m, "finish")(v || null), { type: "datetime-local" })),
    F(`From ${chName(p)}`, I(mToCh(p, m.ch0_m), v => edit(m, "ch0_m")(v === "" ? null : chToM(p, v)), chAttrs(p, { placeholder: "whole line" }))),
    F(`To ${chName(p)}`, I(mToCh(p, m.ch1_m), v => edit(m, "ch1_m")(v === "" ? null : chToM(p, v)), chAttrs(p, { placeholder: "whole line" })))));
}

function styleProps(box, s) {
  const p = app.p, used = p.activities.filter(a => a.style === s.code).length;
  const rename = v => { v = String(v).trim().toUpperCase().replace(/\s+/g, "_"); if (!v || p.styles.some(x => x !== s && x.code === v)) return toast("Style codes must be unique."); app.commit(); p.activities.forEach(a => { if (a.style === s.code) a.style = v; }); s.code = v; app.sel = { kind: "style", id: v }; app.changed(); };
  const setL = (k2, v) => { app.commit(); s.label[k2] = v; app.changed(); };
  const setF = (k2, v) => { app.commit(); s.footprint[k2] = v; app.changed(); };
  box.append(propHead(`Style ${s.code}`, null, dupDel("Delete style", false)), h("p", { class: "hint" }, `Used by ${used} activit${used === 1 ? "y" : "ies"}. The code is what P6's "Activity Style" field and TurboChart's shape code hold.`),
    ...colourNotes(p, s, true),
    h("div", { class: "fgrid" }, F("Code", I(s.code, rename)), F("Legend name", I(s.name, edit(s, "name"))),
      F("Drawn as", S([["line", "Line (linear progress)"], ["bar", "Wide bar along the line"], ["block", "Block (area / static)"], ["cut", "Cut (right-angle triangle ◣, falling)"], ["fill", "Fill (right-angle triangle ◢, rising)"], ["taper", "Tapered area (range changes over time)"], ["milestone", "Milestone"]], s.kind, edit(s, "kind"))),
      F("Colour", I(s.colour, edit(s, "colour"), { type: "color" })), F("Line width", I(s.width, edit(s, "width", num), { type: "number", step: "0.5", min: 0.5 })),
      F("Line type", S(LINE_TYPES, s.dash, edit(s, "dash"))), F("Fill opacity", I(s.fill_opacity, edit(s, "fill_opacity", num), { type: "number", step: "0.05", min: 0, max: 1 })),
      F("Marks along the line", S(MARKS, s.marks || "none", edit(s, "marks"))), F("Mark spacing (px)", I(s.mark_spacing || 22, edit(s, "mark_spacing", num), { type: "number", step: "1", min: 6 })),
      F("Area fill (block, cut, fill)", S(FILLS, s.fill_pattern || "solid", edit(s, "fill_pattern"))),
      F("Fill colour", h("div", { class: "btns" }, I(s.fill_colour || s.colour, edit(s, "fill_colour"), { type: "color" }),
        s.fill_colour ? h("button", { type: "button", class: "small", onclick: () => edit(s, "fill_colour")(null) }, "Same as line") : null)),
      C(!(p.view.hidden_styles || []).includes(s.code), on => { app.commit(); const hs = new Set(p.view.hidden_styles || []); on ? hs.delete(s.code) : hs.add(s.code); p.view.hidden_styles = [...hs]; app.changed(); }, "Show on the chart"), h("span"),
      C(s.legend !== false, edit(s, "legend"), "Show in legend")),
    sec("st-label", "Label", true, h("div", { class: "fgrid" }, h("div", { class: "full" }, F("Text", tokenField(s.label.text, v => setL("text", v), "st-lab"), "Type text, or add a field with Insert field.")),
      F("Position", S([["start", "Start"], ["mid", "Middle"], ["end", "End"]], s.label.position, v => setL("position", v))), F("Side", S([["above", "Above"], ["below", "Below"]], s.label.side, v => setL("side", v))),
      F("Size", I(s.label.size, v => setL("size", num(v) || 11), { type: "number" })), h("span"),
      C(s.label.show, v => setL("show", v), "Show labels"), C(s.label.follow_slope, v => setL("follow_slope", v), "Follow slope"),
      C(s.label.in_colour, v => setL("in_colour", v), "Label in style colour"), h("span")),
    ...colourNotes(p, s)),
    sec("st-fp", "Footprint", false, h("div", { class: "fgrid" }, C(s.footprint.enabled, v => setF("enabled", v), "Show footprint"), h("span"),
      F("Length behind front (m)", I(s.footprint.length_m, v => setF("length_m", num(v) || 0), { type: "number", step: "any" })),
      F("Occupied after (days)", I(s.footprint.lag_days, v => setF("lag_days", num(v) || 0), { type: "number", step: "any" })),
      F("Opacity", I(s.footprint.opacity, v => setF("opacity", num(v) ?? .18), { type: "number", step: "0.05" })))));
}

// Lists can delete: pass the kind ("act" | "loc" | "mk") to get a tick box and a × on each row, plus "Delete selected".
const picks = { act: new Set(), loc: new Set(), mk: new Set() };
const KEY = { act: "activities", loc: "locations", mk: "time_markers" };
function deleteItems(kind, ids) {
  const set = new Set(ids); if (!set.size) return;
  const one = set.size === 1 ? itemName(kind, app.p[KEY[kind]].find(x => set.has(x.id))) : null;
  app.commit(one ? "Delete " + one : `Delete ${set.size} items`);
  app.p[KEY[kind]] = app.p[KEY[kind]].filter(x => !set.has(x.id));
  if (app.sel?.kind === kind && set.has(app.sel.id)) app.sel = null;
  ids.forEach(i => picks[kind].delete(i));
  app.changed(); toast(one ? `Deleted ${one}.` : `Deleted ${set.size} items.`, { undo: true });
}
function listTable(box, head, rows, onClick, kind) {
  if (!kind) {
    box.append(h("div", { class: "list" }, rowStop(h("table", { class: "grid-tbl" }, h("thead", {}, h("tr", {}, head.map(x => h("th", {}, x)))),
      h("tbody", {}, rows.map(r => h("tr", { class: r.on ? "on" : "", ...rowKeys(r, onClick) }, r.cells.map((c, i) => h("td", { class: r.num?.includes(i) ? "n" : "" }, c)))))))));
    return;
  }
  const pk = picks[kind], shown = rows.map(r => r.id);
  [...pk].forEach(i => { if (!app.p[KEY[kind]].some(x => x.id === i)) pk.delete(i); });
  const nSel = shown.filter(i => pk.has(i)).length, ticked = () => shown.filter(i => pk.has(i));
  // ticked activities are the same set as a selection on the chart: they are highlighted there and edited together below
  const after = () => { if (kind === "act") { if (pk.size > 1 && app.sel?.kind === "act") app.sel = null; render(); } else panel(); };
  const all = h("input", { type: "checkbox", "aria-label": "Select all rows shown", checked: nSel > 0 && nSel === shown.length,
    onclick: e => { e.stopPropagation(); shown.forEach(i => (e.target.checked ? pk.add(i) : pk.delete(i))); after(); } });
  if (nSel > 0 && nSel < shown.length) all.indeterminate = true;
  const p = app.p;
  box.append(h("div", { class: "btns listbar" },
    h("span", { class: "hint" }, nSel ? `${nSel} selected` : `${rows.length} shown`),
    kind === "act" ? h("button", { type: "button", class: "small", disabled: !nSel, onclick: () => pickFor(ticked(), "Set style", "Style", p.styles.map(s => [s.code, `${s.code} – ${s.name}`]), v => ({ style: v })) }, "Set style…") : null,
    kind === "act" ? h("button", { type: "button", class: "small", disabled: !nSel || p.datasets.length < 2, onclick: () => pickFor(ticked(), "Move to data set", "Data set", p.datasets.map(d => [d.id, d.name]), v => ({ dataset: v })) }, "Move to data set…") : null,
    h("button", { type: "button", class: "danger small", disabled: !nSel, onclick: () => deleteItems(kind, ticked()) }, `Delete selected${nSel ? ` (${nSel})` : ""}`),
    nSel ? h("button", { type: "button", class: "small", onclick: () => { shown.forEach(i => pk.delete(i)); after(); } }, "Clear selection") : null));
  // a short name for each row, for the tick box and × read out by screen readers ("Select A1020", "Delete A1020")
  const nm = r => String(r.cells.find(c => typeof c === "string" && c) ?? r.id);
  box.append(h("div", { class: "list" }, rowStop(h("table", { class: "grid-tbl" },
    h("thead", {}, h("tr", {}, h("th", {}, all), head.map(x => h("th", {}, x)), h("th", {}))),
    h("tbody", {}, rows.map(r => h("tr", { class: (r.on ? "on " : "") + (pk.has(r.id) ? "picked" : ""), ...rowKeys(r, onClick) },
      h("td", {}, h("input", { type: "checkbox", "aria-label": `Select ${nm(r)}`, checked: pk.has(r.id), onclick: e => { e.stopPropagation(); e.target.checked ? pk.add(r.id) : pk.delete(r.id); after(); } })),
      r.cells.map((c, i) => h("td", { class: r.num?.includes(i) ? "n" : "" }, c)),
      h("td", {}, h("button", { type: "button", class: "rowdel", title: "Delete", "aria-label": `Delete ${nm(r)}`, onclick: e => { e.stopPropagation(); deleteItems(kind, [r.id]); } }, "×")))))))));
}
// The lists keep their filter and scroll position; the selected item's properties show under the list.
const refocus = id => setTimeout(() => { const i = $("#" + id); if (!i) return; i.focus(); i.setSelectionRange(i.value.length, i.value.length); });
function actsPanel(box) {
  const p = app.p, q = h("input", { id: "act-q", placeholder: "Filter by ID, name or style", "aria-label": "Filter activities", value: actsPanel.q || "", oninput: e => { actsPanel.q = e.target.value; panel(); refocus("act-q"); } });
  box.append(h("div", { class: "btns" }, q, h("button", { type: "button", onclick: () => insertAct() }, "Add")));
  const f = (actsPanel.q || "").toLowerCase();
  const rows = p.activities.filter(a => a.dataset === p.view.main_dataset && (!f || `${a.code} ${a.name} ${a.style}`.toLowerCase().includes(f))).sort((a, b) => a.start.localeCompare(b.start));
  const sm = styleMap(p);
  listTable(box, ["", "ID", "Activity", "Start", "Finish", "Days"], rows.map(a => ({ id: a.id, on: app.sel?.id === a.id, num: [3, 4, 5],
    cells: [h("i", { class: "sw", style: `background:${sm[a.style]?.colour || "#999"}` }), a.code, a.name, niceDate(tms(a.start)), niceFinish(tms(a.finish)), ((tms(a.finish) - tms(a.start)) / DAY).toFixed(0)] })),
    r => { select("act", r.id); scrollToAct(r.id); }, "act");
  const it = app.sel?.kind === "act" ? findSel() : null;
  if (it) splitBelow(box, d => actProps(d, it));
  else if (livePicks().size > 1) splitBelow(box, d => bulkProps(d, [...livePicks()]));
}
function scrollToAct(id) { const a = app.p.activities.find(x => x.id === id); if (!a || !G) return; const box = $("#chart-scroll"); box.scrollTop = Math.max(0, Math.min(G.Y(tms(a.start)), G.Y(tms(a.finish))) - box.clientHeight / 3); }
// Warnings for a style's colours: too pale on white paper (under 3:1), or easy to mix up with another style
// for people with red-green colour blindness.
const LINE_TYPES = [["solid", "Solid"], ["dash", "Dashed"], ["dot", "Dotted"], ["dashdot", "Dash-dot"]].filter(([k]) => k in DASHES);
const VISION = { normal: "anyone", protan: "people with red-blind vision", deutan: "people with green-blind vision" };
function colourNotes(p, s, lineOnly = false) {
  const out = [], cr = contrastRatio(s.colour), labCol = s.label?.colour || (s.label?.in_colour ? s.colour : null);
  if (lineOnly) {
    if (cr < MIN_CONTRAST) out.push(`This colour is pale on white paper (${cr.toFixed(1)}:1). Lines and fills will be hard to see in print. Pick a darker colour (3:1 or more).`);
    for (const c of styleClashes(p.styles).filter(c => c.a === s.code || c.b === s.code)) {
      out.push(c.b == null ? `This colour looks like the red the app uses for the playhead, links and markers. Pick another colour.`
        : `Looks like style ${c.a === s.code ? c.b : c.a} to ${VISION[c.vision]}. Give one of them a different line type, marks or width.`);
    }
  } else if (labCol && contrastRatio(labCol) < MIN_CONTRAST) out.push(`Labels in this colour are pale on white paper (${contrastRatio(labCol).toFixed(1)}:1). Untick "Label in style colour" to print them in dark ink.`);
  return out.map(t => h("p", { class: "msg err" }, t));
}
function clashReport(p) {
  const used = new Set(p.activities.map(a => a.style)), list = p.styles.filter(s => used.has(s.code) || !p.activities.length);
  const pale = list.filter(s => contrastRatio(s.colour) < MIN_CONTRAST), clashes = styleClashes(list);
  if (!pale.length && !clashes.length) return [h("p", { class: "msg ok" }, "No clashes found. Every style in use can be told apart with red-green colour blindness, and none is too pale for white paper.")];
  return [...clashes.map(c => h("p", { class: "msg err" }, c.b == null ? `${c.a}: looks like the red used for the playhead, links and markers.` : `${c.a} and ${c.b}: look alike to ${VISION[c.vision]}. Give one a different line type, marks or width.`)),
    ...pale.map(s => h("p", { class: "msg err" }, `${s.code}: pale on white paper (${contrastRatio(s.colour).toFixed(1)}:1). Pick a darker colour.`))];
}
function stylesPanel(box) {
  const p = app.p, res = h("div", { class: "clash-res" });
  box.append(h("div", { class: "btns" }, h("button", { type: "button", onclick: insertStyle }, "Add style"),
    h("button", { type: "button", onclick: () => { res.textContent = ""; res.append(...clashReport(p)); } }, "Check for colour-blind clashes")),
    h("p", { class: "hint" }, "About 1 man in 12 can't tell some reds and greens apart. Styles side by side should differ in line type, marks or width, not only in colour."), res);
  listTable(box, ["", "Code", "Name", "Drawn as", "Used"], p.styles.map(s => ({ id: s.code, on: app.sel?.kind === "style" && app.sel.id === s.code, num: [4],
    cells: [h("i", { class: "sw", style: `background:${s.colour}` }), s.code, s.name, s.kind, p.activities.filter(a => a.style === s.code).length] })), r => select("style", r.id));
  if (app.sel?.kind === "style" && findSel()) splitBelow(box, d => styleProps(d, findSel()));
}
function locsPanel(box) {
  const p = app.p;
  box.append(h("div", { class: "btns" }, h("button", { type: "button", onclick: insertLoc }, "Add location"), h("button", { type: "button", onclick: () => D.projectSetup(app, "edit") }, "Edit sections")));
  // filter by type and text, so a whole type (e.g. all occupation crossings) can be selected and deleted at once
  const usedTypes = [...new Set(p.locations.map(l => l.type))];
  box.append(h("div", { class: "btns" },
    S([["", "All types"], ...usedTypes.map(t => [t, (p.location_types.find(x => x.id === t) || {}).name || t])], locsPanel.type || "", v => { locsPanel.type = v; panel(); }),
    h("input", { placeholder: "Filter by name", value: locsPanel.q || "", oninput: e => { locsPanel.q = e.target.value; panel(); refocus("loc-q"); }, id: "loc-q", "aria-label": "Filter locations" })));
  const lq = (locsPanel.q || "").toLowerCase();
  const locs = p.locations.filter(l => (!locsPanel.type || l.type === locsPanel.type) && (!lq || (l.name || "").toLowerCase().includes(lq))).sort((a, b) => a.ch_m - b.ch_m);
  listTable(box, ["Chainage", "Name", "Type"], locs.map(l => ({ id: l.id, on: app.sel?.id === l.id, num: [0],
    cells: [chFmt(p, l.ch_m), l.name, (p.location_types.find(t => t.id === l.type) || {}).name || l.type] })), r => select("loc", r.id), "loc");
  if (app.sel?.kind === "loc" && findSel()) splitBelow(box, d => locProps(d, findSel()));
  box.append(h("h3", {}, "Location types"), h("p", { class: "hint" }, "Symbol, colour and default row for each type of location marker."));
  p.location_types.forEach(t => box.append(h("div", { class: "typerow" },
    I(t.name, edit(t, "name")), S(["circle", "tick", "box", "trapezoid", "diamond", "bar", "triangle", "band"].map(x => [x, x]), t.symbol, edit(t, "symbol")),
    I(t.colour, edit(t, "colour"), { type: "color" }), S(Array.from({ length: p.location_rows }, (_, i) => [String(i + 1), `Row ${i + 1}`]), String(t.row || 1), v => edit(t, "row")(+v)),
    C(t.grid, edit(t, "grid"), "grid"))));
  box.append(h("div", { class: "btns" }, h("button", { type: "button", onclick: () => { app.commit(); p.location_types.push({ id: uid("lt"), name: "New type", symbol: "diamond", colour: "#5D6B70", row: p.location_rows, grid: false }); app.changed(); } }, "Add type"),
    F("Header rows", I(p.location_rows, edit(p, "location_rows", v => clamp(+v || 1, 1, 8)), { type: "number", min: 1, max: 8 }))));
}
function mksPanel(box) {
  const p = app.p;
  box.append(h("div", { class: "btns" }, h("button", { type: "button", onclick: () => insertMk() }, "Add time marker")));
  listTable(box, ["Start", "Marker", "Kind"], p.time_markers.slice().sort((a, b) => a.start.localeCompare(b.start)).map(m => ({ id: m.id, on: app.sel?.id === m.id, num: [0],
    cells: [niceDate(tms(m.start)), m.label, m.kind] })), r => select("mk", r.id), "mk");
  if (app.sel?.kind === "mk" && findSel()) splitBelow(box, d => mkProps(d, findSel()));
}
function dsPanel(box) {
  const p = app.p;
  box.append(h("p", { class: "hint" }, "A data set is one version of the programme, such as Current or Baseline: a P6 import, a what-if or a sketch. Show one as the main chart and another behind it to compare."),
    F("Draw the comparison", S([["dashed", "Dashed, in each style's colour"], ["grey", "Grey"], ["outline", "Outline only"]], p.view.compare_look || "dashed", v => { app.commit("Comparison look"); p.view.compare_look = v; app.changed(); }),
      "The legend names the data set, for example \"Dashed = Baseline\"."));
  p.datasets.forEach(d => {
    const n = p.activities.filter(a => a.dataset === d.id).length;
    box.append(h("div", { class: "dscard" + (d.id === p.view.main_dataset ? " on" : "") },
      F("Name", I(d.name, edit(d, "name"))),
      h("p", { class: "hint" }, `${n} activities · source: ${d.source || "manual"}${d.last_sync ? " · synced " + d.last_sync.replace("T", " ") : ""}`),
      p.activities.some(a => a.dataset === d.id && a.locked) || d.lock_chainage ? h("div", {}, C(d.lock_chainage, v => { app.commit(`${v ? "Lock" : "Unlock"} chainage in \"${d.name}\"`); d.lock_chainage = v; app.changed(); }, "Lock chainage on imported activities"),
        h("small", { class: "hint" }, "Dates of activities from P6 or Microsoft Project are always locked. Tick this so their chainage cannot be dragged by accident either.")) : null,
      h("div", { class: "btns" },
        h("button", { type: "button", disabled: d.id === p.view.main_dataset, onclick: () => { p.view.main_dataset = d.id; if (p.view.compare_dataset === d.id) p.view.compare_dataset = null; app.changed(); } }, "Show as main"),
        h("button", { type: "button", disabled: d.id === p.view.main_dataset, onclick: () => { p.view.compare_dataset = p.view.compare_dataset === d.id ? null : d.id; app.changed(); } }, p.view.compare_dataset === d.id ? "Stop comparing" : "Compare behind"),
        h("button", { type: "button", onclick: () => exportFile("xer", d.id) }, "Export XER"),
        d.mapping ? h("button", { type: "button", onclick: () => D.p6Dialog(app, "sync") }, "Sync from P6") : null,
        h("button", { type: "button", onclick: () => { app.commit(); const nd = { id: uid("ds_"), name: d.name + " (copy)", source: "copy" }; p.datasets.push(nd);
          p.activities.filter(a => a.dataset === d.id).forEach(a => p.activities.push({ ...JSON.parse(JSON.stringify(a)), id: uid("a_"), dataset: nd.id, locked: false })); app.changed(); toast("Data set copied. Edit the copy freely as a what-if."); } }, "Copy as a what-if"),
        h("button", { type: "button", class: "danger", disabled: p.datasets.length < 2, onclick: async () => {
          if (!(await D.confirmBox("Delete data set", `Delete "${d.name}" and its ${n} activities?`, "Delete"))) return;
          app.commit(`Delete data set "${d.name}"`); p.activities = p.activities.filter(a => a.dataset !== d.id); p.datasets = p.datasets.filter(x => x !== d);
          if (p.view.main_dataset === d.id) p.view.main_dataset = p.datasets[0].id; if (p.view.compare_dataset === d.id) p.view.compare_dataset = null; app.changed(); toast(`Deleted data set "${d.name}".`, { undo: true }); } }, "Delete"))));
  });
  box.append(h("button", { type: "button", onclick: () => { app.commit(); p.datasets.push({ id: uid("ds_"), name: "New data set", source: "manual" }); app.changed(); } }, "Add empty data set"));
}

function exportChartSvg() {
  const r = renderChart(onScreen(app.p), { width: Math.max(1400, $("#chart-scroll").clientWidth) });
  download(`${app.p.name.replace(/[^A-Za-z0-9]+/g, "_")}_chart.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r.G.W} ${r.G.H}" width="${r.G.W}" height="${r.G.H}">${r.svg}</svg>`, "image/svg+xml");
}

// ------------------------------------------------------------------ wiring
// ------------------------------------------------------------------ playback: run the programme as if it is happening
const play = { on: false, running: false, t: 0, t0: 0, t1: 0, last: 0, drawn: 0, raf: 0 };
const fileBase = () => (app.p.name || "time_chainage").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
function openVideo() {
  playStop(); playRange();
  D.videoDialog(app, { t0: play.t0, t1: play.t1 - DAY, mode: corridorCfg(app.p).show || "both", header: corridorCfg(app.p).chart_header !== false, onDone: r => download(`${fileBase()}_playback.${r.ext}`, r.blob, r.blob.type) });
}
function playRange() {
  const p = onScreen(app.p), acts = p.activities.filter(a => a.dataset === p.view.main_dataset);
  const s = acts.length ? Math.min(...acts.map(a => tms(a.start))) : tms(p.time.start), f = acts.length ? Math.max(...acts.map(a => tms(a.finish))) : timeEndMs(p.time.finish);
  play.t0 = Math.max(tms(p.time.start), s - 7 * DAY); play.t1 = Math.min(timeEndMs(p.time.finish), f + 7 * DAY);
}
function playOpen() {
  if (app.view !== "chart") setView("chart");
  playRange(); play.on = true; play.t = play.t0; app.sel = null;
  $("#playbar").hidden = false; $("#b-play").setAttribute("aria-pressed", "true"); svgEl.classList.add("playing");
  drawChart(); playUi(); playFollow(true); playStart();
}
function playClose(quiet) {
  playStop(); play.on = false; COR = null; $("#corridor-wrap").hidden = true; $("#chart-scroll").hidden = false; $("#chart-view").classList.remove("cor-only"); $("#playbar").hidden = true; $("#b-play").setAttribute("aria-pressed", "false"); svgEl.classList.remove("playing");
  if (!quiet && app.p) drawChart();
}
function playStart() {
  if (play.t >= play.t1) play.t = play.t0;
  play.running = true; play.last = performance.now(); $("#pb-play").textContent = "Pause";
  cancelAnimationFrame(play.raf); play.raf = requestAnimationFrame(playFrame);
}
function playStop() { play.running = false; cancelAnimationFrame(play.raf); const b = $("#pb-play"); if (b) b.textContent = "Play"; }
function playToggle() { play.running ? playStop() : playStart(); }
function playFrame(now) {
  if (!play.running) return;
  const dt = Math.min(1000, now - play.last); play.last = now;
  play.t += (+$("#pb-speed").value || 7) * DAY * dt / 1000;
  if (play.t >= play.t1) { if ($("#pb-loop").checked) play.t = play.t0; else { play.t = play.t1; playStop(); } }
  if (now - play.drawn > 30 || !play.running) { play.drawn = now; playFrameDraw(); playUi(); playFollow(); }
  if (play.running) play.raf = requestAnimationFrame(playFrame);
}
function playSeek(t) { play.t = clamp(t, play.t0, play.t1); playFrameDraw(); playUi(); playFollow(); }
// update only what moves; fall back to a full redraw if the chart was redrawn without playback parts
function playFrameDraw() {
  const clip = $("#play-clip"), grid = $("#play-grid"), topG = $("#play-top");
  if (!clip || !grid || !topG || !G) return drawChart();
  const d = playDynamic(app.p, G, play.t);
  clip.setAttribute("y", d.clipY); clip.setAttribute("height", d.clipH);
  grid.innerHTML = d.grid; topG.innerHTML = d.top; G.playY = d.y;
  if (COR) {
    const c = corridorDynamic(app.p, COR, play.t), hd = $("#cor-head"), tr = $("#cor-track"), dy = $("#cor-dyn");
    if (hd && tr && dy) { hd.innerHTML = c.head; tr.innerHTML = c.track; dy.innerHTML = c.acts; }
  }
}
function playUi() {
  const span = play.t1 - play.t0 || 1;
  $("#pb-slider").value = Math.round(((play.t - play.t0) / span) * 1000);
  const d = new Date(play.t);
  $("#pb-date").textContent = `${DOW[d.getUTCDay()]} ${niceDate(play.t)}`;
  const n = activeAt(app.p, play.t).length;
  $("#pb-active").textContent = n ? `${n} activit${n === 1 ? "y" : "ies"} under way` : "nothing under way";
}
function playFollow(force) {
  if (!$("#pb-follow").checked || !G || G.playY == null) return;
  const box = $("#chart-scroll"), y = G.playY, h = box.clientHeight;
  if (force || y < box.scrollTop + h * 0.15 || y > box.scrollTop + h * 0.7) box.scrollTop = Math.max(0, y - h * 0.4);
}

// A small pop-up menu beside its button (Fit ▾, the play bar's More ▾, Insert field ▾). ↑ ↓ Home End move, Esc closes.
// onPick(item) runs after the menu closes; items may also have their own click handlers.
function popMenu(btn, menu, onPick) {
  const items = () => $$("[role^=menuitem]:not([disabled])", menu);
  const close = refocus => { menu.hidden = true; btn.setAttribute("aria-expanded", "false"); if (refocus) btn.focus(); };
  const open = (last = false) => { $$(".menu-list.pop").forEach(m => { if (m !== menu) m.hidden = true; }); menu.hidden = false; btn.setAttribute("aria-expanded", "true"); (last ? items().at(-1) : items()[0])?.focus(); };
  btn.addEventListener("click", e => { e.stopPropagation(); menu.hidden ? open() : close(); });
  btn.addEventListener("keydown", e => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(e.key === "ArrowUp"); } });
  menu.addEventListener("click", e => { const it = e.target.closest("[role^=menuitem]"); if (!it) return; close(true); onPick && onPick(it); });
  menu.addEventListener("keydown", e => {
    e.stopPropagation(); // the chart's own keys (V, D, Del, Esc) do not act while a menu is open
    const its = items(), j = roveIndex(e.key, its.indexOf(document.activeElement), its.length, false, true);
    if (j >= 0) { e.preventDefault(); its[j].focus(); } else if (e.key === "Escape") { e.preventDefault(); close(true); } else if (e.key === "Tab") close();
  });
}
// a click anywhere else closes an open pop-up menu
document.addEventListener("pointerdown", e => $$(".menu-list.pop:not([hidden])").forEach(m => {
  if (m.parentElement.contains(e.target)) return; m.hidden = true; $("[aria-expanded]", m.parentElement)?.setAttribute("aria-expanded", "false");
}), true);

function wire() {
  $("#b-play").onclick = () => (need() && (play.on ? playClose() : playOpen()));
  $("#pb-play").onclick = playToggle;
  $("#pb-start").onclick = () => playSeek(play.t0);
  $("#pb-close").onclick = () => playClose();
  $("#pb-frame").onclick = async () => { const { exportFrame } = await import("./video.js"); download(`${fileBase()}_${new Date(play.t).toISOString().slice(0, 10)}.png`, await exportFrame(app.p, play.t, 1920, 1080, { mode: corMode(), header: corridorCfg(app.p).chart_header !== false }), "image/png"); };
  $$("#pb-mode button").forEach(b => (b.onclick = () => { if (!app.p || corridorCfg(app.p).show === b.dataset.show) return; app.commit(); app.p.view.corridor.show = b.dataset.show; app.changed(); }));
  $("#pb-header").onclick = () => { if (!app.p) return; app.commit("Chart header in playback"); app.p.view.corridor.chart_header = corridorCfg(app.p).chart_header === false; app.changed(); };
  popMenu($("#pb-more"), $("#pb-menu"));
  $("#pb-cor").onclick = () => need() && D.corridorSettings(app);
  $("#chart-scroll").addEventListener("scroll", e => { const w = $("#corridor-wrap"); if (!w.hidden) w.scrollLeft = e.target.scrollLeft; });
  $("#pb-video").onclick = () => openVideo();
  $("#pb-slider").oninput = e => { playStop(); playSeek(play.t0 + (+e.target.value / 1000) * (play.t1 - play.t0)); };
  buildMenus();
  $$("#tools button[data-mode]").forEach(b => b.addEventListener("click", () => setMode(b.dataset.mode)));
  $("#draw-style").onchange = e => { setDrawStyle(e.target.value); if (e.target.value && app.mode !== "draw") setMode("draw"); };
  $("#draw-once").checked = drawOnce();
  $("#draw-once").onchange = e => { try { localStorage.setItem("tcs-draw-once", e.target.checked ? "1" : "0"); } catch (er) { /* storage blocked */ } };
  $("#b-undo").onclick = undo; $("#b-redo").onclick = redo;
  $("#b-zin").onclick = () => zoomT(1.25); $("#b-zout").onclick = () => zoomT(0.8); $("#b-fit").onclick = fitBoth;
  $("#b-xin").onclick = () => zoomX(1.5); $("#b-xout").onclick = () => zoomX(1 / 1.5);
  popMenu($("#b-fit-more"), $("#fit-menu"), it => (it.dataset.fit === "time" ? fitTime() : fitChainage()));
  $("#t-scale").onchange = e => {
    const v = e.target.value, t = TIMESCALES.find(([k]) => k === v);
    if (t) { customScale = false; if (app.view === "chart") zoomT(t[1] / screenPpd()); else if (app.p) { app.setZoom(t[1]); render(); } return; } // in Page layout, zoomT would zoom the sheet
    customScale = true; $("#ppd-wrap").hidden = false; $("#ppd").focus(); $("#ppd").select();
  };
  $("#ppd").onchange = e => { const v = parseFloat(e.target.value); if (v > 0 && app.p) { customScale = true; app.setZoom(v); render(); } };
  $("#view-pick").onchange = e => { const v = e.target.value; if (v === "@manage") { viewPicker(); PN.viewsDialog(app); } else if (v !== "@custom") PN.pickView(app, v); };
  $("#view-whole").onclick = () => need() && PN.pickView(app, "");
  $("#ds-main").onchange = e => { app.p.view.main_dataset = e.target.value; if (app.p.view.compare_dataset === e.target.value) app.p.view.compare_dataset = null; app.changed(); };
  $("#ds-cmp").onchange = e => { app.p.view.compare_dataset = e.target.value || null; app.changed(); };
  wirePanel();
  $$("#viewtabs button").forEach(b => b.addEventListener("click", () => setView(b.dataset.view)));
  // first screen: try an example, start from my programme, or open a saved project
  $("#e-new").onclick = () => D.projectSetup(app, "new"); $("#e-file").onclick = () => openFromPc(); $("#e-example").onclick = () => D.examples(app); $("#e-import").onclick = () => importProgramme();
  $$("[data-example]").forEach(b => (b.onclick = async () => {
    const m = $("#e-ex-msg"); b.disabled = true; m.textContent = "Loading…"; m.className = "msg";
    try { await D.loadExample(app, b.dataset.example); m.textContent = ""; } catch (e) { m.textContent = "Could not load this example: " + e.message; m.className = "msg err"; } finally { b.disabled = false; }
  }));
  let rt; addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { if (!app.p) return; if (!narrow()) setPanelW(+stored("tcs-panel-w") || 380, false); app.view === "page" ? pv.draw() : drawChart(); }, 150); });
  // label widths are measured with the web font; once it has loaded (or another weight arrives), measure and draw again
  const refit = debounce(() => { resetTextWidths(); if (app.p) (app.view === "page" ? pv.draw() : drawChart()); }, 100);
  if (document.fonts) { document.fonts.ready.then(refit); document.fonts.addEventListener?.("loadingdone", refit); }
}

(async function start() {
  wire();
  app.presets = await api.presets();
  let last = null; try { last = localStorage.getItem("tcs-last"); } catch (e) { /* storage blocked */ }
  if (last) { try { app.open(await api.get(last)); return; } catch (e) { /* project gone */ } }
  render();
})();
