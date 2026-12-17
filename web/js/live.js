/* Live training: real-time link between one presenter and many participants.
   Two transports with the same interface:
   - "supabase": Supabase Realtime (broadcast + presence). Works across devices and networks.
     Needs config.live.supabaseUrl and config.live.supabaseKey (the public anon / publishable key).
     No database tables are used; nothing is stored on the server.
   - "local": BroadcastChannel. Only tabs of the same browser on one computer. Used for demos and
     testing when no Supabase project is configured, or with ?transport=local.

   connect() returns { kind, send(msg), track(meta), close() }.
   Handlers: onMessage(msg), onPeers(list of presence metas), onStatus("connecting"|"live"|"error", detail). */
(function () {
  "use strict";

  const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I
  function makeCode(n = 5) {
    const a = new Uint32Array(n);
    crypto.getRandomValues(a);
    return Array.from(a, (x) => CODE_CHARS[x % CODE_CHARS.length]).join("");
  }
  function cleanCode(s) { return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8); }
  function makeId() { return makeCode(10); }

  function loadScript(src) {
    return new Promise((res, rej) => {
      if (window.supabase && window.supabase.createClient) return res();
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => res();
      s.onerror = () => rej(new Error("Could not load " + src));
      document.head.appendChild(s);
    });
  }

  /* ---------- local (same browser) ---------- */
  function connectLocal(room, me, h) {
    const bc = new BroadcastChannel("ctg-live-" + room);
    const peers = new Map(); // id -> { meta, at }
    let myMeta = null;
    const emitPeers = () => h.onPeers && h.onPeers(Array.from(peers.values()).map((p) => p.meta));
    bc.onmessage = (e) => {
      const m = e.data || {};
      if (m.__p === "presence") {
        if (m.leave) peers.delete(m.id); else peers.set(m.id, { meta: m.meta, at: Date.now() });
        emitPeers();
        if (m.ask && myMeta) bc.postMessage({ __p: "presence", id: me.id, meta: myMeta });
        return;
      }
      h.onMessage && h.onMessage(m);
    };
    const beat = setInterval(() => {
      if (myMeta) bc.postMessage({ __p: "presence", id: me.id, meta: myMeta });
      const now = Date.now();
      let changed = false;
      peers.forEach((p, id) => { if (now - p.at > 12000) { peers.delete(id); changed = true; } });
      if (changed) emitPeers();
    }, 4000);
    const bye = () => bc.postMessage({ __p: "presence", id: me.id, leave: true });
    window.addEventListener("pagehide", bye);
    setTimeout(() => h.onStatus && h.onStatus("live"), 0);
    return {
      kind: "local",
      send(msg) { bc.postMessage(msg); },
      track(meta) {
        const first = !myMeta;
        myMeta = meta;
        bc.postMessage({ __p: "presence", id: me.id, meta, ask: first });
      },
      close() { clearInterval(beat); bye(); window.removeEventListener("pagehide", bye); bc.close(); },
    };
  }

  /* ---------- Supabase Realtime ---------- */
  function connectSupabase(cfg, room, me, h) {
    let ch = null, client = null, closed = false, joined = false;
    let pendingMeta = null, lastTrack = 0, trackTimer = null;
    const queue = [];
    const flushTrack = () => {
      trackTimer = null;
      if (!joined || !pendingMeta) return;
      lastTrack = Date.now();
      ch.track(pendingMeta);
    };
    const api = {
      kind: "supabase",
      send(msg) {
        if (!joined) { queue.push(msg); return; }
        ch.send({ type: "broadcast", event: "msg", payload: msg });
      },
      track(meta) {
        pendingMeta = meta;
        // presence updates are rate limited by Supabase, so coalesce them
        const wait = Math.max(0, 700 - (Date.now() - lastTrack));
        if (!trackTimer) trackTimer = setTimeout(flushTrack, wait);
      },
      close() { closed = true; if (ch) client.removeChannel(ch); },
    };
    h.onStatus && h.onStatus("connecting");
    loadScript(cfg.script || "vendor/supabase.min.js").then(() => {
      if (closed) return;
      client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false } });
      ch = client.channel("ctg-live-" + room, { config: { broadcast: { self: false, ack: false }, presence: { key: me.id } } });
      ch.on("broadcast", { event: "msg" }, ({ payload }) => h.onMessage && h.onMessage(payload));
      ch.on("presence", { event: "sync" }, () => {
        const state = ch.presenceState();
        const list = Object.keys(state).map((k) => state[k][state[k].length - 1]).filter(Boolean);
        h.onPeers && h.onPeers(list);
      });
      ch.subscribe((status, err) => {
        if (status === "SUBSCRIBED") {
          joined = true;
          h.onStatus && h.onStatus("live");
          while (queue.length) api.send(queue.shift());
          if (pendingMeta) flushTrack();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          joined = false;
          h.onStatus && h.onStatus("error", (err && err.message) || status);
        } else if (status === "CLOSED" && !closed) {
          joined = false;
          h.onStatus && h.onStatus("error", "Connection closed");
        }
      });
    }).catch((e) => h.onStatus && h.onStatus("error", e.message));
    return api;
  }

  function connect(liveCfg, room, me, handlers) {
    const cfg = liveCfg || {};
    const forced = new URLSearchParams(location.search).get("transport");
    const hasSb = !!(cfg.supabaseUrl && cfg.supabaseKey);
    if (forced === "local" || !hasSb) return connectLocal(room, me, handlers);
    return connectSupabase(cfg, room, me, handlers);
  }
  function remoteReady(liveCfg) {
    return !!(liveCfg && liveCfg.supabaseUrl && liveCfg.supabaseKey) && new URLSearchParams(location.search).get("transport") !== "local";
  }

  window.Live = { connect, makeCode, makeId, cleanCode, remoteReady };
})();
