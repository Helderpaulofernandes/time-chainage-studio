// Modal dialogs: project setup, open, imports, P6 field mapping and sync, productivities.
import { api } from "./api.js";
import { corridorLanes, STAGE_COLOURS } from "./corridor.js";
import { listBrands, saveBrand, deleteBrand, projectCopy, readLogo, onColour, BRAND_DEFAULTS } from "./brand.js";
import { h, esc, $, $$, chFmt, chToM, mToCh, uid, tms, niceDate, niceFinish, unitFactor, setDateOrder, chIsStation, field, importedText, importKind } from "./util.js";

// ------------------------------------------------------------------ modal framework
export function modal({ title, body, buttons = [], wide = false, onClose }) {
  const dlg = h("dialog", { class: "modal" + (wide ? " wide" : "") });
  const msg = h("p", { class: "msg", role: "status" });
  const foot = h("div", { class: "modal-foot" }, msg);
  // a message shown inside this dialog (see toast in app.js) moves back to the page, so it is not removed with the dialog
  const close = () => { const t = dlg.querySelector("#toast"); if (t) document.body.append(t); dlg.close(); dlg.remove(); onClose && onClose(); };
  const setMsg = (t, kind = "") => { msg.textContent = t || ""; msg.className = "msg " + kind; };
  buttons.forEach(b => {
    const btn = h("button", { type: "button", class: b.primary ? "primary" : b.danger ? "danger" : "" }, b.label);
    btn.addEventListener("click", async () => {
      if (!b.onClick) return close();
      btn.disabled = true;
      try { await b.onClick({ close, setMsg, dlg }); } catch (e) { setMsg(e.message || String(e), "err"); }
      finally { btn.disabled = false; }
    });
    foot.append(btn);
  });
  // The body is a form, so Enter in a box runs the main button (Apply, Import, Next…). A box with its own small
  // main button beside it (for example "Save" next to a name) runs that one instead.
  const content = h("form", { class: "modal-body", method: "dialog", novalidate: true, onsubmit: e => { e.preventDefault(); runMain(); } });
  const shown = b => b && !b.hidden && !b.disabled && b.getClientRects().length > 0;
  const runMain = (from = null) => {
    const local = from && from.closest(".btns") ? $$("button.primary", from.closest(".btns")).find(shown) : null;
    const b = local || $$("button.primary", foot).find(shown); if (!b) return;
    if (from) from.blur(); // a box saves its value when it loses focus
    b.click();
    if (from && from.isConnected && dlg.open && !local) setTimeout(() => from.isConnected && dlg.open && from.focus(), 0);
  };
  content.addEventListener("keydown", e => {
    const t = e.target;
    if (e.key !== "Enter" || e.defaultPrevented || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || t.tagName !== "INPUT") return;
    if (["checkbox", "radio", "button", "submit", "reset", "file", "color", "range", "image"].includes(t.type)) return;
    e.preventDefault(); runMain(t);
  });
  dlg.append(h("header", {}, h("h2", {}, title), h("button", { type: "button", class: "x", "aria-label": "Close", onclick: close }, "×")), content, foot);
  document.body.append(dlg);
  body(content, { close, setMsg, dlg });
  dlg.addEventListener("cancel", e => { e.preventDefault(); close(); });
  dlg.showModal();
  // focus the first field (or one marked autofocus), not the × button; with no fields, the first button in the foot
  const first = $("[autofocus]", content) || $$("input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])", content).find(x => x.getClientRects().length > 0)
    || $$("button", foot).find(shown);
  if (first) first.focus();
  return { close, setMsg, dlg };
}

export function confirmBox(title, text, okLabel = "OK") {
  return new Promise(res => modal({ title, body: el => el.append(h("p", {}, text)),
    buttons: [{ label: "Cancel", onClick: ({ close }) => { close(); res(false); } }, { label: okLabel, primary: true, onClick: ({ close }) => { close(); res(true); } }] }));
}

const inp = (id, value = "", attrs = {}) => h("input", { id, value: value ?? "", ...attrs });
const sel = (id, opts, value) => { const s = h("select", { id }); opts.forEach(([v, t]) => s.append(h("option", { value: v }, t))); if (value != null) s.value = value; return s; };
const val = (root, id) => $("#" + id, root)?.value ?? "";
const chk = (root, id) => !!$("#" + id, root)?.checked;

// ------------------------------------------------------------------ project setup (new and edit)
// opts.focus: the id of a field to put the cursor in (double-clicking the chainage scale opens this at the ticks)
export async function projectSetup(app, mode = "new", opts = {}) {
  const presets = app.presets || (app.presets = await api.presets());
  const p = mode === "edit" ? app.p : null;
  const c = p?.chainage || { start_m: 0, end_m: 10000, unit: "km", format: "decimal", prefix: "CH", decimals: 3, major_m: 1000, minor_m: 500, reverse: false, snap_m: 10 };
  const t = p?.time || { start: new Date().toISOString().slice(0, 8) + "01", finish: "", px_per_day: 2, orientation: "down", week_labels: "project", shade_weekends: false, work_days_per_week: 7, week_start: 1 };
  const loc = p?.locale || { date_order: "dmy" };
  let sections = (p?.sections || []).map(s => ({ ...s }));
  let curUnit = c.unit || "km";
  const F = u => unitFactor(u), SNAP = u => (u === "ft" || u === "mi" ? 0.3048 : 1); // snap is in m (metric) or ft (US)
  const num = (v, d = 6) => +(+v).toFixed(d);
  modal({
    title: mode === "new" ? "New project" : "Project setup", wide: true,
    body: (el, { close }) => {
      const disc = sel("ps-disc", Object.entries(presets.disciplines).map(([k2, v]) => [k2, v.label]), p?.discipline || "rail");
      const row2 = (...k) => h("div", { class: "row2" }, ...k), fs = (legend, ...k) => h("fieldset", {}, h("legend", {}, legend), ...k);
      const name = field("Name", inp("ps-name", p?.name || "New time-chainage", { required: true }));
      const discF = mode === "new" ? field("Asset type", disc, "Sets the location marker types and a starter activity style library. Both can be edited later.") : null;
      const titleBlock = [field("Drawing title", inp("ps-title", p?.meta.title || "")), field("Subtitle", inp("ps-sub", p?.meta.subtitle || "")),
        row2(field("Client", inp("ps-client", p?.meta.client || "")), field("Contract", inp("ps-contract", p?.meta.contract || ""))),
        row2(field("Revision", inp("ps-rev", p?.meta.revision || "A")), field("Prepared by", inp("ps-author", p?.meta.author || "")))];
      const units = field("Units", sel("ps-region", [["", "Choose a preset…"], ["metric", "Metric: chainage in km, dates 5 Apr 27, week starts Monday"],
        ["us", "US: stationing in feet (12+34.56), dates Apr 5, 27, week starts Sunday"], ["us-mp", "US rail: mileposts in miles (MP 12.40), US dates"]], ""));
      const unitF = field("Unit", sel("ps-unit", [["km", "kilometres (km)"], ["m", "metres (m)"], ["ft", "feet (ft)"], ["mi", "miles (mi)"]], curUnit));
      const fmtF = field("Show as", sel("ps-fmt", [["decimal", "Decimal (232.135)"], ["station", "Stations (12+34.56 ft / 12+345 m)"]], c.format || "decimal"));
      const range = row2(field("Start", inp("ps-c0", num(c.start_m / F(curUnit)), { type: "number", step: "any" })), field("End", inp("ps-c1", num(c.end_m / F(curUnit)), { type: "number", step: "any" })));
      const chMore = [row2(field("Prefix", inp("ps-prefix", c.prefix || "")), field("Decimals", inp("ps-dec", c.decimals, { type: "number", min: 0, max: 4 }))),
        row2(field("Major tick", inp("ps-maj", num(c.major_m / F(curUnit)), { type: "number", step: "any" })), field("Minor tick", inp("ps-min", num(c.minor_m / F(curUnit)), { type: "number", step: "any" }))),
        field("Drag snap", inp("ps-snap", num((c.snap_m || 0) / SNAP(curUnit), 3), { type: "number", step: "any" }), "In metres on metric projects, feet on US ones."),
        h("small", { class: "hint" }, "Start, end, ticks and section limits are in the unit above."),
        h("label", { class: "chk" }, h("input", { type: "checkbox", id: "ps-rev2", checked: c.reverse }), " Chainage decreases to the right")];
      const dates = row2(field("Start", inp("ps-t0", t.start, { type: "date" })), field("Finish", inp("ps-t1", t.finish, { type: "date" })));
      const tMore = [row2(field("Scale (px per day)", inp("ps-ppd", t.px_per_day, { type: "number", step: "0.1", min: "0.1" })),
          field("Time runs", sel("ps-or", [["down", "Down the page"], ["up", "Up the page"]], t.orientation))),
        row2(field("Week labels", sel("ps-wk", [["project", "Project weeks"], ["iso", "ISO weeks"], ["date", "Week commencing"]], t.week_labels)),
          field("Week starts", sel("ps-ws", [["1", "Monday"], ["0", "Sunday"]], String(t.week_start ?? 1)))),
        row2(field("Dates shown as", sel("ps-do", [["dmy", "5 Apr 27"], ["mdy", "Apr 5, 27 (US)"], ["ymd", "2027-04-05"]], loc.date_order || "dmy")),
          field("Working days / week", inp("ps-wd", t.work_days_per_week, { type: "number", step: "0.5", min: 1, max: 7 }), "Used when a productivity rate sets a duration.")),
        h("label", { class: "chk" }, h("input", { type: "checkbox", id: "ps-we", checked: t.shade_weekends }), " Shade weekends")];
      const secs = fs("Sections", h("p", { class: "hint" }, "Section markers are the bands across the top of the chart, e.g. work sections, contract portions or tunnel drives."),
        h("table", { class: "grid-tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Name"), h("th", {}, "From"), h("th", {}, "To"), h("th", {}))), h("tbody", { id: "ps-secs" })),
        h("button", { type: "button", onclick: () => { const last = sections.length ? Math.max(...sections.map(s => s.to_m)) : chToMx(); sections.push({ id: uid("s_"), name: `S${sections.length + 1}`, from_m: last, to_m: last + (cEnd() - last) / 2 }); drawSecs(); } }, "Add section"));
      // New project asks only for what is needed to draw the chart; the rest is under More settings
      if (mode === "new") el.append(
        h("p", { class: "hint" }, "Have a P6 file? ", h("button", { type: "button", class: "link", onclick: () => { close(); p6Dialog(app, "import"); } }, "Import it instead."),
          " The chart then takes its chainage and dates from the programme."),
        h("div", { class: "cols" }, fs("Project", name, discF), fs("Chainage / stationing", units, unitF, range), fs("Time range", dates)),
        h("details", { class: "more" }, h("summary", {}, "More settings"),
          h("div", { class: "cols" }, fs("Title block", ...titleBlock), fs("Chainage display", fmtF, ...chMore), fs("Time", ...tMore)), secs));
      else el.append(
        h("div", { class: "cols" }, fs("Project", name, ...titleBlock), fs("Chainage / stationing", units, row2(unitF, fmtF), ...chMore.slice(0, 1), range, ...chMore.slice(1)), fs("Time range", dates, ...tMore)),
        secs);
      if (opts.focus) { const f = $("#" + opts.focus, el); if (f) { f.setAttribute("autofocus", ""); f.closest("details")?.setAttribute("open", ""); } }
      const chToMx = () => parseFloat(val(el, "ps-c0") || 0) * F(curUnit);
      const cEnd = () => parseFloat(val(el, "ps-c1") || 0) * F(curUnit);
      function drawSecs() {
        const tb = $("#ps-secs", el); tb.innerHTML = "";
        sections.forEach((s, i) => tb.append(h("tr", {},
          h("td", {}, h("input", { value: s.name, "aria-label": `Section ${i + 1} name`, oninput: e => (s.name = e.target.value) })),
          h("td", {}, h("input", { type: "number", step: "any", "aria-label": `Section ${i + 1} from`, value: num(s.from_m / F(curUnit), 4), oninput: e => (s.from_m = parseFloat(e.target.value) * F(curUnit)) })),
          h("td", {}, h("input", { type: "number", step: "any", "aria-label": `Section ${i + 1} to`, value: num(s.to_m / F(curUnit), 4), oninput: e => (s.to_m = parseFloat(e.target.value) * F(curUnit)) })),
          h("td", {}, h("button", { type: "button", class: "danger small", "aria-label": `Remove section ${i + 1}`, onclick: () => { sections.splice(i, 1); drawSecs(); } }, "Remove")))));
      }
      // changing the unit re-expresses the same positions in the new unit
      function setUnit(u) {
        if (u === curUnit) return;
        for (const id of ["ps-c0", "ps-c1", "ps-maj", "ps-min"]) { const n = parseFloat(val(el, id)); if (!isNaN(n)) $("#" + id, el).value = num(n * F(curUnit) / F(u), 4); }
        const sn = parseFloat(val(el, "ps-snap")); if (!isNaN(sn)) $("#ps-snap", el).value = num(sn * SNAP(curUnit) / SNAP(u), 3);
        curUnit = u; $("#ps-unit", el).value = u; drawSecs();
      }
      $("#ps-unit", el).addEventListener("change", e => setUnit(e.target.value));
      $("#ps-region", el).addEventListener("change", e => {
        const r = e.target.value; if (!r) return;
        const us = r !== "metric", mp = r === "us-mp", u = r === "metric" ? "km" : mp ? "mi" : "ft";
        setUnit(u);
        $("#ps-fmt", el).value = r === "us" ? "station" : "decimal";
        $("#ps-prefix", el).value = r === "metric" ? "CH" : mp ? "MP" : "STA";
        $("#ps-dec", el).value = r === "metric" ? 3 : 2;
        $("#ps-do", el).value = us ? "mdy" : "dmy"; $("#ps-ws", el).value = us ? "0" : "1";
        if (r === "us") { $("#ps-maj", el).value = 5000; $("#ps-min", el).value = 1000; $("#ps-snap", el).value = 10; }
        if (mp) { $("#ps-maj", el).value = 10; $("#ps-min", el).value = 1; $("#ps-snap", el).value = 50; }
        if (r === "metric") $("#ps-snap", el).value = 10;
      });
      drawSecs();
    },
    buttons: [{ label: "Cancel" }, {
      label: mode === "new" ? "Create project" : "Apply", primary: true, onClick: async ({ close, setMsg, dlg }) => {
        const el = dlg, u = val(el, "ps-unit"), kk = F(u);
        const c0 = parseFloat(val(el, "ps-c0")) * kk, c1 = parseFloat(val(el, "ps-c1")) * kk;
        const t0 = val(el, "ps-t0"), t1 = val(el, "ps-t1");
        if (!val(el, "ps-name").trim()) return setMsg("Give the project a name.", "err");
        if (!(c1 > c0)) return setMsg("The end must be greater than the start.", "err");
        if (!t0 || !t1 || t1 <= t0) return setMsg("The finish date must be after the start date.", "err");
        const chainage = { start_m: c0, end_m: c1, unit: u, format: val(el, "ps-fmt"), prefix: val(el, "ps-prefix"), decimals: +val(el, "ps-dec") || 0,
          major_m: parseFloat(val(el, "ps-maj")) * kk || 0, minor_m: parseFloat(val(el, "ps-min")) * kk || 0, reverse: chk(el, "ps-rev2"),
          snap_m: (parseFloat(val(el, "ps-snap")) || 0) * SNAP(u) };
        const time = { start: t0, finish: t1, px_per_day: parseFloat(val(el, "ps-ppd")) || 2, orientation: val(el, "ps-or"), week_labels: val(el, "ps-wk"),
          week_start: +val(el, "ps-ws"), shade_weekends: chk(el, "ps-we"), work_days_per_week: parseFloat(val(el, "ps-wd")) || 7 };
        const locale = { date_order: val(el, "ps-do") };
        const meta = { title: val(el, "ps-title") || val(el, "ps-name"), subtitle: val(el, "ps-sub"), client: val(el, "ps-client"), contract: val(el, "ps-contract"),
          revision: val(el, "ps-rev"), author: val(el, "ps-author") };
        if (mode === "new") {
          const np = await api.create({ name: val(el, "ps-name"), discipline: val(el, "ps-disc"), start_m: c0, end_m: c1, unit: u, start: t0, finish: t1, chainage, time, meta, sections, locale });
          close(); app.open(np, true);
        } else {
          app.commit("Project setup");
          if (time.px_per_day !== app.p.time.px_per_day && app.setZoom) app.setZoom(null); // a new scale is shown straight away
          Object.assign(app.p.chainage, chainage); Object.assign(app.p.time, time); Object.assign(app.p.meta, meta);
          app.p.locale = { ...(app.p.locale || {}), ...locale };
          app.p.name = val(el, "ps-name"); app.p.sections = sections;
          setDateOrder(locale.date_order);
          close(); app.changed();
        }
      } }],
  });
}

// Insert → Sections…: just the section bands, in the project's unit (the rest of the setup stays in Project setup)
export function sectionsDialog(app) {
  const p = app.p, k = unitFactor(p.chainage.unit), num = v => +(+v).toFixed(4);
  const sections = (p.sections || []).map(s => ({ ...s }));
  modal({
    title: "Sections",
    body: el => {
      const tb = h("tbody");
      const draw = () => { tb.innerHTML = ""; sections.forEach((s, i) => tb.append(h("tr", {},
        h("td", {}, h("input", { value: s.name, "aria-label": `Section ${i + 1} name`, oninput: e => (s.name = e.target.value) })),
        h("td", {}, h("input", { type: "number", step: "any", "aria-label": `Section ${i + 1} from`, value: num(s.from_m / k), oninput: e => (s.from_m = parseFloat(e.target.value) * k) })),
        h("td", {}, h("input", { type: "number", step: "any", "aria-label": `Section ${i + 1} to`, value: num(s.to_m / k), oninput: e => (s.to_m = parseFloat(e.target.value) * k) })),
        h("td", {}, h("button", { type: "button", class: "danger small", "aria-label": `Remove section ${i + 1}`, onclick: () => { sections.splice(i, 1); draw(); } }, "Remove"))))); };
      el.append(h("p", { class: "hint" }, `Section markers are the bands across the top of the chart, e.g. work sections, contract portions or tunnel drives. From and To are in ${p.chainage.unit}.`),
        h("table", { class: "grid-tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Name"), h("th", {}, "From"), h("th", {}, "To"), h("th", {}))), tb),
        h("button", { type: "button", onclick: () => { const last = sections.length ? Math.max(...sections.map(s => s.to_m)) : p.chainage.start_m;
          sections.push({ id: uid("s_"), name: `S${sections.length + 1}`, from_m: last, to_m: last + Math.max(0, p.chainage.end_m - last) / 2 }); draw(); } }, "Add section"));
      draw();
    },
    buttons: [{ label: "Cancel" }, { label: "Apply", primary: true, onClick: ({ close, setMsg }) => {
      if (sections.some(s => !(isFinite(s.from_m) && isFinite(s.to_m)))) return setMsg("Each section needs a From and a To.", "err");
      app.commit("Sections"); p.sections = sections; close(); app.changed();
    } }],
  });
}


// ------------------------------------------------------------------ open project
export async function openProject(app) {
  const list = await api.list();
  modal({
    title: "Open project", wide: true,
    body: (el, { close }) => {
      if (!list.length) { el.append(h("p", {}, "No projects in this browser yet. Start one with File → New project, or bring in a programme with File → Import programme.")); return; }
      const tb = h("tbody");
      list.forEach(x => tb.append(h("tr", {},
        h("td", {}, h("button", { type: "button", class: "link", onclick: async () => { const d = await api.get(x.id); close(); app.open(d); } }, x.name)),
        h("td", {}, x.discipline), h("td", { class: "n" }, x.activities), h("td", { class: "n" }, x.modified ? new Date(x.modified).toLocaleString() : ""), h("td", {}, x.file || "in this browser only"),
        h("td", {}, h("button", { type: "button", class: "small", onclick: async () => { const d = await api.duplicate(x.id); close(); app.open(d); } }, "Duplicate"),
          " ", h("button", { type: "button", class: "small danger", onclick: async e => { if (await confirmBox("Delete project", `Delete "${x.name}"? This cannot be undone.`, "Delete")) { await api.remove(x.id); e.target.closest("tr").remove(); } } }, "Delete")))));
      el.append(h("table", { class: "grid-tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Project"), h("th", {}, "Type"), h("th", {}, "Activities"), h("th", {}, "Modified"), h("th", {}, "Saved to"), h("th", {}))), tb));
    },
    buttons: [{ label: "Close" }],
  });
}

// ------------------------------------------------------------------ example projects
// Loads one example (templates/<file>) as a new project of your own
// before: runs once the example is ready and before it opens (the examples dialog closes then, so its message is not lost)
export async function loadExample(app, file, before) {
  const tpl = await (await fetch("templates/" + file, { cache: "no-cache" })).json(), p = await api.fromTemplate(tpl);
  if (before) before(); app.open(p, true); app.toast(`Loaded "${p.meta.title || p.name}". Every name and figure in it is made up.`);
}
export async function examples(app) {
  let list = [];
  try { list = await (await fetch("templates/index.json", { cache: "no-cache" })).json(); } catch (e) { /* offline */ }
  modal({
    title: "Start from an example", wide: true,
    body: (el, { close }) => {
      el.append(h("p", { class: "hint" }, "Each example loads as a new project of your own, so you can change it freely. All names and figures are made up."));
      if (!list.length) { el.append(h("p", { class: "msg err" }, "The examples could not be loaded. Check the internet connection and try again.")); return; }
      el.append(h("div", { class: "examples" }, list.map(x => { const note = h("p", { class: "msg", role: "status" });
        return h("div", { class: "example" }, h("h3", {}, x.name), h("p", { class: "hint" }, x.text),
        h("button", { type: "button", class: "primary", onclick: async e => {
          e.target.disabled = true; note.textContent = "Loading…"; note.className = "msg";
          try { await loadExample(app, x.file, close); }
          catch (err) { e.target.disabled = false; note.textContent = "Could not load this example: " + err.message; note.className = "msg err"; } } }, "Use this example"), note); })));
    },
    buttons: [{ label: "Close" }],
  });
}

// ------------------------------------------------------------------ imports
// File → Import programme…: one file box for every kind of programme file. It works out the kind and opens the
// matching import with the file already chosen. msp: opens the Microsoft Project import (it lives in panels.js).
export function importProgramme(app, msp) {
  modal({
    title: "Import programme",
    body: (el, { close, setMsg }) => el.append(
      h("p", { class: "hint" }, "Choose a P6 export (.xer), a Microsoft Project XML file (.xml), an Excel workbook (.xlsx), a TurboChart file (.tchart) or a project file (.json). The next step depends on the file."),
      field("Programme file", h("input", { type: "file", id: "ip-file", accept: ".xer,.xml,.mpp,.xlsx,.xlsm,.xls,.tchart,.json", onchange: async e => {
        const f = e.target.files[0]; if (!f) return;
        const ext = (f.name.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
        const kind = importKind(f.name, ext === "json" ? await f.text() : ["xlsx", "xlsm", "xls"].includes(ext) ? "" : await f.slice(0, 4096).text());
        if (kind === "mpp") return setMsg("A browser cannot read .mpp files. In Microsoft Project use File → Save As → XML Format (*.xml), then choose that file.", "err");
        const go = { xer: () => p6Dialog(app, "import", f), msp: () => msp(f), excel: () => importExcel(app, f), tchart: () => importTchart(app, f), json: () => importJson(app, f) }[kind];
        if (!go) return setMsg("That file type cannot be imported. Choose a .xer, .xml, .xlsx, .tchart or .json file.", "err");
        close(); go();
      } }))),
    buttons: [{ label: "Cancel" }],
  });
}

export function importExcel(app, file = null) {
  modal({
    title: "Import Excel workbook",
    body: el => { el.append(
      h("p", { class: "hint" }, "Each sheet with ID, Start, Finish, CH from and CH to columns becomes one data set. An Assets sheet becomes location markers, a Productivities sheet the productivity library, and the drawn chart sheet gives section markers, AO bands and milestones."),
      field("Workbook (.xlsx)", h("input", { type: "file", id: "ix-file", accept: ".xlsx,.xlsm" })),
      field("Asset type", sel("ix-disc", [["rail", "Rail"], ["road", "Road"], ["tunnel", "Tunnel"], ["other", "Other"]], "rail"))); preload($("#ix-file", el), file); },
    buttons: [{ label: "Cancel" }, { label: "Import", primary: true, onClick: async ({ close, setMsg, dlg }) => {
      const f = $("#ix-file", dlg).files[0]; if (!f) return setMsg("Choose a workbook first.", "err");
      setMsg("Reading the workbook…");
      const p = await api.importExcel(f, val(dlg, "ix-disc")); close(); app.open(p, true);
      app.toast(importedText(p.activities.length, p.datasets.map(d => d.name)));
    } }],
  });
}

export function importTchart(app, file = null) {
  modal({
    title: "Import TurboChart file",
    body: el => { el.append(field("TurboChart file (.tchart)", h("input", { type: "file", id: "it-file", accept: ".tchart,.json" })),
      field("Positions in the file are", sel("it-unit", [["auto", "Work it out from the suffix"], ["m", "metres"], ["km", "kilometres"], ["ft", "feet"], ["mi", "miles"]], "auto"))); preload($("#it-file", el), file); },
    buttons: [{ label: "Cancel" }, { label: "Import", primary: true, onClick: async ({ close, setMsg, dlg }) => {
      const f = $("#it-file", dlg).files[0]; if (!f) return setMsg("Choose a .tchart file first.", "err");
      const p = await api.importTchart(f, val(dlg, "it-unit")); close(); app.open(p, true);
      app.toast(importedText(p.activities.length, p.datasets.map(d => d.name)));
    } }],
  });
}

// A project file from someone else, or a copy: opened as a new project in this browser (not linked to the file)
export function importJson(app, file = null) {
  modal({ title: "Open a copy of a project file", body: el => { el.append(
      h("p", { class: "hint" }, "The copy is kept in this browser. Changes are not written back to the file."),
      field("Project file (.tcs.json)", h("input", { type: "file", id: "ij-file", accept: ".json" }))); preload($("#ij-file", el), file); },
    buttons: [{ label: "Cancel" }, { label: "Open", primary: true, onClick: async ({ close, setMsg, dlg }) => {
      const f = $("#ij-file", dlg).files[0]; if (!f) return setMsg("Choose a file first.", "err");
      const p = await api.importJson(f); close(); app.open(p, true);
      app.toast(importedText(p.activities.length, p.datasets.map(d => d.name)));
    } }] });
}

// ------------------------------------------------------------------ P6 field mapping (import and sync)
const SRC = [["none", "Not used"], ["udf", "User-defined field (UDF)"], ["code", "Activity code"], ["wbs", "WBS"], ["field", "Built-in field"]];
const TASK_FIELDS = [["task_code", "Activity ID"], ["task_name", "Activity name"]];

function sourcePicker(id, d, cur, allow = ["none", "udf", "code", "wbs", "field"]) {
  const wrap = h("div", { class: "src" });
  const s = sel(id + "-src", SRC.filter(([v]) => allow.includes(v)), cur?.source || "none");
  const item = h("select", { id: id + "-id" });
  const use = sel(id + "-use", [["short", "Use the code"], ["name", "Use its description"]], cur?.use === "name" ? "name" : "short");
  const fill = () => {
    item.innerHTML = ""; use.hidden = s.value !== "code";
    const list = s.value === "udf" ? d.udfs.map(u => [u.id, `${u.label} (${u.type.replace("FT_", "").toLowerCase()}, ${u.values} values)`])
      : s.value === "code" ? d.codes.map(c => [c.id, `${c.name} (${c.assignments} assigned)`])
      : s.value === "wbs" ? [["short", "WBS code"], ["path", "Full WBS path"]] : s.value === "field" ? TASK_FIELDS : [];
    list.forEach(([v, t]) => item.append(h("option", { value: v }, t)));
    item.hidden = !list.length;
    if (cur && cur.source === s.value) item.value = s.value === "wbs" ? (cur.use === "path" ? "path" : "short") : cur.id;
  };
  s.addEventListener("change", fill); fill();
  wrap.append(s, item, use);
  wrap.read = () => {
    if (s.value === "none") return { source: "none" };
    if (s.value === "wbs") return { source: "wbs", use: item.value };
    const lab = s.value === "udf" ? d.udfs.find(u => u.id === item.value)?.label : s.value === "code" ? d.codes.find(c => c.id === item.value)?.name : item.value;
    return { source: s.value, id: item.value, label: lab, use: s.value === "code" ? use.value : undefined };
  };
  return wrap;
}

// Saved mappings refer to UDF and code ids; a newer XER may number them differently, so re-find them by name.
function remap(m, d) {
  const fix = src => {
    if (!src || !src.label) return src;
    if (src.source === "udf") { const u = d.udfs.find(x => x.label === src.label); return u ? { ...src, id: u.id } : src; }
    if (src.source === "code") { const c = d.codes.find(x => x.name === src.label); return c ? { ...src, id: c.id } : src; }
    return src;
  };
  return { ...m, ch_start: fix(m.ch_start), ch_end: fix(m.ch_end), style: fix(m.style), filter: { ...fix(m.filter), values: m.filter?.values || [] },
    projects: d.projects.map(p => p.id) };
}

// Named mappings kept in this browser, for the next P6 import (in any project)
const PROFILES = "tcs-p6-profiles";
function profiles() { try { const v = JSON.parse(localStorage.getItem(PROFILES) || "[]"); return Array.isArray(v) ? v.filter(x => x && x.name && x.mapping) : []; } catch (e) { return []; } }
function saveProfile(name, mapping) {
  const { projects, dataset_name, ...m } = mapping, list = profiles().filter(x => x.name !== name);
  list.push({ name, mapping: m }); list.sort((a, b) => a.name.localeCompare(b.name));
  try { localStorage.setItem(PROFILES, JSON.stringify(list)); return true; } catch (e) { return false; }
}
// a file chosen elsewhere (File → Import programme…) is put into a dialog's file box, as if picked there
export function preload(input, file) {
  if (!file || !input) return;
  try { const dt = new DataTransfer(); dt.items.add(file); input.files = dt.files; input.dispatchEvent(new Event("change", { bubbles: true })); } catch (e) { /* the user picks it again */ }
}

export function p6Dialog(app, mode = "import", file = null) {
  if (mode === "import") return p6Wizard(app, file);
  let insp = null, dsSel = null;
  const p6sets = (app.p?.datasets || []).filter(d => d.mapping);
  modal({
    title: "Sync from P6 (XER)", wide: true,
    body: el => {
      el.append(
        h("p", { class: "hint" }, "Pick the data set to update, then choose the newer XER exported from P6. The saved field mapping is reused; activities are matched by Activity ID, and your label and footprint settings are kept."),
        field("Data set to update", dsSel = sel("p6-ds", p6sets.map(d => [d.id, `${d.name} (last sync ${d.last_sync || "never"})`]))),
        field("P6 export (.xer)", h("input", { type: "file", id: "p6-file", accept: ".xer" })),
        h("div", { id: "p6-map" }), h("div", { id: "p6-prev" }));
      if (!p6sets.length) $("#p6-map", el).append(h("p", { class: "msg err" }, "This project has no data set imported from P6 yet. Use File → Import programme first."));
      $("#p6-file", el).addEventListener("change", async e => {
        const f = e.target.files[0]; if (!f) return;
        $("#p6-map", el).innerHTML = "<p class='hint'>Reading the XER…</p>";
        try { insp = await api.p6Inspect(f); } catch (err) { $("#p6-map", el).innerHTML = ""; $("#p6-map", el).append(h("p", { class: "msg err" }, err.message)); return; }
        let start = insp.suggested;
        const ds = p6sets.find(d => d.id === dsSel.value); if (ds) start = remap(ds.mapping, insp.describe);
        drawMapping($("#p6-map", el), insp, start);
      });
    },
    buttons: [{ label: "Cancel" },
      { label: "Preview changes", onClick: async ({ setMsg, dlg }) => {
        if (!insp) return setMsg("Choose an XER file first.", "err");
        const r = await api.p6Sync(app.p.id, { token: insp.token, dataset_id: dsSel.value, mapping: readMapping(dlg, insp), apply: false, file: insp.file });
        showReport($("#p6-prev", dlg), r.report); setMsg("Nothing has changed yet. Choose Apply sync to update the chart.");
      } },
      { label: "Apply sync", primary: true, onClick: async ({ close, setMsg, dlg }) => {
        if (!insp) return setMsg("Choose an XER file first.", "err");
        const args = { token: insp.token, dataset_id: dsSel.value, mapping: readMapping(dlg, insp), file: insp.file };
        // check first: activities that are no longer in P6 are removed, with their labels and footprints
        const pre = await api.p6Sync(app.p.id, { ...args, apply: false }), n = pre.report.removed.length;
        if (n) {
          showReport($("#p6-prev", dlg), pre.report);
          if (!(await confirmBox("Apply sync", `${n} activit${n === 1 ? "y" : "ies"} no longer in P6 will be removed. You can undo this.`, "Apply sync"))) return setMsg("Nothing has changed. The changes are listed above.");
        }
        const r = await api.p6Sync(app.p.id, { ...args, apply: true });
        close(); app.load(r.project, "Sync from P6");
        const rp = r.report; app.toast(`Synced: ${rp.changed.length} changed, ${rp.added.length} added, ${rp.removed.length} removed, ${rp.unchanged} unchanged.`, { undo: true });
      } }],
  });
}

// P6 import in three steps: 1 the file and where it goes, 2 the field mapping (with live counts), 3 a preview, then Import.
function p6Wizard(app, file) {
  let insp = null, step = 1, prev = null;
  const base = () => (insp ? insp.file.replace(/\.xer$/i, "") : "");
  const md = modal({
    title: "Import from P6 (XER)", wide: true,
    body: el => {
      const steps = h("ol", { class: "steps" }, ["File and where it goes", "Match the fields", "Check and import"].map((t, i) => h("li", { "data-step": i + 1 }, t)));
      const fnote = h("p", { class: "msg", role: "status" });
      const into = !!app.p;
      el.append(steps,
        h("div", { class: "step", "data-step": 1 },
          h("p", { class: "hint" }, "P6 stays the master: dates come from P6, and chainage and style come from the fields you match in the next step. Nothing is scheduled here."),
          field("P6 export (.xer)", h("input", { type: "file", id: "p6-file", accept: ".xer" })), fnote,
          h("fieldset", {}, h("legend", {}, "Where it goes"),
            h("div", { class: "checks", role: "radiogroup", "aria-label": "Where it goes" },
              h("label", { class: "chk" }, h("input", { type: "radio", name: "p6-target", value: "new", checked: true }), " A new project"),
              into ? h("label", { class: "chk" }, h("input", { type: "radio", name: "p6-target", value: "current" }), ` This project ("${app.p.name}"), as a new data set`) : null),
            h("div", { class: "row3", id: "p6-new" }, field("Project name", inp("p6-pname", "")),
              field("Asset type", sel("p6-disc", [["rail", "Rail"], ["road", "Road"], ["tunnel", "Tunnel"], ["other", "Other"]], "rail")),
              field("Show chainage in", sel("p6-unit2", [["km", "km"], ["m", "m"], ["ft", "ft (US stations)"], ["mi", "mi (mileposts)"]], "km"))),
            h("div", { id: "p6-cur", hidden: true }, field("Data set name", inp("p6-dsname", ""), "A data set is one version of the programme, such as Current or Baseline.")))),
        h("div", { class: "step", "data-step": 2, hidden: true },
          h("div", { class: "btns" }, h("label", { class: "inline", for: "p6-prof" }, "Saved matching ", sel("p6-prof", [["", "Suggested from the file"], ...profiles().map(x => [x.name, x.name])], "")),
            h("button", { type: "button", class: "small", id: "p6-save" }, "Save this matching…")),
          h("div", { id: "p6-map" })),
        h("div", { class: "step", "data-step": 3, hidden: true }, h("div", { id: "p6-prev" })));
      $$("input[name=p6-target]", el).forEach(r => r.addEventListener("change", () => { const cur = target() === "current"; $("#p6-new", el).hidden = cur; $("#p6-cur", el).hidden = !cur; }));
      $("#p6-file", el).addEventListener("change", async e => {
        const f = e.target.files[0]; if (!f) return;
        insp = null; fnote.textContent = "Reading the XER…"; fnote.className = "msg";
        try { insp = await api.p6Inspect(f); } catch (err) { fnote.textContent = "Could not read that file: " + err.message; fnote.className = "msg err"; return; }
        const d = insp.describe;
        fnote.textContent = `${d.tasks.toLocaleString("en")} activities in ${d.projects.length} P6 project${d.projects.length === 1 ? "" : "s"}.`; fnote.className = "msg ok";
        $("#p6-pname", el).value = base(); $("#p6-dsname", el).value = base();
        if (["ft", "mi"].includes(insp.suggested.ch_unit)) $("#p6-unit2", el).value = insp.suggested.ch_unit;
        drawMapping($("#p6-map", el), insp, insp.suggested);
      });
      $("#p6-prof", el).addEventListener("change", e => {
        if (!insp) return;
        const pr = profiles().find(x => x.name === e.target.value);
        drawMapping($("#p6-map", el), insp, pr ? remap({ ...insp.suggested, ...pr.mapping }, insp.describe) : insp.suggested);
      });
      $("#p6-save", el).addEventListener("click", () => {
        if (!insp) return;
        const box = h("div", { class: "btns" }), name = inp("p6-pfname", $("#p6-prof", el).value || "", { placeholder: "Name, e.g. Main line UDFs", "aria-label": "Name for this matching" });
        box.append(name, h("button", { type: "button", class: "small primary", onclick: () => {
          const n = name.value.trim(); if (!n) return name.focus();
          if (!saveProfile(n, readMapping(el, insp))) return md.setMsg("This browser blocked saving it.", "err");
          const s = $("#p6-prof", el); if (![...s.options].some(o => o.value === n)) s.append(h("option", { value: n }, n)); s.value = n;
          box.remove(); md.setMsg(`Saved as "${n}". Pick it under Saved matching next time.`, "ok");
        } }, "Save"), h("button", { type: "button", class: "small", onclick: () => box.remove() }, "Cancel"));
        $("#p6-save", el).parentElement.after(box); name.focus();
      });
      if (file) preload($("#p6-file", el), file);
    },
    buttons: [{ label: "Cancel" }, { label: "Back", onClick: () => go(step - 1) }, { label: "Next", primary: true, onClick: () => next() },
      { label: "Import", primary: true, onClick: async ({ close, setMsg, dlg }) => {
        const m = readMapping(dlg, insp, dsName()), colours = Object.fromEntries($$("input[data-style]", dlg).map(x => [x.dataset.style, x.value]));
        const body = { token: insp.token, mapping: m, file: insp.file, style_colours: colours };
        if (target() === "current" && app.p) body.project_id = app.p.id;
        else body.setup = { name: val(dlg, "p6-pname").trim() || base(), discipline: val(dlg, "p6-disc"), unit: val(dlg, "p6-unit2") };
        setMsg("Importing…");
        const r = await api.p6Import(body);
        close();
        // into the open project: one undo step, and earlier undo history is kept
        if (body.project_id) { app.load(r.project, "Import from P6"); app.toast(importedText(r.count, m.dataset_name), { undo: true }); }
        else { app.open(r.project, true); app.toast(importedText(r.count, m.dataset_name) + " The chainage and dates are set to fit. Add a title block and sections in Project setup.", { action: { label: "Review project setup", fn: () => projectSetup(app, "edit") } }); }
      } }],
  });
  const dlg = md.dlg, btn = [...$$(".modal-foot button", dlg)];
  const target = () => $("input[name=p6-target]:checked", dlg)?.value || "new";
  const dsName = () => (target() === "current" ? val(dlg, "p6-dsname").trim() : "") || base();
  function go(n) {
    step = Math.max(1, Math.min(3, n));
    $$(".step", dlg).forEach(s => (s.hidden = +s.dataset.step !== step));
    $$(".steps li", dlg).forEach(li => (+li.dataset.step === step ? li.setAttribute("aria-current", "step") : li.removeAttribute("aria-current")));
    btn[1].hidden = step === 1; btn[2].hidden = step === 3; btn[3].hidden = step !== 3;
    md.setMsg("");
  }
  async function next() {
    if (step === 1) {
      if (!insp) return md.setMsg("Choose an XER file first.", "err");
      if (target() === "current" && !val(dlg, "p6-dsname").trim()) return md.setMsg("Give the data set a name.", "err");
      return go(2);
    }
    prev = await api.p6Preview({ token: insp.token, mapping: readMapping(dlg, insp, dsName()), into: target() === "current" ? app.p : null });
    if (!prev.count) return md.setMsg("No activities would come in. Check the chainage fields, or untick 'Leave out activities with no chainage'.", "err");
    go(3); showPreview($("#p6-prev", dlg), prev);
    md.setMsg(`${prev.count.toLocaleString("en")} activities will come in${target() === "current" ? ` as the data set "${dsName()}"` : " as a new project"}.`, "ok");
  }
  go(1);
}

// The matching step. Each picker shows how many activities it finds, and the counts update as you change them.
function drawMapping(box, insp, m) {
  const d = insp.describe; box.innerHTML = "";
  const df = Object.entries(d.date_fields), n = id => h("span", { id, class: "count" });
  const projs = h("div", { class: "checks" }, d.projects.map(p => h("label", { class: "chk" }, h("input", { type: "checkbox", class: "p6-proj", value: p.id, checked: !m.projects?.length || m.projects.includes(p.id) }), ` ${p.short_name} (${p.tasks} activities)`)));
  const types = Object.entries(d.task_types).map(([k, v]) => `${k.replace("TT_", "")} ${v}`).join(" · ");
  box.append(
    h("p", { class: "hint" }, `P6 ${d.version} · ${d.tasks} activities (${types}) · ${d.udfs.length} user-defined fields · ${d.codes.length} activity codes`),
    h("div", { class: "cols" },
      h("fieldset", {}, h("legend", {}, "Projects and dates"), projs,
        field("Start date", sel("p6-start", df, m.start)), field("Finish date", sel("p6-finish", df, m.finish))),
      h("fieldset", {}, h("legend", {}, "Chainage"),
        field("Start chainage comes from", sourcePicker("p6-cs", d, m.ch_start, ["none", "udf", "code", "field"]), n("p6-n-cs")),
        field("End chainage comes from", sourcePicker("p6-ce", d, m.ch_end, ["none", "udf", "code", "field"]), n("p6-n-ce")),
        field("Values are in", sel("p6-unit", [["m", "metres"], ["km", "kilometres"], ["ft", "feet"], ["mi", "miles"]], m.ch_unit), "Stations are read too: 12+34.56 is 1,234.56 ft when the unit is feet, and 12+345 is 12,345 m otherwise."),
        h("label", { class: "chk" }, h("input", { type: "checkbox", id: "p6-skip", checked: m.skip_without_chainage !== false }), " Leave out activities with no chainage")),
      h("fieldset", {}, h("legend", {}, "Style and filter"),
        field("Style comes from…", sourcePicker("p6-st", d, m.style, ["none", "udf", "code", "wbs"]), n("p6-n-st")),
        field("Only bring in activities by", sourcePicker("p6-fl", d, m.filter, ["none", "udf", "code", "wbs"])),
        field("Keep only these values", inp("p6-flv", (m.filter?.values || []).join(", "), { placeholder: "comma separated; blank keeps all" }), n("p6-n-fl")),
        h("label", { class: "chk" }, h("input", { type: "checkbox", id: "p6-mile", checked: m.include_milestones !== false }), " Include milestones"),
        h("label", { class: "chk" }, h("input", { type: "checkbox", id: "p6-sum", checked: !!m.include_summary }), " Include WBS summary activities"))),
    h("p", { class: "msg ok", id: "p6-n-all", role: "status" }));
  box._pickers = { cs: $("#p6-cs-src", box).parentElement, ce: $("#p6-ce-src", box).parentElement, st: $("#p6-st-src", box).parentElement, fl: $("#p6-fl-src", box).parentElement };
  let t = 0;
  const count = async () => {
    const c = await api.p6Counts(insp.token, readMapping(box, insp)), of = ` of ${c.tasks.toLocaleString("en")} activities`, put = (id, s) => { const e = $("#" + id, box); if (e) e.textContent = s; };
    put("p6-n-cs", `${c.ch_start.toLocaleString("en")}${of} have a start chainage.`);
    put("p6-n-ce", `${c.ch_end.toLocaleString("en")}${of} have an end chainage.`);
    put("p6-n-st", c.style ? `${c.style.toLocaleString("en")}${of} have one, giving ${c.styles} style${c.styles === 1 ? "" : "s"}.` : "Every activity gets one style.");
    put("p6-n-fl", `${c.filter.toLocaleString("en")}${of} pass the filter.`);
    const all = $("#p6-n-all", box); all.textContent = `${c.count.toLocaleString("en")} activities will come in.`; all.className = "msg " + (c.count ? "ok" : "err");
  };
  const later = () => { clearTimeout(t); t = setTimeout(() => count().catch(() => {}), 150); };
  box.addEventListener("change", later); box.addEventListener("input", later); count().catch(() => {});
}

// root: the dialog, or the matching box itself
function readMapping(root, insp, dsName) {
  const box = root.id === "p6-map" ? root : $("#p6-map", root), P = box._pickers;
  return {
    projects: $$(".p6-proj", box).filter(x => x.checked).map(x => x.value),
    start: val(box, "p6-start"), finish: val(box, "p6-finish"),
    ch_start: P.cs.read(), ch_end: P.ce.read(), ch_unit: val(box, "p6-unit"), style: P.st.read(),
    filter: { ...P.fl.read(), values: val(box, "p6-flv").split(",").map(s => s.trim()).filter(Boolean) },
    skip_without_chainage: chk(box, "p6-skip"), include_milestones: chk(box, "p6-mile"), include_summary: chk(box, "p6-sum"),
    dataset_name: dsName || insp.file.replace(/\.xer$/i, ""),
  };
}

// The review step: what will come in, and the new styles with colours you can change before importing
function showPreview(box, r) {
  box.innerHTML = "";
  const sk = r.skipped, skipTxt = Object.entries(sk).filter(([, v]) => v).map(([k, v]) => `${v} ${k.replace("_", " ")}`).join(", ");
  box.append(h("div", {}, h("h3", {}, `Preview: ${r.count} activities` + (skipTxt ? ` · left out: ${skipTxt}` : "")),
    (r.new_styles || []).length ? h("fieldset", {}, h("legend", {}, "New styles"),
      h("p", { class: "hint" }, "These styles are added for this import. Change a colour now, or later in the Styles tab."),
      h("div", { class: "checks" }, r.new_styles.map(s => h("label", { class: "chk" }, h("input", { type: "color", value: s.colour, "data-style": s.code, "aria-label": `Colour for ${s.name}` }), ` ${s.name}`)))) : null,
    h("div", { class: "scroll" }, h("table", { class: "grid-tbl" }, h("thead", {}, h("tr", {}, ["ID", "Name", "Start", "Finish", "From (m)", "To (m)", "Style", "WBS"].map(x => h("th", {}, x)))),
      h("tbody", {}, r.rows.map(a => h("tr", {}, h("td", {}, a.code), h("td", {}, a.name), h("td", { class: "n" }, niceDate(tms(a.start))), h("td", { class: "n" }, niceFinish(tms(a.finish))),
        h("td", { class: "n" }, Math.round(a.ch0_m).toLocaleString()), h("td", { class: "n" }, Math.round(a.ch1_m).toLocaleString()), h("td", {}, a.style), h("td", {}, a.wbs)))))),
    r.count > r.rows.length ? h("p", { class: "hint" }, `Showing the first ${r.rows.length}.`) : null));
}

function showReport(box, rp) {
  box.innerHTML = "";
  box.append(h("h3", {}, `Changes: ${rp.changed.length} changed · ${rp.added.length} added · ${rp.removed.length} removed · ${rp.unchanged} unchanged`),
    h("div", { class: "scroll" }, h("table", { class: "grid-tbl" }, h("thead", {}, h("tr", {}, h("th", {}, "Activity ID"), h("th", {}, "What changed"))),
      h("tbody", {}, rp.changed.slice(0, 200).map(c => h("tr", {}, h("td", {}, c.code), h("td", {}, c.fields.join(", ")))),
        rp.added.slice(0, 100).map(c => h("tr", {}, h("td", {}, c), h("td", { class: "ok" }, "added"))),
        rp.removed.slice(0, 100).map(c => h("tr", {}, h("td", {}, c), h("td", { class: "err" }, "no longer in P6 – will be removed")))))));
}

// ------------------------------------------------------------------ productivities
export function productivities(app) {
  const rows = app.p.productivities || [];
  modal({ title: "Productivity library", wide: true,
    body: el => el.append(
      rows.length ? h("div", { class: "scroll" }, h("table", { class: "grid-tbl" },
        h("thead", {}, h("tr", {}, ["Activity", "Resources", "Productivity", "Rate", "Quantity", "Qty", "Crew", "Shifts"].map(x => h("th", {}, x)))),
        h("tbody", {}, rows.map(r => h("tr", {}, h("td", {}, r.activity), h("td", {}, r.resources), h("td", {}, r.rate_text), h("td", { class: "n" }, r.rate == null ? "" : +(+r.rate).toFixed(3)),
          h("td", {}, r.qty_text), h("td", { class: "n" }, r.qty ?? ""), h("td", {}, r.crew), h("td", { class: "n" }, r.shifts == null ? "" : (+r.shifts).toFixed(1)))))))
        : h("p", {}, "No productivity library yet. Import an Excel workbook with a Productivities sheet, or set a quantity and rate on each activity."),
      h("p", { class: "hint" }, "An activity's own quantity and rate (in its properties) set its duration when it is not driven by P6.")),
    buttons: [{ label: "Close" }] });
}

// ------------------------------------------------------------------ playback video
export function videoDialog(app, { t0, t1, mode = "both", header = true, onDone }) {
  const iso = ms => new Date(ms).toISOString().slice(0, 10);
  const V = app.p.view.video, I = V.intro, O = V.outro, Mu = V.music;
  let cancel = false, busy = false, url = null, timer = 0, D0 = null, music = null, audioUrl = null;
  const chk = (dlg, id) => $("#" + id, dlg).checked;
  const bgOpts = [["white", "White"], ["brand", "Brand colour"], ["black", "Black"]];
  // the intro / outro settings as entered (false when switched off)
  const introOf = dlg => chk(dlg, "vi-on") && { seconds: +val(dlg, "vi-sec") || 4, bg: val(dlg, "vi-bg"), title: val(dlg, "vi-title").trim(), subtitle: val(dlg, "vi-sub").trim(), details: chk(dlg, "vi-det") };
  const outroOf = dlg => chk(dlg, "vo-on") && { seconds: +val(dlg, "vo-sec") || 3, bg: val(dlg, "vo-bg"), title: val(dlg, "vi-title").trim(), subtitle: val(dlg, "vi-sub").trim(), details: chk(dlg, "vo-det"), line: val(dlg, "vo-line").trim(), content: val(dlg, "vo-what"), tagline: val(dlg, "vo-tag").trim() };
  // small live preview: a frame at the slider's date, or the intro / outro card as it looks when fully faded in
  const preview = async () => {
    const dlg = D0; if (!dlg || !dlg.isConnected) return;
    const a = Date.parse(val(dlg, "vd-from")), b = Date.parse(val(dlg, "vd-to")) + 864e5;
    if (!(b > a)) return;
    const [W, H] = val(dlg, "vd-size").split("x").map(Number), t = a + (b - a) * (+val(dlg, "vd-at") / 1000), what = val(dlg, "vd-what");
    const { frameSvg, cardSvg, cardBg } = await import("./video.js");
    let svg;
    const card = what === "intro" ? introOf(dlg) || { bg: "white" } : what === "outro" ? outroOf(dlg) || { bg: "white" } : null;
    if (card) svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="${cardBg(app.p, card.bg)}"/>${cardSvg(app.p, W, H, "logo", card)}${cardSvg(app.p, W, H, "text", card)}</svg>`;
    else svg = frameSvg(app.p, t, W, H, { mode: val(dlg, "vd-mode"), header: chk(dlg, "vd-head"), weeks: +val(dlg, "vd-win"), phase: 0.3 });
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    const img = $("#vd-prev", dlg); img.src = url; img.style.aspectRatio = `${W} / ${H}`;
    $("#vd-at", dlg).disabled = !!card;
    $("#vd-at-date", dlg).textContent = card ? "" : niceDate(t);
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(preview, 120); };
  const num = (id, v, min, max, step = 0.5) => inp(id, v, { type: "number", min, max, step });
  const md = modal({
    title: "Export playback video", wide: true,
    body: el => el.append(
      h("p", { class: "hint" }, "Records the playback of the data set shown on the chart, with the date and the legend on every frame. The video is made on your PC; nothing is uploaded."),
      h("div", { class: "vd-grid" }, h("div", { class: "vd-left" },
      h("div", { class: "row2" }, field("From", inp("vd-from", iso(t0), { type: "date" })), field("To", inp("vd-to", iso(t1), { type: "date" }))),
      h("div", { class: "row2" },
        field("Playback length (seconds)", inp("vd-len", 20, { type: "number", min: 3, max: 300, step: 1 }), "The whole period plays in this time. The intro and outro are added to it."),
        field("Size", sel("vd-size", [["1920x1080", "1920 × 1080 (Full HD)"], ["1280x720", "1280 × 720"], ["3840x2160", "3840 × 2160 (4K, slow)"]], "1920x1080"))),
      h("div", { class: "row2" },
        field("View", sel("vd-mode", [["both", "Both: corridor above the chart"], ["chart", "Chart only"], ["corridor", "Corridor only"]], mode)),
        field("Chart shows", sel("vd-win", [["0", "The whole programme"], ["6", "6 weeks, following the date"], ["13", "13 weeks, following the date"], ["26", "26 weeks, following the date"], ["52", "52 weeks, following the date"]], mode === "both" ? "13" : "0"),
          "Following the date keeps the chart readable when the corridor shares the frame.")),
      h("label", { class: "chk" }, h("input", { type: "checkbox", id: "vd-head", checked: header }), " Chart header (sections and locations above the chart)"),
      h("details", { class: "vd-sec", open: true }, h("summary", {}, "Intro"),
        h("label", { class: "chk" }, h("input", { type: "checkbox", id: "vi-on", checked: I.on !== false }),
          app.p.brand && app.p.brand.logo ? " Start with the logo fading in, then the project name, then the chart" : " Start with the project name, then the chart (add a logo under Project → Branding)"),
        h("div", { class: "row3" }, field("Length (s)", num("vi-sec", I.seconds ?? 4, 2, 15)), field("Background", sel("vi-bg", bgOpts, I.bg || "white")),
          h("label", { class: "chk", style: "align-self:end" }, h("input", { type: "checkbox", id: "vi-det", checked: I.details !== false }), " Client / contract line")),
        h("div", { class: "row2" }, field("Title", inp("vi-title", I.title || "", { placeholder: app.p.meta.title || app.p.name })),
          field("Subtitle", inp("vi-sub", I.subtitle || "", { placeholder: "Project subtitle and data set" })))),
      h("details", { class: "vd-sec" }, h("summary", {}, "Outro"),
        h("label", { class: "chk" }, h("input", { type: "checkbox", id: "vo-on", checked: O.on !== false }), " End by crossfading back to the logo and title card, then fading out"),
        h("div", { class: "row3" }, field("Length (s)", num("vo-sec", O.seconds ?? 3, 2, 15)), field("Background", sel("vo-bg", bgOpts, O.bg || "white")),
          h("label", { class: "chk", style: "align-self:end" }, h("input", { type: "checkbox", id: "vo-det", checked: O.details !== false }), " Client / contract line")),
        h("div", { class: "row2" },
          field("Show", sel("vo-what", [["project", "Logo and project name"], ["logo", "Logo only"], ["tagline", "Logo and tagline"], ["name", "Project name only"]], O.content || "project")),
          field("Tagline", inp("vo-tag", O.tagline || "", { placeholder: (app.p.brand && app.p.brand.tagline) || "Set one under Project → Branding, or type it here" }))),
        field("Closing line", inp("vo-line", O.line || "", { placeholder: "e.g. website, contact or “Programme rev A”" }))),
      h("details", { class: "vd-sec" }, h("summary", {}, "Music"),
        h("p", { class: "hint" }, "Choose an audio file each time you export (MP3, M4A, WAV, OGG). It loops if it is shorter than the video. Use music you have the rights to."),
        h("div", { class: "row2" },
          field("Music file", h("input", { type: "file", id: "vm-file", accept: "audio/*", onchange: async e => {
            const f = e.target.files[0], info = $("#vm-info", D0), au = $("#vm-play", D0);
            music = null; if (audioUrl) URL.revokeObjectURL(audioUrl); au.hidden = true;
            if (!f) { info.textContent = ""; return; }
            info.textContent = "Reading…";
            try { const { decodeAudio } = await import("./video.js"); music = await decodeAudio(f);
              info.textContent = `${f.name} · ${Math.floor(music.duration / 60)}:${String(Math.round(music.duration % 60)).padStart(2, "0")}`;
              audioUrl = URL.createObjectURL(f); au.src = audioUrl; au.hidden = false;
            } catch (err) { info.textContent = err.message; }
          } }), h("small", { id: "vm-info" })),
          h("audio", { id: "vm-play", controls: true, hidden: true, style: "width:100%;align-self:end" })),
        h("div", { class: "row4" }, field("Volume (%)", num("vm-vol", Math.round((Mu.volume ?? 0.8) * 100), 0, 100, 5)), field("Fade in (s)", num("vm-fi", Mu.fade_in ?? 1, 0, 20)),
          field("Fade out (s)", num("vm-fo", Mu.fade_out ?? 3, 0, 20)), field("Start from (s)", num("vm-at", Mu.start_at ?? 0, 0, 3600, 1)))),
      ), h("div", { class: "vd-right" },
      h("div", { class: "vd-preview" },
        h("img", { id: "vd-prev", alt: "Preview of a video frame" }),
        h("div", { class: "vd-at" }, sel("vd-what", [["frame", "Preview: chart"], ["intro", "Preview: intro card"], ["outro", "Preview: outro card"]], "frame"),
          h("input", { type: "range", id: "vd-at", min: 0, max: 1000, step: 1, value: 500, "aria-label": "Preview date" }), h("span", { id: "vd-at-date", class: "pb-date" }))),
      h("progress", { id: "vd-prog", max: 1, value: 0, hidden: true, style: "width:100%" })))),
    buttons: [
      { label: "Close", onClick: ({ close }) => { cancel = true; close(); } },
      { label: "Export video", primary: true, onClick: async ({ setMsg, dlg, close }) => {
        if (busy) return;
        const a = Date.parse(val(dlg, "vd-from")), b = Date.parse(val(dlg, "vd-to")) + 864e5;
        if (!(b > a)) return setMsg("The end date must be after the start date.", "err");
        const [W, H] = val(dlg, "vd-size").split("x").map(Number), secs = Math.max(3, Math.min(300, +val(dlg, "vd-len") || 20));
        const intro = introOf(dlg), outro = outroOf(dlg);
        const mus = { volume: Math.max(0, Math.min(100, +val(dlg, "vm-vol") || 0)) / 100, fade_in: Math.max(0, +val(dlg, "vm-fi") || 0), fade_out: Math.max(0, +val(dlg, "vm-fo") || 0), start_at: Math.max(0, +val(dlg, "vm-at") || 0) };
        // keep the choices with the project for next time
        V.intro = { ...V.intro, on: !!intro, seconds: +val(dlg, "vi-sec") || 4, bg: val(dlg, "vi-bg"), title: val(dlg, "vi-title").trim(), subtitle: val(dlg, "vi-sub").trim(), details: chk(dlg, "vi-det") };
        V.outro = { ...V.outro, on: !!outro, seconds: +val(dlg, "vo-sec") || 3, bg: val(dlg, "vo-bg"), line: val(dlg, "vo-line").trim(), details: chk(dlg, "vo-det"), content: val(dlg, "vo-what"), tagline: val(dlg, "vo-tag").trim() };
        V.music = mus; app.changed(false);
        busy = true; cancel = false;
        const prog = $("#vd-prog", dlg); prog.hidden = false;
        setMsg("Making the video… keep this tab open.");
        try {
          const { exportVideo } = await import("./video.js");
          const r = await exportVideo(app.p, { t0: a, t1: b, seconds: secs, W, H, mode: val(dlg, "vd-mode"), header: chk(dlg, "vd-head"), weeks: +val(dlg, "vd-win"),
            intro, outro, music: music ? { buffer: music, ...mus } : null, onProgress: f => { prog.value = f; setMsg(`Making the video… ${Math.round(f * 100)}%`); return !cancel; } });
          if (!r) { setMsg("Cancelled."); return; }
          onDone(r);
          setMsg(`Saved a ${(r.blob.size / 1e6).toFixed(1)} MB ${r.ext.toUpperCase()} video.`, "ok");
          if (r.ext === "mp4") setTimeout(close, 1500);
        } finally { busy = false; }
      } }],
    onClose: () => { cancel = true; clearTimeout(timer); if (url) URL.revokeObjectURL(url); if (audioUrl) URL.revokeObjectURL(audioUrl); },
  });
  D0 = md.dlg;
  D0.addEventListener("input", e => { if (e.target.type !== "file") later(); });
  D0.addEventListener("change", e => { if (e.target.type !== "file") later(); });
  D0.addEventListener("toggle", e => { const d = e.target; if (d.tagName === "DETAILS" && d.open) { const w = $("#vd-what", D0), k = d.querySelector("summary").textContent.toLowerCase(); if (k === "intro" || k === "outro") { w.value = k; later(); } } }, true);
  preview();
}

// ------------------------------------------------------------------ branding
// Brands live in this browser's library; the project keeps a copy so its files carry the logo.
export function brandDialog(app) {
  const p = app.p;
  const work = listBrands().map(b => ({ ...b })), removed = new Map();
  if (p.brand && !work.some(b => b.id === p.brand.id)) work.push({ ...p.brand, id: p.brand.id || uid("br_"), _fromProject: true });
  let cur = p.brand ? (work.find(b => b.id === p.brand.id) || work[work.length - 1]).id : "";
  const pick = h("select", { id: "bd-pick" }), editor = h("div", { class: "brand-ed" });
  const fillPick = () => {
    pick.innerHTML = "";
    pick.append(h("option", { value: "" }, "No branding"));
    work.forEach(b => pick.append(h("option", { value: b.id }, (b.name || "Unnamed brand") + (b._fromProject ? " (came with this project)" : "") + (b.is_default ? " · default" : ""))));
    pick.value = cur;
  };
  const curB = () => work.find(b => b.id === cur);
  const preview = () => {
    const b = curB(), box = $("#bd-prev", editor); if (!box || !b) return;
    const bg = b.colour || "#18262B";
    box.innerHTML = "";
    box.style.background = bg; box.style.color = onColour(bg);
    if (b.logo) box.append(h("span", { class: "plate" }, h("img", { src: b.logo, alt: "Logo" })));
    box.append(h("span", { class: "t" }, h("b", {}, p.meta.title || p.name), h("small", {}, b.name || "")));
  };
  const drawEditor = () => {
    editor.innerHTML = "";
    const b = curB();
    if (!b) { editor.append(h("p", { class: "hint" }, "This project is not branded. Choose a brand above, or make a new one.")); return; }
    const upd = (k, v) => { b[k] = v; preview(); if (k === "name") fillPick(); };
    editor.append(
      h("div", { class: "row2" },
        field("Company name", h("input", { value: b.name || "", oninput: e => upd("name", e.target.value), onchange: () => fillPick() })),
        field("Tagline (optional)", h("input", { value: b.tagline || "", placeholder: "Used on the video outro", oninput: e => upd("tagline", e.target.value) })),
        h("div", {}, field("Logo", h("input", { type: "file", accept: "image/png,image/jpeg,image/gif,image/webp,image/svg+xml",
          onchange: async e => { const note = $("#bd-logo-msg", editor); note.textContent = ""; note.className = "msg";
            try { Object.assign(b, await readLogo(e.target.files[0])); preview(); } catch (err) { note.textContent = err.message; note.className = "msg err"; } } }),
          "PNG with a transparent background, or SVG, works best."), h("p", { id: "bd-logo-msg", class: "msg", role: "status" }))),
      h("div", { class: "row2" },
        field("Brand colour (title strip, intro text)", h("input", { type: "color", value: b.colour || BRAND_DEFAULTS.colour, oninput: e => upd("colour", e.target.value) })),
        field("Accent colour", h("input", { type: "color", value: b.accent || BRAND_DEFAULTS.accent, oninput: e => upd("accent", e.target.value) }))),
      h("div", { id: "bd-prev", class: "brand-prev" }),
      h("label", { class: "chk" }, h("input", { type: "checkbox", checked: !!b.is_default, onchange: e => { work.forEach(x => (x.is_default = false)); b.is_default = e.target.checked; fillPick(); } }),
        " Use this brand for new and imported projects"),
      h("div", { class: "btns" },
        b.logo ? h("button", { type: "button", onclick: () => { b.logo = null; b.logo_w = b.logo_h = 0; drawEditor(); } }, "Remove logo") : null,
        h("button", { type: "button", class: "danger", onclick: () => { if (!b._fromProject) removed.set(b.id, b.name || "Unnamed brand"); work.splice(work.indexOf(b), 1); cur = ""; fillPick(); drawEditor(); } }, "Delete brand")));
    preview();
  };
  pick.onchange = () => { cur = pick.value; drawEditor(); };
  fillPick();
  modal({
    title: "Branding", wide: true,
    body: el => { el.append(
      h("p", { class: "hint" }, "Your brands are kept in this browser, so you can switch a project between them at any time. The project keeps a copy of its brand, so the logo travels with the project file. The brand is used in the app bar, the page layout title block, image blocks set to the brand logo, and video titles, intro and outro."),
      h("div", { class: "row2" }, field("Brand for this project", pick),
        h("div", { class: "btns", style: "align-self:end" }, h("button", { type: "button", onclick: () => { const b = { ...BRAND_DEFAULTS, id: uid("br_"), name: "New brand" }; work.push(b); cur = b.id; fillPick(); drawEditor(); } }, "New brand…"))),
      editor); drawEditor(); },
    buttons: [{ label: "Cancel" }, { label: "Apply", primary: true, onClick: async ({ close }) => {
      // brands are shared by every project in this browser, so removing one is checked first
      if (removed.size) {
        const names = [...removed.values()].map(n => `"${n}"`), list = names.length > 1 ? names.slice(0, -1).join(", ") + " and " + names.at(-1) : names[0];
        if (!(await confirmBox(removed.size > 1 ? "Remove brands" : "Remove brand", `Remove ${list} from this browser? Other projects keep their own copy.`, "Remove"))) return;
      }
      removed.forEach((n, id) => deleteBrand(id));
      let chosen = null;
      for (const b of work) { const { _fromProject, ...rec } = b; const saved = saveBrand(rec); if (b.id === cur) chosen = saved; }
      app.commit("Branding"); p.brand = projectCopy(chosen); app.changed(); close();
    } }],
  });
}

// ------------------------------------------------------------------ corridor view settings
export function corridorSettings(app) {
  const p = app.p, cor = p.view.corridor, names = Object.fromEntries(p.styles.map(s => [s.code, s.name || s.code]));
  const cols = Object.fromEntries(p.styles.map(s => [s.code, s.colour]));
  const used = [...new Set(corridorLanes(p, { withHidden: true }).flatMap(l => l.styles))];
  const tbody = h("tbody");
  const row = (code, lane, show) => {
    const nm = names[code] || code;
    const tr = h("tr", { "data-code": code },
      h("td", {}, h("button", { type: "button", title: "Move up", "aria-label": `Move ${nm} up`, onclick: e => { if (tr.previousElementSibling) { tr.parentNode.insertBefore(tr, tr.previousElementSibling); e.currentTarget.focus(); } } }, "▲"),
        h("button", { type: "button", title: "Move down", "aria-label": `Move ${nm} down`, onclick: e => { if (tr.nextElementSibling) { tr.parentNode.insertBefore(tr.nextElementSibling, tr); e.currentTarget.focus(); } } }, "▼")),
      h("td", {}, h("span", { class: "sw", style: `background:${cols[code] || "#5D6B70"}` }), nm),
      h("td", {}, h("input", { type: "text", class: "ln", value: lane, title: "Styles with the same lane name share one lane", "aria-label": `Lane for ${nm}` })),
      h("td", {}, h("input", { type: "checkbox", class: "sh", checked: show, title: "Show this lane", "aria-label": `Show ${nm}` })));
    return tr;
  };
  const fill = lanes => { tbody.innerHTML = ""; lanes.forEach(l => l.styles.forEach(c => tbody.append(row(c, l.label, !l.hidden)))); };
  fill(corridorLanes(p, { withHidden: true }));
  const stageRow = k => {
    const sg = (cor.stages || [])[k] || {};
    const s = sel(`cs-st${k}`, [["", "— none —"], ...used.map(c => [c, names[c] || c])], sg.style || "");
    s.setAttribute("aria-label", `Stage ${k + 1} style`);
    return h("tr", {}, h("td", {}, `Stage ${k + 1}`), h("td", {}, s),
      h("td", {}, inp(`cs-lb${k}`, sg.label || "", { type: "text", placeholder: "e.g. Sleepers in", "aria-label": `Stage ${k + 1} label` })),
      h("td", {}, inp(`cs-co${k}`, sg.colour || STAGE_COLOURS[k], { type: "color", "aria-label": `Stage ${k + 1} colour` })));
  };
  modal({
    title: "Corridor view settings", wide: true,
    body: el => el.append(
      h("p", { class: "hint" }, "During playback the corridor view shows each crew moving along its lane by chainage, above the chart. Give styles the same lane name to put them in one crew lane; untick a lane to hide it."),
      h("table", { class: "lanes-tbl" }, h("thead", {}, h("tr", {}, h("th", {}, ""), h("th", {}, "Style"), h("th", {}, "Lane"), h("th", {}, "Show"))), tbody),
      h("div", { class: "btns" }, h("button", { type: "button", onclick: () => fill(corridorLanes({ ...p, view: { ...p.view, corridor: { ...cor, lanes: null } } }, { withHidden: true })) }, "One lane per style")),
      h("h3", {}, "Track state"),
      h("p", { class: "hint" }, "Up to three stages paint the track line as their work is completed, in this order (a later stage paints over an earlier one), with a length-complete counter for each."),
      h("table", { class: "lanes-tbl" }, h("tbody", {}, stageRow(0), stageRow(1), stageRow(2))),
      h("div", { class: "row2" },
        field("Look-ahead (days)", inp("cs-look", cor.lookahead_days ?? 21, { type: "number", min: 0, max: 365, step: 1 }), "Work starting within this many days shows as a dashed line."),
        field("Lane height (px)", inp("cs-lh", cor.lane_height ?? 30, { type: "number", min: 14, max: 80, step: 1 }))),
      h("label", { class: "chk" }, h("input", { type: "checkbox", id: "cs-tags", checked: cor.show_tags !== false }), " Show crew tags (activity code)"),
      h("label", { class: "chk" }, h("input", { type: "checkbox", id: "cs-pause", checked: !!p.view.pause_on_shutdowns }),
        " Pause crews during stand-downs (shutdown time markers that cover the activity's chainage). Finish dates do not change; the chart's work fronts pause too.")),
    buttons: [{ label: "Cancel" }, { label: "Apply", primary: true, onClick: ({ close, dlg }) => {
      const groups = [], byName = {};
      $$("tr[data-code]", dlg).forEach(tr => {
        const code = tr.dataset.code, lane = $(".ln", tr).value.trim() || names[code] || code, show = $(".sh", tr).checked;
        if (!show) { groups.push({ label: lane, styles: [code], hidden: true }); return; }
        const k = lane.toLowerCase();
        if (!byName[k]) groups.push((byName[k] = { label: lane, styles: [] }));
        byName[k].styles.push(code);
      });
      app.commit();
      const c = p.view.corridor;
      c.lanes = groups;
      c.stages = [0, 1, 2].map(k => ({ style: val(dlg, `cs-st${k}`), label: val(dlg, `cs-lb${k}`).trim(), colour: val(dlg, `cs-co${k}`) }))
        .filter(s => s.style).map(s => ({ ...s, label: s.label || names[s.style] || s.style }));
      c.lookahead_days = Math.max(0, +val(dlg, "cs-look") || 0);
      c.lane_height = Math.min(80, Math.max(14, +val(dlg, "cs-lh") || 30));
      c.show_tags = $("#cs-tags", dlg).checked;
      p.view.pause_on_shutdowns = $("#cs-pause", dlg).checked;
      app.changed(); close();
    } }],
  });
}

// ------------------------------------------------------------------ images
export function readImage(file) {
  return new Promise((res, rej) => {
    if (!file) return rej(new Error("Choose an image file first."));
    if (!/^image\/(png|jpeg|gif|webp|svg\+xml)$/.test(file.type)) return rej(new Error("Choose a PNG, JPG, GIF, WebP or SVG image."));
    const fr = new FileReader();
    fr.onerror = () => rej(new Error("Could not read that file."));
    fr.onload = () => { const img = new Image(); img.onload = () => res({ data: fr.result, nat_w: img.naturalWidth || 1000, nat_h: img.naturalHeight || 200, name: file.name });
      img.onerror = () => rej(new Error("That file is not an image this browser can show.")); img.src = fr.result; };
    fr.readAsDataURL(file);
  });
}

export function headerImage(app) {
  const p = app.p, c = p.chainage, cur = p.header_image || {};
  let picked = cur.data ? { data: cur.data, nat_w: cur.nat_w, nat_h: cur.nat_h, name: cur.name } : null;
  modal({
    title: "Header image", wide: true,
    body: el => {
      const prev = h("div", { class: "img-prev" }, picked ? h("img", { src: picked.data, alt: "Current header image" }) : h("p", { class: "hint" }, "No image yet."));
      el.append(
        h("p", { class: "hint" }, "The image sits above the section bands and is stretched between the two chainages you give, so a straight-line or network diagram lines up with the chart. It prints, and goes into TurboChart exports as the top image."),
        field("Image file", h("input", { type: "file", id: "hi-file", accept: "image/png,image/jpeg,image/gif,image/webp,image/svg+xml",
          onchange: async e => { try { picked = await readImage(e.target.files[0]); prev.innerHTML = ""; prev.append(h("img", { src: picked.data, alt: "Chosen header image" }), h("p", { class: "hint" }, `${picked.nat_w} × ${picked.nat_h} px`)); } catch (err) { prev.innerHTML = ""; prev.append(h("p", { class: "msg err" }, err.message)); } } })),
        prev,
        h("div", { class: "cols" },
          h("fieldset", {}, h("legend", {}, "Placement"),
            field("Stretch across", sel("hi-fit", [["chainage", "Between these chainages"], ["full", "The full chart width"]], cur.fit || "chainage")),
            h("div", { class: "row2" },
              field(`Left edge (${chIsStation(p) ? "station" : c.unit})`, inp("hi-c0", mToCh(p, cur.ch_start_m ?? c.start_m), chIsStation(p) ? { type: "text" } : { type: "number", step: "any" })),
              field(`Right edge (${chIsStation(p) ? "station" : c.unit})`, inp("hi-c1", mToCh(p, cur.ch_end_m ?? c.end_m), chIsStation(p) ? { type: "text" } : { type: "number", step: "any" }))),
            h("small", { class: "hint" }, "Use the chainages that the image's own left and right edges represent.")),
          h("fieldset", {}, h("legend", {}, "Size and look"),
            field("Height (px on screen)", inp("hi-h", cur.height_px || "", { type: "number", min: 10, placeholder: "automatic, keeps proportions" })),
            field("Opacity", inp("hi-op", cur.opacity ?? 1, { type: "number", step: "0.05", min: 0.05, max: 1 })),
            h("label", { class: "chk" }, h("input", { type: "checkbox", id: "hi-ratio", checked: !!cur.keep_ratio }), " Never distort the image (fit inside the box)"),
            h("label", { class: "chk" }, h("input", { type: "checkbox", id: "hi-show", checked: cur.show !== false }), " Show the image"))));
    },
    buttons: [
      { label: "Remove image", danger: true, onClick: ({ close }) => { app.commit(); p.header_image = null; close(); app.changed(); } },
      { label: "Cancel" },
      { label: "Apply", primary: true, onClick: ({ close, setMsg, dlg }) => {
        if (!picked) return setMsg("Choose an image file first.", "err");
        const c0 = chToM(p, val(dlg, "hi-c0")), c1 = chToM(p, val(dlg, "hi-c1"));
        if (val(dlg, "hi-fit") === "chainage" && (c0 == null || c1 == null || c0 === c1)) return setMsg("Give two different chainages for the image edges.", "err");
        app.commit();
        p.header_image = { ...picked, fit: val(dlg, "hi-fit"), ch_start_m: c0, ch_end_m: c1, height_px: parseFloat(val(dlg, "hi-h")) || null,
          opacity: Math.min(1, Math.max(0.05, parseFloat(val(dlg, "hi-op")) || 1)), keep_ratio: chk(dlg, "hi-ratio"), show: chk(dlg, "hi-show") };
        close(); app.changed();
      } }],
  });
}
