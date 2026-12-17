/* Critical Thinking Simulation — desktop web prototype.
   Content lives in data/*.json. This file is the game engine and screens. */
(function () {
  "use strict";
  const { esc, md } = window.CaseFile;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  let KEY = "ctg-desktop-v1";
  const LETTERS = "ABCDEFGH";

  const STAGES = [
    { id: "onboarding", label: "Profile" },
    { id: "videos", label: "Briefing" },
    { id: "case", label: "Case file" },
    { id: "pre", label: "Pre-simulation" },
    { id: "preResults", label: "Solution" },
    { id: "post", label: "Post-simulation" },
    { id: "postResults", label: "Debrief" },
  ];

  const D = {}; // loaded data
  let st = null; // game state
  let caseRender = null; // rendered case file
  let keyHandler = null;
  const scrollMemo = {};

  /* ---------- state ---------- */
  function fresh() {
    return {
      v: 1,
      stage: "intro",
      reached: -1,
      ob: { idx: 0, picks: {} },
      videos: { watched: {} },
      caseTab: "brief",
      caseScroll: 0,
      favs: [],
      pane: "split",
      pre: { idx: 0, deals: {}, picks: {}, notes: {}, locked: false },
      post: { idx: 0, deals: {}, picks: {}, notes: {}, locked: false },
      prefs: { sound: false, reduce: window.matchMedia("(prefers-reduced-motion: reduce)").matches },
    };
  }
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || "null");
      if (s && s.v === 1) return s;
    } catch (e) {}
    return null;
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(st)); } catch (e) {}
    liveAfterSave();
  }
  function go(stage) {
    // Participants in a live session only move when the presenter moves them.
    if (isParticipant() && stage !== st.stage) { toast("Your presenter will move everyone on"); return; }
    if (isPresenter() && /Results$/.test(stage)) st[stage.replace("Results", "")].locked = true;
    st.stage = stage;
    const i = STAGES.findIndex((s) => s.id === stage);
    if (i > st.reached) st.reached = i;
    save();
    render();
  }

  /* ---------- helpers ---------- */
  function shuffle(a) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
  function dealFor(q) {
    const cfg = D.config.deal;
    const pool = q.options.map((o) => o.id);
    const lo = Math.min(cfg.minCards, pool.length), hi = Math.min(cfg.maxCards, pool.length);
    const n = lo + Math.floor(Math.random() * (hi - lo + 1));
    const others = shuffle(pool.filter((id) => id !== q.answer));
    const includeAnswer = !cfg.wildCard || Math.random() < cfg.answerIncludedChance;
    const ids = includeAnswer && q.answer ? [q.answer, ...others.slice(0, n - 1)] : others.slice(0, n);
    return shuffle(ids);
  }
  function ensureDeal(round, q) {
    const R = st[round];
    if (!R.deals[q.id] && q.options.length >= 3) { R.deals[q.id] = dealFor(q); save(); }
    return R.deals[q.id] || [];
  }
  function isReflection(q) { return !q.options || q.options.length < 3; }
  function verdict(round, q) {
    const R = st[round];
    const pick = R.picks[q.id];
    const dealt = R.deals[q.id] || [];
    const answerDealt = dealt.includes(q.answer);
    if (!pick) return { key: "none", label: "No card played", ok: false };
    if (answerDealt && pick === q.answer) return { key: "best", label: "Best answer", ok: true };
    if (!answerDealt && pick === "wild") return { key: "wild", label: "Right call: the best answer wasn't in your hand", ok: true };
    if (pick === "wild") return { key: "miss", label: "The best answer was in your hand", ok: false };
    if (!answerDealt) return { key: "miss", label: "None of your cards was the best answer", ok: false };
    return { key: "miss", label: "Not the best answer", ok: false };
  }
  function optText(q, id) {
    if (id === "wild") return D.config.deal.wildCardText;
    const o = q.options.find((x) => x.id === id);
    return o ? o.text : "";
  }
  function answerText(q) { return q.answerText || optText(q, q.answer); }
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.remove("show"), 2600);
  }
  function reduce() { return st && st.prefs.reduce; }

  /* soft card sound, off by default */
  let actx = null;
  function sfx(kind = "flip") {
    if (!st || !st.prefs.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const len = kind === "deal" ? 0.05 : 0.08;
      const buf = actx.createBuffer(1, actx.sampleRate * len, actx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3);
      const src = actx.createBufferSource();
      const f = actx.createBiquadFilter();
      f.type = "bandpass"; f.frequency.value = kind === "deal" ? 2400 : 1600; f.Q.value = 0.8;
      const g = actx.createGain(); g.gain.value = 0.25;
      src.buffer = buf; src.connect(f); f.connect(g); g.connect(actx.destination); src.start();
    } catch (e) {}
  }

  /* ---------- motion (GSAP) ----------
     Only cards move. Durations are deliberately unhurried; everything is skipped under reduced motion. */
  const G = window.gsap;
  const anim = () => !!G && !reduce();
  if (G) G.defaults({ ease: "power3.out", duration: 0.6 });

  // A played card glides from where it was released (or clicked) into the slot.
  function flyFrom(el, from) {
    if (!el || !from || !anim()) return;
    const inner = $(".pc-inner", el) || el;
    const to = el.getBoundingClientRect();
    G.from(inner, {
      x: from.left + from.width / 2 - (to.left + to.width / 2),
      y: from.top + from.height / 2 - (to.top + to.height / 2),
      scale: from.width / to.width || 1,
      rotation: -8,
      duration: 0.75,
      ease: "power3.out",
      clearProps: "transform",
    });
  }
  // Deal the hand from the deck (top right), then turn each card face up.
  function dealHand(root) {
    const inners = $$(".hand .pc-inner", root);
    if (!inners.length || !anim()) return;
    // Fade the faces, not the 3D container: opacity on a preserve-3d element flattens it and shows mirrored text.
    const faces = inners.map((el) => $$(".face", el));
    const tl = G.timeline();
    faces.forEach((f, i) => tl.from(f, { autoAlpha: 0, duration: 0.35, ease: "power1.out" }, i * 0.14));
    tl.from(inners, { x: 320, y: -360, rotation: 24, duration: 0.8, ease: "power3.out", stagger: 0.14 }, 0)
      .fromTo(inners, { rotationY: 180 }, { rotationY: 0, duration: 0.7, ease: "power2.inOut", stagger: 0.14, immediateRender: true }, 0.35)
      .set(inners, { clearProps: "transform" })
      .set(faces.flat(), { clearProps: "visibility,opacity" });
    return tl;
  }
  function fanDeck() {
    const cards = $$(".pl-card");
    if (!cards.length || !anim()) return;
    G.killTweensOf(cards);
    G.to(cards, { rotation: (i) => (i - 2) * 12, y: -10, duration: 1.6, ease: "power2.inOut", stagger: 0.08, repeat: -1, yoyo: true, repeatDelay: 0.5 });
  }
  function dealQuestion(el) {
    if (!el || !anim()) return;
    G.from(el, { y: 28, autoAlpha: 0, scale: 0.98, duration: 0.7, ease: "power3.out", clearProps: "transform,visibility,opacity" });
  }

  /* ---------- modal ---------- */
  function openModal(html, bind, cls = "") {
    const m = $("#modal");
    m.innerHTML = `<div class="modal-back" data-close></div><div class="modal-card ${cls}" role="dialog" aria-modal="true">${html}</div>`;
    m.hidden = false;
    $$("[data-close]", m).forEach((b) => b.addEventListener("click", closeModal));
    if (bind) bind(m);
    if (anim()) { G.from($(".modal-back", m), { autoAlpha: 0, duration: 0.35, ease: "power1.out" }); G.from($(".modal-card", m), { y: 24, autoAlpha: 0, scale: 0.98, duration: 0.5 }); }
    const f = $("button:not([data-close]), video, textarea", m) || $(".modal-card", m);
    if (f) f.focus();
  }
  function closeModal() {
    const m = $("#modal");
    const v = $("video", m);
    if (v) v.pause();
    m.hidden = true;
    m.innerHTML = "";
    if (liveVideo !== null) { liveVideo = null; liveSync(); }
  }

  /* ---------- top bar ---------- */
  function renderTopbar() {
    const bar = $("#topbar");
    const show = st.stage !== "intro";
    bar.hidden = !show;
    if (!show) return;
    $("#brandTitle").textContent = D.config.title;
    $("#brandSub").textContent = D.config.brand;
    const cur = STAGES.findIndex((s) => s.id === st.stage);
    $("#stepper").innerHTML = STAGES.map((s, i) => {
      const state = i === cur ? "current" : i <= st.reached ? "done" : "todo";
      const can = !isParticipant() && i <= st.reached && i !== cur && (isPresenter() || canRevisit(s.id));
      return `<button class="step ${state}" data-stage="${s.id}" ${can ? "" : "disabled"} ${i === cur ? 'aria-current="step"' : ""}><span class="step-n">${i + 1}</span><span class="step-l">${s.label}</span></button>`;
    }).join("");
    $$("#stepper .step").forEach((b) => b.addEventListener("click", () => go(b.dataset.stage)));
    const caseBtn = $("#btnCase");
    caseBtn.hidden = !["pre", "post", "preResults", "postResults"].includes(st.stage);
    caseBtn.classList.toggle("on", st.pane !== "closed");
    $("#btnSound").setAttribute("aria-pressed", st.prefs.sound);
    $("#btnMotion").setAttribute("aria-pressed", st.prefs.reduce);
  }
  function canRevisit(id) {
    // Once a round is locked you can review its solution but not replay it.
    if (id === "pre" && st.pre.locked) return false;
    if (id === "post" && st.post.locked) return false;
    if (id === "onboarding" && st.pre.locked) return false;
    return true;
  }

  /* ---------- case pane: sidebar (search, favourites, sections) + one continuous document ---------- */
  function paneSections(withSolution) {
    const list = caseRender.sections.map((s) => ({ id: s.id, tab: s.tab, title: s.title, html: s.html }));
    if (withSolution) list.unshift({ id: "solution", tab: "Solution", title: D.debrief.title, html: solutionHtml(), special: true });
    return list;
  }
  function solutionHtml() {
    const d = D.debrief;
    const obs = d.observations.map((o, i) => `<li><span class="st-n">${String(i + 1).padStart(2, "0")}</span><div><b>${esc(o.title)}</b><p>${esc(o.text)}</p>${o.see ? `<button class="chip" data-goto="${esc(o.see)}">See ${esc((caseRender.sections.find((s) => s.id === o.see) || {}).tab || o.see)}</button>` : ""}</div></li>`).join("");
    return `<article class="paper solution" data-section="solution"><header class="paper-head"><span class="paper-card">Case solution</span><h2>${esc(d.title)}</h2></header>
      ${d.status === "draft" ? `<p class="draft-flag">${esc(d.draftNotice)}</p>` : ""}
      <p class="cf-lead">${esc(d.summary)}</p>
      <h3 class="cf-h">What the evidence shows</h3><ol class="cf-steps">${obs}</ol>
      <h3 class="cf-h">Assumptions to challenge</h3><ul class="cf-list">${d.assumptions.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
      <aside class="cf-callout"><b>Problem statement</b><p>${esc(d.problemStatement)}</p></aside>
      <h3 class="cf-h">Information to request next</h3><ul class="cf-list">${d.furtherInformation.map((a) => `<li>${esc(a)}</li>`).join("")}</ul></article>`;
  }
  function hashStr(t) { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return String(h); }
  function favLabel(id, secs) {
    if (id.startsWith("exhibit-")) {
      const n = +id.slice(8);
      const ex = caseRender.exhibits.find((e) => e.n === n);
      return { title: `Exhibit ${n}`, sub: ex ? ex.title : "" };
    }
    const s = secs.find((x) => "sec-" + x.id === id);
    return s ? { title: s.tab, sub: s.title } : null;
  }
  function mountCasePane(host, opts = {}) {
    const secs = paneSections(!!opts.solution);
    st.favs = st.favs || [];
    st.annot = st.annot || {};
    const secHtml = (s) => { const a = st.annot[s.id]; return a && a.h === hashStr(s.html) ? a.html : s.html; };
    const docHtml = secs.map((s) => `<section class="cp-sec" id="sec-${esc(s.id)}" data-sec="${esc(s.id)}">${secHtml(s)}</section>`).join("");
    host.classList.toggle("is-reading", !!opts.reading);
    host.innerHTML = `
      <div class="cp-rail" title="Open the case file (C)"><span>Case file</span></div>
      <aside class="cp-side">
        <div class="cp-brand"><span class="cp-eyebrow">Case file</span><b>${esc(D.case.company)}</b></div>
        <label class="cp-search"><span class="i-search" aria-hidden="true"></span><input type="search" placeholder="Search  ( / )" aria-label="Search the case file" autocomplete="off"><span class="cp-count"></span></label>
        <div class="cp-results" hidden></div>
        <div class="cp-scroll">
          <p class="cp-label">Favourites</p>
          <ul class="cp-favs"></ul>
          <div class="cp-annot" hidden><span><b class="n">0</b> annotations</span><button class="link" data-clear-ann>Clear all</button></div>
          <p class="cp-label">Sections</p>
          <ul class="cp-nav">${secs.map((s) => `<li><button class="cp-link ${s.special ? "special" : ""}" data-target="sec-${esc(s.id)}"><span>${esc(s.tab)}</span></button><ul class="cp-exh" data-for="${esc(s.id)}">${caseRender.exhibits.filter((e) => e.section === s.id).map((e) => `<li><button class="cp-sublink" data-target="exhibit-${e.n}"><b>${e.n}</b>${esc(e.title)}</button></li>`).join("")}</ul></li>`).join("")}</ul>
        </div>
        <div class="cp-foot">${opts.reading
          ? `<p class="cp-hint">${esc(D.config.caseIntro.text)}</p><button class="btn primary block" id="toPre">${st.pre.locked ? "See the solution →" : "Deal the pre-simulation cards →"}</button>`
          : `<button class="ghost sm" data-act="wide" title="Read full screen"><span class="i-expand"></span><span class="lbl">${st.pane === "wide" ? "Back to table" : "Expand"}</span></button><button class="ghost sm" data-act="close" title="Hide the case file (C)"><span class="i-collapse"></span><span class="lbl">Hide</span></button>`}</div>
      </aside>
      <div class="cp-body" tabindex="0"></div>`;
    const body = $(".cp-body", host);
    const input = $(".cp-search input", host);
    const results = $(".cp-results", host);
    const count = $(".cp-count", host);
    let hits = [], cur = -1;

    function offsetIn(el) { return el.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop; }
    function goto(target, flash = true) {
      const id = target.startsWith("sec-") || target.startsWith("exhibit-") ? target : "sec-" + target;
      const el = body.querySelector("#" + CSS.escape(id));
      if (!el) return;
      body.scrollTop = Math.max(0, offsetIn(el) - 14);
      if (flash && id.startsWith("exhibit-")) { el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1400); }
      spy();
    }
    function decorate() {
      $$(".cp-sec", body).forEach((sec) => {
        const head = $(".paper-head", sec);
        if (head && !$(".fav", head)) head.insertAdjacentHTML("afterbegin", `<button class="fav" data-fav="${sec.id}" title="Add to favourites"></button>`);
      });
      $$(".exhibit[data-exhibit] > figcaption", body).forEach((fc) => {
        const id = "exhibit-" + fc.parentElement.dataset.exhibit;
        if (!$(".fav", fc)) fc.insertAdjacentHTML("beforeend", `<button class="fav sm" data-fav="${id}" title="Add to favourites"></button>`);
      });
      $$(".fav", body).forEach((b) => {
        b.setAttribute("aria-pressed", st.favs.includes(b.dataset.fav));
        b.onclick = () => toggleFav(b.dataset.fav);
      });
      $$("[data-goto]", body).forEach((b) => (b.onclick = () => goto(b.dataset.goto)));
    }
    function toggleFav(id) {
      const i = st.favs.indexOf(id);
      if (i >= 0) st.favs.splice(i, 1); else st.favs.push(id);
      save();
      $$(`.fav[data-fav="${id}"]`, body).forEach((b) => b.setAttribute("aria-pressed", st.favs.includes(id)));
      renderFavs();
      toast(i >= 0 ? "Removed from favourites" : "Added to favourites");
    }
    function renderFavs() {
      const ul = $(".cp-favs", host);
      const items = st.favs.map((id) => [id, favLabel(id, secs)]).filter(([, l]) => l);
      ul.innerHTML = items.length
        ? items.map(([id, l]) => `<li><button class="cp-fav" data-target="${id}"><span class="star" aria-hidden="true">★</span><span><b>${esc(l.title)}</b>${l.sub ? `<em>${esc(l.sub)}</em>` : ""}</span></button><button class="cp-unfav" data-unfav="${id}" title="Remove">×</button></li>`).join("")
        : `<li class="cp-empty">Click ☆ on a section or exhibit to pin it here.</li>`;
      $$("[data-target]", ul).forEach((b) => (b.onclick = () => goto(b.dataset.target)));
      $$("[data-unfav]", ul).forEach((b) => (b.onclick = () => toggleFav(b.dataset.unfav)));
    }
    let lastActive = null;
    function spy() {
      const y = body.scrollTop + 60;
      let active = secs[0].id;
      $$(".cp-sec", body).forEach((s) => { if (offsetIn(s) <= y) active = s.dataset.sec; });
      st.caseScroll = body.scrollTop;
      if (active === lastActive) return;
      lastActive = active;
      st.caseTab = active;
      $$(".cp-link", host).forEach((b) => b.setAttribute("aria-current", b.dataset.target === "sec-" + active));
      $$(".cp-exh", host).forEach((u) => u.classList.toggle("open", u.dataset.for === active));
      const btn = $(`.cp-link[data-target="sec-${active}"]`, host);
      const sc = $(".cp-scroll", host);
      if (btn && sc) {
        const r = btn.getBoundingClientRect(), p = sc.getBoundingClientRect();
        if (r.top < p.top || r.bottom > p.bottom) sc.scrollTop += r.top - p.top - 40;
      }
    }
    let raf = 0, saveT = 0;
    body.addEventListener("scroll", () => {
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; spy(); });
      clearTimeout(saveT); saveT = setTimeout(save, 400);
    });

    /* search: highlight every match in the document and list them in the sidebar */
    function clearMarks() {
      $$("mark.hit", body).forEach((m) => m.replaceWith(document.createTextNode(m.textContent)));
      body.normalize();
    }
    function search(q) {
      clearMarks();
      hits = []; cur = -1;
      q = q.trim();
      if (q.length < 2) { results.hidden = true; results.innerHTML = ""; count.textContent = ""; host.classList.remove("searching"); return; }
      const re = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (n.parentElement.closest("svg, button, script") || !n.nodeValue.trim() ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      nodes.forEach((node) => {
        const text = node.nodeValue;
        re.lastIndex = 0;
        if (!re.test(text)) return;
        re.lastIndex = 0;
        const frag = document.createDocumentFragment();
        let last = 0, m;
        while ((m = re.exec(text))) {
          frag.appendChild(document.createTextNode(text.slice(last, m.index)));
          const mk = document.createElement("mark");
          mk.className = "hit";
          mk.textContent = m[0];
          frag.appendChild(mk);
          hits.push({ el: mk, ctx: text, at: m.index, len: m[0].length });
          last = m.index + m[0].length;
        }
        frag.appendChild(document.createTextNode(text.slice(last)));
        node.replaceWith(frag);
      });
      host.classList.add("searching");
      count.textContent = hits.length ? `${hits.length}` : "0";
      results.hidden = false;
      if (!hits.length) { results.innerHTML = `<p class="cp-empty">No matches for “${esc(q)}”.</p>`; return; }
      results.innerHTML = hits.slice(0, 60).map((h, i) => {
        const sec = h.el.closest(".cp-sec");
        const s = secs.find((x) => x.id === sec.dataset.sec);
        const a = Math.max(0, h.at - 38), b = Math.min(h.ctx.length, h.at + h.len + 50);
        return `<button class="cp-hit" data-i="${i}"><b>${esc(s ? s.tab : "")}</b><span>${a > 0 ? "…" : ""}${esc(h.ctx.slice(a, h.at))}<mark>${esc(h.ctx.substr(h.at, h.len))}</mark>${esc(h.ctx.slice(h.at + h.len, b))}${b < h.ctx.length ? "…" : ""}</span></button>`;
      }).join("") + (hits.length > 60 ? `<p class="cp-empty">Showing the first 60 of ${hits.length}. Press Enter to step through all of them.</p>` : "");
      $$(".cp-hit", results).forEach((b) => (b.onclick = () => focusHit(+b.dataset.i)));
    }
    function focusHit(i) {
      if (!hits.length) return;
      cur = (i + hits.length) % hits.length;
      hits.forEach((h, j) => h.el.classList.toggle("cur", j === cur));
      const el = hits[cur].el;
      body.scrollTop = Math.max(0, offsetIn(el) - body.clientHeight / 3);
      $$(".cp-hit", results).forEach((b) => b.classList.toggle("cur", +b.dataset.i === cur));
      count.textContent = `${cur + 1}/${hits.length}`;
      spy();
    }
    let qT = 0;
    input.addEventListener("input", () => { clearTimeout(qT); qT = setTimeout(() => search(input.value), 160); });
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter") { e.preventDefault(); focusHit(cur + (e.shiftKey ? -1 : 1)); }
      else if (e.key === "Escape") { input.value = ""; search(""); input.blur(); }
    });

    /* ---------- annotations: select text, then highlight / bold / italic / underline / strike / erase ---------- */
    const annBar = document.createElement("div");
    annBar.className = "ann-bar";
    annBar.hidden = true;
    annBar.innerHTML = `
      <button data-ann="hl-y" class="sw y" title="Highlight yellow"></button>
      <button data-ann="hl-g" class="sw g" title="Highlight green"></button>
      <button data-ann="hl-b" class="sw b" title="Highlight blue"></button>
      <button data-ann="hl-p" class="sw p" title="Highlight pink"></button>
      <span class="sep"></span>
      <button data-ann="b" title="Bold (Ctrl/Cmd+B)"><b>B</b></button>
      <button data-ann="i" title="Italic (Ctrl/Cmd+I)"><i>I</i></button>
      <button data-ann="u" title="Underline (Ctrl/Cmd+U)"><u>U</u></button>
      <button data-ann="s" title="Strikethrough"><s>S</s></button>
      <span class="sep"></span>
      <button data-ann="erase" class="erase" title="Erase annotations in the selection"><span class="i-erase"></span>Erase</button>`;
    document.body.appendChild(annBar);
    const ANN_CLASSES = ["hl-y", "hl-g", "hl-b", "hl-p", "b", "i", "u", "s"];
    function selRange() {
      const sel = window.getSelection();
      if (!sel.rangeCount || sel.isCollapsed) return null;
      const r = sel.getRangeAt(0);
      if (!body.contains(r.commonAncestorContainer)) return null;
      return r;
    }
    function textNodesIn(r) {
      const root = r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer;
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
        acceptNode: (n) => (!n.nodeValue.trim() || n.parentElement.closest("svg, button, .fav, figcaption .ex-no") || !r.intersectsNode(n) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
      });
      const out = [];
      while (w.nextNode()) out.push(w.currentNode);
      return out;
    }
    function applyAnn(kind) {
      const r = selRange();
      if (!r) return;
      clearMarks();
      const nodes = textNodesIn(r);
      if (kind === "erase") {
        // Remove annotations only from the selected text: split each annotated span around it.
        nodes.forEach((n) => {
          const start = n === r.startContainer ? r.startOffset : 0;
          const end = n === r.endContainer ? r.endOffset : n.nodeValue.length;
          if (end <= start) return;
          let t = n;
          if (end < t.nodeValue.length) t.splitText(end);
          if (start > 0) t = t.splitText(start);
          let sp = t.parentElement.closest(".an");
          while (sp && body.contains(sp)) {
            const before = document.createRange(); before.setStart(sp, 0); before.setEndBefore(t);
            const after = document.createRange(); after.setStartAfter(t); after.setEnd(sp, sp.childNodes.length);
            const bFrag = before.extractContents(), aFrag = after.extractContents();
            if (bFrag.textContent) { const c = sp.cloneNode(false); c.appendChild(bFrag); sp.before(c); }
            if (aFrag.textContent) { const c = sp.cloneNode(false); c.appendChild(aFrag); sp.after(c); }
            // t may sit inside non-annotation markup within sp (e.g. <strong>): keep that wrapper
            let keep = t; while (keep.parentNode !== sp) keep = keep.parentNode;
            sp.replaceWith(keep);
            sp = t.parentElement.closest(".an");
          }
        });
        body.normalize();
      } else {
        nodes.forEach((n) => {
          let start = n === r.startContainer ? r.startOffset : 0;
          let end = n === r.endContainer ? r.endOffset : n.nodeValue.length;
          if (end <= start) return;
          // If this text already sits in an annotation of the same highlight family, swap colour instead of nesting.
          if (kind.startsWith("hl-")) {
            const own = n.parentElement.closest(".an");
            if (own && own.dataset.k && own.dataset.k.startsWith("hl-") && start === 0 && end === n.nodeValue.length && own.childNodes.length === 1) { own.dataset.k = kind; own.className = "an an-" + kind; return; }
          }
          let target = n;
          if (end < target.nodeValue.length) target.splitText(end);
          if (start > 0) target = target.splitText(start);
          const sp = document.createElement("span");
          sp.className = "an an-" + kind;
          sp.dataset.k = kind;
          target.replaceWith(sp);
          sp.appendChild(target);
        });
      }
      window.getSelection().removeAllRanges();
      annBar.hidden = true;
      persistAnn();
      if (input.value.trim().length >= 2) search(input.value);
    }
    function persistAnn() {
      st.annot = st.annot || {};
      $$(".cp-sec", body).forEach((sec) => {
        const id = sec.dataset.sec;
        const orig = secs.find((x) => x.id === id);
        if (!orig) return;
        const has = !!$(".an", sec);
        if (!has) { delete st.annot[id]; return; }
        const clone = sec.cloneNode(true);
        $$("mark.hit", clone).forEach((m) => m.replaceWith(document.createTextNode(m.textContent)));
        $$(".fav", clone).forEach((f) => f.remove());
        st.annot[id] = { h: hashStr(orig.html), html: clone.innerHTML };
      });
      save();
      renderAnnCount();
    }
    function renderAnnCount() {
      const n = $$(".an", body).length;
      const el = $(".cp-annot", host);
      if (el) { el.hidden = !n; $(".n", el).textContent = n; }
    }
    function placeBar() {
      const r = selRange();
      if (!r) { annBar.hidden = true; return; }
      const rect = r.getBoundingClientRect();
      annBar.hidden = false;
      const w = annBar.offsetWidth, h = annBar.offsetHeight;
      let x = rect.left + rect.width / 2 - w / 2, y = rect.top - h - 10;
      if (y < 64) y = rect.bottom + 10;
      x = Math.max(8, Math.min(window.innerWidth - w - 8, x));
      annBar.style.left = x + "px"; annBar.style.top = y + "px";
      if (anim() && annBar._shownFor !== r.toString()) G.fromTo(annBar, { y: 6, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.25, ease: "power2.out" });
      annBar._shownFor = r.toString();
    }
    annBar.addEventListener("mousedown", (e) => e.preventDefault()); // keep the selection while clicking the toolbar
    $$("[data-ann]", annBar).forEach((b) => b.addEventListener("click", () => applyAnn(b.dataset.ann)));
    body.addEventListener("mouseup", () => setTimeout(placeBar, 0));
    body.addEventListener("keyup", (e) => { if (e.shiftKey || e.key.startsWith("Arrow")) placeBar(); });
    body.addEventListener("scroll", () => { if (!annBar.hidden) placeBar(); });
    body.addEventListener("keydown", (e) => {
      if (!(e.metaKey || e.ctrlKey) || !selRange()) return;
      const k = { b: "b", i: "i", u: "u" }[e.key.toLowerCase()];
      if (k) { e.preventDefault(); applyAnn(k); }
    });
    const onDocDown = (e) => { if (!annBar.contains(e.target) && !body.contains(e.target)) annBar.hidden = true; };
    document.addEventListener("mousedown", onDocDown);
    // remove the toolbar when this pane is replaced
    const mo = new MutationObserver(() => { if (!document.body.contains(host) || !host.contains(body)) { annBar.remove(); document.removeEventListener("mousedown", onDocDown); mo.disconnect(); } });
    mo.observe(document.body, { childList: true, subtree: true });

    body.innerHTML = docHtml;
    renderAnnCount();
    decorate();
    renderFavs();
    $$(".cp-link, .cp-sublink", host).forEach((b) => b.addEventListener("click", () => goto(b.dataset.target)));
    $$("[data-act]", host).forEach((b) => b.addEventListener("click", () => setPane(b.dataset.act === "wide" ? (st.pane === "wide" ? "split" : "wide") : "closed")));
    $(".cp-rail", host).addEventListener("click", () => setPane("split"));
    if (opts.startAt) goto(opts.startAt, false);
    else body.scrollTop = st.caseScroll || 0;
    spy();
    host._show = (id) => goto(id);
    host._search = () => { input.focus(); input.select(); };
    $("[data-clear-ann]", host).addEventListener("click", () => {
      openModal(`<h2>Clear all annotations?</h2><p>This removes every highlight and text style you added to the case file.</p><div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="doClearAnn">Clear all</button></div>`,
        (m) => $("#doClearAnn", m).addEventListener("click", () => { $$(".an", body).forEach((sp) => sp.replaceWith(...sp.childNodes)); body.normalize(); persistAnn(); closeModal(); toast("Annotations cleared"); }));
    });
  }
  function setPane(mode) {
    st.pane = mode;
    save();
    const layout = $(".play");
    if (layout) {
      layout.dataset.pane = mode;
      const w = $('.cp-foot [data-act="wide"] .lbl');
      if (w) w.textContent = mode === "wide" ? "Back to table" : "Expand";
    }
    renderTopbar();
  }

  /* ---------- screens ---------- */
  function render() {
    keyHandler = null;
    if (G && st.stage !== "intro") G.killTweensOf(".pl-card");
    closeModal();
    renderTopbar();
    const stage = $("#stage");
    stage.className = "stage stage-" + st.stage;
    document.documentElement.classList.toggle("reduce-motion", !!st.prefs.reduce);
    ({
      intro: screenIntro,
      onboarding: screenOnboarding,
      videos: screenVideos,
      case: screenCase,
      pre: () => screenRound("pre"),
      preResults: () => screenResults("pre"),
      post: () => screenRound("post"),
      postResults: () => screenResults("post"),
    }[st.stage] || screenIntro)(stage);
    stage.scrollTop = 0;
    if (isPresenter()) liveSync();
  }

  /* Preloader + title */
  function preloaderMarkup() {
    const backs = Array.from({ length: 5 }, (_, i) => `<div class="pl-card" style="--i:${i}"><div class="card-back"></div></div>`).join("");
    return `<section class="felt intro">
      <div class="pl-deck" aria-hidden="true">${backs}</div>
      <div class="intro-copy">
        <p class="eyebrow light" id="plBrand">Yaramaika · Fintellect</p>
        <h1 id="plTitle">Critical Thinking Simulation</h1>
        <p class="tagline" id="plTag">Loading the case file…</p>
        <div class="pl-bar"><i id="plBar"></i></div>
        <div class="intro-actions" id="plActions"></div>
      </div>
    </section>`;
  }
  function screenIntro(stage) {
    if (!$(".intro", stage)) { stage.innerHTML = preloaderMarkup(); fanDeck(); }
    const c = D.config.preloader;
    $("#plBrand").textContent = D.config.brand;
    $("#plTitle").textContent = c.headline;
    $("#plTag").textContent = c.tagline;
    $("#plBar").style.width = "100%";
    const old = $("#liveIntro"); if (old) old.remove();
    if (introLiveActions()) return;
    const saved = st.reached >= 0;
    $("#plActions").innerHTML = saved
      ? `<button class="btn gold lg" id="plGo">Continue where you left off</button><button class="btn ghost-light" id="plNew">Start again</button>`
      : `<button class="btn gold lg" id="plGo">Begin</button>`;
    $("#plGo").addEventListener("click", () => { sfx("deal"); go(saved ? STAGES[Math.max(0, Math.min(st.reached, STAGES.length - 1))].id : "onboarding"); });
    if (saved) $("#plNew").addEventListener("click", restart);
    $("#plActions").insertAdjacentHTML("afterend", `<p class="live-links" id="liveIntro"><a href="?join=">Join a live training</a><span>·</span><a href="?present">Present a live training</a></p>`);
    $("#plGo").focus();
  }

  /* Shared card-table play area */
  function handMarkup(cards, opts) {
    const n = cards.length;
    const mid = (n - 1) / 2;
    return cards.map((c, i) => {
      const off = i - mid;
      const rot = off * (opts.spread || 5);
      const dy = Math.abs(off) * Math.abs(off) * 3;
      const played = opts.picked === c.id;
      return `<button class="pcard hand-card ${c.wild ? "wild" : ""} ${played ? "played" : ""}" data-id="${esc(c.id)}" style="--i:${i};--rot:${rot}deg;--dy:${dy}px" aria-pressed="${played}" aria-label="Card ${c.label}: ${esc(c.text)}">
        <span class="pc-inner"><span class="face front">
          <span class="pc-corner">${esc(c.label)}</span>
          ${c.wild ? `<span class="pc-kicker">Wild card</span>` : ""}
          <span class="pc-text">${esc(c.text)}</span>
          <span class="pc-corner br">${esc(c.label)}</span>
        </span><span class="face back"><span class="card-back ${opts.deck || ""}"></span></span></span>
      </button>`;
    }).join("");
  }
  function slotMarkup(card, label) {
    if (!card) return `<div class="slot empty"><span>${esc(label || "Play a card here")}</span></div>`;
    return `<div class="slot filled"><button class="pcard slot-card ${card.wild ? "wild" : ""}" data-id="${esc(card.id)}" title="Take this card back">
      <span class="pc-inner"><span class="face front"><span class="pc-corner">${esc(card.label)}</span>${card.wild ? `<span class="pc-kicker">Wild card</span>` : ""}<span class="pc-text">${esc(card.text)}</span><span class="pc-corner br">${esc(card.label)}</span></span></span>
    </button><span class="slot-hint">Click to take back</span></div>`;
  }
  /* Cards can be clicked or dragged. Drag a hand card onto the table to play it;
     drag the played card back down to the hand to take it back. */
  function bindHand(root, onPick) {
    document.querySelectorAll("body > .drag-ghost").forEach((g) => { G && G.killTweensOf(g); g.remove(); });
    const mid = $(".tbl-mid", root), hand = $(".hand", root), slot = $(".slot", root);
    const inside = (r, x, y, pad = 0) => x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
    function draggable(card, kind) {
      let sx = 0, sy = 0, ghost = null, dragging = false, startRect = null, ox = 0, oy = 0, pid = null;
      // The gesture is tracked on window, not the card, so a release anywhere
      // (outside the card, outside the window, after a re-render) always ends it.
      const listen = (on) => {
        const f = on ? "addEventListener" : "removeEventListener";
        window[f]("pointermove", move, true);
        window[f]("pointerup", end, true);
        window[f]("pointercancel", end, true);
        window[f]("blur", end);
        window[f]("keydown", esc, true);
        document[f]("visibilitychange", end);
      };
      const esc = (e) => { if (e.key === "Escape") end({ type: "cancel" }); };
      card.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        if (startRect) end({ type: "cancel" });
        sx = e.clientX; sy = e.clientY; dragging = false; pid = e.pointerId;
        startRect = card.getBoundingClientRect();
        ox = sx - startRect.left; oy = sy - startRect.top;
        listen(true);
      });
      function move(e) {
        if (!startRect || (pid != null && e.pointerId !== pid)) return;
        // Button already up but no pointerup arrived (e.g. released outside the window)
        if (e.buttons === 0) { end({ type: "pointerup", clientX: e.clientX, clientY: e.clientY }); return; }
        if (!dragging) {
          if (Math.hypot(e.clientX - sx, e.clientY - sy) < 6) return;
          dragging = true;
          ghost = card.cloneNode(true);
          ghost.classList.add("drag-ghost");
          ghost.classList.remove("played");
          Object.assign(ghost.style, { left: startRect.left + "px", top: startRect.top + "px", width: startRect.width + "px", height: startRect.height + "px" });
          document.body.appendChild(ghost);
          if (G) {
            ghost._qx = G.quickTo(ghost, "x", { duration: 0.28, ease: "power3.out" });
            ghost._qy = G.quickTo(ghost, "y", { duration: 0.28, ease: "power3.out" });
            ghost._qr = G.quickTo(ghost, "rotation", { duration: 0.45, ease: "power2.out" });
            G.to(ghost, { scale: 1.07, duration: 0.3 });
          }
          card.classList.add("drag-src");
          root.classList.add(kind === "hand" ? "dragging-in" : "dragging-out");
          sfx();
        }
        e.preventDefault();
        const x = e.clientX - ox, y = e.clientY - oy;
        const tilt = Math.max(-10, Math.min(10, (e.clientX - sx) / 18));
        if (ghost._qx) { ghost._qx(x - startRect.left); ghost._qy(y - startRect.top); ghost._qr(tilt); }
        else ghost.style.transform = `translate(${x - startRect.left}px, ${y - startRect.top}px) rotate(${tilt}deg) scale(1.06)`;
        const over = kind === "hand" ? inside(mid.getBoundingClientRect(), e.clientX, e.clientY) : inside(hand.getBoundingClientRect(), e.clientX, e.clientY, 20);
        root.classList.toggle("drop-ok", over);
      }
      function end(e) {
        if (!startRect) return;
        if (e && e.pointerId != null && pid != null && e.pointerId !== pid) return;
        listen(false);
        const wasDragging = dragging;
        startRect = null; dragging = false; pid = null;
        if (!wasDragging) return;
        const ok = root.classList.contains("drop-ok") && e && e.type === "pointerup" && root.isConnected;
        root.classList.remove("dragging-in", "dragging-out", "drop-ok");
        card._suppressClick = true;
        setTimeout(() => (card._suppressClick = false), 0);
        const g = ghost; ghost = null;
        if (!g) return;
        const from = g.getBoundingClientRect();
        if (ok) {
          G && G.killTweensOf(g);
          g.remove();
          onPick(kind === "hand" ? card.dataset.id : null, from);
        } else {
          // spring back to where it came from
          const done = () => { g.remove(); card.classList.remove("drag-src"); };
          if (anim() && card.isConnected) { G.killTweensOf(g); G.to(g, { x: 0, y: 0, rotation: 0, scale: 1, duration: 0.6, ease: "back.out(1.3)", onComplete: done }); }
          else { G && G.killTweensOf(g); done(); }
        }
      }
      card.addEventListener("click", (e) => {
        if (card._suppressClick) { e.preventDefault(); return; }
        if (kind === "hand") onPick(card.dataset.id, card.getBoundingClientRect());
        else onPick(null);
      });
      card.addEventListener("dragstart", (e) => e.preventDefault());
    }
    $$(".hand-card", root).forEach((b) => draggable(b, "hand"));
    const sc = $(".slot-card", root);
    if (sc) draggable(sc, "slot");
    void slot;
  }


  /* 1. Onboarding */
  function screenOnboarding(stage, dealt = true) {
    const Q = D.onboarding.questions;
    const idx = Math.min(st.ob.idx, Q.length - 1);
    const q = Q[idx];
    const pick = st.ob.picks[q.id];
    const cards = q.options.map((o, i) => ({ id: o.id, text: o.text, label: LETTERS[i] }));
    const picked = cards.find((c) => c.id === pick);
    stage.innerHTML = `<section class="felt table-full onb">
      <div class="tbl-head">
        <div><p class="eyebrow light">${esc(D.onboarding.title)}</p><h1 class="tbl-title">Situation ${idx + 1} of ${Q.length}</h1></div>
        <div class="pips">${Q.map((x, i) => `<button class="pip ${st.ob.picks[x.id] ? "answered" : ""} ${i === idx ? "current" : ""}" data-i="${i}" aria-label="Situation ${i + 1}"></button>`).join("")}</div>
      </div>
      ${idx === 0 && !pick ? `<p class="tbl-intro">${esc(D.onboarding.intro)}</p>` : ""}
      <div class="tbl-mid">
        <article class="qcard" aria-live="polite">
          <span class="pc-corner">${idx + 1}</span>
          <p class="q-skill">${esc(q.skill)}</p>
          <h2 class="q-prompt">${esc(q.prompt)}</h2>
          <span class="pc-corner br">${idx + 1}</span>
        </article>
        ${slotMarkup(picked, "Play the card closest to what you'd do")}
      </div>
      <div class="hand" style="--n:${cards.length}">${handMarkup(cards, { picked: pick })}</div>
      <div class="tbl-foot">
        <button class="btn ghost-light" id="obBack" ${idx === 0 ? "disabled" : ""}>← Back</button>
        <span class="foot-hint">Drag a card onto the table, or click it · keys 1–${cards.length}</span>
        <button class="btn gold" id="obNext" ${pick || isPresenter() ? "" : "disabled"}>${idx === Q.length - 1 ? "Finish profile" : "Next situation"} →</button>
      </div>
    </section>`;
    const pickCard = (id, from) => {
      st.ob.picks[q.id] = id === st.ob.picks[q.id] ? undefined : id;
      if (!id) delete st.ob.picks[q.id];
      save();
      sfx();
      screenOnboarding(stage, false);
      if (id && from) flyFrom($(".slot-card", stage), from);
    };
    bindHand(stage, pickCard);
    if (dealt) { dealQuestion($(".qcard", stage)); dealHand(stage); }
    $$(".pip", stage).forEach((p) => p.addEventListener("click", () => { st.ob.idx = +p.dataset.i; save(); screenOnboarding(stage); }));
    $("#obBack").addEventListener("click", () => { st.ob.idx = idx - 1; save(); sfx("deal"); screenOnboarding(stage); });
    const next = () => {
      if (!st.ob.picks[q.id] && !isPresenter()) return;
      if (following()) return;
      sfx("deal");
      if (idx < Q.length - 1) { st.ob.idx = idx + 1; save(); screenOnboarding(stage); }
      else profileSummary();
    };
    $("#obNext").addEventListener("click", next);
    keyHandler = (e) => {
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= cards.length) { const c = cards[n - 1]; pickCard(c.id, $(`.hand-card[data-id="${c.id}"]`, stage)?.getBoundingClientRect()); }
      else if (e.key === "Enter" || e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft" && idx > 0) $("#obBack").click();
    };
  }
  function profileSummary() {
    const Q = D.onboarding.questions;
    const rows = Q.map((q) => `<li><span class="ps-skill">${esc(q.skill)}</span><span class="ps-pick">${esc((q.options.find((o) => o.id === st.ob.picks[q.id]) || {}).text || "–")}</span></li>`).join("");
    openModal(`<h2>Your thinking profile is set</h2><p class="muted">Here is the hand you played. We'll come back to these habits in the debrief.</p><ul class="profile-list">${rows}</ul>
      <div class="modal-actions"><button class="btn ghost" data-close>Review my answers</button><button class="btn primary" id="toVideos">Continue to the briefing →</button></div>`,
      (m) => $("#toVideos", m).addEventListener("click", () => go("videos")));
  }

  /* 2. Videos */
  function screenVideos(stage) {
    const V = D.config.videos;
    const watched = st.videos.watched;
    const count = V.items.filter((v) => watched[v.id]).length;
    const allowNext = !V.requireWatching || count === V.items.length;
    stage.innerHTML = `<section class="felt table-full videos">
      <div class="tbl-head"><div><p class="eyebrow light">Briefing</p><h1 class="tbl-title">${esc(V.title)}</h1></div><p class="tbl-count">${count} of ${V.items.length} watched</p></div>
      <p class="tbl-intro">${esc(V.intro)}</p>
      <div class="video-row">${V.items.map((v, i) => `
        <button class="vcard ${watched[v.id] ? "watched" : ""}" data-v="${i}" style="--i:${i}">
          <span class="v-thumb" ${v.poster ? `style="background-image:url('${esc(v.poster)}')"` : ""}><span class="v-play" aria-hidden="true"></span><span class="v-no">${i + 1}</span></span>
          <span class="v-body"><b>${esc(v.title)}</b><span>${esc(v.description)}</span></span>
          <span class="v-foot">${watched[v.id] ? "✓ Watched" : v.src ? esc(v.duration || "Play") : "Video coming soon"}</span>
        </button>`).join("")}</div>
      <div class="tbl-foot">
        <button class="btn ghost-light" id="vBack">← Profile</button>
        <span class="foot-hint">${allowNext ? "" : "Watch all five videos to continue"}</span>
        <button class="btn gold" id="vNext" ${allowNext ? "" : "disabled"}>Open the case file →</button>
      </div>
    </section>`;
    $$(".vcard", stage).forEach((b) => b.addEventListener("click", () => openVideo(+b.dataset.v)));
    if (anim() && !stage._vdealt) G.from($$(".vcard", stage), { y: 60, rotation: (i) => (i - 2) * 3, autoAlpha: 0, duration: 0.8, stagger: 0.12, clearProps: "transform,visibility,opacity" });
    $("#vBack").addEventListener("click", () => go("onboarding"));
    $("#vNext").addEventListener("click", () => go("case"));
  }
  function openVideo(i) {
    const V = D.config.videos.items;
    const v = V[i];
    const markWatched = () => { st.videos.watched[v.id] = true; save(); };
    if (following() && LV.remote.video !== i) return; // in follow mode the presenter picks the video
    const player = v.src
      ? `<video controls autoplay playsinline ${v.poster ? `poster="${esc(v.poster)}"` : ""} src="${esc(v.src)}"></video>`
      : `<div class="video-ph"><span class="v-play big" aria-hidden="true"></span><b>Video ${i + 1} is coming soon</b><span>Add the file to <code>videos/</code> and set its <code>src</code> in <code>data/config.json</code>.</span></div>`;
    openModal(`<div class="vm-head"><span class="eyebrow">Video ${i + 1} of ${V.length}</span><h2>${esc(v.title)}</h2><p class="muted">${esc(v.description)}</p></div>${player}
      <div class="modal-actions"><button class="btn ghost" data-close>Close</button>${i < V.length - 1 ? `<button class="btn primary" id="vmNext">${v.src ? "Next video →" : "Mark as watched & next →"}</button>` : `<button class="btn primary" id="vmDone">${v.src ? "Done" : "Mark as watched"}</button>`}</div>`,
      (m) => {
        const vid = $("video", m);
        if (vid) vid.addEventListener("ended", markWatched);
        const nx = $("#vmNext", m), dn = $("#vmDone", m);
        if (nx) nx.addEventListener("click", () => { markWatched(); render(); openVideo(i + 1); });
        if (dn) dn.addEventListener("click", () => { markWatched(); render(); });
      }, "wide");
    liveVideo = i;
    liveSync();
  }

  /* 3. Case reading */
  function screenCase(stage) {
    stage.innerHTML = `<section class="reading"><aside class="casepane reading-pane" id="casePane"></aside></section>`;
    mountCasePane($("#casePane", stage), { reading: true });
    $("#toPre").addEventListener("click", () => go(st.pre.locked ? "preResults" : "pre"));
  }

  /* 4. Pre / post rounds */
  function roundData(round) { return round === "pre" ? D.pre : D.post; }
  function screenRound(round) {
    const stage = $("#stage");
    const RD = roundData(round);
    stage.innerHTML = `<section class="play" data-pane="${st.pane}" data-round="${round}">
      <aside class="casepane" id="casePane"></aside>
      <div class="felt table-area" id="tableArea"></div>
    </section>`;
    mountCasePane($("#casePane", stage));
        renderTableArea(round, true);
    keyHandler = (e) => {
      if (e.target.matches("textarea, input")) return;
      const R = st[round];
      const q = RD.questions[R.idx];
      const n = parseInt(e.key, 10);
      const hand = $$("#tableArea .hand-card");
      if (n >= 1 && n <= hand.length) hand[n - 1].click();
      else if (e.key.toLowerCase() === "w") { const w = $("#tableArea .hand-card.wild"); if (w) w.click(); }
      else if (e.key === "ArrowRight" && R.idx < RD.questions.length - 1) move(round, 1);
      else if (e.key === "ArrowLeft" && R.idx > 0) move(round, -1);
      else if (e.key === "Backspace" && R.picks[q.id]) { e.preventDefault(); pick(round, q, null); }
    };
  }
  function move(round, d) {
    if (following()) return;
    st[round].idx += d;
    save();
    sfx("deal");
    renderTableArea(round, true);
  }
  function pick(round, q, id, from) {
    const R = st[round];
    if (R.locked) return;
    if (!id || R.picks[q.id] === id) delete R.picks[q.id];
    else R.picks[q.id] = id;
    save();
    sfx();
    renderTableArea(round, false);
    if (id && from) flyFrom($("#tableArea .slot-card"), from);
  }
  function answeredCount(round) {
    const R = st[round], Q = roundData(round).questions;
    return Q.filter((q) => (isReflection(q) ? (R.notes[q.id] || "").trim() : R.picks[q.id])).length;
  }
  function renderTableArea(round, dealt) {
    const area = $("#tableArea");
    const RD = roundData(round);
    const R = st[round];
    const Q = RD.questions;
    R.idx = Math.max(0, Math.min(R.idx, Q.length - 1));
    const q = Q[R.idx];
    const reflect = isReflection(q);
    const deck = round === "post" ? "deck-post" : "";
    const done = answeredCount(round);
    let handHtml = "", slotHtml = "";
    let cards = [];
    if (!reflect) {
      const ids = ensureDeal(round, q);
      cards = ids.map((id, i) => ({ id, text: optText(q, id), label: LETTERS[i] }));
      if (D.config.deal.wildCard) cards.push({ id: "wild", text: D.config.deal.wildCardText, label: "W", wild: true });
      const p = cards.find((c) => c.id === R.picks[q.id]);
      handHtml = `<div class="hand" style="--n:${cards.length}">${handMarkup(cards, { picked: R.picks[q.id], deck, spread: 4 })}</div>`;
      slotHtml = slotMarkup(p, "Play your card here");
    } else {
      slotHtml = `<div class="slot note"><label class="note-card"><span class="pc-corner">✎</span><span class="note-l">Your answer</span><textarea id="noteBox" placeholder="Write the answer you would defend…">${esc(R.notes[q.id] || "")}</textarea></label></div>`;
      handHtml = `<p class="hand-empty">${esc(RD.note || "Write your answer on the note card.")}</p>`;
    }
    const pips = Q.map((x, i) => {
      const a = isReflection(x) ? (R.notes[x.id] || "").trim() : R.picks[x.id];
      return `<button class="pip ${a ? "answered" : ""} ${i === R.idx ? "current" : ""} ${deck}" data-i="${i}" title="Card ${i + 1}: ${esc(x.title)}"></button>`;
    }).join("");
    const all = done === Q.length;
    const canLock = round === "post" || isPresenter() ? true : all;
    area.innerHTML = `
      <div class="tbl-head compact">
        <div><p class="eyebrow light">${esc(RD.title)} · ${round === "pre" ? "Round 1" : "Round 2"}</p><h1 class="tbl-title">Card ${R.idx + 1} of ${Q.length}</h1></div>
        <div class="pips small">${pips}</div>
      </div>
      <div class="tbl-mid">
        <article class="qcard round ${deck}">
          <span class="pc-corner">Q${q.number}</span>
          <p class="q-skill">${esc(q.title)}</p>
          <div class="q-scroll"><div class="q-scenario">${window.CaseFile.renderBlocks(q.scenario)}</div>
          ${q.exhibits && q.exhibits.length ? `<div class="q-chips">${q.exhibits.map((x) => `<button class="chip" data-goto="${esc(x)}">See ${esc(x)}</button>`).join("")}</div>` : ""}</div>
          <p class="q-ask">${esc(q.question)}</p>
        </article>
        ${slotHtml}
      </div>
      ${handHtml}
      <div class="tbl-foot">
        <button class="btn ghost-light" id="rPrev" ${R.idx === 0 ? "disabled" : ""}>← Previous</button>
        <span class="foot-hint" title="Keys: 1–${cards.length} play a card, W plays the wild card, arrows move, C toggles the case file">${done} of ${Q.length} answered</span>
        ${R.idx < Q.length - 1 ? `<button class="btn ${all ? "ghost-light" : "gold"}" id="rNext">Next card →</button>` : ""}
        ${R.locked ? `<button class="btn gold locked" id="rLock" disabled>Hand locked in ✓</button>` : `<button class="btn gold ${canLock ? "" : "locked"}" id="rLock" ${canLock ? "" : "disabled"} title="${canLock ? "" : "Answer every card first"}">${isPresenter() ? "Reveal answers" : "Lock in your hand"}</button>`}
      </div>`;
    if (dealt) { sfx("deal"); dealQuestion($(".qcard", area)); dealHand(area); }
    bindHand(area, (id, from) => pick(round, q, id, from));
    $$(".pip", area).forEach((p) => p.addEventListener("click", () => { R.idx = +p.dataset.i; save(); renderTableArea(round, true); }));
    $$("[data-goto]", area).forEach((b) => b.addEventListener("click", () => { setPane("split"); $("#casePane")._show(b.dataset.goto); }));
    $("#rPrev").addEventListener("click", () => move(round, -1));
    const nx = $("#rNext", area);
    if (nx) nx.addEventListener("click", () => move(round, 1));
    if (!R.locked) $("#rLock", area).addEventListener("click", () => confirmLock(round));
    const nb = $("#noteBox", area);
    if (nb) {
      nb.addEventListener("input", () => {
        const had = !!(R.notes[q.id] || "").trim();
        R.notes[q.id] = nb.value;
        save();
        if (had !== !!nb.value.trim()) {
          const pip = $(`.pip[data-i="${R.idx}"]`, area);
          if (pip) pip.classList.toggle("answered", !!nb.value.trim());
          $(".foot-hint", area).textContent = `${answeredCount(round)} of ${Q.length} answered`;
        }
      });
    }
  }
  function confirmLock(round) {
    const Q = roundData(round).questions;
    const missing = Q.length - answeredCount(round);
    openModal(`${isPresenter() ? `<h2>Reveal the answers to everyone?</h2><p>All participants' hands are locked and everyone moves to the ${round === "pre" ? "solution" : "debrief"}.</p>` : `<h2>Lock in your hand?</h2><p>${missing ? `${missing} card${missing > 1 ? "s are" : " is"} still unanswered. ` : "All cards are played. "}Once you lock in, your answers can't be changed${isParticipant() ? "" : ` and the ${round === "pre" ? "solution" : "answer cards"} will be revealed`}.</p>`}
      <div class="modal-actions"><button class="btn ghost" data-close>Keep reviewing</button><button class="btn primary" id="doLock">${isParticipant() ? "Lock in" : isPresenter() ? "Reveal to everyone" : "Lock in and reveal"}</button></div>`,
      (m) => $("#doLock", m).addEventListener("click", () => {
        st[round].locked = true;
        if (isParticipant()) { save(); closeModal(); renderTableArea(round, false); toast("Hand locked in. Your presenter will reveal the answers."); return; }
        if (round === "pre") { st.caseTab = "solution"; st.solutionSeen = false; }
        go(round === "pre" ? "preResults" : "postResults");
      }));
  }

  /* 5. Results */
  function screenResults(round) {
    const stage = $("#stage");
    const RD = roundData(round);
    const Q = RD.questions;
    const R = st[round];
    if (!R.locked) return go(round);
    const scored = Q.filter((q) => !isReflection(q));
    const right = scored.filter((q) => verdict(round, q).ok).length;
    const cards = Q.map((q, i) => {
      const reflect = isReflection(q);
      const v = reflect ? null : verdict(round, q);
      const mine = reflect ? (R.notes[q.id] || "").trim() : optText(q, R.picks[q.id]);
      return `<button class="rcard ${reflect ? "reflect" : v.key}" data-i="${i}" style="--i:${i}">
        <span class="pc-inner"><span class="face back"><span class="card-back ${round === "post" ? "deck-post" : ""}"></span></span>
        <span class="face front">
          <span class="rc-top"><b>Q${q.number}</b><span>${esc(q.title)}</span></span>
          ${reflect ? "" : `<span class="rc-verdict">${esc(v.label)}</span>`}
          <span class="rc-mine"><em>Your ${reflect ? "answer" : "card"}</em>${esc(mine || "–")}</span>
          <span class="rc-ans"><em>Answer card</em>${esc(answerText(q))}</span>
        </span></span>
      </button>`;
    }).join("");
    const head = round === "pre"
      ? `<div class="score"><b>${right}</b><span>of ${scored.length}</span></div><div><p class="eyebrow light">Pre-simulation · Results</p><h1 class="tbl-title">Your hand, revealed</h1><p class="tbl-sub">The case solution is open on the left. Click any card to see the full question.</p></div>`
      : `<div><p class="eyebrow light">Post-simulation · Debrief</p><h1 class="tbl-title">Compare your reasoning</h1><p class="tbl-sub">Each card shows your answer next to the answer card. Click a card to see the full question.</p></div>`;
    stage.innerHTML = `<section class="play" data-pane="${st.pane}" data-round="${round}">
      <aside class="casepane" id="casePane"></aside>
      <div class="felt table-area results">
        <div class="tbl-head results-head">${head}</div>
        <div class="rgrid">${cards}</div>
        <div class="tbl-foot">
          ${round === "pre" ? `<span></span><span class="foot-hint">Ready for round 2?</span><button class="btn gold" id="toPost">Continue to the post-simulation →</button>`
            : `<button class="btn ghost-light" id="toPreRes">← Pre-simulation results</button><span class="foot-hint">That's the end of the simulation.</span><button class="btn gold" id="finish">Finish</button>`}
        </div>
      </div>
    </section>`;
    mountCasePane($("#casePane", stage), { solution: true, startAt: st.caseTab === "solution" && !st.solutionSeen ? "solution" : null });
    st.solutionSeen = true; save();
    // flip the cards over, one after another
    const rc = $$(".rcard", stage);
    const rin = rc.map((c) => $(".pc-inner", c));
    if (!anim()) rc.forEach((c) => c.classList.add("flipped"));
    else {
      G.set(rin, { rotationY: 180 });
      rc.forEach((c) => c.classList.add("flipped"));
      G.timeline({ delay: 0.4 })
        .from(rc, { y: 30, duration: 0.6, stagger: 0.06, ease: "power2.out", clearProps: "transform" })
        .to(rin, { rotationY: 0, duration: 0.8, ease: "power2.inOut", stagger: { each: 0.16, onStart() { if (this.targets()[0] && rin.indexOf(this.targets()[0]) % 3 === 0) sfx(); } } }, 0.3);
    }
    rc.forEach((c) => c.addEventListener("click", () => resultDetail(round, Q[+c.dataset.i])));
    const tp = $("#toPost"); if (tp) tp.addEventListener("click", () => go("post"));
    const tr = $("#toPreRes"); if (tr) tr.addEventListener("click", () => go("preResults"));
    const fin = $("#finish"); if (fin) fin.addEventListener("click", finishModal);
  }
  function resultDetail(round, q) {
    const R = st[round];
    const reflect = isReflection(q);
    let body = "";
    if (reflect) {
      body = `<div class="rd-cols"><div class="rd-box"><em>Your answer</em><p>${esc((R.notes[q.id] || "").trim() || "–")}</p></div><div class="rd-box ans"><em>Answer card</em><p>${esc(answerText(q))}</p></div></div>`;
    } else {
      const dealt = R.deals[q.id] || [];
      const v = verdict(round, q);
      const list = dealt.map((id, i) => `<li class="${id === q.answer ? "is-ans" : ""} ${R.picks[q.id] === id ? "is-pick" : ""}"><span class="rd-l">${LETTERS[i]}</span>${esc(optText(q, id))}${id === q.answer ? ' <b class="tag ok">Answer card</b>' : ""}${R.picks[q.id] === id ? ' <b class="tag">Your card</b>' : ""}</li>`).join("");
      const wild = D.config.deal.wildCard ? `<li class="${!dealt.includes(q.answer) ? "is-ans" : ""} ${R.picks[q.id] === "wild" ? "is-pick" : ""}"><span class="rd-l">W</span>${esc(D.config.deal.wildCardText)}${!dealt.includes(q.answer) ? ' <b class="tag ok">Right call</b>' : ""}${R.picks[q.id] === "wild" ? ' <b class="tag">Your card</b>' : ""}</li>` : "";
      body = `<p class="rd-verdict ${v.key}">${esc(v.label)}</p><ul class="rd-list">${list}${wild}</ul>${dealt.includes(q.answer) ? "" : `<div class="rd-box ans"><em>Answer card (not in your hand)</em><p>${esc(answerText(q))}</p></div>`}`;
    }
    openModal(`<span class="eyebrow">Q${q.number}</span><h2>${esc(q.title)}</h2><div class="q-scenario">${window.CaseFile.renderBlocks(q.scenario)}</div><p class="q-ask">${esc(q.question)}</p>${body}
      <div class="modal-actions"><button class="btn primary" data-close>Close</button></div>`, null, "wide");
  }
  function finishModal() {
    const pre = D.pre.questions;
    const right = pre.filter((q) => verdict("pre", q).ok).length;
    const posts = D.post.questions.length;
    const written = D.post.questions.filter((q) => (st.post.notes[q.id] || "").trim() || st.post.picks[q.id]).length;
    openModal(`<h2>Simulation complete</h2>
      <div class="fin-stats"><div><b>${right}/${pre.length}</b><span>Pre-simulation best answers</span></div><div><b>${written}/${posts}</b><span>Post-simulation answers given</span></div><div><b>${Object.keys(st.videos.watched).length}/${D.config.videos.items.length}</b><span>Briefing videos watched</span></div></div>
      <h3>Your thinking profile</h3><ul class="profile-list">${D.onboarding.questions.map((q) => `<li><span class="ps-skill">${esc(q.skill)}</span><span class="ps-pick">${esc((q.options.find((o) => o.id === st.ob.picks[q.id]) || {}).text || "–")}</span></li>`).join("")}</ul>
      <div class="modal-actions"><button class="btn ghost" data-close>Close</button><button class="btn primary" id="again">Start a new game</button></div>`,
      (m) => $("#again", m).addEventListener("click", () => { closeModal(); restart(true); }));
  }

  function restart(skipConfirm) {
    const doIt = () => {
      const prefs = st.prefs;
      st = fresh();
      st.prefs = prefs;
      save();
      go("onboarding");
    };
    if (skipConfirm === true) return doIt();
    openModal(`<h2>Start again?</h2><p>This clears your profile, answers and progress on this computer.</p><div class="modal-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="doRestart">Start again</button></div>`,
      (m) => $("#doRestart", m).addEventListener("click", () => { closeModal(); doIt(); }));
  }

  /* ---------- live training: presenter controls what participants see ----------
     ?present  → presenter. Gets a room code; whatever the presenter opens (section, card, video)
                 is pushed to every participant. A dock at the bottom drives the session.
     ?join=CODE → participant. Follows the presenter; plays their own cards; can't move sections. */
  let LV = null; // { role, room, id, name, joined, conn, peers, status, remote }
  let liveVideo = null; // index of the video open on this screen
  let lastSent = "";
  const LIVE_STAGES = [{ id: "intro", label: "Title" }].concat(STAGES);
  const DOCK_LABEL = { case: "Case", pre: "Pre-sim", post: "Post-sim" };
  function isPresenter() { return !!LV && LV.role === "presenter"; }
  function isParticipant() { return !!LV && LV.role === "participant"; }
  function following() { return isParticipant() && !!LV.remote && !LV.remote.free; }
  function joinUrl(code) { return location.origin + location.pathname + "?join=" + code; }

  function liveSetup() {
    const q = new URLSearchParams(location.search);
    let saved = null;
    try { saved = JSON.parse(sessionStorage.getItem("ctg-live") || "null"); } catch (e) {}
    if (q.has("present")) {
      const same = saved && saved.role === "presenter";
      LV = { role: "presenter", room: same ? saved.room : window.Live.makeCode(), id: same ? saved.id : window.Live.makeId() };
      KEY += "-presenter";
    } else if (q.has("join")) {
      const room = window.Live.cleanCode(q.get("join"));
      const same = saved && saved.role === "participant" && saved.room === room;
      LV = { role: "participant", room, id: same ? saved.id : window.Live.makeId(), name: same ? saved.name || "" : "", joined: !!(same && saved.name) };
      if (room) KEY += "-live-" + room;
    }
    if (LV) { LV.peers = []; LV.status = "off"; document.body.classList.add("live-" + LV.role); }
  }
  function liveRemember() {
    try { sessionStorage.setItem("ctg-live", JSON.stringify({ role: LV.role, room: LV.room, id: LV.id, name: LV.name || "" })); } catch (e) {}
  }
  function liveStart() {
    if (!LV || LV.conn) return;
    liveRemember();
    LV.conn = window.Live.connect(D.config.live, LV.room, { id: LV.id }, {
      onStatus(s, detail) {
        LV.status = s; LV.statusDetail = detail || "";
        if (s === "live") {
          if (isPresenter()) liveSync(true);
          else LV.conn.send({ t: "hello", id: LV.id });
          liveTrack();
        }
        liveChrome();
      },
      onPeers(list) { LV.peers = list.filter((m) => m && m.id !== LV.id); liveChrome(); },
      onMessage(m) {
        if (!m || !LV) return;
        if (isPresenter()) { if (m.t === "hello") liveSync(true); return; }
        if (m.t === "state" && m.s) applyRemote(m.s);
        else if (m.t === "end") liveEnded();
      },
    });
    if (isPresenter()) setInterval(() => liveSync(true), 15000); // late joiners and dropped messages catch up
  }
  function liveState() {
    return { stage: st.stage, ob: st.ob.idx, pre: st.pre.idx, post: st.post.idx, video: liveVideo, free: !!st.lf.free, hold: !!st.lf.hold };
  }
  function liveSync(force) {
    if (!isPresenter() || !LV.conn) return;
    const s = liveState();
    const j = JSON.stringify(s);
    if (j !== lastSent || force) { lastSent = j; LV.conn.send({ t: "state", s }); }
    liveChrome();
  }
  function doneList(round) {
    if (round === "ob") return D.onboarding.questions.map((q, i) => (st.ob.picks[q.id] ? i : -1)).filter((i) => i >= 0);
    const R = st[round];
    return roundData(round).questions.map((q, i) => ((isReflection(q) ? (R.notes[q.id] || "").trim() : R.picks[q.id]) ? i : -1)).filter((i) => i >= 0);
  }
  function liveTrack() {
    if (!LV || !LV.conn) return;
    if (isPresenter()) return LV.conn.track({ id: LV.id, role: "presenter" });
    if (!LV.joined) return;
    LV.conn.track({ id: LV.id, role: "participant", name: LV.name || "Guest", stage: st.stage,
      obDone: doneList("ob"), preDone: doneList("pre"), postDone: doneList("post"), preLocked: !!st.pre.locked, postLocked: !!st.post.locked });
  }
  function liveAfterSave() {
    if (!LV || !LV.conn) return;
    if (isPresenter()) liveSync(); else liveTrack();
  }

  /* participant: apply what the presenter is showing */
  function applyRemote(s) {
    const first = !LV.remote;
    const prev = LV.remote || {};
    LV.remote = s;
    document.body.classList.toggle("live-follow", !s.free);
    if (!LV.joined) { liveChrome(); return; } // still on the name form
    const stageChanged = st.stage !== s.stage;
    let idxChanged = false;
    if (!s.free || stageChanged) {
      if (st.ob.idx !== s.ob) { st.ob.idx = s.ob; idxChanged = idxChanged || s.stage === "onboarding"; }
      ["pre", "post"].forEach((k) => { if (st[k].idx !== s[k]) { st[k].idx = s[k]; idxChanged = idxChanged || s.stage === k; } });
    }
    if (stageChanged) {
      // The presenter decides when answers are revealed: moving past a round locks it.
      if (["preResults", "post", "postResults"].includes(s.stage) && !st.pre.locked) st.pre.locked = true;
      if (s.stage === "postResults") st.post.locked = true;
      if (s.stage === "preResults" && !st.solutionShown) { st.caseTab = "solution"; st.solutionSeen = false; st.solutionShown = true; }
      st.stage = s.stage;
      const i = STAGES.findIndex((x) => x.id === s.stage);
      if (i > st.reached) st.reached = i;
    }
    save();
    if (stageChanged || first) render();
    else if (idxChanged) {
      if (s.stage === "onboarding") screenOnboarding($("#stage"));
      else if (s.stage === "pre" || s.stage === "post") renderTableArea(s.stage, true);
    }
    if (s.video === null || s.video === undefined) { if (liveVideo !== null && prev.video !== null && prev.video !== undefined) closeModal(); }
    else if (liveVideo !== s.video && (s.video !== prev.video || stageChanged || first)) openVideo(s.video);
    renderHold(s.hold);
    liveChrome();
  }
  function renderHold(on) {
    let el = $("#liveHold");
    if (!on) { if (el) el.remove(); return; }
    if (el) return;
    el = document.createElement("div");
    el.id = "liveHold";
    el.className = "live-hold";
    el.innerHTML = `<div class="lh-card"><span class="lh-dot" aria-hidden="true"></span><p class="eyebrow light">Live training</p><h2>Eyes on the presenter</h2><p>Your screen comes back when the presenter is ready.</p></div>`;
    document.body.appendChild(el);
  }
  function liveEnded() {
    LV.conn.close();
    try { sessionStorage.removeItem("ctg-live"); } catch (e) {}
    document.body.classList.remove("live-participant", "live-follow");
    renderHold(false);
    const pill = $("#livePill"); if (pill) pill.remove();
    LV = null;
    render();
    openModal(`<h2>The live session has ended</h2><p>Thanks for taking part. Your answers stay on this computer, and you can keep exploring the case and your results on your own.</p><div class="modal-actions"><button class="btn primary" data-close>OK</button></div>`);
  }

  /* status pill (participant), dock (presenter), title-screen details (both) */
  function liveChrome() {
    if (!LV) return;
    if (isParticipant()) {
      let pill = $("#livePill");
      if (!pill) { pill = document.createElement("span"); pill.id = "livePill"; pill.className = "live-pill"; $(".tools").prepend(pill); }
      const txt = LV.status === "live" ? (LV.remote ? "Live · " + LV.room : "Waiting for presenter") : LV.status === "error" ? "Reconnecting…" : "Connecting…";
      pill.className = "live-pill " + LV.status;
      pill.textContent = txt;
      pill.title = LV.remote && !LV.remote.free ? "Your presenter is leading this session" : "Your presenter has let you move between cards";
    } else renderDock();
    if (st.stage === "intro") introLive();
  }
  function introLive() {
    const box = $("#liveIntro");
    if (!box) return;
    if (isPresenter()) {
      const n = LV.peers.filter((p) => p.role === "participant").length;
      box.innerHTML = `<div class="lj-row"><span>Join at</span><b class="lj-url">${esc(joinUrl(LV.room))}</b></div>
        <div class="lj-row"><span>Room code</span><b class="lj-code">${esc(LV.room)}</b></div>
        <p class="lj-count"><span class="ld-dot ${LV.status}"></span>${LV.status === "error" ? "Connection problem: " + esc(LV.statusDetail) : `${n} participant${n === 1 ? "" : "s"} joined`}</p>`;
      return;
    }
    if (LV.joined) {
      box.innerHTML = `<p class="lj-wait"><span class="ld-dot ${LV.status}"></span>${LV.status === "error" ? "Can't reach the session. Retrying…" : LV.remote ? `You're in, ${esc(LV.name)}. Waiting for the presenter to start.` : `You're in, ${esc(LV.name)}. Waiting for the presenter to open room ${esc(LV.room)}.`}</p>`;
    }
  }
  function renderDock() {
    let d = $("#liveDock");
    if (!d) {
      d = document.createElement("div");
      d.id = "liveDock";
      d.className = "live-dock";
      $("#app").appendChild(d);
      $("#app").classList.add("has-dock");
      d.addEventListener("click", onDock);
    }
    const people = LV.peers.filter((p) => p.role === "participant");
    const cur = st.stage;
    const round = cur === "onboarding" ? "ob" : cur === "pre" || cur === "post" ? cur : null;
    let mid = "";
    if (round) {
      const total = round === "ob" ? D.onboarding.questions.length : roundData(round).questions.length;
      const idx = round === "ob" ? st.ob.idx : st[round].idx;
      const n = people.filter((p) => (p[round + "Done"] || []).includes(idx)).length;
      const locked = round === "ob" ? "" : `<span class="ld-stat" title="Participants who locked in their hand">🔒 ${people.filter((p) => p[round + "Locked"]).length}/${people.length}</span>`;
      mid = `<div class="ld-q"><button class="ld-btn" data-q="-1" ${idx === 0 ? "disabled" : ""} title="Previous card for everyone">‹</button><span class="ld-pos"><b>${round === "ob" ? "Situation" : "Card"} ${idx + 1}</b> of ${total}</span><button class="ld-btn" data-q="1" ${idx >= total - 1 ? "disabled" : ""} title="Next card for everyone">›</button><span class="ld-stat" title="Participants who answered this card">✓ ${n}/${people.length}</span>${locked}</div>`;
    } else if (cur === "videos") {
      mid = `<div class="ld-q"><span class="ld-pos">Play for everyone</span>${D.config.videos.items.map((v, i) => `<button class="ld-btn ${liveVideo === i ? "on" : ""}" data-video="${i}" ${v.src ? "" : "disabled"} title="${esc(v.title)}${v.src ? "" : " (not added yet)"}">${i + 1}</button>`).join("")}</div>`;
    }
    d.innerHTML = `<div class="ld-room"><span class="ld-dot ${LV.status}" title="${LV.status === "live" ? "Connected" : esc(LV.statusDetail || LV.status)}"></span><span class="ld-live">Live</span>
        <button class="ld-code" data-act="share" title="Show the join link">${esc(LV.room)}</button>
        <button class="ld-people" data-act="people" title="See who joined">${people.length} joined</button></div>
      <nav class="ld-stages" aria-label="Show participants">${LIVE_STAGES.map((x) => `<button class="ld-stage ${x.id === cur ? "on" : ""}" data-stage="${x.id}" title="Show everyone: ${x.label}">${DOCK_LABEL[x.id] || x.label}</button>`).join("")}</nav>
      ${mid}
      <div class="ld-tog">
        <button class="ld-toggle" data-act="free" aria-pressed="${!!st.lf.free}" title="On: participants move between cards on their own. Off: they follow your card.">Free roam</button>
        <button class="ld-toggle warn" data-act="hold" aria-pressed="${!!st.lf.hold}" title="Cover every participant's screen">Hold</button>
        <button class="ld-btn end" data-act="end" title="End the live session">End</button>
      </div>`;
  }
  function liveGo(id) {
    if (id === st.stage) return;
    if (id === "intro") { st.stage = "intro"; save(); render(); return; }
    if (id === "preResults" && !st.pre.locked) { st.caseTab = "solution"; st.solutionSeen = false; }
    go(id);
  }
  function onDock(e) {
    const b = e.target.closest("button");
    if (!b || b.disabled) return;
    if (b.dataset.stage) return liveGo(b.dataset.stage);
    if (b.dataset.q) {
      const d = +b.dataset.q;
      if (st.stage === "onboarding") { st.ob.idx += d; save(); sfx("deal"); screenOnboarding($("#stage")); }
      else move(st.stage, d);
      return;
    }
    if (b.dataset.video) { const i = +b.dataset.video; if (liveVideo === i) closeModal(); else openVideo(i); return; }
    const act = b.dataset.act;
    if (act === "free" || act === "hold") { st.lf[act] = !st.lf[act]; save(); return; }
    if (act === "share") {
      const url = joinUrl(LV.room);
      openModal(`<span class="eyebrow">Live training</span><h2>Ask participants to open this link</h2>
        <p class="share-url"><code>${esc(url)}</code></p><p class="muted">Or open the game, choose “Join a live training” and type the room code <b>${esc(LV.room)}</b>.</p>
        ${window.Live.remoteReady(D.config.live) ? "" : `<p class="warn-note">No Supabase project is set in <code>data/config.json</code> yet, so this session only reaches other tabs of this browser on this computer. Fine for a rehearsal, not for a real training.</p>`}
        <div class="modal-actions"><button class="btn ghost" id="newRoom">Start a new room</button><button class="btn ghost" data-close>Close</button><button class="btn primary" id="copyUrl">Copy link</button></div>`,
        (m) => {
          $("#copyUrl", m).addEventListener("click", () => { navigator.clipboard && navigator.clipboard.writeText(url).then(() => toast("Join link copied"), () => toast("Copy failed. Select the link and copy it.")); });
          $("#newRoom", m).addEventListener("click", () => { try { sessionStorage.removeItem("ctg-live"); } catch (er) {} location.reload(); });
        });
      return;
    }
    if (act === "people") {
      const people = LV.peers.filter((p) => p.role === "participant").sort((a, b) => String(a.name).localeCompare(String(b.name)));
      const label = (id) => (LIVE_STAGES.find((x) => x.id === id) || {}).label || "–";
      const rows = people.map((p) => `<tr><td>${esc(p.name || "Guest")}</td><td>${esc(label(p.stage))}</td><td>${(p.obDone || []).length}/${D.onboarding.questions.length}</td><td>${(p.preDone || []).length}/${D.pre.questions.length}${p.preLocked ? " ✓" : ""}</td><td>${(p.postDone || []).length}/${D.post.questions.length}${p.postLocked ? " ✓" : ""}</td></tr>`).join("");
      openModal(`<span class="eyebrow">Room ${esc(LV.room)}</span><h2>${people.length} participant${people.length === 1 ? "" : "s"}</h2>
        ${people.length ? `<table class="people"><thead><tr><th>Name</th><th>Seeing</th><th>Profile</th><th>Pre-sim</th><th>Post-sim</th></tr></thead><tbody>${rows}</tbody></table><p class="muted">✓ = hand locked in.</p>` : `<p class="muted">Nobody has joined yet.</p>`}
        <div class="modal-actions"><button class="btn primary" data-close>Close</button></div>`, null, "wide");
      return;
    }
    if (act === "end") {
      openModal(`<h2>End the live session?</h2><p>Participants are released from your control and see a short thank-you. Their answers stay on their computers.</p>
        <div class="modal-actions"><button class="btn ghost" data-close>Keep going</button><button class="btn primary" id="doEnd">End session</button></div>`,
        (m) => $("#doEnd", m).addEventListener("click", () => {
          LV.conn.send({ t: "end" });
          try { sessionStorage.removeItem("ctg-live"); } catch (er) {}
          setTimeout(() => { location.href = location.pathname; }, 600);
        }));
    }
  }
  /* title screen variants */
  function introLiveActions() {
    if (isPresenter()) {
      $("#plTag").textContent = "Live training · you are presenting";
      $("#plActions").innerHTML = `<button class="btn gold lg" id="plGo">${st.reached >= 0 ? "Resume the session" : "Start the session"}</button><button class="btn ghost-light" data-act="share" id="plShare">Join link</button>`;
      $("#plGo").addEventListener("click", () => { sfx("deal"); liveGo(st.reached >= 0 ? STAGES[Math.max(0, Math.min(st.reached, STAGES.length - 1))].id : "onboarding"); });
      $("#plShare").addEventListener("click", onDock);
      $("#plActions").insertAdjacentHTML("afterend", `<div class="live-join" id="liveIntro"></div>`);
      introLive();
      return true;
    }
    if (isParticipant()) {
      $("#plTag").textContent = "Live training";
      if (!LV.joined) {
        $("#plActions").innerHTML = `<form class="join-form" id="joinForm" autocomplete="off">
          ${LV.room ? `<p class="jf-room">Room <b>${esc(LV.room)}</b></p>` : `<label><span>Room code</span><input id="jfCode" maxlength="8" required placeholder="e.g. K7Q2M"></label>`}
          <label><span>Your name</span><input id="jfName" maxlength="40" required placeholder="So your presenter knows who's here"></label>
          <button class="btn gold lg" type="submit">Join</button></form>`;
        const f = $("#joinForm");
        f.addEventListener("submit", (ev) => {
          ev.preventDefault();
          const name = $("#jfName").value.trim().slice(0, 40);
          if (!name) return;
          if (!LV.room) {
            const code = window.Live.cleanCode($("#jfCode").value);
            if (!code) return;
            LV.room = code; LV.name = name;
            liveRemember();
            location.search = "?join=" + code;
            return;
          }
          LV.name = name; LV.joined = true;
          liveRemember();
          if (LV.conn) { liveTrack(); if (LV.remote) applyRemote(LV.remote); }
          else liveStart();
          screenIntro($("#stage"));
        });
        $(LV.room ? "#jfName" : "#jfCode").focus();
      } else {
        $("#plActions").innerHTML = "";
        $("#plActions").insertAdjacentHTML("afterend", `<div class="live-join" id="liveIntro"></div>`);
        introLive();
      }
      return true;
    }
    return false;
  }

  /* ---------- global wiring ---------- */
  function wire() {
    $("#btnCase").addEventListener("click", () => setPane(st.pane === "closed" ? "split" : "closed"));
    $("#btnSound").addEventListener("click", () => { st.prefs.sound = !st.prefs.sound; save(); renderTopbar(); if (st.prefs.sound) sfx(); toast(st.prefs.sound ? "Card sounds on" : "Card sounds off"); });
    $("#btnMotion").addEventListener("click", () => { st.prefs.reduce = !st.prefs.reduce; save(); document.documentElement.classList.toggle("reduce-motion", st.prefs.reduce); renderTopbar(); toast(st.prefs.reduce ? "Animations reduced" : "Animations on"); });
    $("#btnRestart").addEventListener("click", () => restart());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !$("#modal").hidden) return closeModal();
      if (!$("#modal").hidden || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key.toLowerCase() === "c" && !e.target.matches("textarea, input") && $(".play")) {
        setPane(st.pane === "closed" ? "split" : "closed");
        return;
      }
      if ((e.key === "/" || (e.key.toLowerCase() === "f" && e.shiftKey)) && !e.target.matches("textarea, input") && $("#casePane") && $("#casePane")._search) {
        e.preventDefault();
        if (st.pane === "closed") setPane("split");
        $("#casePane")._search();
        return;
      }
      if (following() && ["ArrowLeft", "ArrowRight", "Enter"].includes(e.key)) return;
      if (keyHandler) keyHandler(e);
    });
  }

  async function boot() {
    liveSetup();
    st = load() || fresh();
    st.lf = st.lf || { free: false, hold: false };
    document.documentElement.classList.toggle("reduce-motion", !!st.prefs.reduce);
    const stage = $("#stage");
    stage.innerHTML = preloaderMarkup();
    fanDeck();
    const files = { config: "data/config.json", onboarding: "data/onboarding.json", case: "data/case.json", pre: "data/pre-simulation.json", post: "data/post-simulation.json", debrief: "data/debrief.json" };
    const keys = Object.keys(files);
    let loaded = 0;
    const t0 = Date.now();
    try {
      await Promise.all(keys.map(async (k) => {
        const r = await fetch(files[k], { cache: "no-cache" });
        if (!r.ok) throw new Error(files[k] + " (" + r.status + ")");
        D[k] = await r.json();
        loaded++;
        const bar = $("#plBar"); if (bar) bar.style.width = (loaded / keys.length) * 100 + "%";
      }));
    } catch (err) {
      const local = location.protocol === "file:";
      $("#plTag").innerHTML = local
        ? "This game loads its content from the <code>data/</code> folder, which browsers block when a page is opened as a file. Run <code>python3 -m http.server</code> in the <code>web/</code> folder and open <code>http://localhost:8000</code>."
        : "Couldn't load " + esc(err.message) + ".";
      return;
    }
    caseRender = window.CaseFile.renderCase(D.case);
    document.title = D.config.title;
    wire();
    const wait = Math.max(0, (D.config.preloader.minimumMs || 0) - (Date.now() - t0));
    setTimeout(() => {
      // Always show the title screen first, so returning players can continue or restart.
      // A presenter who reloads mid-session stays where they were, so participants aren't pulled back.
      if (!isPresenter() || st.reached < 0) st.stage = "intro";
      render();
      if (isPresenter() || (isParticipant() && LV.joined)) liveStart();
    }, reduce() ? 0 : wait);
  }
  boot();
})();
