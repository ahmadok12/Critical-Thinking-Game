/* Simple SVG charts for the case file: bar (grouped), stacked, line, hbar, donut.
   One accent for single-series charts, values labelled directly, no animation. */
(function () {
  const PALETTE = ["#1f3a5f", "#5b8db8", "#c9a54a", "#3f7f74", "#9aa6b2", "#8a5a83"];
  const SINGLE = "#1f3a5f";
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function fmt(v, c) {
    if (v === null || v === undefined) return "";
    const d = c.decimals ?? (Math.abs(v) >= 100 || Number.isInteger(v) ? 0 : 1);
    return (c.prefix || "") + Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }) + (c.suffix || "");
  }
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v)));
    const n = v / p;
    const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
    return m * p;
  }
  function wrapLines(t, max) {
    const words = String(t).split(" "), out = [];
    let cur = "";
    words.forEach((w) => { if ((cur + " " + w).trim().length > max && cur) { out.push(cur); cur = w; } else cur = (cur + " " + w).trim(); });
    if (cur) out.push(cur);
    return out;
  }
  function catLabel(x, y, t, max) {
    const lines = wrapLines(t, max);
    return `<text x="${x}" y="${y}" text-anchor="middle" class="ch-axis ch-cat">${lines.map((l, i) => `<tspan x="${x}" dy="${i ? 13 : 0}">${esc(l)}</tspan>`).join("")}</text>`;
  }
  function legend(series, colors) {
    if (series.length < 2) return "";
    return `<div class="ch-legend">${series.map((s, i) => `<span><i style="background:${colors[i]}"></i>${esc(s.name)}</span>`).join("")}</div>`;
  }
  function wrapSvg(w, h, body, label) {
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="${esc(label)}" preserveAspectRatio="xMidYMid meet">${body}</svg>`;
  }
  function gridLines(P, W, H, min, max, c, ticks = 4) {
    let g = "";
    for (let k = 0; k <= ticks; k++) {
      const v = min + ((max - min) * k) / ticks;
      const y = P.t + (H - P.t - P.b) * (1 - k / ticks);
      g += `<line x1="${P.l}" x2="${W - P.r}" y1="${y}" y2="${y}" class="ch-grid"/>`;
      g += `<text x="${P.l - 8}" y="${y + 4}" text-anchor="end" class="ch-axis">${esc(fmt(v, { ...c, decimals: c.axisDecimals ?? (max - min <= 2 ? 2 : max - min < 5 ? 1 : 0) }))}</text>`;
    }
    return g;
  }

  function bar(c, stacked) {
    const W = c.compact ? 380 : 640, P = { l: 50, r: 12, t: 22, b: 36 };
    const cats = c.categories, S = c.series;
    const lines0 = Math.max(...cats.map((t) => wrapLines(t, Math.max(6, Math.floor((W - 62) / cats.length / 6.6))).length));
    P.b += (lines0 - 1) * 13;
    const H = (c.height || (c.compact ? 230 : 260)) + (lines0 - 1) * 13;
    const colors = S.length === 1 ? [SINGLE] : S.map((_, i) => PALETTE[i % PALETTE.length]);
    const totals = cats.map((_, i) => S.reduce((a, s) => a + (s.values[i] || 0), 0));
    const rawMax = stacked ? Math.max(...totals) : Math.max(...S.flatMap((s) => s.values));
    const max = c.max ?? niceMax(rawMax * 1.08);
    const min = c.min ?? 0;
    const y = (v) => P.t + (H - P.t - P.b) * (1 - (v - min) / (max - min));
    const gw = (W - P.l - P.r) / cats.length;
    const maxChars = Math.max(6, Math.floor(gw / 6.6));
    let g = gridLines(P, W, H, min, max, c);
    cats.forEach((cat, i) => {
      const cx = P.l + gw * i + gw / 2;
      g += catLabel(cx, H - P.b + 20, cat, maxChars);
      if (stacked) {
        const bw = Math.min(56, gw * 0.56);
        let acc = 0;
        S.forEach((s, j) => {
          const v = s.values[i] || 0;
          if (!v) return;
          const y1 = y(acc + v), y0 = y(acc);
          g += `<rect x="${cx - bw / 2}" y="${y1}" width="${bw}" height="${Math.max(0, y0 - y1)}" fill="${colors[j]}"><title>${esc(s.name)} ${esc(cat)}: ${esc(fmt(v, c))}</title></rect>`;
          if (y0 - y1 > 15) g += `<text x="${cx}" y="${(y0 + y1) / 2 + 4}" text-anchor="middle" class="ch-in">${esc(fmt(v, c))}</text>`;
          acc += v;
        });
        if (c.totals) g += `<text x="${cx}" y="${y(acc) - 7}" text-anchor="middle" class="ch-val ch-strong">${esc(fmt(acc, c))}</text>`;
      } else {
        const n = S.length, bw = Math.min(46, (gw * 0.72) / n);
        S.forEach((s, j) => {
          const v = s.values[i];
          if (v === null || v === undefined) return;
          const x = cx - (n * bw) / 2 + j * bw;
          g += `<rect x="${x + 1.5}" y="${y(v)}" width="${bw - 3}" height="${Math.max(0, y(min) - y(v))}" rx="2" fill="${colors[j]}"><title>${esc(s.name)} ${esc(cat)}: ${esc(fmt(v, c))}</title></rect>`;
          g += `<text x="${x + bw / 2}" y="${y(v) - 6}" text-anchor="middle" class="ch-val">${esc(fmt(v, c))}</text>`;
        });
      }
    });
    return legend(S, colors) + wrapSvg(W, H, g, c.label || "Bar chart");
  }

  function hbar(c) {
    const S = c.series[0], cats = c.categories;
    const rowH = 30, W = c.compact ? 420 : 640, P = { l: c.compact ? 180 : 290, r: 50, t: 6, b: 6 }, H = P.t + P.b + rowH * cats.length;
    const max = c.max ?? Math.max(...S.values);
    const peak = Math.max(...S.values);
    let g = "";
    cats.forEach((cat, i) => {
      const v = S.values[i], yy = P.t + i * rowH;
      const w = ((W - P.l - P.r) * v) / max;
      g += `<text x="${P.l - 10}" y="${yy + rowH / 2 + 4}" text-anchor="end" class="ch-axis ch-cat">${esc(cat)}</text>`;
      g += `<rect x="${P.l}" y="${yy + 6}" width="${w}" height="${rowH - 12}" rx="2" fill="${v === peak ? SINGLE : "#8fa3b8"}"><title>${esc(cat)}: ${esc(fmt(v, c))}</title></rect>`;
      g += `<text x="${P.l + w + 8}" y="${yy + rowH / 2 + 4}" class="ch-val">${esc(fmt(v, c))}</text>`;
    });
    return wrapSvg(W, H, g, c.label || "Bar chart");
  }

  function S_R(c) { return c.series.length > 1 ? (c.compact ? 80 : 130) : 24; }
  function line(c) {
    const W = c.compact ? 380 : 640, H = c.height || (c.compact ? 230 : 250), P = { l: 50, r: S_R(c), t: 22, b: 36 };
    const cats = c.categories, S = c.series;
    const colors = S.length === 1 ? [SINGLE] : S.map((_, i) => PALETTE[i % PALETTE.length]);
    const all = S.flatMap((s) => s.values);
    const lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.15 || 1;
    const min = c.min ?? Math.floor(lo - pad); const step = niceMax((hi + pad - min) / 4); const max = c.max ?? min + step * 4;
    const x = (i) => P.l + 24 + (i * (W - P.l - P.r - 48)) / Math.max(1, cats.length - 1);
    const y = (v) => P.t + (H - P.t - P.b) * (1 - (v - min) / (max - min));
    let g = gridLines(P, W, H, min, max, c);
    cats.forEach((cat, i) => (g += `<text x="${x(i)}" y="${H - 12}" text-anchor="middle" class="ch-axis ch-cat">${esc(cat)}</text>`));
    S.forEach((s, j) => {
      const d = s.values.map((v, i) => `${i ? "L" : "M"}${x(i)} ${y(v)}`).join("");
      g += `<path d="${d}" fill="none" stroke="${colors[j]}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
      s.values.forEach((v, i) => {
        g += `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="#fff" stroke="${colors[j]}" stroke-width="2"><title>${esc(s.name)} ${esc(cats[i])}: ${esc(fmt(v, c))}</title></circle>`;
        const above = j === 0 || S.length === 1 ? -10 : 18;
        g += `<text x="${x(i)}" y="${y(v) + above}" text-anchor="middle" class="ch-val" fill="${colors[j]}">${esc(fmt(v, c))}</text>`;
      });
      const last = s.values.length - 1;
      if (S.length > 1) g += `<text x="${x(last) + 14}" y="${y(s.values[last]) + 4}" class="ch-end" fill="${colors[j]}">${esc(s.name)}</text>`;
    });
    return wrapSvg(W, H, g, c.label || "Line chart");
  }

  function donut(c) {
    const S = c.series[0], cats = c.categories;
    const tot = S.values.reduce((a, b) => a + b, 0);
    const R = 74, r = 46, cx = 100, cy = 100;
    let a0 = -Math.PI / 2, g = "";
    const cols = ["#1f3a5f", "#5b8db8", "#3f7f74", "#c9a54a", "#9aa6b2", "#8a5a83"];
    S.values.forEach((v, i) => {
      const a1 = a0 + (v / tot) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad, ang) => `${cx + rad * Math.cos(ang)} ${cy + rad * Math.sin(ang)}`;
      g += `<path d="M${p(R, a0)} A${R} ${R} 0 ${large} 1 ${p(R, a1)} L${p(r, a1)} A${r} ${r} 0 ${large} 0 ${p(r, a0)}Z" fill="${cols[i % cols.length]}" stroke="#fff" stroke-width="1.5"><title>${esc(cats[i])}: ${esc(fmt(v, c))}</title></path>`;
      a0 = a1;
    });
    if (c.center) g += `<text x="${cx}" y="${cy + 2}" text-anchor="middle" class="ch-center">${esc(c.center)}</text><text x="${cx}" y="${cy + 18}" text-anchor="middle" class="ch-axis">${esc(c.centerNote || "")}</text>`;
    const list = cats.map((cat, i) => `<li><i style="background:${cols[i % cols.length]}"></i><span>${esc(cat)}</span><b>${esc(fmt(S.values[i], c))}</b></li>`).join("");
    return `<div class="ch-donut">${wrapSvg(200, 200, g, c.label || "Donut chart")}<ul>${list}</ul></div>`;
  }

  window.Charts = {
    render(c) {
      switch (c.kind) {
        case "stacked": return bar(c, true);
        case "line": return line(c);
        case "hbar": return hbar(c);
        case "donut": return donut(c);
        default: return bar(c, false);
      }
    },
  };
})();
