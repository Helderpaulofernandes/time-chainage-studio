// Automated checks for the browser app's core (no browser needed). Run from the repo root:  node --test tests/
// Uses made-up data only.
import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../web/js/core/model.js";
import * as X from "../web/js/core/xer.js";
import * as T from "../web/js/core/tchart.js";
import * as MSP from "../web/js/core/mspdi.js";
import * as R from "../web/js/render.js";
import * as U from "../web/js/util.js";
import * as E from "../web/js/extras.js";

// a small rail project with linked line activities
function project(n = 40) {
  const p = M.newProject("Test", "rail", 0, 20000, "2027-01-01", "2028-06-30", "km");
  const ds = p.datasets[0].id, codes = p.styles.map(s => s.code);
  for (let i = 0; i < n; i++) {
    const s = Date.UTC(2027, 0, 4) + i * 7 * 864e5, c0 = (i * 450) % 19000;
    const a = M.makeActivity(ds, "A" + (1000 + i * 10), "Activity " + i, M.fmtT(s), M.fmtT(s + (5 + (i % 9)) * 864e5), c0, c0 + 800, codes[i % codes.length]);
    if (i) a.links = [{ code: "A" + (1000 + (i - 1) * 10), type: i % 3 ? "FS" : "SS", lag_days: i % 4 }];
    p.activities.push(a);
  }
  return M.normalise(p);
}

test("a crafted project file cannot inject markup into the chart", () => {
  const p = project(3);
  p.styles[0].colour = '"/><image href="x" onerror="alert(1)';
  p.locations.push({ id: 'x" onclick="alert(2)', name: "<b>Loc</b>", ch_m: 100, type: p.location_types[0].id, label: true, colour: '"><script>alert(3)</script>' });
  p.header_image = { data: 'x" onload="alert(4)', show: true, fit: "full" };
  p.activities[0].id = 'a" onmouseover="alert(5)';
  p.styles[1].fill_pattern = '"><script>';
  M.normalise(p);
  const svg = R.renderChart(p, { width: 1200, interactive: true }).svg;
  for (const bad of ["onerror=", "onclick=", "onload=", "onmouseover=", "<script", "<b>Loc"]) assert.ok(!svg.includes(bad), `found ${bad}`);
  assert.equal(p.styles[0].colour, "#1F6E8C");
  assert.equal(p.header_image, null);
});

test("sanitising keeps good values", () => {
  const p = project(2);
  p.styles[0].colour = "#abc"; p.styles[0].fill_colour = "#112233"; p.notes = [{ id: "n_1", text: "Hi", ch_m: "1200", at: "2027-02-01T00:00", colour: "#00FF00" }];
  M.normalise(p);
  assert.equal(p.styles[0].colour, "#aabbcc"); assert.equal(p.styles[0].fill_colour, "#112233");
  assert.equal(p.notes[0].ch_m, 1200); assert.equal(p.notes[0].colour, "#00FF00");
});

test("chart geometry: X and its inverse agree, with breaks and reversed chainage", () => {
  for (const reverse of [false, true]) {
    const p = project(5); p.chainage.reverse = reverse; p.chainage.breaks = [{ from_m: 5000, to_m: 9000 }, { from_m: 14000, to_m: 15000 }];
    const G = R.geometry(p, { width: 1400 });
    for (const m of [0, 1234, 4999, 9000, 12000, 15000, 19999]) assert.ok(Math.abs(G.Xi(G.X(m)) - m) < 0.01, `m=${m} reverse=${reverse}`);
    assert.ok(Math.abs(G.X(9000) - G.X(5000)) < 25, "a break is squeezed to a narrow gap");
  }
});

test("chainage equations: shown, typed and stored values agree", () => {
  const p = project(1); p.chainage.equations = [{ at_m: 6000, value_m: 6500 }];
  assert.equal(U.chFmt(p, 7000), "7.500");
  assert.equal(U.mToCh(p, 7000), 7.5);
  assert.equal(U.chToM(p, "7.5"), 7000);
  assert.equal(U.chToM(p, "5"), 5000);
  assert.equal(U.chToM(p, "7.5", true), 7500);
});

test("XER: export and re-import keeps activities, chainage and logic links", () => {
  const p = project(), bytes = X.write(p, p.datasets[0].id), x = X.parse(bytes);
  const q = M.newProject("Back"), m = { ...X.suggestMapping(X.describe(x)), skip_without_chainage: false };
  const r = X.applyMapping(x, m, q, q.datasets[0].id);
  assert.equal(r.activities.length, p.activities.length);
  const links = a => a.reduce((n, b) => n + (b.links || []).length, 0);
  assert.equal(links(r.activities), links(p.activities));
  const a0 = p.activities[5], b0 = r.activities.find(a => a.code === a0.code);
  assert.ok(Math.abs(b0.ch0_m - a0.ch0_m) < 0.02 && Math.abs(b0.ch1_m - a0.ch1_m) < 0.02);
  assert.equal(b0.start, a0.start);
});

test("P6 sync keeps what was set in the app (crew, line, side column, tapered finish)", () => {
  const p = project(), ds = p.datasets[0].id, x = X.parse(X.write(p, ds));
  const m = { ...X.suggestMapping(X.describe(x)), skip_without_chainage: false };
  const q = M.newProject("Synced"); q.datasets[0].id = ds; q.view.main_dataset = ds;
  q.activities = X.applyMapping(x, m, q, ds).activities;
  const a = q.activities[3]; Object.assign(a, { crew: "Crew B", track: "Up", col: "col_1", fin_ch0_m: 1, fin_ch1_m: 2 });
  X.sync(q, x, m, ds);
  const b = q.activities.find(z => z.code === a.code);
  assert.deepEqual([b.crew, b.track, b.col, b.fin_ch0_m, b.fin_ch1_m], ["Crew B", "Up", "col_1", 1, 2]);
});

test("TurboChart: export and re-import keeps the view, fill colours and saved views, quickly", () => {
  const p = project(2000);
  p.styles[0].kind = "block"; p.styles[0].fill_colour = "#EDF3F8";
  p.views = [{ id: "v_1", name: "Close-up", ch_from: 2000, ch_to: 6000, t_from: "2027-03-01", t_to: "2027-09-01", hidden_styles: [p.styles[2].code], orientation: "down" }];
  const t0 = performance.now(), txt = T.exportTchart(p), ms = performance.now() - t0;
  assert.ok(ms < 1500, `export took ${Math.round(ms)} ms`);
  const q = M.normalise(T.importTchart(txt));
  assert.equal(q.activities.length, 2000);
  assert.equal(q.styles.find(s => s.code === p.styles[0].code).fill_colour, "#EDF3F8");
  const v = q.views.find(x => x.name === "Close-up");
  assert.ok(v && v.ch_from === 2000 && v.ch_to === 6000 && v.hidden_styles.includes(p.styles[2].code));
});

test("MS Project: styles from task names, cut and fill kinds, links with lag", () => {
  const d = { name: "t", fields: [], tasks: [
    { uid: "1", id: "1", name: "Zone 1 - Excavate cut to fill", level: 2, path: ["Zone 1"], start: "2026-03-02T08:00:00", finish: "2026-04-10T17:00:00", milestone: false, summary: false, ext: { s: "0", e: "4000" }, preds: [] },
    { uid: "2", id: "2", name: "Zone 1 - Haul fill", level: 2, path: ["Zone 1"], start: "2026-04-13T08:00:00", finish: "2026-05-22T17:00:00", milestone: false, summary: false, ext: { s: "4000", e: "9000" }, preds: [{ uid: "1", type: "FS", lag_days: 1 }] }] };
  const p = M.newProject("m", "road", 0, 13000, null, null, "ft");
  const r = MSP.toActivities(d, { ch_start: "s", ch_end: "e", ch_unit: "ft", style: "rules", rules: "excavate cut = CUT\nhaul fill = FILL" }, p, "ds");
  assert.deepEqual(r.new_styles.map(s => s.code + ":" + s.kind), ["CUT:cut", "FILL:fill"]);
  assert.deepEqual(r.activities[1].links, [{ code: "1", type: "FS", lag_days: 1 }]);
  assert.equal(r.activities[0].finish, "2026-04-11T00:00");
});

test("the chart draws every layer without broken numbers", () => {
  const p = project(60), acts = p.activities;
  p.styles[0].kind = "taper"; p.styles[1].kind = "cut"; p.styles[1].fill_pattern = "crosshatch"; p.styles[2].marks = "arrow";
  p.chainage.breaks = [{ from_m: 8000, to_m: 9000 }]; p.chainage.equations = [{ at_m: 12000, value_m: 12500 }]; p.chainage.repeat_days = 90;
  p.time.month_side = "both"; p.time.period_labels = "years";
  p.side_cols = [{ id: "c1", name: "Design", side: "left", width: 80 }]; acts[0].col = "c1";
  p.notes = [{ id: "n1", text: "Note", ch_m: 3000, at: acts[4].start, angle: 10 }];
  p.hauls = [{ id: "h1", from0_m: 1000, from1_m: 2000, to0_m: 5000, to1_m: 6000, at: acts[6].start, label: "Haul" }];
  p.progress_lines = [{ id: "pl", name: "As built", points: [[acts[0].start, 0], [acts[3].start, 900]] }];
  p.bands = [{ id: "b1", kind: "profile", position: "above", data: "0,10,11\n5,14,12\n10,9,10" }, { id: "b2", kind: "extents", position: "below", data: "P1,0,8\nP2,9,20" },
    { id: "b3", kind: "quantities", position: "below", data: "from,to,Cut\n0,5,1000\n5,10,2000" }, { id: "b4", kind: "plan", position: "above" }, { id: "b5", kind: "strip", position: "below", data: "0,10,Plain" }];
  p.resources = { panel: { show: true, table: true }, series: [{ id: "r", name: "Labour", colour: "#ED7D31", values: { "2027-01-04": 300, "2027-01-11": 200 } }] };
  p.view.show_links = true; p.view.show_crews = true; acts.forEach(a => (a.crew = "A"));
  M.normalise(p);
  const svg = R.renderChart(p, { width: 1500, interactive: true }).svg;
  assert.ok(!/NaN|undefined|Infinity/.test(svg), "no NaN / undefined / Infinity in the drawing");
  assert.ok(svg.includes("Design") && svg.includes("Haul") && svg.includes("As built"));
});

test("MS Project update matches tasks by unique ID and keeps what was set in the app", () => {
  const task = (uid, id, name, s, f) => ({ uid, id, name, level: 1, path: [], start: s, finish: f, milestone: false, summary: false, ext: { s: "0", e: "1000" }, preds: [] });
  const m = { ch_start: "s", ch_end: "e", ch_unit: "m", style: "rules", rules: "dig = CUT" };
  const p = M.newProject("m"), ds = p.datasets[0].id;
  p.activities = MSP.toActivities({ tasks: [task("7", "1", "Dig", "2026-03-02T08:00", "2026-03-10T17:00"), task("8", "2", "Lay", "2026-03-11T08:00", "2026-03-20T17:00")] }, m, p, ds).activities;
  p.activities[0].crew = "Crew 1"; p.activities[0].label = { show: false };
  // a task inserted at the top renumbers the IDs; the second task is gone; the first moved a day
  const r = MSP.sync(p, { tasks: [task("9", "1", "New", "2026-03-01T08:00", "2026-03-02T17:00"), task("7", "2", "Dig", "2026-03-03T08:00", "2026-03-10T17:00")] }, m, ds);
  assert.deepEqual([r.added.length, r.changed.length, r.removed.length], [1, 1, 1]);
  const dig = p.activities.find(a => a.ms.uid === "7");
  assert.deepEqual([dig.code, dig.start, dig.crew, dig.label.show], ["2", "2026-03-03T08:00", "Crew 1", false]);
});

test("showing a saved view crops the screen only; the project keeps its chainage and dates", () => {
  const p = project(20), c0 = { ...p.chainage }, t0 = { ...p.time };
  const v = { id: "v_close", name: "Bridge close-up", ch_from: 2000, ch_to: 6000, t_from: "2027-03-01", t_to: "2027-09-01", hidden_styles: [p.styles[1].code], orientation: "down", ppd: 6 };
  p.views = [v];
  M.showView(p, v);
  assert.deepEqual([p.chainage.start_m, p.chainage.end_m, p.time.start, p.time.finish], [c0.start_m, c0.end_m, t0.start, t0.finish]);
  assert.ok(M.isCropped(p));
  assert.equal(p.view.current_view, "v_close");
  const s = M.onScreen(p);
  assert.deepEqual([s.chainage.start_m, s.chainage.end_m, s.time.start, s.time.finish], [2000, 6000, "2027-03-01", "2027-09-01"]);
  assert.equal(s.activities, p.activities, "the screen copy shares the project's activities");
  // a view saved from the screen matches what is shown
  const nv = M.viewFromScreen(p, "Again", 6);
  assert.deepEqual([nv.ch_from, nv.ch_to, nv.t_from, nv.t_to, nv.ppd], [2000, 6000, "2027-03-01", "2027-09-01", 6]);
  // back to the whole project
  M.showView(p, null);
  assert.equal(M.isCropped(p), false);
  assert.equal(M.onScreen(p).chainage.start_m, c0.start_m);
  // the chart draws the window
  M.showView(p, v);
  const G = R.geometry(M.onScreen(p), { width: 1200 });
  assert.ok(Math.abs(G.Xi(G.L) - 2000) < 1 && Math.abs(G.Xi(G.R) - 6000) < 1);
});

test("the screen window is checked when a file is opened, and older files still open", () => {
  const p = project(2);
  delete p.view.window; delete p.view.current_view;
  M.normalise(p);
  assert.equal(p.view.window, null);
  const q = project(2);
  q.view.window = { ch_from: "x", ch_to: 5, t_from: '"><script>', t_to: "2027-05-01", orientation: "sideways" };
  M.normalise(q);
  assert.equal(q.view.window, null);
  const r = project(2);
  r.view.window = { ch_from: 100, ch_to: 900, t_from: "2027-02-01", t_to: "2027-01-01" };
  M.normalise(r);
  assert.deepEqual(r.view.window, { ch_from: 100, ch_to: 900, t_from: null, t_to: null, orientation: null });
});

test("TurboChart: the active chart becomes the screen window, not the project's extents", () => {
  const p = project(50), whole = [p.chainage.start_m, p.chainage.end_m];
  const v = { id: "v_1", name: "Close-up", ch_from: 2000, ch_to: 6000, t_from: "2027-03-01", t_to: "2027-09-01", hidden_styles: [], orientation: "down" };
  p.views = [v]; M.showView(p, v);
  const q = M.normalise(T.importTchart(T.exportTchart(p)));
  assert.deepEqual([q.chainage.start_m, q.chainage.end_m], whole);
  assert.ok(M.isCropped(q));
  const s = M.onScreen(q); // (TurboChart end dates are exclusive, so the finish may come back a day later)
  assert.deepEqual([s.chainage.start_m, s.chainage.end_m, s.time.start], [2000, 6000, "2027-03-01"]);
  assert.ok(s.time.finish >= "2027-09-01" && s.time.finish <= "2027-09-02");
  assert.ok(q.views.some(x => x.name === "Whole project"));
});

test("preset styles read on white paper, avoid the overlay red and differ for colour-blind viewers", () => {
  assert.ok(M.contrastRatio("#FFC000") < 2 && M.contrastRatio("#18262B") > 12);
  for (const d of ["rail", "road", "tunnel"]) {
    const p = M.newProject("C", d);
    for (const s of p.styles) assert.ok(M.contrastRatio(s.colour) >= M.MIN_CONTRAST, `${d} ${s.code} ${s.colour} is too pale`);
    assert.deepEqual(M.styleClashes(p.styles), [], `${d} presets clash`);
  }
  for (const c of [...M.STYLE_PALETTE]) { assert.ok(M.contrastRatio(c) >= M.MIN_CONTRAST, c); assert.notEqual(c.toUpperCase(), M.OVERLAY); }
  // the old pair (re-railing red next to site green) looks alike to green-blind viewers when both are plain lines
  const a = M.makeStyle("RERAIL", "Re-railing", "line", "#C00000"), b = M.makeStyle("SITE", "Site", "line", "#548235");
  const cl = M.styleClashes([a, b]);
  assert.ok(cl.some(c => c.a === "RERAIL" && c.b === "SITE" && c.vision === "deutan"));
  assert.ok(cl.some(c => c.a === "RERAIL" && c.b == null), "red flagged against the overlay colour");
  b.dash = "dash"; assert.ok(!M.styleClashes([a, b]).some(c => c.b === "SITE"), "a different line type tells them apart");
});

test("labels are drawn in ink unless the style asks for its colour; older files open with the new settings", () => {
  const p = project(4), st = p.styles.find(s => s.code === p.activities[0].style);
  let svg = R.renderChart(p, { width: 1400 }).svg;
  const fillOf = s => (s.match(new RegExp(`<text class="tcl"[^>]*fill="(#[0-9A-Fa-f]{6})"[^>]*data-act="${p.activities[0].id}"`)) || [])[1];
  assert.equal(fillOf(svg), R.PAPER.ink);
  st.label.in_colour = true; svg = R.renderChart(p, { width: 1400 }).svg;
  assert.equal(fillOf(svg), st.colour);
  const old = project(2); delete old.view.compare_look; delete old.view.text_scale; delete old.styles[0].label.in_colour;
  old.view.text_scale = "9"; old.page.text_scale = "x"; old.activities[0].label = { dx: "12", dy: "abc" };
  M.normalise(old);
  assert.equal(old.view.compare_look, "dashed"); assert.equal(old.view.text_scale, 1.5); assert.equal(old.page.text_scale, 1);
  assert.equal(old.styles[0].label.in_colour, false); assert.deepEqual(old.activities[0].label, { dx: 12 });
});

test("the comparison data set is drawn in style colours, dashed, and named in the legend", () => {
  const p = project(6), base = { id: "ds_base", name: "Baseline (Rev B)", source: "copy" };
  p.datasets.push(base);
  p.activities.slice().forEach(a => p.activities.push({ ...a, id: a.id + "b", dataset: base.id }));
  p.view.compare_dataset = base.id;
  const st = p.styles.find(s => s.code === p.activities[0].style);
  let svg = R.renderChart(p, { width: 1400 }).svg;
  const cmp = svg.match(/<g class="cmp"[\s\S]*?<\/g>/g) || [];
  assert.ok(cmp.length && cmp.some(g => g.includes(`stroke="${st.colour}"`) && g.includes('stroke-dasharray="4 3"')));
  assert.ok(R.renderLegend(p).svg.includes("Dashed = Baseline (Rev B)"));
  p.view.compare_look = "grey"; svg = R.renderChart(p, { width: 1400 }).svg;
  assert.ok((svg.match(/<g class="cmp"[\s\S]*?<\/g>/g) || []).every(g => !g.includes(`stroke="${st.colour}"`)));
  assert.ok(R.renderLegend(p).svg.includes("Grey = Baseline (Rev B)"));
});

test("no chart text is smaller than the minimum, and the text size scales it", () => {
  const p = project(30);
  p.sections = [{ id: "s1", name: "North", from_m: 0, to_m: 9000 }];
  p.locations = [{ id: "l1", name: "Station", ch_m: 4000, type: p.location_types[0].id, label: true }];
  p.bands = [{ id: "b3", kind: "quantities", position: "below", data: "from,to,Cut\n0,5,1000\n5,10,2000" }];
  p.side_cols = [{ id: "c1", name: "Design", side: "left", width: 80 }]; p.activities[0].col = "c1";
  p.resources = { panel: { show: true, table: true }, series: [{ id: "r", name: "Labour", colour: "#0072B2", values: { "2027-01-04": 300 } }] };
  const sizes = svg => [...svg.matchAll(/font-size="([\d.]+)"/g)].map(m => +m[1]);
  const small = R.renderChart(p, { width: 900, height: 600, compact: true }).svg;
  assert.ok(Math.min(...sizes(small)) >= M.MIN_TEXT, "compact chart text at least " + M.MIN_TEXT);
  const big = R.renderChart(p, { width: 900, height: 600, compact: true, textScale: 1.5 });
  assert.ok(big.G.fs > R.geometry(p, { width: 900, height: 600, compact: true }).fs);
  assert.ok(Math.max(...sizes(big.svg)) > Math.max(...sizes(small)));
  assert.equal(M.textPx(5), M.MIN_TEXT); assert.equal(M.textPx(10, 1.5), 15); assert.equal(M.textScale(3), 1.5);
});

test("labels are moved apart so they do not overlap, and a dragged label keeps its place", () => {
  const sq = (x, y, w = 10) => [[x, y], [x + w, y], [x + w, y + w], [x, y + w]];
  assert.ok(R.boxesOverlap(sq(0, 0), sq(5, 5)) && !R.boxesOverlap(sq(0, 0), sq(11, 0)));
  assert.ok(!R.boxesOverlap(R.labelBox(0, 0, 45, "start", 0, 40, 10), R.labelBox(30, 0, 45, "start", 0, 40, 10)), "turned boxes side by side");
  // three crews on the same stretch at the same time: their labels would print over each other
  const p = project(0), ds = p.datasets[0].id;
  for (let i = 0; i < 3; i++) p.activities.push(M.makeActivity(ds, "C" + i, "Crew " + i + " work", "2027-02-01T00:00", "2027-03-01T00:00", 2000, 6000 + i * 10, "RESLEEPER"));
  M.normalise(p);
  const G = R.geometry(p, { width: 1400 }), S = R.styleMap(p), st = S.RESLEEPER;
  const items = p.activities.map(a => ({ a, g: { x0: G.X(a.ch0_m), x1: G.X(a.ch1_m), y0: G.Y(U.tms(a.start)), y1: G.Y(U.tms(a.finish)) }, st, lab: { ...st.label }, kind: "line", col: st.colour }));
  const boxesOf = svg => [...svg.matchAll(/transform="translate\(([-\d.]+),([-\d.]+)\) rotate\(([-\d.]+)\)" y="([-\d.]+)" text-anchor="(\w+)" font-size="([\d.]+)"[^>]*>([^<]*)</g)]
    .map(m => R.labelBox(+m[1], +m[2], +m[3], m[5], +m[4], m[7].length * m[6] * 0.55, +m[6]));
  const apart = boxesOf(R.labelsSvg(p, items, { declutter: true }));
  assert.equal(apart.length, 3);
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(!R.boxesOverlap(apart[i], apart[j]), `labels ${i} and ${j} overlap`);
  const piled = boxesOf(R.labelsSvg(p, items, { declutter: false }));
  assert.ok(R.boxesOverlap(piled[0], piled[1]), "without the declutter pass they do overlap");
  items[0].lab.dx = 40; items[0].lab.dy = -30;
  const moved = R.labelsSvg(p, items, { declutter: true });
  const x = (items[0].g.x0 + items[0].g.x1) / 2 + 40;
  assert.ok(moved.includes(`translate(${x.toFixed(1)},`), "the dragged label is drawn at its offset");
  assert.ok(moved.includes('class="leaders"'), "a label dragged well away gets a leader line");
});

test("several activities can be edited together; dates never change and locked chainage stays put", () => {
  const p = project(6), ds = p.datasets[0].id;
  p.datasets.push({ id: "opt", name: "Option B", source: "manual" });
  const [a, b, c] = p.activities;
  b.locked = true; b.p6 = { task_code: "B100" };
  const dates = p.activities.map(x => x.start + x.finish), ch = [a.ch0_m, b.ch0_m, c.ch0_m];
  let r = M.bulkEdit(p, [a.id, b.id], { style: "TAMP", crew: "Gang 1", track: "Up", label_show: false, footprint: true });
  assert.equal(r.changed, 2);
  assert.ok([a, b].every(x => x.style === "TAMP" && x.crew === "Gang 1" && x.track === "Up" && x.label.show === false && x.footprint.enabled === true));
  assert.notEqual(c.style, "TAMP");
  M.bulkEdit(p, [a.id], { style: "NO_SUCH_STYLE", dataset: "no_such_set" });
  assert.equal(a.style, "TAMP"); assert.equal(a.dataset, ds);
  // a move along the chainage: imported activities move too, unless their data set locks the chainage
  r = M.bulkEdit(p, [a.id, b.id, c.id], { shift_m: 250 });
  assert.deepEqual([a.ch0_m, b.ch0_m, c.ch0_m], ch.map(v => v + 250)); assert.equal(r.skipped, 0);
  p.datasets[0].lock_chainage = true;
  assert.ok(M.chainageLocked(p, b) && !M.chainageLocked(p, a));
  r = M.bulkEdit(p, [a.id, b.id], { shift_m: -250 });
  assert.equal(r.changed, 1); assert.equal(r.skipped, 1); assert.equal(b.ch0_m, ch[1] + 250); assert.equal(a.ch0_m, ch[0]);
  M.bulkEdit(p, [c.id], { dataset: "opt" }); assert.equal(c.dataset, "opt");
  assert.deepEqual(p.activities.map(x => x.start + x.finish), dates, "no dates changed");
  // older files open with the chainage unlocked; the setting is kept as true or false
  const old = JSON.parse(JSON.stringify(p)); delete old.datasets[0].lock_chainage; old.datasets[1].lock_chainage = "yes";
  M.normalise(old);
  assert.equal(old.datasets[0].lock_chainage, false); assert.equal(old.datasets[1].lock_chainage, true);
});

test("a box on the chart picks the activities fully inside it", () => {
  const p = project(0), ds = p.datasets[0].id;
  const inside = M.makeActivity(ds, "IN", "Inside", "2027-03-01T00:00", "2027-03-20T00:00", 4000, 5000, "RESLEEPER");
  const half = M.makeActivity(ds, "HALF", "Half in", "2027-03-05T00:00", "2027-06-01T00:00", 4200, 4800, "RESLEEPER");
  const out = M.makeActivity(ds, "OUT", "Outside", "2027-09-01T00:00", "2027-09-20T00:00", 12000, 13000, "RESLEEPER");
  p.activities.push(inside, half, out); M.normalise(p);
  const G = R.renderChart(p, { width: 1400, interactive: true }).G, Yd = d => G.Y(U.tms(d));
  const box = { x0: G.X(3500), y0: Yd("2027-02-20T00:00"), x1: G.X(5500), y1: Yd("2027-04-01T00:00") };
  assert.deepEqual(E.actsInBox(p, G, p.activities, box), [inside.id]);
  assert.deepEqual(E.actsInBox(p, G, p.activities, { x0: box.x1, y0: box.y1, x1: box.x0, y1: box.y0 }), [inside.id], "any corner order");
  // picked activities are highlighted on the screen chart; imported ones get a sideways-only cursor
  half.locked = true;
  const svg = R.renderChart(p, { width: 1400, interactive: true, picked: new Set([inside.id, out.id]) }).svg;
  assert.ok(svg.includes(`data-act="${half.id}" class="act locked"`));
  assert.equal((svg.match(new RegExp(R.PAPER.sel, "g")) || []).length >= 2, true);
});

test("hover details cover every object, and the cursor shows the hour only when zoomed in", () => {
  const p = project(2), a = p.activities[0];
  a.qty = 1200; a.qty_unit = "m"; a.rate = 300; a.rate_unit = "m/day";
  let t = E.hoverInfo(p, "act", a);
  assert.equal(t.title, `${a.code} ${a.name}`); assert.equal(t.tag, "Manual");
  const all = t.lines.join(" | ");
  assert.ok(/days?/.test(all) && all.includes("Quantity 1,200 m") && all.includes("Rate 300 m/day") && all.includes("Data set: Main"), all);
  a.locked = true; a.p6 = { task_code: "X10" };
  assert.equal(E.hoverInfo(p, "act", a).tag, "From P6 (X10) · dates locked");
  a.ms = { uid: 3 }; assert.match(E.hoverInfo(p, "act", a).tag, /Microsoft Project/);
  const lt = p.location_types[0];
  assert.equal(E.hoverInfo(p, "loc", { name: "Loop 3", ch_m: 1500, to_m: 2100, type: lt.id }).lines[1], lt.name);
  assert.match(E.hoverInfo(p, "mk", { label: "Shutdown", kind: "shutdown", start: "2027-12-20T00:00", finish: "2028-01-05T00:00", ch0_m: null, ch1_m: null }).lines.join(" "), /Stand-down.*Whole line/);
  assert.equal(E.hoverInfo(p, "note", { text: "Ask about access", ch_m: 100, at: "2027-02-01T00:00" }).lines[0], "Ask about access");
  assert.match(E.hoverInfo(p, "haul", { label: "Haul 5,000 m3", from0_m: 0, from1_m: 500, to0_m: 3000, to1_m: 3500, at: "2027-02-01T00:00" }).lines[0], /^From /);
  const at = U.tms("2027-03-04T13:00");
  assert.ok(!/\d\d:00$/.test(E.cursorText(p, 2000, at, 2)), "no hour at a day-scale zoom");
  assert.ok(E.cursorText(p, 2000, at, 30).endsWith("13:00"));
});

test("Import programme: the file picker works out which import a file needs", () => {
  assert.equal(U.importKind("Prog.XER"), "xer");
  assert.equal(U.importKind("export.txt", "ERMHDR\t21.12"), "xer");
  assert.equal(U.importKind("plan.xml", "<?xml version=\"1.0\"?><Project xmlns=\"http://schemas.microsoft.com/project\">"), "msp");
  assert.equal(U.importKind("plan.mpp"), "mpp");
  assert.equal(U.importKind("rates.xlsx"), "excel");
  assert.equal(U.importKind("chart.tchart"), "tchart");
  assert.equal(U.importKind("old.json", JSON.stringify({ DataSets: [], Tasks: [] })), "tchart");
  assert.equal(U.importKind("job.tcs.json", JSON.stringify(project(2))), "json");
  assert.equal(U.importKind("notes.docx", "PK"), null);
});

test("every import says the same thing when it is done", () => {
  assert.equal(U.importedText(412, "Current"), "Imported 412 activities into Current.");
  assert.equal(U.importedText(1, ["Baseline"]), "Imported 1 activity into Baseline.");
  assert.equal(U.importedText(1200, ["A", "B", "C"]), "Imported 1,200 activities into 3 data sets.");
});

test("P6 mapping counts: how many activities each picker finds", () => {
  const p = project(), x = X.parse(X.write(p, p.datasets[0].id)), m = X.suggestMapping(X.describe(x));
  const c = X.mappingCounts(x, m);
  assert.equal(c.tasks, p.activities.length);
  assert.equal(c.ch_start, p.activities.length); assert.equal(c.ch_end, p.activities.length);
  assert.equal(c.count, X.applyMapping(x, m, { ...M.newProject("T"), styles: [] }, "d").activities.length);
  const none = X.mappingCounts(x, { ...m, ch_start: { source: "none" }, ch_end: { source: "none" } });
  assert.equal(none.chainage, 0); assert.equal(none.count, 0);
  const all = X.mappingCounts(x, { ...m, ch_start: { source: "none" }, ch_end: { source: "none" }, skip_without_chainage: false });
  assert.equal(all.count, p.activities.length);
});

test("keyboard on the chart: ] and [ step through the activities shown, in date order", () => {
  const p = project(5), ids = p.activities.map(a => a.id);
  assert.equal(E.stepAct(p, null, 1), ids[0]);
  assert.equal(E.stepAct(p, null, -1), ids[4]);
  assert.equal(E.stepAct(p, ids[1], 1), ids[2]);
  assert.equal(E.stepAct(p, ids[0], -1), ids[4], "wraps round");
  p.view.hidden_styles = [p.activities[2].style];
  assert.ok(!p.activities.filter(a => a.style === p.activities[2].style).some(a => a.id === E.stepAct(p, ids[1], 1)), "hidden styles are skipped");
  p.view.hidden_styles = [];
  p.activities.forEach(a => (a.dataset = "other"));
  assert.equal(E.stepAct(p, null, 1), null, "only the main data set");
});

test("keyboard on the chart: arrow keys move by the snap or a day, following the chart's direction", () => {
  const p = project(1);
  p.chainage.snap_m = 10;
  assert.deepEqual(E.nudgeFor(p, "ArrowRight"), { dm: 10 });
  assert.deepEqual(E.nudgeFor(p, "ArrowLeft", true), { dm: -100 });
  assert.deepEqual(E.nudgeFor(p, "ArrowDown"), { dt: 864e5 });
  assert.deepEqual(E.nudgeFor(p, "ArrowUp", true), { dt: -7 * 864e5 });
  p.chainage.reverse = true; p.time.orientation = "up";
  assert.deepEqual(E.nudgeFor(p, "ArrowRight"), { dm: -10 }, "a reversed chainage runs right to left");
  assert.deepEqual(E.nudgeFor(p, "ArrowDown"), { dt: -864e5 }, "time running up flips up and down");
  assert.equal(E.nudgeFor(p, "Enter"), null);
  p.chainage.snap_m = 0; p.chainage.start_m = 0; p.chainage.end_m = 20000;
  assert.equal(E.nudgeStep(p), 50, "no snap: a round step about 1/500 of the range");
});

test("keyboard on the chart: a saved view that flips time also flips the arrow keys", () => {
  const p = project(1);
  p.time.orientation = "down"; p.view.window = { orientation: "up" };
  assert.deepEqual(E.nudgeFor(p, "ArrowUp"), { dt: -864e5 }, "the project on its own runs down");
  assert.deepEqual(E.nudgeFor(M.onScreen(p), "ArrowUp"), { dt: 864e5 }, "on screen it runs up, so Up moves later");
});

test("arrow keys in lists, tabs and menus", () => {
  assert.equal(E.roveIndex("ArrowDown", 0, 3), 1);
  assert.equal(E.roveIndex("ArrowDown", 2, 3), 2, "lists stop at the end");
  assert.equal(E.roveIndex("ArrowDown", 2, 3, false, true), 0, "menus wrap");
  assert.equal(E.roveIndex("ArrowLeft", 0, 6, true, true), 5);
  assert.equal(E.roveIndex("ArrowRight", 1, 6, true), 2);
  assert.equal(E.roveIndex("ArrowRight", 1, 6), -1, "left and right do nothing in a list");
  assert.equal(E.roveIndex("Home", 4, 6), 0);
  assert.equal(E.roveIndex("End", 0, 6), 5);
  assert.equal(E.roveIndex("x", 0, 6), -1);
});

test("timescale presets, the status bar scale, and which axis is under the mouse", () => {
  assert.equal(E.timescaleOf(2), "months");
  assert.equal(E.timescaleOf(24), "days");
  assert.equal(E.timescaleOf(3.3), "custom");
  assert.equal(E.scaleText(6, 1.5), "Timescale: weeks (6 px a day) · Chainage zoom: 150%");
  assert.match(E.scaleText(3.25), /custom \(3\.3 px a day\)/);
  const p = project(3), G = R.geometry(p, { width: 1200 });
  const midY = G.top + G.GH / 2, midX = (G.L + G.R) / 2;
  assert.equal(E.axisAt(G, G.edgeL - 10, midY), "time");
  assert.equal(E.axisAt(G, midX, midY), null, "the grid is not an axis");
  assert.equal(E.axisAt(G, midX, G.top - 5), "chainage");
  assert.equal(E.axisAt(G, midX, G.top + G.GH + 10), "chainage");
  assert.equal(E.axisAt(null, 0, 0), null);
});

test("label fields: every field in the picker is filled in, and it goes in at the caret", () => {
  const p = project(1), a = p.activities[0];
  for (const [tok] of U.LABEL_FIELDS) assert.ok(!U.labelText(tok, a, p, "Style").includes("{"), `${tok} is filled in`);
  assert.deepEqual(U.insertToken("Rate", "{rate}", 4), { text: "Rate {rate}", caret: 11 });
  assert.deepEqual(U.insertToken("A B", "{code}", 2), { text: "A {code} B", caret: 9 });
  assert.equal(U.insertToken("", "{name}").text, "{name}");
});

test("text width falls back to an estimate when there is no browser", () => {
  assert.equal(U.textWidth("abcd", 10), 22);
  assert.equal(U.textWidth("", 10), 0);
});

test("sheets from starter templates: A1 client issue and A3 weekly, named apart, in the project's paper sizes", () => {
  const p = project(1);
  assert.ok(!("layouts" in p), "no separate layout list: sheets are p.page and p.sheets");
  M.addSheet(p, null, "a1");
  const a1 = p.page;
  assert.equal(a1.paper, "A1"); assert.equal(M.sheetList(p).find(s => s.active).name, "A1 client issue");
  assert.ok(a1.blocks.some(b => b.kind === "titleblock") && a1.blocks.some(b => b.kind === "legend") && a1.blocks.some(b => b.kind === "chart"));
  assert.equal(a1.text_scale, 1); assert.ok(a1.margins_mm);
  M.addSheet(p, null, "a1");
  assert.equal(M.sheetList(p).find(s => s.active).name, "A1 client issue (2)", "names are kept apart");
  M.addSheet(p, null, "weekly");
  assert.ok(p.page.blocks.some(b => b.kind === "calendar"));
  assert.deepEqual(M.sheetList(p).map(s => s.name), ["Sheet 1", "A1 client issue", "A1 client issue (2)", "A3 weekly"], "each new sheet goes after the one edited");
  // the default "+" is still a copy of the sheet being edited
  M.addSheet(p); assert.deepEqual(p.page.blocks.map(b => b.id), M.sheetList(p)[3].page.blocks.map(b => b.id));
  assert.notEqual(p.page.blocks, M.sheetList(p)[3].page.blocks, "a copy, not the same blocks");
  const back = M.normalise(JSON.parse(JSON.stringify(p)));
  assert.equal(M.sheetList(back).length, 5); assert.equal(M.sheetList(back)[1].page.paper, "A1");
  const ft = M.newProject("US", "road", 0, 5000, null, null, "ft");
  M.addSheet(ft, null, "a1"); assert.equal(ft.page.paper, "ANSI D");
  assert.equal(M.templateName("weekly", ft), "Ledger weekly");
});

test("every sheet's page settings are checked when a file is opened", () => {
  const p = project(1); M.addSheet(p, "Other"); M.switchSheet(p, "sh1");
  Object.assign(p.sheets[1].page, { paper: "B9", orientation: "sideways", text_scale: "big", margins_mm: { top: "a" }, blocks: [{ id: "b\"1", kind: "chart", x: "oops", y: 0, w: 1, h: 1 }] });
  delete p.page.text_scale;
  M.normalise(p);
  const l = p.sheets[1].page;
  assert.equal(l.paper, "A3"); assert.equal(l.orientation, "landscape");
  assert.equal(l.text_scale, 1); assert.equal(l.margins_mm.top, 10); assert.equal(l.blocks[0].id, "b_1"); assert.equal(l.blocks[0].x, 0.1);
  assert.equal(p.page.text_scale, 1, "older sheets get the chart text size");
});

test("new page blocks go in the next free space; blocks move with the keys", () => {
  assert.deepEqual(M.freeSpot([], 0.25, 0.15), { x: 0, y: 0, w: 0.25, h: 0.15 });
  const s = M.freeSpot([{ x: 0, y: 0, w: 0.5, h: 0.5 }], 0.25, 0.15);
  assert.deepEqual([s.x, s.y], [0.51, 0]);
  const full = M.freeSpot([{ x: 0, y: 0, w: 1, h: 0.9 }], 0.25, 0.15);
  assert.ok(full.y >= 0.91 && !full.overlap, "a smaller block fits in the strip left");
  const none = M.freeSpot([{ x: 0, y: 0, w: 1, h: 1 }], 0.25, 0.15);
  assert.equal(none.overlap, true);
  const b = { x: 0.5, y: 0.98, w: 0.2, h: 0.02 };
  assert.ok(M.nudgeBlock(b, 0.005, 0)); assert.equal(b.x, 0.505);
  assert.equal(M.nudgeBlock(b, 0, 0.05), false, "kept on the sheet");
  M.nudgeBlock(b, -1, 0); assert.equal(b.x, 0);
});

test("page text fills every field, and a chart block's saved view sets its stretch", async () => {
  const P = await import("../web/js/page.js"), p = project(1);
  p.brand = { name: "Acme" }; p.meta.subtitle = "";
  for (const [tok] of P.PAGE_FIELDS) assert.ok(!P.fillText(tok, p).includes("{"), `${tok} is filled in`);
  assert.equal(P.fillText("{company} {nope}", p), "Acme {nope}");
  p.views = [{ id: "v1", name: "North", ch_from: 1000, ch_to: 2000, t_from: "2027-02-01", t_to: "2027-05-01" }];
  const b = { kind: "chart", ch_from: 5000, ch_to: 9000, view_id: "v1" };
  const q = P.chartProject(p, b);
  assert.deepEqual([q.chainage.start_m, q.chainage.end_m], [1000, 2000], "the saved view wins over From and To");
  const r = P.chartProject(p, { ...b, view_id: null });
  assert.deepEqual([r.chainage.start_m, r.chainage.end_m], [5000, 9000]);
});

test("saved views and sheets can frame a chart to the hour; a date-only finish still includes the whole day", async () => {
  const PG = await import("../web/js/page.js");
  const p = project(10);
  const day = R.geometry(p, { width: 1200 });
  assert.equal(day.t1 - day.t0, M.parseT("2028-06-30") + 864e5 - M.parseT("2027-01-01"), "date-only finish draws that whole day");
  p.views = [{ id: "v1", name: "P2", t_from: "2027-03-02T04:30", t_to: "2027-03-05T08:30", hidden_styles: [] }];
  M.normalise(p);
  const q = PG.chartProject(p, { kind: "chart", view_id: "v1" });
  assert.equal(q.time.start, "2027-03-02T04:30");
  const g = R.geometry(q, { width: 1200, height: 900 });
  assert.equal(g.t0, M.parseT("2027-03-02T04:30"));
  assert.equal(g.t1, M.parseT("2027-03-05T08:30"), "an exact finish is not stretched by a day");
  const svg = R.renderChart(q, { width: 1200, height: 900 }).svg;
  assert.ok(!/NaN|undefined|Infinity/.test(svg));
  // a crafted time in a view file is dropped, not drawn
  p.views.push({ id: "v2", name: "bad", t_from: "<script>", t_to: "2027-01-01" }); M.normalise(p);
  assert.equal(p.views[1].t_from, null);
});

test("a view framed to the hour opens on whole days on screen, and keeps its hours in a sheet's chart block", async () => {
  const PG = await import("../web/js/page.js"), p = project(10), t0 = { ...p.time };
  const v = { id: "vp", name: "Possession", ch_from: 2000, ch_to: 6000, t_from: "2027-03-02T22:00", t_to: "2027-03-05T06:00", hidden_styles: [] };
  p.views = [v]; M.normalise(p);
  M.showView(p, v);
  assert.deepEqual([p.time.start, p.time.finish], [t0.start, t0.finish], "the project's dates are not changed");
  const s = M.onScreen(p);
  assert.deepEqual([s.time.start, s.time.finish], ["2027-03-02", "2027-03-05"], "on screen: the whole days that hold the view");
  const G = R.geometry(s, { width: 1200 });
  assert.equal(G.t1, M.parseT("2027-03-06"), "the last day is drawn in full");
  // a "to" of midnight ends the day before; a one-day window is kept
  M.showView(p, { ...v, t_from: "2027-03-02T06:00", t_to: "2027-03-03T00:00" });
  assert.deepEqual([M.onScreen(p).time.start, M.onScreen(p).time.finish], ["2027-03-02", "2027-03-02"]);
  M.showView(p, null);
  // the same view on a chart block of another sheet keeps the exact hours
  M.addSheet(p, "Possession sheet", "a3");
  const cb = p.page.blocks.find(b => b.kind === "chart"); cb.view_id = "vp";
  M.switchSheet(p, "sh1");
  const sheet = M.sheetList(p).find(x => x.name === "Possession sheet"), q = M.withSheet(p, sheet);
  assert.notEqual(q.page, p.page);
  const c = PG.chartProject(q, q.page.blocks.find(b => b.kind === "chart")), g = R.geometry(c, { width: 1200, height: 800 });
  assert.deepEqual([g.t0, g.t1], [M.parseT("2027-03-02T22:00"), M.parseT("2027-03-05T06:00")]);
  assert.deepEqual([c.chainage.start_m, c.chainage.end_m], [2000, 6000]);
});

test("new blocks and the arrow keys work on the sheet being edited", () => {
  const p = project(1);
  M.addSheet(p, null, "weekly");
  const spot = M.freeSpot(p.page.blocks, 0.2, 0.12);
  assert.ok(spot.overlap, "the weekly sheet is full, so a new block is set where it can be seen");
  M.addSheet(p, "Blank", false); p.page.blocks = p.page.blocks.filter(b => b.kind === "chart");
  const s2 = M.freeSpot(p.page.blocks, 0.2, 0.12);
  assert.ok(!s2.overlap && !p.page.blocks.some(b => s2.x < b.x + b.w && b.x < s2.x + s2.w && s2.y < b.y + b.h && b.y < s2.y + s2.h));
  const b = p.page.blocks[0], x0 = b.x;
  M.nudgeBlock(b, 0.05, 0);
  assert.ok(b.x > x0 || b.x === 1 - b.w); assert.equal(M.sheetList(p).find(s => s.name === "Blank").page.blocks[0], b, "the edited sheet's block moved");
});

test("sheets: several page layouts in one project survive saving, undo snapshots and sanitising", () => {
  const p = project(5);
  assert.equal(M.sheetList(p).length, 1, "old projects are one sheet");
  assert.ok(!("sheets" in p));
  const first = p.page;
  M.addSheet(p, "Possession 1"); p.page.blocks[0].text = "P1 title";
  M.addSheet(p, "Possession 2", false);
  assert.deepEqual(M.sheetList(p).map(s => s.name + (s.active ? "*" : "")), ["Sheet 1", "Possession 1", "Possession 2*"]);
  M.switchSheet(p, "sh1");
  assert.equal(p.page, first, "the active sheet's layout is always p.page");
  // a saved file (or an undo snapshot) holds one copy of each layout and comes back the same
  const back = M.normalise(JSON.parse(JSON.stringify(p)));
  assert.deepEqual(M.sheetList(back).map(s => s.name + (s.active ? "*" : "")), ["Sheet 1*", "Possession 1", "Possession 2"]);
  assert.equal(M.sheetList(back)[1].page.blocks[0].text, "P1 title");
  M.moveSheet(back, "sh3", -1);
  assert.deepEqual(M.sheetList(back).map(s => s.name), ["Sheet 1", "Possession 2", "Possession 1"]);
  M.removeSheet(back, "sh1");
  assert.equal(M.sheetList(back).filter(s => s.active).length, 1, "deleting the sheet shown makes another one active");
  M.removeSheet(back, M.sheetList(back)[0].id);
  assert.ok(!("sheets" in back), "down to one sheet: back to the plain single-page form");
  // block ids on every sheet are sanitised, not just the one shown
  const bad = project(3); M.addSheet(bad, "x"); M.switchSheet(bad, "sh1");
  bad.sheets[1].page.blocks[0].id = '"><script>alert(1)</script>';
  M.normalise(bad);
  assert.ok(!/[<>"]/.test(bad.sheets[1].page.blocks[0].id));
  // a file with two entries both marked active gets one active sheet and a copy for the other
  const two = project(3); M.addSheet(two, "y"); two.sheets.forEach(s => (s.page = null)); M.normalise(two);
  assert.equal(two.sheets.filter(s => !s.page).length, 1);
});

test("sheets keep their names: deleting down to one sheet, and new sheets after a delete", () => {
  const p = project(3);
  M.addSheet(p, null, "a1");
  assert.deepEqual(M.sheetList(p).map(s => s.name + (s.active ? "*" : "")), ["Sheet 1", "A1 client issue*"]);
  M.removeSheet(p, "sh1");
  assert.deepEqual(M.sheetList(p).map(s => s.name + (s.active ? "*" : "")), ["A1 client issue*"], "the last sheet keeps its name");
  const back = M.normalise(JSON.parse(JSON.stringify(p)));
  assert.equal(M.sheetList(back)[0].name, "A1 client issue", "and after saving");
  M.addSheet(back);
  assert.deepEqual(M.sheetList(back).map(s => s.name), ["A1 client issue", "Sheet 2"]);
  assert.ok(!("name" in back.page) && !("name" in back.sheets[0].page), "with several sheets the names are in p.sheets only");
  // default names do not repeat after a delete
  const q = project(3); M.addSheet(q); M.addSheet(q); M.removeSheet(q, "sh1"); M.addSheet(q);
  const names = M.sheetList(q).map(s => s.name);
  assert.equal(new Set(names).size, names.length, names.join(", "));
});

test("projects saved with the older page layout list (p.layouts) open with every layout as a sheet", () => {
  const p = project(3);
  Object.assign(p.page, { id: "pg_1", name: "Main sheet", order: 0 });
  p.layouts = [{ ...JSON.parse(JSON.stringify(p.page)), id: "pg_3", name: "Weekly", order: 2 },
    { ...JSON.parse(JSON.stringify(p.page)), id: "pg_2", name: "A1 client issue", order: 1, blocks: [{ id: "img", kind: "image", data: "javascript:alert(1)", x: 0, y: 0, w: 1, h: 1 }] }];
  M.normalise(p);
  assert.ok(!("layouts" in p));
  assert.deepEqual(M.sheetList(p).map(s => s.name + (s.active ? "*" : "")), ["Main sheet*", "A1 client issue", "Weekly"]);
  assert.equal(M.sheetList(p)[1].page.blocks[0].data, null, "the old layouts are sanitised");
  assert.ok(!("id" in p.page) && !("order" in p.page));
  // a single named layout keeps its name when a sheet is added
  const one = project(3); Object.assign(one.page, { id: "pg_1", name: "Main sheet", order: 0 }); one.layouts = [];
  M.normalise(one); M.addSheet(one);
  assert.deepEqual(M.sheetList(one).map(s => s.name), ["Main sheet", "Sheet 2"]);
});

test("TurboChart: a view framed to the hour keeps its hours on export (shown or not) and on re-import", () => {
  const p = project(10);
  const night = { id: "v_n", name: "Night", ch_from: 2000, ch_to: 6000, t_from: "2027-03-05T22:00", t_to: "2027-03-06T06:00", hidden_styles: [], orientation: "down" };
  const days = { id: "v_d", name: "Days", ch_from: 2000, ch_to: 6000, t_from: "2027-03-01", t_to: "2027-03-10", hidden_styles: [], orientation: "down" };
  p.views = [night, days]; M.normalise(p);
  const span = txt => { const c = JSON.parse(txt.replace(/\bNaN\b/g, "null")).Charts.find(x => x.ChartName === "Night"); const ms = s => +/\((-?\d+)/.exec(s)[1]; return ms(c.EndFilter) - ms(c.StartFilter); };
  assert.equal(span(T.exportTchart(p)), 8 * 3600e3);
  M.showView(p, p.views[0]);
  assert.equal(span(T.exportTchart(p)), 8 * 3600e3, "the view on screen goes out with its own hours too");
  const q = M.normalise(T.importTchart(T.exportTchart(p)));
  const n = q.views.find(v => v.name === "Night"), d = q.views.find(v => v.name === "Days");
  assert.deepEqual([n.t_from, n.t_to], ["2027-03-05T22:00", "2027-03-06T06:00"]);
  assert.deepEqual([d.t_from, d.t_to], ["2027-03-01", "2027-03-10"], "a date-only view comes back on the same days");
  assert.ok(!M.hasTime(q.time.start) && !M.hasTime(q.time.finish), "the project's dates stay whole days");
});
