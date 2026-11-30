/* Auto-fit: on every slide (except full-screen ones), the content below the title is wrapped in .fitbox
 * and zoomed so that, with all steps revealed, it fills the free height without crossing the slide edges.
 * Hidden steps already take up their space (they are only transparent), so one measurement covers all steps. */
(function () {
  const stage = document.getElementById('stage');
  const MAX = 1.45, MIN = 0.6, BOTTOM = 720 - 40, RIGHT = 1280 - 92;

  function wrap(s) {
    let box = s.querySelector(':scope > .fitbox');
    if (box) return box;
    const head = s.querySelector(':scope > h2, :scope > .exhead');
    box = document.createElement('div');
    box.className = 'fitbox';
    let n = head ? head.nextSibling : s.firstChild;
    while (n) { const next = n.nextSibling; box.appendChild(n); n = next; }
    s.appendChild(box);
    return box;
  }

  function extent(s, box, k) {
    const sr = s.getBoundingClientRect();
    let b = 0, r = 0;
    box.querySelectorAll('*').forEach(e => {
      if (e.closest('svg') && e.tagName.toLowerCase() !== 'svg') return;
      const q = e.getBoundingClientRect();
      if (!q.width && !q.height) return;
      b = Math.max(b, q.bottom); r = Math.max(r, q.right);
    });
    return { bottom: (b - sr.top) / k, right: (r - sr.left) / k };
  }

  function fitAll() {
    const k = stage.getBoundingClientRect().width / 1280;
    document.querySelectorAll('.slide').forEach(s => {
      if (s.classList.contains('full') || s.dataset.nofit != null) return;
      const box = wrap(s);
      const ok = z => { box.style.zoom = z; const e = extent(s, box, k); return e.bottom <= BOTTOM && e.right <= RIGHT; };
      let lo = MIN, hi = MAX;
      if (ok(hi)) return;
      for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
      box.style.zoom = lo;
    });
  }
  window.fitAll = fitAll;
  if (document.readyState === 'complete') fitAll(); else addEventListener('load', fitAll);
})();
