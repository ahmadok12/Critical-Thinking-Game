// Dev-only end-to-end smoke test, run with:  CTG_SMOKE=1 xvfb-run -a npx electron .
const fs = require("fs"), path = require("path"), { app } = require("electron"), { execFileSync } = require("child_process");
const sleep = ms => new Promise(r => setTimeout(r, ms));
module.exports = async ({ win, js, send, makePDF, findVideos }) => {
  const out = [], ok = (n, c, extra) => { out.push((c ? "PASS " : "FAIL ") + n + (extra ? "  " + extra : "")); };
  const logs = [];
  try {
    const vdir = path.join(app.getPath("userData"), "videos"); fs.mkdirSync(vdir, { recursive: true });
    execFileSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "testsrc=size=640x360:rate=10:duration=2", "-c:v", "libvpx", path.join(vdir, "lecture1.webm")], { stdio: "ignore" });
    ok("videos discovered", findVideos()[0] && /lecture1\.webm$/.test(findVideos()[0]));
    const w = win();
    w.webContents.on("console-message", (_e, level, msg) => { if (level >= 2) logs.push(msg); });
    w.webContents.on("render-process-gone", (_e, d) => logs.push("GONE " + d.reason));
    w.webContents.reload();
    await sleep(2500);
    const shot = async n => fs.writeFileSync("/tmp/smoke_" + n + ".png", (await w.webContents.capturePage()).toPNG());
    ok("preload bridge", await js("!!window.ctgDesktop && Array.isArray(window.ctgDesktop.videos)"));
    ok("game hook", await js("!!window.CTG && typeof window.ctgResults==='function'"));
    ok("bundled font loaded", await js('document.fonts.check("700 16px \\"Plus Jakarta Sans\\"")'));
    ok("no network requests to fonts.googleapis", !(await js("performance.getEntriesByType('resource').some(r=>/googleapis|gstatic/.test(r.name))")));
    await shot("lobby");
    const key = k => { w.webContents.sendInputEvent({ type: "keyDown", keyCode: k }); w.webContents.sendInputEvent({ type: "char", keyCode: k }); w.webContents.sendInputEvent({ type: "keyUp", keyCode: k }); };
    key("Return"); await sleep(900);
    ok("Enter starts game -> profile", (await js("document.body.dataset.stage")) === "0");
    key("2"); await sleep(1500);
    ok("key 2 answers + advances", (await js("window.CTG.state().profile[0]")) === 1 && (await js("window.CTG.state().pIdx")) === 1);
    for (let i = 0; i < 4; i++) { key("1"); await sleep(1300); }
    ok("profile finished -> briefing", (await js("document.body.dataset.stage")) === "1");
    await sleep(600);
    ok("lecture 1 uses supplied video", await js("!!document.querySelector('#vid') && /lecture1\\.webm/.test(document.querySelector('#vid').src)"));
    await sleep(1200);
    ok("video decodes", await js("document.querySelector('#vid').readyState>=2 && document.querySelector('#vid').videoWidth===640"), "readyState/size");
    await shot("lecture");
    key("Right"); await sleep(900);
    ok("ArrowRight -> lecture 2", (await js("window.CTG.state().lIdx")) === 1);
    send("mode"); await sleep(900);
    ok("menu action: dark mode", (await js("document.documentElement.dataset.mode")) === "dark");
    send("mode"); await sleep(900);
    // jump to scenario with a seeded state
    await js(`(function(){var s=window.CTG.state();s.watched=[1,1,1,1,1];s.cSeen=[0,1,2,3,4,5,6,7,8,9];s.unlocked=3;s.stage=3;localStorage.setItem("ctg-sim-v3",JSON.stringify(s));location.reload()})()`);
    await sleep(2800);
    ok("scenario stage", (await js("document.body.dataset.stage")) === "3");
    await sleep(1500);
    await js("window.__kd=[];document.addEventListener('keydown',e=>window.__kd.push(e.key),true)");
    key("b"); await sleep(400);
    const dbg = await js("JSON.stringify({kd:window.__kd,sel:[...document.querySelectorAll('#hand .ocard.sel')].length,picks:window.CTG.state().picks.filter(p=>p!==null).length})");
    ok("key B selects one card (no double fire)", JSON.parse(dbg).sel === 1 && JSON.parse(dbg).picks === 0, dbg);
    await shot("play");
    key("Return"); await sleep(600);
    ok("Enter plays selected card", (await js("window.CTG.state().picks.filter(p=>p!==null).length")) === 1);
    ok("no 'swipe' wording left on screen", !(await js("/swipe/i.test(document.body.innerText)")));
    key("Backspace"); await sleep(300);   // before the game auto-advances to the next question (750ms)
    ok("Backspace takes card back", (await js("window.CTG.state().picks.filter(p=>p!==null).length")) === 0);
    // results + PDF
    const picks = [0, "N", 1, 2, 0, 1, "N", 2, 0, 1, 2, 0, 1, "N", 2];
    await js(`(function(){var s=window.CTG.state();s.picks=${JSON.stringify(picks)};s.submitted=true;s.unlocked=4;s.stage=4;s.revealDone=true;localStorage.setItem("ctg-sim-v3",JSON.stringify(s));location.reload()})()`);
    await sleep(2800);
    await shot("reveal");
    const r = JSON.parse(await js("JSON.stringify(window.ctgResults())"));
    ok("results object", r.total === 15 && r.rows.length === 15 && r.skills.length === 4, `score ${r.score}/15`);
    await makePDF(r, "/tmp/smoke_results.pdf");
    const pdf = fs.readFileSync("/tmp/smoke_results.pdf");
    ok("results PDF written", pdf.slice(0, 4).toString() === "%PDF" && pdf.length > 10000, pdf.length + " bytes");
    ok("persisted state survives reload", (await js("JSON.parse(localStorage.getItem('ctg-sim-v3')).submitted")) === true);
    ok("no renderer errors", logs.length === 0, logs.slice(0, 3).join(" | "));
  } catch (e) { out.push("FAIL exception: " + (e && e.stack || e)); }
  console.log("\n=== SMOKE RESULTS ===\n" + out.join("\n") + "\n=====================");
  app.exit(out.some(l => l.startsWith("FAIL")) ? 1 : 0);
};
