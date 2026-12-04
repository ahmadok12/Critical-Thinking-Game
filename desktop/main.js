"use strict";
const { app, BrowserWindow, Menu, shell, dialog, ipcMain, session } = require("electron");
const path = require("path");
const fs = require("fs");
const os = require("os");
const { pathToFileURL } = require("url");

const isMac = process.platform === "darwin";
const APP_NAME = "Critical Thinking Simulation";
app.setName(APP_NAME);

if (process.env.CTG_SMOKE) { app.commandLine.appendSwitch("disable-gpu"); app.setPath("userData", process.env.CTG_SMOKE_DATA || path.join(os.tmpdir(), "ctg-smoke-data")); }

let win = null;

/* ---------- lecture videos ---------- */
// Drop lecture1.mp4 ... lecture5.mp4 (also .webm/.mov/.m4v) into either folder:
//   <user data>/videos   (recommended: survives app updates; menu: Game > Open Lecture Videos Folder)
//   <app>/videos         (bundled with the app at build time)
function videoDirs() {
  const bundled = app.isPackaged ? path.join(process.resourcesPath, "videos") : path.join(__dirname, "videos");
  return [path.join(app.getPath("userData"), "videos"), bundled];
}
function findVideos() {
  const out = [null, null, null, null, null];
  for (const dir of videoDirs()) {
    let files = [];
    try { files = fs.readdirSync(dir); } catch (e) { continue; }
    for (const f of files) {
      const m = /^(?:lecture[\s_-]*)?([1-5])\.(mp4|webm|mov|m4v)$/i.exec(f);
      if (m && !out[+m[1] - 1]) out[+m[1] - 1] = pathToFileURL(path.join(dir, f)).href;
    }
  }
  return out;
}
ipcMain.on("ctg:videos", e => { e.returnValue = findVideos(); });

/* ---------- window ---------- */
const stateFile = () => path.join(app.getPath("userData"), "window-state.json");
function loadBounds() {
  try { const b = JSON.parse(fs.readFileSync(stateFile(), "utf8")); if (b.width >= 900 && b.height >= 640) return b; } catch (e) {}
  return { width: 1280, height: 860 };
}
function saveBounds() {
  if (!win || win.isDestroyed() || win.isMinimized() || win.isFullScreen()) return;
  try { fs.writeFileSync(stateFile(), JSON.stringify({ ...win.getNormalBounds(), max: win.isMaximized() })); } catch (e) {}
}

function createWindow() {
  const b = loadBounds();
  win = new BrowserWindow({
    ...b,
    minWidth: 900, minHeight: 640,
    title: APP_NAME,
    icon: path.join(__dirname, "build", "icon.png"),
    backgroundColor: "#F5F5F9",
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      spellcheck: false, devTools: !app.isPackaged
    }
  });
  if (b.max) win.maximize();
  win.once("ready-to-show", () => win.show());
  win.on("close", saveBounds);
  win.on("closed", () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!url.startsWith("file://")) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  win.loadFile(path.join(__dirname, "app", "index.html"));
}

const send = a => { if (win && !win.isDestroyed()) win.webContents.send("ctg:action", a); };
const js = code => win.webContents.executeJavaScript(code, true);

/* ---------- progress backup ---------- */
async function exportBackup() {
  const data = await js('JSON.stringify({app:"critical-thinking-simulation",v:1,prefs:localStorage.getItem("ctg-prefs"),state:localStorage.getItem("ctg-sim-v3")})');
  const r = await dialog.showSaveDialog(win, { title: "Export progress backup", defaultPath: path.join(app.getPath("documents"), "critical-thinking-progress.json"), filters: [{ name: "Progress backup", extensions: ["json"] }] });
  if (r.canceled || !r.filePath) return;
  fs.writeFileSync(r.filePath, data);
}
async function importBackup() {
  const r = await dialog.showOpenDialog(win, { title: "Import progress backup", properties: ["openFile"], filters: [{ name: "Progress backup", extensions: ["json"] }] });
  if (r.canceled || !r.filePaths[0]) return;
  let d;
  try { d = JSON.parse(fs.readFileSync(r.filePaths[0], "utf8")); if (d.app !== "critical-thinking-simulation") throw new Error("not a backup"); if (d.state) JSON.parse(d.state); if (d.prefs) JSON.parse(d.prefs); }
  catch (e) { return dialog.showMessageBox(win, { type: "error", message: "That file is not a Critical Thinking Simulation backup." }); }
  const ok = await dialog.showMessageBox(win, { type: "question", buttons: ["Replace my progress", "Cancel"], defaultId: 1, cancelId: 1, message: "Replace the current game with this backup?", detail: "Your current progress on this computer will be overwritten." });
  if (ok.response !== 0) return;
  await js("(function(){var d=" + JSON.stringify({ s: d.state || null, p: d.prefs || null }) + ";" +
    'if(d.s)localStorage.setItem("ctg-sim-v3",d.s);else localStorage.removeItem("ctg-sim-v3");' +
    'if(d.p)localStorage.setItem("ctg-prefs",d.p);location.reload()})()');
}

/* ---------- results PDF ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
function resultsHTML(r) {
  const pct = Math.round((r.score / r.total) * 100);
  const date = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const fonts = pathToFileURL(path.join(__dirname, "app", "fonts", "fonts.css")).href;
  return `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="${fonts}"><style>
  @page{size:A4;margin:16mm 14mm}
  *{box-sizing:border-box}body{font:11pt/1.45 "Plus Jakarta Sans",system-ui,sans-serif;color:#1D1E2C;margin:0}
  h1{font-size:24pt;margin:0 0 2pt;letter-spacing:-.02em}.sub{color:#6b6c80;margin:0 0 14pt}
  .score{display:flex;gap:14pt;margin:0 0 14pt}.box{flex:1;border:1px solid #ECECF3;border-radius:12pt;padding:12pt 14pt}
  .big{font-size:30pt;font-weight:800;color:#6F5EF5;line-height:1}.lbl{color:#6b6c80;font-size:9.5pt;margin-top:3pt}
  .sk{display:flex;justify-content:space-between;font-weight:600;font-size:10pt;margin-top:7pt}.bar{height:6pt;border-radius:9pt;background:#ECECF3;overflow:hidden;margin-top:3pt}.bar b{display:block;height:100%;background:#6F5EF5}
  table{width:100%;border-collapse:collapse;font-size:9.5pt}th{text-align:left;color:#6b6c80;font-size:8.5pt;border-bottom:1px solid #ECECF3;padding:5pt 6pt}
  td{vertical-align:top;border-bottom:1px solid #ECECF3;padding:6pt}tr{break-inside:avoid}
  .ok{color:#167a56;font-weight:700}.no{color:#c43a42;font-weight:700}.mut{color:#6b6c80}
  </style></head><body>
  <h1>Critical Thinking Simulation</h1><p class="sub">Fintellect · Abacus Motors case · ${esc(date)}${r.submitted ? "" : " · hand not yet submitted"}</p>
  <div class="score"><div class="box"><div class="big">${r.score}/${r.total}</div><div class="lbl">${pct}% correct</div></div>
  <div class="box" style="flex:2"><b>By skill</b>${r.skills.map(s => `<div class="sk"><span>${esc(s.name)}</span><span>${s.ok}/${s.of}</span></div><div class="bar"><b style="width:${s.of ? (s.ok / s.of) * 100 : 0}%"></b></div>`).join("")}</div></div>
  <table><tr><th>#</th><th>Question card</th><th>You played</th><th>Best answer</th><th></th></tr>
  ${r.rows.map(x => `<tr><td>${x.n}</td><td><b>${esc(x.title)}</b><div class="mut">${esc(x.skill)}</div></td><td>${x.played === null ? '<span class="mut">Not played</span>' : esc(x.played)}</td><td>${esc(x.best)}</td><td class="${x.right ? "ok" : "no"}">${x.right ? "Correct" : "Missed"}</td></tr>`).join("")}
  </table></body></html>`;
}
async function makePDF(r, filePath) {
  const tmp = path.join(os.tmpdir(), "ctg-results-" + Date.now() + ".html");
  fs.writeFileSync(tmp, resultsHTML(r));
  const pw = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  try {
    await pw.loadFile(tmp);
    await pw.webContents.executeJavaScript("document.fonts.ready.then(()=>true)");
    const pdf = await pw.webContents.printToPDF({ pageSize: "A4", printBackground: true, preferCSSPageSize: true });
    fs.writeFileSync(filePath, pdf);
  } finally { pw.destroy(); try { fs.unlinkSync(tmp); } catch (e) {} }
}
async function exportResults() {
  const r = JSON.parse(await js("JSON.stringify(window.ctgResults ? window.ctgResults() : null)"));
  if (!r) return;
  const sv = await dialog.showSaveDialog(win, { title: "Save results as PDF", defaultPath: path.join(app.getPath("documents"), "Critical Thinking Results.pdf"), filters: [{ name: "PDF", extensions: ["pdf"] }] });
  if (sv.canceled || !sv.filePath) return;
  await makePDF(r, sv.filePath);
  shell.showItemInFolder(sv.filePath);
}
const guard = fn => () => fn().catch(err => dialog.showErrorBox(APP_NAME, String(err && err.message || err)));

/* ---------- menu ---------- */
function openVideosFolder() {
  const dir = path.join(app.getPath("userData"), "videos");
  fs.mkdirSync(dir, { recursive: true });
  const note = path.join(dir, "README.txt");
  if (!fs.existsSync(note)) fs.writeFileSync(note, "Put the five lecture videos here, named lecture1.mp4 to lecture5.mp4 (.webm, .mov and .m4v also work).\nRestart the app after adding them.\n");
  shell.openPath(dir);
}
function buildMenu() {
  const stageItems = ["Player profile", "Briefing", "Case File", "Scenario", "Reveal"].map((n, i) => ({ label: `${i + 1}. ${n}`, accelerator: `CmdOrCtrl+${i + 1}`, click: () => send("stage:" + i) }));
  const t = [
    ...(isMac ? [{ label: APP_NAME, submenu: [{ role: "about" }, { type: "separator" }, { role: "services" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }] }] : []),
    { label: "Game", submenu: [
      { label: "New Game…", accelerator: "CmdOrCtrl+N", click: () => send("reset") },
      { label: "Home", accelerator: "CmdOrCtrl+Shift+H", click: () => send("home") },
      { type: "separator" }, ...stageItems,
      { label: "Case File (during Scenario)", accelerator: "CmdOrCtrl+Shift+C", click: () => send("drawer") },
      { type: "separator" },
      { label: "Export Results as PDF…", accelerator: "CmdOrCtrl+P", click: guard(exportResults) },
      { label: "Export Progress Backup…", click: guard(exportBackup) },
      { label: "Import Progress Backup…", click: guard(importBackup) },
      { type: "separator" },
      { label: "Open Lecture Videos Folder", click: openVideosFolder },
      ...(isMac ? [] : [{ type: "separator" }, { role: "quit" }])
    ] },
    { role: "editMenu" },
    { label: "View", submenu: [
      { label: "Dark Mode", accelerator: "CmdOrCtrl+D", click: () => send("mode") },
      { label: "Sound Effects", accelerator: "CmdOrCtrl+Shift+M", click: () => send("sound") },
      { type: "separator" },
      { role: "togglefullscreen" }, { type: "separator" },
      { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" },
      ...(app.isPackaged ? [] : [{ type: "separator" }, { role: "toggleDevTools" }, { role: "reload" }])
    ] },
    { role: "windowMenu" },
    { label: "Help", submenu: [
      { label: "Keyboard Shortcuts (?)", click: () => send("shortcuts") },
      ...(isMac ? [] : [{ type: "separator" }, { label: "About " + APP_NAME, click: () => dialog.showMessageBox(win, { type: "info", title: "About", message: APP_NAME, detail: `Version ${app.getVersion()}\nFintellect · Abacus Motors (Yaramaika) case` }) }])
    ] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(t));
}

/* ---------- lifecycle ---------- */
if (!app.requestSingleInstanceLock()) { app.quit(); }
else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
    buildMenu();
    createWindow();
    if (process.env.CTG_SMOKE) require("./smoke")({ win: () => win, js, send, makePDF, findVideos });
    app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  });
  app.on("window-all-closed", () => { if (!isMac) app.quit(); });
}
