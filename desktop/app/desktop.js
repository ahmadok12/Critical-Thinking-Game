/* Desktop layer: keyboard control, mouse arrows, wording for mouse + keyboard, results hook.
   Loaded after the game script; talks to it only through the DOM and window.CTG. */
(function () {
  "use strict";
  const D = window.ctgDesktop || {};
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const stage = () => document.body.dataset.stage;
  const layerOpen = () => !!($("#layer") && $("#layer").innerHTML.trim());


  // no vibration motor on a desktop: silence the game's haptic calls
  try { Object.defineProperty(Navigator.prototype, "vibrate", { value: function () { return false; }, configurable: true }); } catch (e) {}

  /* ---------- on-screen arrows (same as pressing the arrow keys) ---------- */
  function swipeTarget() {
    return $({ "0": "#pc", "1": "#lt", "3": "#qcard" }[stage()] || "#none");
  }
  function nav(dir) {            // dir: -1 = next card (swipe left), +1 = previous card
    const el = swipeTarget();
    if (el) el.dispatchEvent(new CustomEvent("kswipe", { detail: dir }));
  }
  function makeNav(cls, label, dir, icon) {
    const b = document.createElement("button");
    b.className = "navbtn " + cls;
    b.setAttribute("aria-label", label);
    b.title = label + (cls === "next" ? "  (→)" : "  (←)");
    b.innerHTML = '<svg width="22" height="22" aria-hidden="true"><use href="#' + icon + '"/></svg>';
    b.addEventListener("click", () => nav(dir));
    document.body.appendChild(b);
    return b;
  }
  const prevBtn = makeNav("prev", "Previous card", 1, "i-l");
  const nextBtn = makeNav("next", "Next card", -1, "i-r");

  /* ---------- shortcut sheet ---------- */
  const KEYS = [
    [["←", "→"], "Previous / next card, lecture or question"],
    [["1", "2", "3", "4"], "Pick an answer in the profile, or select a card in your hand (also A–D)"],
    [["Enter"], "Play the selected card, or start / continue from Home"],
    [["Backspace"], "Take the played card back"],
    [["Space"], "Play / pause the lecture"],
    [["S"], "Skip lecture"],
    [["1", "–", "0"], "Open Case File card 1 to 10"],
    [["Esc"], "Close a card, menu or dialog"],
    [["⌘/Ctrl", "D"], "Dark mode"],
    [["⌘/Ctrl", "N"], "New game"],
    [["F11"], "Full screen"],
    [["?"], "Show this list"]
  ];
  function shortcuts() {
    const layer = $("#layer");
    if (!layer) return;
    layer.innerHTML =
      '<div class="ov" role="dialog" aria-label="Keyboard shortcuts"><div class="tile flat dlg kbdsheet"><h3>Keyboard shortcuts</h3><dl>' +
      KEYS.map(k => "<dt>" + k[0].map(x => (x === "–" ? "–" : "<kbd>" + x + "</kbd>")).join("") + "</dt><dd>" + k[1] + "</dd>").join("") +
      '</dl><button class="pill p-gold" style="width:100%" data-act="close">Got it</button></div></div>';
    document.body.style.overflow = "hidden";
    syncLayer();
  }
  const help = document.createElement("button");
  help.className = "kbdhelp";
  help.innerHTML = "<kbd>?</kbd> Shortcuts";
  help.setAttribute("aria-label", "Keyboard shortcuts");
  help.addEventListener("click", shortcuts);
  document.body.appendChild(help);

  /* ---------- wording: swipe/tap -> arrows/click ---------- */
  const RULES = [
    [/Swipe the card left to finish/g, "Press → to finish"],
    [/Swipe the card left to open the Case File/g, "Press → to open the Case File"],
    [/Swipe the card left for the next lecture/g, "Press → for the next lecture"],
    [/Swipe the card left for the next one/g, "Press → for the next one"],
    [/Answer, then swipe the card left/g, "Answer, then press →"],
    [/Finish the lecture, then swipe left/g, "Finish the lecture, then press →"],
    [/Swipe for next/g, "Press → for next"],
    [/Swipe question/g, "← → to change question"],
    [/Swipe sideways inside a card to move to the next one, and tap any line to highlight it/g, "Use ← → inside a card to move to the next one, and click any line to highlight it"],
    [/Tap to spread · long-press to enlarge/g, "Hover to spread · hold to enlarge"],
    [/Drag a card to the table · long-press to enlarge/g, "Drag a card to the table · hold to enlarge · or press 1–4"],
    [/Drag a card onto the table and hold until the ring fills, or tap it and press Play/g, "Drag a card onto the table and hold until the ring fills, or press 1–4 then Enter"],
    [/\bTap\b/g, "Click"],
    [/\btap\b/g, "click"]
  ];
  function rewrite(root) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) {
      let t = n.nodeValue;
      if (!/[Ss]wipe|[Tt]ap\b|long-press/.test(t)) continue;
      for (const [re, to] of RULES) t = t.replace(re, to);
      if (t !== n.nodeValue) n.nodeValue = t;
    }
  }

  /* ---------- keep CSS state in sync with the game ---------- */
  function syncLayer() {
    document.body.classList.toggle("has-layer", layerOpen());
  }
  function syncNav() {
    const s = stage();
    const st = window.CTG && window.CTG.state();
    if (!st) return;
    const first = (s === "0" && st.pIdx === 0) || (s === "1" && st.lIdx === 0) || (s === "3" && st.qIdx === 0);
    prevBtn.disabled = first;
    nextBtn.disabled = false;
  }
  const mo = new MutationObserver(() => {
    rewrite(document.body);
    syncLayer();
    syncNav();
  });
  ["#main", "#dockin", "#layer"].forEach(s => { const e = $(s); if (e) mo.observe(e, { childList: true, subtree: true }); });
  rewrite(document.body); syncLayer(); syncNav();

  /* ---------- keyboard ---------- */
  const keyIndex = k => {
    if (/^[1-4]$/.test(k)) return +k - 1;
    const i = "abcd".indexOf(k.toLowerCase());
    return k.length === 1 ? i : -1;
  };
  function press(sel) { const b = $(sel); if (b && !b.disabled) { b.click(); return true; } return false; }

  document.addEventListener("keydown", e => {
    if (!e.isTrusted || e.ctrlKey || e.metaKey || e.altKey) return;     // ignore our own synthetic key events
    const k = e.key, s = stage();
    if ((k === "Enter" || k === " ") && e.target.closest && e.target.closest(".ocard")) return;   // the card handles its own Enter
    if (e.target && /^(input|textarea|select)$/i.test(e.target.tagName)) return;

    if (k === "?" || (k === "/" && e.shiftKey)) { e.preventDefault(); layerOpen() ? press('[data-act=close]') : shortcuts(); return; }
    if (layerOpen()) {
      if (k === "Enter" && $("#layer .dlg:not(.kbdsheet) .p-gold")) { e.preventDefault(); $("#layer .dlg .p-gold").click(); }
      return;                                      // game script handles Esc and reader arrows
    }
    // arrows while a card has focus (the game ignores them there)
    if ((k === "ArrowLeft" || k === "ArrowRight") && e.target.closest && e.target.closest(".ocard,button")) {
      if (s === "3" || s === "0" || s === "1") { e.target.blur(); nav(k === "ArrowRight" ? -1 : 1); e.preventDefault(); }
      return;
    }
    if (k === "PageDown") { nav(-1); e.preventDefault(); return; }
    if (k === "PageUp") { nav(1); e.preventDefault(); return; }

    if (s === "-1" && k === "Enter") { e.preventDefault(); press("[data-act=resume]") || press("[data-act=start]"); return; }

    if (s === "0") {                               // profile: pick option
      const i = keyIndex(k);
      if (i >= 0) { const c = $$(".chip")[i]; if (c) { e.preventDefault(); c.click(); } }
      return;
    }
    if (s === "1") {                               // lectures
      if (k === " ") { e.preventDefault(); const v = $("#vid"); if (v) { v.paused ? v.play() : v.pause(); } else press("[data-act=demo]"); }
      else if (k === "s" || k === "S") press("[data-act=skiplec]");
      return;
    }
    if (s === "2") {                               // case file: open card 1-10
      if (/^[0-9]$/.test(k)) { const n = k === "0" ? 9 : +k - 1; const t = $$(".ctile")[n]; if (t) t.click(); }
      else if (k === "Enter") press("[data-act=todeal]");
      return;
    }
    if (s === "3") {                               // scenario
      const i = keyIndex(k);
      if (i >= 0) {
        const c = $$("#hand .ocard")[i];
        if (c) { e.preventDefault(); c.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); }
      } else if (k === "Enter") { e.preventDefault(); press("[data-act=playcard]") || press("[data-act=submit]"); }
      else if (k === "Backspace") { e.preventDefault(); press("[data-act=unplay]") || press("[data-act=unsel]"); }
      return;
    }
    if (s === "4") {
      if (k === "Enter") press("[data-act=flipall]");
    }
  });

  /* ---------- menu actions from the native menu ---------- */
  if (D.onAction) D.onAction(a => {
    if (!window.CTG) return;
    if (a === "shortcuts") return layerOpen() ? press("[data-act=close]") : shortcuts();
    if (a.startsWith("stage:")) { const n = +a.slice(6); return press('.seg button[data-i="' + n + '"]'); }
    if (a === "home") { press("[data-act=close]"); return window.CTG.act("homego"); }
    window.CTG.act(a);            // mode | sound | reset | drawer
  });

  /* ---------- results for the PDF export ---------- */
  window.ctgResults = function () {
    const C = window.CTG, S = C.state();
    const rows = C.Q.map((q, i) => ({
      n: i + 1, title: q.t, question: q.q, skill: C.SKILLS[C.TAGS[i]],
      played: S.picks[i] === null ? null : C.optText(i, S.picks[i]),
      best: q.o[q.a], right: S.picks[i] !== null && C.isRight(i)
    }));
    const skills = C.SKILLS.map((name, x) => {
      const idx = C.TAGS.map((t, i) => (t === x ? i : -1)).filter(i => i >= 0);
      return { name, ok: idx.filter(i => rows[i].right).length, of: idx.length };
    });
    return { submitted: !!S.submitted, score: rows.filter(r => r.right).length, total: rows.length, skills, rows };
  };
})();
