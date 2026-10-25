// In-page audit used by qa.mjs. These are targeted automated checks written for
// this prototype (not axe-core, not a WCAG certification). Each returns data,
// never a verdict; qa.mjs turns them into pass/fail checks.
export async function auditPage(page) {
  return page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
    };
    const parse = (c) => { const m = c.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const blend = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
    function background(el) {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (parseFloat(cs.opacity) < 1) return { skip: 'opacity' };
        if (cs.backgroundImage !== 'none' && !/repeating-linear-gradient/.test(cs.backgroundImage) && e !== document.body && e !== document.documentElement && !e.classList.contains('app')) return { skip: 'image' };
        const c = parse(cs.backgroundColor);
        if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; }
      }
      let out = { r: 255, g: 255, b: 255, a: 1 };
      for (let i = layers.length - 1; i >= 0; i--) out = blend(layers[i], out);
      return { color: out };
    }
    const contrast = [];
    const all = document.querySelectorAll('body *');
    for (const el of all) {
      if (!vis(el) || el.closest('[hidden], [aria-hidden="true"], svg, [disabled], [aria-disabled="true"], .skip-link, dialog:not([open])')) continue;
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim().length > 1);
      if (!own) continue;
      const cs = getComputedStyle(el), fg = parse(cs.color);
      const bg = background(el);
      if (!fg || bg.skip) continue;
      const f = fg.a < 1 ? blend(fg, bg.color) : fg;
      const L1 = lum(f), L2 = lum(bg.color), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight, 10) >= 700;
      const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
      if (ratio < need) contrast.push(`${el.tagName.toLowerCase()}.${(el.className || '').toString().split(' ')[0]} "${el.textContent.trim().slice(0, 24)}" ${ratio.toFixed(2)}<${need}`);
    }
    const name = (el) => {
      if (el.getAttribute('aria-label')) return el.getAttribute('aria-label');
      const lb = el.getAttribute('aria-labelledby'); if (lb) return lb.split(' ').map((id) => (document.getElementById(id) || {}).textContent || '').join(' ');
      if (el.id) { const l = document.querySelector(`label[for="${el.id}"]`); if (l) return l.textContent; }
      const wrap = el.closest('label'); if (wrap) return wrap.textContent;
      return (el.innerText || el.textContent || el.value || el.title || [...el.querySelectorAll('img')].map((i) => i.alt).join(' ') || '').trim();
    };
    const controls = [...document.querySelectorAll('a[href], button, input:not([type=hidden]), select, textarea, summary')].filter((el) => !el.closest('dialog:not([open])'));
    const unnamed = controls.filter((el) => !name(el).trim()).map((el) => el.outerHTML.slice(0, 60));
    const small = [], small44 = [];
    for (const el of controls) {
      if (!vis(el)) continue;
      let r = el.getBoundingClientRect();
      if (el.matches('input[type=radio], input[type=checkbox]')) { const l = el.closest('label'); if (l) r = l.getBoundingClientRect(); }
      const inlineText = el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.closest('p, li, dd, td, span.small, .proto-strip');
      if (!inlineText && (r.width < 24 || r.height < 24)) small.push(`${el.tagName.toLowerCase()} "${name(el).trim().slice(0, 24)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      if (el.matches('.btn, .tabbar a, .nav a, .seg button, .icon-btn, .chip-filter a, .subnav a, .day, .step-dot') || el.closest('.choice')) {
        const rr = el.closest('.choice') ? el.closest('.choice').getBoundingClientRect() : r;
        const dim = el.matches('.day, .step-dot') ? Math.max(rr.width, rr.height) : rr.height;
        if (dim < 43.5) small44.push(`${el.className.toString().split(' ')[0] || el.tagName} "${name(el).trim().slice(0, 20)}" ${Math.round(rr.width)}x${Math.round(rr.height)}`);
      }
    }
    const tabs = [...document.querySelectorAll('.tabbar a')].filter(vis).length;
    const navCur = [...document.querySelectorAll('nav [aria-current="page"]')].some(vis);
    // Horizontal bounds of real controls (not just document overflow). Controls inside an
    // intentionally scrollable container (tables, sub-navigation) are measured against it instead.
    const scroller = (el) => { for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) { const ox = getComputedStyle(e).overflowX; if (ox === 'auto' || ox === 'scroll') return e; } return null; };
    const outOfBounds = [];
    for (const el of controls) {
      if (!vis(el) || el.closest('dialog')) continue;
      let r = el.getBoundingClientRect();
      if (el.matches('input[type=radio], input[type=checkbox]')) { const l = el.closest('label'); if (l) r = l.getBoundingClientRect(); }
      const sc = scroller(el), sl = sc ? sc.getBoundingClientRect().left - sc.scrollLeft : 0;
      const lo = sc ? sl : 0, hi = sc ? sl + sc.scrollWidth : innerWidth;
      if (r.left < lo - 0.5 || r.right > hi + 0.5) outOfBounds.push(`${el.tagName.toLowerCase()} "${name(el).trim().slice(0, 24)}" ${Math.round(r.left)}..${Math.round(r.right)} in ${innerWidth}`);
    }
    // Fixed/sticky bars: every control inside must sit fully inside the viewport width.
    const barClip = [];
    for (const bar of document.querySelectorAll('.topbar, .tabbar, .lesson-actions, .proto-strip, .admin-bar, .hdr, .strip')) {
      if (!vis(bar)) continue;
      for (const el of bar.querySelectorAll('a[href], button, select')) { if (!vis(el)) continue; const r = el.getBoundingClientRect(); if (r.left < -0.5 || r.right > innerWidth + 0.5) barClip.push(`${bar.className.split(' ')[0]} › "${name(el).trim().slice(0, 20)}" ${Math.round(r.left)}..${Math.round(r.right)}`); }
    }
    const sideFoot = document.querySelector('.sidebar-foot a');
    const la = document.querySelector('.lesson-actions');
    const forbidden = (document.querySelector('main') || document.body).innerText.match(/se gagne|Illustration originale|objets de la maison|\(Codex\)/g) || [];
    return {
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      controls_out_of_bounds: outOfBounds,
      fixed_bar_controls_clipped: barClip,
      sidebar_foot_bottom: sideFoot && vis(sideFoot) ? Math.round(sideFoot.getBoundingClientRect().bottom * 100) / 100 : null,
      lesson_actions_height: la && vis(la) ? Math.round(la.getBoundingClientRect().height) : null,
      forbidden_copy: forbidden,
      overflow_px: document.documentElement.scrollWidth - window.innerWidth,
      document_height: document.documentElement.scrollHeight,
      h1_count: document.querySelectorAll('h1').length,
      main_count: document.querySelectorAll('main').length,
      images_missing_alt: [...document.images].filter((i) => !i.hasAttribute('alt')).length,
      unnamed_controls: unnamed,
      contrast_failures: contrast,
      targets_below_24: small,
      primary_below_44: small44,
      html_lang: document.documentElement.lang,
      english_blocks_unmarked: [...document.querySelectorAll('.en-help .disclosure-body')].filter((e) => e.getAttribute('lang') !== 'en').length,
      prototype_label: /Prototype/.test(document.body.innerText),
      aria_current_nav: navCur,
      visible_tabbar_links: tabs,
    };
  });
}
