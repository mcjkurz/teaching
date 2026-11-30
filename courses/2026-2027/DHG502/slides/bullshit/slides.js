/* Calling Bullshit deck: sections, small SVG chart helpers and the interactive slides (loaded before deck.js). */
window.HOOKS = {};
window.SECTIONS = [
  { id: 'intro',   zh: '甚麼是胡扯',       en: 'What is bullshit?' },
  { id: 'corr',    zh: '相關',             en: 'Correlation' },
  { id: 'cause',   zh: '從相關到因果',     en: 'From correlation to causation' },
  { id: 'spur',    zh: '虛假相關',         en: 'Spurious correlations' },
  { id: 'num',     zh: '數字與語境',       en: 'Numbers and context' },
  { id: 'measure', zh: '指標與公式', en: 'Targets and mathiness' },
  { id: 'ex',      zh: '小組練習',         en: 'Group exercise' },
  { id: 'dh',      zh: '在我們自己的研究中', en: 'In our own research' },
  { id: 'sum',     zh: '總結',             en: 'Summary' }
];

(function () {
  const NS = 'http://www.w3.org/2000/svg';
  const onReady = f => f();   // the script runs after the slides are parsed, before deck.js
  const C = { ink: '#26221d', mute: '#7a7166', seal: '#b03a2e', blue: '#1d4f8a', green: '#2f6b3a', gold: '#8a5a00', line: '#e4dccd', grey: '#b9ae9c', paper: '#fffdf8' };
  window.C = C;

  /* seeded random numbers, so that a slide looks the same every time it is shown */
  function rng(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function gauss(r) { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function pearson(a, b) {
    const n = a.length, ma = a.reduce((s, x) => s + x, 0) / n, mb = b.reduce((s, x) => s + x, 0) / n;
    let sab = 0, saa = 0, sbb = 0;
    for (let i = 0; i < n; i++) { const da = a[i] - ma, db = b[i] - mb; sab += da * db; saa += da * da; sbb += db * db; }
    return sab / Math.sqrt(saa * sbb);
  }

  /* tiny SVG builder */
  function el(tag, attrs, parent, text) {
    const e = document.createElementNS(NS, tag);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function clear(svg) { while (svg.firstChild) svg.removeChild(svg.firstChild); }
  const fmt = (v, d = 0) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

  /* vertical bar chart. items: [{label, value, color, text}] */
  function bars(svg, items, o = {}) {
    clear(svg);
    const W = o.w || 600, H = o.h || 380, top = o.top ?? 44, bottom = o.bottom ?? 56, left = 20, right = 20;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const max = o.max || Math.max(...items.map(d => d.value)) * 1.05;
    const bw = (W - left - right) / items.length, ph = H - top - bottom;
    el('line', { x1: left, x2: W - right, y1: H - bottom, y2: H - bottom, stroke: C.ink, 'stroke-width': 1.5 }, svg);
    items.forEach((d, i) => {
      const h = Math.max(1, ph * d.value / max), x = left + i * bw + bw * .18, w = bw * .64, y = H - bottom - h;
      const g = el('g', d.step != null ? { 'data-step': d.step } : {}, svg);
      el('rect', { x, y, width: w, height: h, fill: d.color || C.grey, rx: 3 }, g);
      el('text', { x: x + w / 2, y: y - 10, 'text-anchor': 'middle', 'font-size': o.vfs || 24, 'font-weight': 600, fill: d.color || C.ink }, g, d.text ?? fmt(d.value));
      String(d.label).split('\n').forEach((ln, j) =>
        el('text', { x: x + w / 2, y: H - bottom + 26 + j * 22, 'text-anchor': 'middle', 'font-size': o.lfs || 20, fill: C.ink }, g, ln));
    });
  }

  /* line chart with one or two y-axes */
  function lines(svg, xs, series, o = {}) {
    clear(svg);
    const W = o.w || 900, H = o.h || 420, L = 70, R = o.dual ? 70 : 24, T = 20, B = 46;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    const xmin = Math.min(...xs), xmax = Math.max(...xs);
    const X = x => L + (x - xmin) / (xmax - xmin) * (W - L - R);
    el('rect', { x: L, y: T, width: W - L - R, height: H - T - B, fill: '#fff', stroke: C.line }, svg);
    series.forEach((s, si) => {
      const [lo, hi] = s.range || [Math.min(...s.y), Math.max(...s.y)];
      const Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
      const side = si === 1 && o.dual ? 'R' : 'L';
      if (o.dual) {   // colour the axis line itself, so each line is tied to its axis
        const ax = side === 'L' ? L : W - R;
        el('line', { x1: ax, x2: ax, y1: T, y2: H - B, stroke: s.color, 'stroke-width': 4 }, svg);
      }
      if (si === 0 || o.dual) {
        for (let k = 0; k <= 4; k++) {
          const v = lo + (hi - lo) * k / 4, y = Y(v);
          el('text', { x: side === 'L' ? L - 8 : W - R + 8, y: y + 6, 'text-anchor': side === 'L' ? 'end' : 'start', 'font-size': 16, fill: s.color }, svg, fmt(v, s.dec || 0));
        }
      }
      const g = el('g', { 'clip-path': 'url(#clip-' + svg.id + ')' }, svg);
      const d = s.y.map((v, i) => (i ? 'L' : 'M') + X(xs[i]).toFixed(1) + ' ' + Y(v).toFixed(1)).join(' ');
      el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 4, 'stroke-linejoin': 'round' }, g);
      s.y.forEach((v, i) => el('circle', { cx: X(xs[i]), cy: Y(v), r: 5, fill: s.color }, g));
    });
    const cp = el('clipPath', { id: 'clip-' + svg.id }, svg);
    el('rect', { x: L, y: T, width: W - L - R, height: H - T - B }, cp);
    xs.forEach((x, i) => { if (i % (o.every || 1) === 0) el('text', { x: X(x), y: H - B + 24, 'text-anchor': 'middle', 'font-size': 16, fill: C.mute }, svg, x); });
    let lx = L + 14;
    series.forEach((s, si) => {
      const name = o.dual ? s.name + (si === 0 ? ' (left axis)' : ' (right axis)') : s.name;
      el('rect', { x: lx, y: T + 12, width: 18, height: 6, fill: s.color }, svg);
      el('text', { x: lx + 26, y: T + 21, 'font-size': 18, fill: s.color, 'font-weight': 600 }, svg, name);
      lx += 40 + name.length * 9.2;
    });
  }

  /* scatter plot of points in [-3, 3] */
  function scatter(svg, xs, ys, o = {}) {
    clear(svg);
    const W = 560, H = 460, P = 30;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    el('rect', { x: P, y: P / 2, width: W - 2 * P, height: H - 2 * P, fill: '#fff', stroke: C.line }, svg);
    const X = v => P + (v + 3) / 6 * (W - 2 * P), Y = v => P / 2 + (1 - (v + 3) / 6) * (H - 2 * P);
    xs.forEach((x, i) => el('circle', { cx: X(Math.max(-2.9, Math.min(2.9, x))), cy: Y(Math.max(-2.9, Math.min(2.9, ys[i]))), r: 6, fill: C.seal, 'fill-opacity': .75 }, svg));
    el('text', { x: W / 2, y: H - 4, 'text-anchor': 'middle', 'font-size': 18, fill: C.mute }, svg, o.xl || 'variable A');
    const t = el('text', { x: 14, y: H / 2, 'text-anchor': 'middle', 'font-size': 18, fill: C.mute, transform: `rotate(-90 14 ${H / 2})` }, svg, o.yl || 'variable B');
  }

  /* ───── interactive 1: choose a correlation coefficient */
  (function () {
    const r0 = rng(7), N = 90, A = [], Z = [];
    for (let i = 0; i < N; i++) { A.push(gauss(r0)); Z.push(gauss(r0)); }
    function draw() {
      const svg = document.getElementById('coef-svg'), inp = document.getElementById('coef-r');
      if (!svg) return;
      const r = +inp.value;
      const ys = A.map((a, i) => r * a + Math.sqrt(1 - r * r) * Z[i]);
      scatter(svg, A, ys);
      document.getElementById('coef-out').textContent = (r >= 0 ? '+' : '−') + Math.abs(r).toFixed(2);
    }
    onReady(() => {
      const inp = document.getElementById('coef-r');
      if (!inp) return;
      inp.addEventListener('input', draw);
      inp.addEventListener('change', () => inp.blur());
      draw();
    });
  })();

  /* ───── interactive 2: data dredging over random series */
  (function () {
    const years = []; for (let y = 1999; y <= 2010; y++) years.push(y);
    let seed = 2026;
    function series(r) { const s = []; let v = 0; for (let i = 0; i < years.length; i++) { v += gauss(r); s.push(v); } return s; }
    function scale(s, lo, hi) { const a = Math.min(...s), b = Math.max(...s); return s.map(v => lo + (v - a) / (b - a || 1) * (hi - lo)); }
    function run() {
      const r = rng(seed), S = [];
      for (let k = 0; k < 100; k++) S.push(series(r));
      let best = { r: 0 }, pairs = 0;
      for (let i = 0; i < 100; i++) for (let j = i + 1; j < 100; j++) {
        pairs++;
        const c = pearson(S[i], S[j]);
        if (c > best.r) best = { r: c, i, j };
      }
      return { S, best, pairs, first: pearson(S[0], S[1]) };
    }
    let res = null;
    function draw(step) {
      const svg = document.getElementById('dredge-svg');
      if (!svg) return;
      if (!res) res = run();
      const showBest = step >= 1;
      const i = showBest ? res.best.i : 0, j = showBest ? res.best.j : 1;
      const a = scale(res.S[i], 20, 80), b = scale(res.S[j], 200, 900);
      lines(svg, years, [
        { name: 'Series ' + (i + 1), y: a, color: C.ink, range: [10, 90] },
        { name: 'Series ' + (j + 1), y: b, color: C.seal, range: [100, 1000] }
      ], { dual: true, w: 900, h: 400, every: 1 });
      const r = showBest ? res.best.r : res.first;
      document.getElementById('dredge-stat').innerHTML = showBest
        ? `the best match among all <b>${fmt(res.pairs)}</b> pairs &nbsp;·&nbsp; r = <b>${r.toFixed(2)}</b>`
        : `series 1 and series 2, picked without any searching &nbsp;·&nbsp; r = <b>${r.toFixed(2)}</b>`;
    }
    window.HOOKS['s-dredge'] = {
      render: step => draw(step),
      key: (e, step) => { if (e.key === 'r' || e.key === 'R') { seed++; res = null; draw(step); return true; } return false; }
    };
    onReady(() => {
      draw(0);   // draw at load, so that fit.js measures the slide with its chart in place
      const b = document.getElementById('dredge-btn');
      if (b) b.addEventListener('click', e => { e.stopPropagation(); b.blur(); seed++; res = null; const s = document.getElementById('s-dredge'); draw(s.querySelector('[data-step="1"].on') ? 1 : 0); });
    });
  })();

  /* ───── interactive 3: one dataset, two right-hand axes */
  (function () {
    const years = [2012, 2013, 2014, 2015, 2016, 2017, 2018, 2019, 2020, 2021, 2022, 2023];
    const a = [31, 33, 32, 36, 38, 37, 41, 44, 43, 47, 49, 52];       // invented: digitised newspapers (thousands)
    const b = [412, 405, 418, 409, 421, 415, 426, 419, 431, 428, 436, 440]; // invented: students enrolled in history
    function draw() {
      const svg = document.getElementById('dual-svg'), inp = document.getElementById('dual-k');
      if (!svg) return;
      const k = +inp.value;   // 0 = honest (from zero), 1 = zoomed in
      const lo = 0 + k * 400, hi = 500 - k * 55;
      lines(svg, years, [
        { name: 'Newspaper issues (thousands)', y: a, color: C.ink, range: [0, 60] },
        { name: 'History students', y: b, color: C.seal, range: [lo, hi] }
      ], { dual: true, w: 900, h: 380, every: 1 });
      const r = pearson(a, b);
      document.getElementById('dual-out').textContent = `right axis ${fmt(lo)}–${fmt(hi)}`;
      document.getElementById('dual-r').innerHTML = `r = <b>${r.toFixed(2)}</b> at every setting of the slider`;
    }
    onReady(() => {
      const inp = document.getElementById('dual-k');
      if (!inp) return;
      inp.addEventListener('input', draw);
      inp.addEventListener('change', () => inp.blur());
      draw();
    });
  })();

  /* ───── static charts, drawn once */
  onReady(() => {
    const $ = id => document.getElementById(id);
    if ($('tax-svg')) {   // 100 families in a row, sorted by their tax cut: 99 get nothing, the last gets 400,000
      const svg = $('tax-svg'); clear(svg); svg.setAttribute('viewBox', '0 0 900 150');
      for (let i = 0; i < 100; i++) el('circle', { cx: 24 + i * 8.6, cy: 60, r: 3.6, fill: i === 99 ? C.seal : C.grey }, svg);
      el('text', { x: 24, y: 30, 'font-size': 18, fill: C.mute }, svg, 'family 1');
      el('text', { x: 875, y: 30, 'text-anchor': 'end', 'font-size': 18, fill: C.seal, 'font-weight': 600 }, svg, 'family 100: $400,000');
      el('text', { x: 24, y: 92, 'font-size': 18, fill: C.mute }, svg, '$0');
      const g = el('g', { 'data-step': 2 }, svg);
      el('rect', { x: 24 + 49 * 8.6 - 7, y: 48, width: 8.6 + 14, height: 24, rx: 6, fill: 'none', stroke: C.blue, 'stroke-width': 2.5 }, g);
      el('text', { x: 24 + 49.5 * 8.6, y: 104, 'text-anchor': 'middle', 'font-size': 19, fill: C.blue, 'font-weight': 600 }, g, 'the middle: families 50 and 51, $0 each');
    }
    if ($('angels-svg')) {
      const svg = $('angels-svg'); clear(svg); svg.setAttribute('viewBox', '0 0 560 420');
      const x = 150, w = 160, top = 30, H = 340;
      el('rect', { x, y: top, width: w, height: H * .58, fill: '#e8c9a8' }, svg);
      el('rect', { x, y: top + H * .58, width: w, height: H * .42, fill: C.gold }, svg);
      el('rect', { x, y: top, width: w, height: H, fill: 'none', stroke: C.ink, 'stroke-width': 2 }, svg);
      el('text', { x: x + w / 2, y: top + H * .29 + 8, 'text-anchor': 'middle', 'font-size': 24, fill: C.ink }, svg, 'lost: 0.58');
      el('text', { x: x + w / 2, y: top + H * .79 + 8, 'text-anchor': 'middle', 'font-size': 24, fill: '#fff' }, svg, 'bottled: 0.42');
      el('text', { x: x + w / 2, y: top + H + 30, 'text-anchor': 'middle', 'font-size': 20, fill: C.mute }, svg, 'one barrel at the start = 1.00');
      const g1 = el('g', { 'data-step': 1 }, svg);
      el('text', { x: x + w + 20, y: top + H * .29, 'font-size': 26, fill: C.seal, 'font-weight': 600 }, g1, '0.58 ÷ 1.00');
      el('text', { x: x + w + 20, y: top + H * .29 + 32, 'font-size': 26, fill: C.seal, 'font-weight': 600 }, g1, '= 58%');
      const g2 = el('g', { 'data-step': 2 }, svg);
      el('text', { x: x + w + 20, y: top + H * .79, 'font-size': 26, fill: C.blue, 'font-weight': 600 }, g2, '0.58 ÷ 0.42');
      el('text', { x: x + w + 20, y: top + H * .79 + 32, 'font-size': 26, fill: C.blue, 'font-weight': 600 }, g2, '= 138%');
    }
    if ($('salestax-svg')) bars($('salestax-svg'), [
      { label: 'before', value: 4, text: '4%' }, { label: 'after', value: 6, text: '6%', color: C.seal }], { max: 7, w: 420, h: 360 });
    if ($('flu-svg')) bars($('flu-svg'), [
      { label: 'unvaccinated', value: 2, text: '2%' }, { label: 'vaccinated', value: 1, text: '1%', color: C.green },
      { label: 'no seatbelt', value: 2, text: '≈2%', step: 2 }, { label: 'seatbelt', value: 1, text: '≈1%', color: C.green, step: 2 }], { max: 2.4, w: 640, h: 340, lfs: 19 });
    if ($('dow-svg')) bars($('dow-svg'), [
      { label: 'start', value: 20000 }, { label: '+10%', value: 22000, color: C.green }, { label: '−10%', value: 19800, color: C.seal }], { max: 24000, w: 520, h: 360, vfs: 26 });
    if ($('wis-svg')) {   // schematic: states that gained and lost jobs, the net, and Wisconsin
      const svg = $('wis-svg'); clear(svg); svg.setAttribute('viewBox', '0 0 820 380');
      const items = [['states that\ngained jobs', 60000, C.green], ['states that\nlost jobs', -42000, C.seal], ['net change,\nwhole country', 18000, C.ink], ['Wisconsin', 9500, C.blue]];
      const Z = 220, k = 160 / 60000;
      el('line', { x1: 20, x2: 800, y1: Z, y2: Z, stroke: C.ink }, svg);
      items.forEach(([lab, v, col], i) => {
        const x = 50 + i * 190, h = Math.abs(v) * k, y = v > 0 ? Z - h : Z;
        const g = el('g', i === 3 ? { 'data-step': 1 } : {}, svg);
        el('rect', { x, y, width: 120, height: h, fill: col, rx: 3 }, g);
        el('text', { x: x + 60, y: v > 0 ? y - 10 : y + h + 26, 'text-anchor': 'middle', 'font-size': 23, 'font-weight': 600, fill: col }, g, (v > 0 ? '+' : '−') + fmt(Math.abs(v)));
        lab.split('\n').forEach((ln, j) => el('text', { x: x + 60, y: (v > 0 ? Z + 30 : Z - 50) + j * 22, 'text-anchor': 'middle', 'font-size': 19, fill: C.ink }, g, ln));
      });
    }
    if ($('class-svg')) {   // schematic histogram of class sizes after a cut-off at 20
      const sizes = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25];
      const n = [3, 4, 5, 5, 6, 7, 7, 9, 16, 22, 3, 4, 5, 5, 4, 4];
      bars($('class-svg'), sizes.map((s, i) => ({ label: s, value: n[i], text: '', color: s >= 20 ? C.grey : (s >= 18 ? C.seal : '#d9b9a6') })), { w: 760, h: 320, top: 20, bottom: 40, lfs: 18 });
    }
    if ($('ss-svg')) {   // 說 per word, document A vs B
      bars($('ss-svg'), [{ label: 'Document A\n500 words', value: 2.2, text: '2.2%', color: C.seal }, { label: 'Document B\n10,000,000 words', value: 0.00013, text: '0.00013%', color: C.blue }], { max: 2.5, w: 560, h: 360 });
    }
    if ($('topic-svg')) {
      const svg = $('topic-svg'); clear(svg); svg.setAttribute('viewBox', '0 0 1000 150');
      const parts = [[.31, 'topic 12'], [.22, 'topic 3'], [.15, 'topic 51'], [.13, 'topic 7'], [.10, 'others'], [.09, 'topic 34 (war)']];
      let x = 10;
      parts.forEach(([p, lab], i) => {
        const w = p * 980, war = i === parts.length - 1;
        el('rect', { x, y: 20, width: w - 3, height: 70, fill: war ? C.seal : ['#cfc4b2', '#ddd3c2', '#c4b8a4', '#e5ddcf', '#d6ccbb'][i], rx: 3 }, svg);
        el('text', { x: x + w / 2, y: 62, 'text-anchor': 'middle', 'font-size': 20, fill: war ? '#fff' : C.ink, 'font-weight': war ? 600 : 400 }, svg, Math.round(p * 100) + '%');
        el('text', { x: x + w / 2, y: 118, 'text-anchor': 'middle', 'font-size': 17, fill: war ? C.seal : C.mute }, svg, lab);
        x += w;
      });
    }
    /* debrief charts for the group exercise */
    if ($('d-fat')) bars($('d-fat'), [{ label: 'Whoppers', value: 5, text: '5 g', color: C.seal }, { label: '“average of the\nleading brands”', value: 7, text: '7 g' }], { max: 8, w: 460, h: 340 });
    if ($('d-caf')) bars($('d-caf'), [{ label: 'cocoa', value: 20, text: '≈20 mg', color: C.seal }, { label: 'coffee', value: 166, text: '≈166 mg' }], { max: 190, w: 460, h: 340 });
    if ($('d-daca')) bars($('d-daca'), [
      { label: 'DACA recipients\naccused or convicted', value: .3, text: '0.3%', color: C.seal },
      { label: 'Americans now\nin prison or jail', value: .75, text: '0.75%' },
      { label: 'Americans ever\nconvicted of a felony', value: 8.6, text: '8.6%' },
      { label: 'Americans arrested\nby age 23', value: 30, text: '30%' }], { max: 33, w: 820, h: 360, lfs: 18 });
    if ($('d-btc')) bars($('d-btc'), [{ label: '17 Dec 2017', value: 19211, text: '$19,211' }, { label: '30 Dec 2017', value: 12609, text: '$12,609', color: C.seal }], { max: 22000, w: 460, h: 340 });
    if ($('d-alc')) bars($('d-alc'), [{ label: 'no drinks', value: 1, text: '1.00' }, { label: '1 a day', value: 1.005, text: '1.005', color: C.seal }, { label: '2 a day', value: 1.07, text: '1.07' }, { label: '5 a day', value: 1.37, text: '1.37' }], { max: 1.5, w: 620, h: 330 });
    if ($('d-jail')) bars($('d-jail'), [{ label: 'jailed African\nAmericans', value: 13, text: '+13%', color: C.seal }, { label: 'jailed white\nAmericans', value: 27, text: '+27%' }], { max: 30, w: 460, h: 340 });
  });
})();
