/* Renders case-file content blocks (from data/case.json) into formatted HTML. */
(function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  // Inline markup: **bold** only. Everything else is escaped.
  const md = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const isNum = (s) => /^[\s(~–\-+]*(PKR\s*)?[\d.,]+\s*(%|k|M|Bn)?\)?$/.test(String(s).trim()) || /^[–-]$/.test(String(s).trim());
  const isNeg = (s) => /^\(.*\)$/.test(String(s).trim());

  function table(b, ctx) {
    const align = b.align || b.columns.map((_, i) => (i === 0 ? "l" : "r"));
    const head = b.columns.map((c, i) => `<th class="a-${align[i] || "r"}">${esc(c)}</th>`).join("");
    const body = b.rows.map((r) => {
      if (r.group) return `<tr class="row-group"><td colspan="${b.columns.length}">${esc(r.group)}</td></tr>`;
      const cells = Array.isArray(r) ? r : r.cells;
      const cls = r.style ? ` class="row-${r.style}"` : "";
      return `<tr${cls}>${cells.map((c, i) => {
        const a = align[i] || (isNum(c) ? "r" : "l");
        return `<td class="a-${a}${a === "r" ? " num" : ""}${isNeg(c) ? " neg" : ""}">${esc(c)}</td>`;
      }).join("")}</tr>`;
    }).join("");
    return frame(b, ctx, `<div class="tbl-wrap"><table class="cf-table"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`);
  }

  function frame(b, ctx, inner) {
    const n = ctx.exhibits && b.exhibit !== false ? ++ctx.n : null;
    const id = n ? `exhibit-${n}` : "";
    const label = n ? `<span class="ex-no">Exhibit ${n}</span>` : "";
    const title = b.title ? `<span class="ex-title">${esc(b.title)}</span>` : "";
    const unit = b.unit ? `<span class="ex-unit">${esc(b.unit)}</span>` : "";
    const sub = b.subtitle ? `<p class="ex-sub">${esc(b.subtitle)}</p>` : "";
    const note = b.note ? `<p class="ex-note">${esc(b.note)}</p>` : "";
    if (n) ctx.list.push({ n, title: b.title || "", section: ctx.section });
    return `<figure class="exhibit" ${id ? `id="${id}" data-exhibit="${n}"` : ""}>${label || title || unit ? `<figcaption>${label}${title}${unit}</figcaption>` : ""}${sub}${inner}${note}</figure>`;
  }

  function block(b, ctx) {
    switch (b.type) {
      case "lead": return `<p class="cf-lead">${md(b.text)}</p>`;
      case "paragraph": return `<p>${md(b.text)}</p>`;
      case "prose": return b.paragraphs.map((p) => `<p>${md(p)}</p>`).join("");
      case "heading": return `<h3 class="cf-h">${esc(b.text)}</h3>`;
      case "dateline": return `<p class="cf-dateline">${esc(b.text)}</p>`;
      case "note": return `<p class="cf-note">${esc(b.text)}</p>`;
      case "signature": return `<p class="cf-sign"><b>${esc(b.name)}</b><span>${esc(b.role)}</span></p>`;
      case "figure": return `<figure class="cf-photo ${b.float ? "float-" + b.float : ""}"><img src="${esc(b.src)}" alt="${esc(b.alt || "")}" loading="lazy"><figcaption>${esc(b.caption || "")}</figcaption></figure>`;
      case "callout": return `<aside class="cf-callout"><b>${esc(b.title || "")}</b><p>${md(b.text)}</p></aside>`;
      case "kpis": return `${b.title ? `<h4 class="cf-sub">${esc(b.title)}</h4>` : ""}<div class="kpis">${b.items.map((k) => `<div class="kpi"><span class="kpi-l">${esc(k.label)}</span><b class="kpi-v">${esc(k.value)}</b>${k.note ? `<span class="kpi-n">${esc(k.note)}</span>` : ""}</div>`).join("")}</div>`;
      case "list": {
        const tag = b.style === "numbered" ? "ol" : "ul";
        return `${b.title ? `<h4 class="cf-sub">${esc(b.title)}</h4>` : ""}<${tag} class="cf-list">${b.items.map((i) => `<li>${md(i)}</li>`).join("")}</${tag}>`;
      }
      case "checklist": return `<div class="cf-check">${b.title ? `<h4 class="cf-sub">${esc(b.title)}</h4>` : ""}<ul>${b.items.map((i) => `<li>${md(i)}</li>`).join("")}</ul></div>`;
      case "steps": return `<ol class="cf-steps">${b.items.map((s, i) => `<li><span class="st-n">${String(i + 1).padStart(2, "0")}</span><div><b>${esc(s.title)}</b><p>${md(s.text)}</p></div></li>`).join("")}</ol>`;
      case "timeline": return `${b.title ? `<h4 class="cf-sub">${esc(b.title)}</h4>` : ""}<ol class="cf-timeline">${b.items.map((t) => `<li><b>${esc(t.year)}</b><span>${esc(t.text)}</span></li>`).join("")}</ol>`;
      case "products": return `${b.title ? `<h4 class="cf-sub">${esc(b.title)}</h4>` : ""}<div class="cf-products">${b.items.map((p) => `<div class="prod"><img src="${esc(p.img)}" alt="${esc(p.name)}" loading="lazy"><b>${esc(p.name)}</b><span>${esc(p.type)}</span></div>`).join("")}</div>`;
      case "quotes": return `${b.title ? `<h4 class="cf-sub">${esc(b.title)}</h4>` : ""}${b.items.map((q) => `<blockquote class="cf-quote">“${esc(q)}”</blockquote>`).join("")}`;
      case "table": return table(b, ctx);
      case "chart": return frame(b, ctx, `<div class="chart">${window.Charts.render({ ...b.chart, label: b.title, compact: !!ctx.inGrid })}</div>`);
      case "grid": { ctx.inGrid = true; const h = `<div class="cf-grid">${b.blocks.map((x) => `<div>${block(x, ctx)}</div>`).join("")}</div>`; ctx.inGrid = false; return h; }
      default: return "";
    }
  }

  window.CaseFile = {
    esc, md,
    renderBlocks(blocks, opts = {}) {
      const ctx = { n: 0, list: [], exhibits: !!opts.exhibits };
      return blocks.map((b) => block(b, ctx)).join("");
    },
    // Renders every section once, numbering exhibits across the whole file.
    renderCase(data) {
      const ctx = { n: 0, list: [], exhibits: true };
      const sections = data.sections.map((s) => {
        ctx.section = s.id;
        const html = s.blocks.map((b) => block(b, ctx)).join("");
        return { id: s.id, tab: s.tab, html: `<article class="paper" data-section="${esc(s.id)}"><header class="paper-head"><span class="paper-card">${esc(s.card || "")}</span><h2>${esc(s.title)}</h2></header>${html}</article>` };
      });
      return { sections, exhibits: ctx.list };
    },
  };
})();
