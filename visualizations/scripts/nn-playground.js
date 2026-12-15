/* Neural Network Playground.
   A small fully connected network is trained in the browser, either on handwritten digits (MNIST, 14×14 pixels)
   or on one of four two-dimensional problems (two clusters, circle, XOR, spiral). */
const $ = (s, r = document) => r.querySelector(s);
const BLUE = '#1f5fd6', ORG = '#e0570f', INK = '#1b2333', MUTE = '#6a7386', LINE = '#dde1e8';
const CLS = ['#d6336c', '#0f9488'], CLS_RGB = [[214, 51, 108], [15, 148, 136]], CLS_NAME = ['pink', 'teal'];
const NS = 'http://www.w3.org/2000/svg';
function el(tag, attrs, parent, text) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (text != null) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}

(function () {
  /* ---------- data ---------- */
  const D = window.DIGITS, SIDE = D.side;
  const dec = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const toF = u => { const f = new Float32Array(u.length); for (let i = 0; i < u.length; i++) f[i] = u[i] / 255; return f; };
  const MNIST = { img: true, N: SIDE * SIDE, OUT: 10, trX: toF(dec(D.train.x)), trY: dec(D.train.y), teX: toF(dec(D.test.x)), teY: dec(D.test.y) };
  MNIST.nTr = MNIST.trY.length; MNIST.nTe = MNIST.teY.length;

  function randn() { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); }
  function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } }

  // two-dimensional problems: points in the square [-1, 1] × [-1, 1], class 0 (pink) or 1 (teal)
  const N2D = 200;
  function points(kind, n) {
    const x = new Float32Array(2 * n), y = new Uint8Array(n);
    for (let k = 0; k < n; k++) {
      let c = k % 2, px, py;
      if (kind === 'clusters') { const m = c ? .45 : -.45; px = m + .22 * randn(); py = m + .22 * randn(); }
      else if (kind === 'circle') {
        const r = c ? .62 + .3 * Math.random() : .42 * Math.sqrt(Math.random()), a = 2 * Math.PI * Math.random();
        px = r * Math.cos(a); py = r * Math.sin(a);
      } else if (kind === 'xor') {
        do { px = 1.9 * Math.random() - .95; py = 1.9 * Math.random() - .95; } while (Math.abs(px) < .1 || Math.abs(py) < .1);
        c = px * py > 0 ? 1 : 0;
      } else {   // spiral: two arms, one and a half turns each
        const t = Math.random(), r = .1 + .82 * t, a = 3 * Math.PI * t + c * Math.PI;
        px = r * Math.cos(a) + .035 * randn(); py = r * Math.sin(a) + .035 * randn();
      }
      x[2 * k] = Math.max(-.98, Math.min(.98, px)); x[2 * k + 1] = Math.max(-.98, Math.min(.98, py)); y[k] = c;
    }
    return { x, y };
  }
  function makeData(kind) {
    if (kind === 'digits') return MNIST;
    const tr = points(kind, N2D), te = points(kind, N2D);
    return { img: false, N: 2, OUT: 2, trX: tr.x, trY: tr.y, teX: te.x, teY: te.y, nTr: N2D, nTe: N2D };
  }
  let DS = MNIST;

  /* ---------- the network ---------- */
  const ACTS = ['relu', 'sigmoid', 'linear'], ACT_LABEL = { relu: ['ReLU', 'ReLU'], sigmoid: ['Sigmoid', 'Sigm.'], linear: ['none (linear)', 'none'] };
  const SIZES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 24, 32, 48, 64, 96, 128];
  const MAX_LAYERS = 4, MAX_SHOW = 16, BATCH = 16;
  const st = {
    problem: 'digits', hidden: [8, 8], acts: ['relu', 'relu'], lr: 0.1, slow: false, running: false,
    seen: 0, loss: null, hist: [], nextEval: 0, diverged: false,
    input: new Float32Array(DS.N), mode: 'test', testIdx: 0, dirty: true, inputDirty: false, hover: null, pin: null
  };
  let net, order = [], ptr = 0;

  function makeNet() {
    const sizes = [DS.N, ...st.hidden, DS.OUT], L = sizes.length - 1;
    const W = [], b = [], gW = [], gb = [];
    for (let l = 0; l < L; l++) {
      const nin = sizes[l], nout = sizes[l + 1];
      const sd = l < L - 1 && st.acts[l] === 'relu' ? Math.sqrt(2 / nin) : Math.sqrt(1 / nin);
      W[l] = new Float32Array(nin * nout); for (let k = 0; k < W[l].length; k++) W[l][k] = randn() * sd;
      b[l] = new Float32Array(nout); gW[l] = new Float32Array(nin * nout); gb[l] = new Float32Array(nout);
    }
    net = { sizes, L, W, b, gW, gb, a: sizes.map(n => new Float32Array(n)), d: sizes.map(n => new Float32Array(n)) };
    order = Array.from({ length: DS.nTr }, (_, i) => i); shuffle(order); ptr = 0;
    Object.assign(st, { seen: 0, loss: null, hist: [], nextEval: 0, diverged: false });
    evalTest();
  }
  function forward(X, off) {
    const { sizes, L, W, b, a } = net;
    a[0].set(X.subarray(off, off + sizes[0]));
    for (let l = 0; l < L; l++) {
      const nin = sizes[l], nout = sizes[l + 1], w = W[l], bb = b[l], ai = a[l], ao = a[l + 1];
      for (let j = 0; j < nout; j++) {
        let s = bb[j]; const r = j * nin;
        for (let i = 0; i < nin; i++) s += w[r + i] * ai[i];
        ao[j] = s;
      }
      if (l < L - 1) {
        const f = st.acts[l];   // 'linear' leaves the weighted sums unchanged
        if (f === 'relu') for (let j = 0; j < nout; j++) { if (ao[j] < 0) ao[j] = 0; }
        else if (f === 'sigmoid') for (let j = 0; j < nout; j++) ao[j] = 1 / (1 + Math.exp(-ao[j]));
      } else {
        let m = -Infinity; for (let j = 0; j < nout; j++) m = Math.max(m, ao[j]);
        let z = 0; for (let j = 0; j < nout; j++) { ao[j] = Math.exp(ao[j] - m); z += ao[j]; }
        for (let j = 0; j < nout; j++) ao[j] /= z;
      }
    }
    return a[L];
  }
  const argmax = p => { let k = 0; for (let j = 1; j < p.length; j++) if (p[j] > p[k]) k = j; return k; };
  function trainBatch() {
    const { sizes, L, W, b, gW, gb, a, d } = net, nIn = sizes[0], OUT = sizes[L];
    for (let l = 0; l < L; l++) { gW[l].fill(0); gb[l].fill(0); }
    let loss = 0;
    for (let k = 0; k < BATCH; k++) {
      const idx = order[ptr++];
      if (ptr >= DS.nTr) { ptr = 0; shuffle(order); }
      const p = forward(DS.trX, idx * nIn), y = DS.trY[idx];
      loss -= Math.log(Math.max(p[y], 1e-12));
      for (let j = 0; j < OUT; j++) d[L][j] = p[j] - (j === y ? 1 : 0);
      for (let l = L - 1; l >= 0; l--) {
        const nin = sizes[l], nout = sizes[l + 1], w = W[l], g = gW[l], ai = a[l], dout = d[l + 1], din = d[l];
        if (l > 0) din.fill(0);
        for (let j = 0; j < nout; j++) {
          const dj = dout[j]; if (dj === 0) continue;
          gb[l][j] += dj; const r = j * nin;
          for (let i = 0; i < nin; i++) g[r + i] += dj * ai[i];
          if (l > 0) for (let i = 0; i < nin; i++) din[i] += w[r + i] * dj;
        }
        if (l > 0) {
          const f = st.acts[l - 1];   // derivative of this layer's activation; 1 for 'linear'
          if (f === 'relu') for (let i = 0; i < nin; i++) { if (ai[i] <= 0) din[i] = 0; }
          else if (f === 'sigmoid') for (let i = 0; i < nin; i++) din[i] *= ai[i] * (1 - ai[i]);
        }
      }
    }
    const s = st.lr / BATCH;
    for (let l = 0; l < L; l++) {
      const w = W[l], g = gW[l], bb = b[l], gg = gb[l];
      for (let i = 0; i < w.length; i++) w[i] -= s * g[i];
      for (let i = 0; i < bb.length; i++) bb[i] -= s * gg[i];
    }
    return loss / BATCH;
  }
  function evalTest() {
    let ok = 0;
    for (let k = 0; k < DS.nTe; k++) if (argmax(forward(DS.teX, k * DS.N)) === DS.teY[k]) ok++;
    st.hist.push([st.seen, ok / DS.nTe]);
    st.nextEval = DS.img ? st.seen + (st.seen < 2000 ? 250 : st.seen < 16000 ? 1000 : 4000)
                         : st.seen + Math.max(200, Math.round(st.seen * .04));
  }
  function step() {
    const l = trainBatch();
    st.seen += BATCH;
    if (!isFinite(l)) { st.diverged = true; setRunning(false); }
    else st.loss = st.loss == null ? l : .97 * st.loss + .03 * l;
    if (st.seen >= st.nextEval && !st.diverged) evalTest();
    st.dirty = true;
  }

  /* ---------- drawing pad: strokes are cropped, scaled to 20 px, centred by mass in 28 px, then halved to 14 px, like MNIST ---------- */
  const pad = $('#pad'), pctx = pad.getContext('2d');
  const c28 = document.createElement('canvas'); c28.width = c28.height = 28;
  const x28 = c28.getContext('2d', { willReadFrequently: true });
  let drawing = false, last = null;
  const padXY = e => { const r = pad.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * pad.width, (e.clientY - r.top) / r.height * pad.height]; };
  function clearPad() { if (!DS.img) return; pctx.clearRect(0, 0, pad.width, pad.height); st.input.fill(0); st.mode = 'draw'; st.dirty = true; }
  pad.addEventListener('pointerdown', e => {
    e.stopPropagation(); pad.setPointerCapture(e.pointerId);
    if (st.mode === 'test') clearPad();
    st.mode = 'draw'; drawing = true; last = padXY(e);
    pctx.fillStyle = INK; pctx.beginPath(); pctx.arc(last[0], last[1], 16, 0, 7); pctx.fill();
    st.inputDirty = st.dirty = true;
  });
  pad.addEventListener('pointermove', e => {
    if (!drawing) return;
    const p = padXY(e);
    Object.assign(pctx, { strokeStyle: INK, lineWidth: 32, lineCap: 'round', lineJoin: 'round' });
    pctx.beginPath(); pctx.moveTo(last[0], last[1]); pctx.lineTo(p[0], p[1]); pctx.stroke();
    last = p; st.inputDirty = st.dirty = true;
  });
  const endDraw = () => { drawing = false; };
  pad.addEventListener('pointerup', endDraw); pad.addEventListener('pointercancel', endDraw);

  function padToInput() {
    const S = pad.width, img = pctx.getImageData(0, 0, S, S).data;
    let x0 = S, y0 = S, x1 = -1, y1 = -1;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (img[(y * S + x) * 4 + 3] > 20) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    st.input.fill(0);
    if (x1 < 0) return;
    const bw = x1 - x0 + 1, bh = y1 - y0 + 1, k = 20 / Math.max(bw, bh), dw = bw * k, dh = bh * k;
    x28.clearRect(0, 0, 28, 28); x28.imageSmoothingEnabled = true;
    x28.drawImage(pad, x0, y0, bw, bh, 0, 0, dw, dh);
    let m = 0, mx = 0, my = 0, d = x28.getImageData(0, 0, 28, 28).data;
    for (let y = 0; y < 28; y++) for (let x = 0; x < 28; x++) { const v = d[(y * 28 + x) * 4 + 3]; m += v; mx += v * (x + .5); my += v * (y + .5); }
    x28.clearRect(0, 0, 28, 28);
    x28.drawImage(pad, x0, y0, bw, bh, 14 - mx / m, 14 - my / m, dw, dh);
    d = x28.getImageData(0, 0, 28, 28).data;
    for (let r = 0; r < SIDE; r++) for (let c = 0; c < SIDE; c++) {
      const a = (q, p) => d[((2 * r + q) * 28 + 2 * c + p) * 4 + 3];
      st.input[r * SIDE + c] = (a(0, 0) + a(0, 1) + a(1, 0) + a(1, 1)) / (4 * 255);
    }
  }
  // a random test example: a digit on the pad, or a point on the plots
  function showTest() {
    st.testIdx = Math.floor(Math.random() * DS.nTe);
    st.input.set(DS.teX.subarray(st.testIdx * DS.N, st.testIdx * DS.N + DS.N));
    st.mode = 'test';
    if (DS.img) {
      const S = pad.width, cell = S / SIDE;
      pctx.clearRect(0, 0, S, S);
      for (let i = 0; i < DS.N; i++) {
        const v = st.input[i]; if (v < .02) continue;
        pctx.fillStyle = `rgba(27,35,51,${v})`;
        pctx.fillRect((i % SIDE) * cell, Math.floor(i / SIDE) * cell, cell + .5, cell + .5);
      }
    }
    st.dirty = true;
  }

  /* ---------- two-dimensional plots: the data (left) and the decision regions (right) ---------- */
  const dataC = $('#data'), dctx = dataC.getContext('2d'), boundC = $('#bound'), bctx = boundC.getContext('2d');
  const GR = 50, grid = new Float32Array(2 * GR * GR);   // centres of a 50 × 50 grid over the square
  for (let r = 0; r < GR; r++) for (let c = 0; c < GR; c++) { const k = r * GR + c; grid[2 * k] = -1 + 2 * (c + .5) / GR; grid[2 * k + 1] = 1 - 2 * (r + .5) / GR; }
  const offC = document.createElement('canvas'); offC.width = offC.height = GR;
  const octx = offC.getContext('2d');
  // activations of every neuron at every grid point, cached until the weights change
  let gActs = null, gSeen = -1, gNet = null, gAt = 0;
  function gridActs() {
    const now = performance.now();
    if (gActs && gNet === net && (gSeen === st.seen || (st.running && now - gAt < 120))) return gActs;
    gActs = net.sizes.map((n, l) => l ? new Float32Array(GR * GR * n) : null);
    for (let k = 0; k < GR * GR; k++) { forward(grid, 2 * k); for (let l = 1; l <= net.L; l++) gActs[l].set(net.a[l], k * net.sizes[l]); }
    gSeen = st.seen; gNet = net; gAt = now;
    return gActs;
  }
  // paint one RGBA value per grid cell, smoothly scaled up to the canvas
  function paintMap(ctx, S, rgba) {
    const im = octx.createImageData(GR, GR);
    for (let k = 0; k < GR * GR; k++) { const [r, g, b, a] = rgba(k); im.data.set([r, g, b, Math.round(255 * Math.max(0, Math.min(1, a)))], 4 * k); }
    octx.putImageData(im, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(offC, 0, 0, S, S);
  }
  function drawAxes(ctx, S) {
    ctx.strokeStyle = 'rgba(27,35,51,.12)'; ctx.lineWidth = S / 220;
    ctx.beginPath(); ctx.moveTo(S / 2, 0); ctx.lineTo(S / 2, S); ctx.moveTo(0, S / 2); ctx.lineTo(S, S / 2); ctx.stroke();
  }
  function drawPlot(ctx, S, regions) {
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, S, S);
    if (regions) {
      const A = gridActs()[net.L];
      paintMap(ctx, S, k => { const p = A[2 * k + 1], c = p > .5 ? 1 : 0; return [...CLS_RGB[c], .1 + .5 * Math.abs(2 * p - 1)]; });
    }
    drawAxes(ctx, S);
    const R = S / 85, X = v => (v + 1) / 2 * S, Y = v => (1 - v) / 2 * S;
    ctx.lineWidth = S / 260; ctx.strokeStyle = '#fff';
    for (let k = 0; k < DS.nTr; k++) {
      ctx.fillStyle = CLS[DS.trY[k]];
      ctx.beginPath(); ctx.arc(X(DS.trX[2 * k]), Y(DS.trX[2 * k + 1]), R, 0, 7); ctx.fill(); ctx.stroke();
    }
    // the point currently fed through the network
    const px = X(st.input[0]), py = Y(st.input[1]);
    ctx.beginPath(); ctx.arc(px, py, S / 26, 0, 7);
    ctx.lineWidth = S / 70; ctx.strokeStyle = '#fff'; ctx.stroke();
    ctx.lineWidth = S / 150; ctx.strokeStyle = INK; ctx.stroke();
  }
  [dataC, boundC].forEach(cv => {
    let down = false;
    const pick = e => {
      const r = cv.getBoundingClientRect(), cl = v => Math.max(-1, Math.min(1, v));
      st.input[0] = cl((e.clientX - r.left) / r.width * 2 - 1);
      st.input[1] = cl(1 - (e.clientY - r.top) / r.height * 2);
      st.mode = 'point'; st.dirty = true;
    };
    cv.addEventListener('pointerdown', e => { e.stopPropagation(); cv.setPointerCapture(e.pointerId); down = true; pick(e); });
    cv.addEventListener('pointermove', e => { if (down) pick(e); });
    const up = () => { down = false; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  });

  /* ---------- network diagram ---------- */
  const svg = $('#net'), VW = 612, VH = 420, MID = VH / 2 + 14, stp = $('#steppers'), pills = $('#actpills'), tip = $('#wtip');
  const wctx = $('.wmap', tip).getContext('2d'), kctx = $('.tops', tip).getContext('2d'), mctx = $('.map', tip).getContext('2d');
  let G = null;   // diagram handles
  const IMG = { x: 6, cell: 8 }, IN2 = { x: 76, ys: [MID - 44, MID + 44], r: 15 };
  const shown = n => Math.min(n, MAX_SHOW);
  function colX() {
    const k = st.hidden.length, x0 = 164, x1 = 478;
    return Array.from({ length: k + 1 }, (_, i) => k === 0 ? x1 : x0 + i * (x1 - x0) / k);
  }
  function buildDiagram() {
    while (svg.firstChild) svg.firstChild.remove();
    stp.innerHTML = ''; pills.innerHTML = '';
    const { img, N, OUT } = DS;
    const xs = colX(), counts = [...st.hidden, OUT];
    const gE = el('g', {}, svg), gN = el('g', {}, svg);
    const imgTop = MID - SIDE * IMG.cell / 2, inX = img ? IMG.x + SIDE * IMG.cell / 2 : IN2.x;
    // input: the 14 × 14 image, or two input neurons x₁ and x₂
    el('text', { x: inX, y: 18, class: 'ttl' }, svg, 'input');
    el('text', { x: inX, y: 35, class: 'ttl' }, svg, img ? `${SIDE}×${SIDE} = ${N}` : 'x₁, x₂');
    const px = [], ins = [];
    if (img) {
      for (let i = 0; i < N; i++) px.push(el('rect', { x: IMG.x + (i % SIDE) * IMG.cell, y: imgTop + Math.floor(i / SIDE) * IMG.cell, width: IMG.cell - .6, height: IMG.cell - .6, fill: '#fff' }, gN));
      el('rect', { x: IMG.x - 1.5, y: imgTop - 1.5, width: SIDE * IMG.cell + 2.4, height: SIDE * IMG.cell + 2.4, fill: 'none', stroke: LINE, 'stroke-width': 1.5, rx: 3 }, gN);
    } else {
      IN2.ys.forEach((y, i) => {
        ins.push(el('circle', { cx: IN2.x, cy: y, r: IN2.r, class: 'neuron', fill: '#fff' }, gN));
        el('text', { x: IN2.x - IN2.r - 8, y: y + 6, 'font-size': 17, fill: INK, 'text-anchor': 'end' }, gN, ['x₁', 'x₂'][i]);
      });
    }
    // neuron positions
    const cols = counts.map((n, c) => {
      const isOut = c === counts.length - 1, k = isOut ? OUT : shown(n);
      const sp = isOut ? (img ? 36 : 64) : Math.min(34, 350 / k), r = isOut ? 13 : Math.max(4, Math.min(12, sp * .38));
      const ys = Array.from({ length: k }, (_, i) => MID + (i - (k - 1) / 2) * sp);
      return { n, k, r, ys, x: xs[c], isOut, ell: !isOut && n > MAX_SHOW };
    });
    // edges: from the image a plain fan (there are too many weights to draw); from x₁, x₂ and between layers the real weights
    const first = cols[0], fanLines = [], edges = [];
    if (img) {
      first.ys.forEach((y, j) => { if (!(first.ell && j === first.k - 1)) fanLines.push({ j, e: el('line', { x1: IMG.x + SIDE * IMG.cell + 2, y1: imgTop + (j + .5) * SIDE * IMG.cell / first.k, x2: first.x - first.r, y2: y, stroke: '#c9cfda', 'stroke-width': 1 }, gE) }); });
    } else {
      for (let j = 0; j < first.k; j++) for (let i = 0; i < 2; i++) {
        if (first.ell && j === first.k - 1) continue;
        edges.push({ l: 0, i, j, e: el('line', { x1: IN2.x + IN2.r, y1: IN2.ys[i], x2: first.x - first.r, y2: first.ys[j], 'stroke-width': 1.2 }, gE) });
      }
    }
    for (let c = 1; c < cols.length; c++) {
      const A = cols[c - 1], B = cols[c];
      for (let j = 0; j < B.k; j++) for (let i = 0; i < A.k; i++) {
        if ((A.ell && i === A.k - 1) || (B.ell && j === B.k - 1)) continue;
        edges.push({ l: c, i, j, e: el('line', { x1: A.x + A.r, y1: A.ys[i], x2: B.x - B.r, y2: B.ys[j], 'stroke-width': 1.2 }, gE) });
      }
    }
    // neurons, titles, activation pills
    const narrow = xs.length > 1 && xs[1] - xs[0] < 110;
    const nodes = cols.map((C, c) => {
      el('text', { x: C.x, y: 18, class: 'ttl' }, svg, C.isOut ? 'output' : (narrow ? `hidden ${c + 1}` : `hidden layer ${c + 1}`));
      if (C.isOut) el('text', { x: C.x, y: 35, class: 'ttl' }, svg, 'softmax');
      else {   // second title line: this layer's activation, click to cycle
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'actpill ' + st.acts[c]; b.style.left = C.x + 'px';
        b.textContent = ACT_LABEL[st.acts[c]][narrow ? 1 : 0];
        b.title = 'Click: ReLU → Sigmoid → none (linear)';
        b.onclick = e => { e.stopPropagation(); b.blur(); st.acts[c] = ACTS[(ACTS.indexOf(st.acts[c]) + 1) % ACTS.length]; rebuild(); };
        pills.appendChild(b);
      }
      return C.ys.map((y, j) => {
        if (C.ell && j === C.k - 1) { el('text', { x: C.x, y: y + 7, class: 'more' }, gN, '⋮'); return null; }
        const circ = el('circle', { cx: C.x, cy: y, r: C.r, class: 'neuron probe', fill: '#fff' }, gN);
        circ.addEventListener('mouseenter', () => { st.hover = { c, j }; drawTip(); placeTip(C.x, y, C.r); styleEdges(); });
        circ.addEventListener('mouseleave', () => { st.hover = null; tip.classList.remove('show'); styleEdges(); });
        circ.addEventListener('click', e => {
          e.stopPropagation();
          st.pin = st.pin && st.pin.c === c && st.pin.j === j ? null : { c, j };
          styleEdges();
        });
        let lab = null, bar = null, pct = null;
        if (C.isOut) {
          if (img) lab = el('text', { x: C.x, y, class: 'dig' }, gN, j);
          el('rect', { x: C.x + 20, y: y - 9, width: 80, height: 18, rx: 4, fill: '#f0f2f6' }, gN);
          bar = el('rect', { x: C.x + 20, y: y - 9, width: 0, height: 18, rx: 4, fill: img ? BLUE : CLS[j] }, gN);
          pct = el('text', { x: C.x + 106, y: y + 5, 'font-size': 13, fill: MUTE }, gN, '');
        }
        return { circ, lab, bar, pct };
      });
    });
    // neuron-count steppers under each column
    const tight = narrow;
    cols.forEach((C, c) => {
      const d = document.createElement('div');
      d.className = 'stp' + (C.isOut ? ' fixed' : '') + (tight ? ' tight' : ''); d.style.left = C.x + 'px';
      if (C.isOut) d.textContent = `${OUT} classes`;
      else {
        d.innerHTML = `<button type="button" aria-label="Fewer neurons">−</button><b>${C.n}</b><button type="button" aria-label="More neurons">+</button>`;
        const [minus, plus] = d.querySelectorAll('button');
        const bump = dir => { const i = SIZES.indexOf(st.hidden[c]) + dir; if (i >= 0 && i < SIZES.length) { st.hidden[c] = SIZES[i]; rebuild(); } };
        minus.onclick = e => { e.stopPropagation(); minus.blur(); bump(-1); };
        plus.onclick = e => { e.stopPropagation(); plus.blur(); bump(1); };
      }
      stp.appendChild(d);
    });
    // legend in the empty corner under the input
    const lg = el('g', { transform: `translate(${IMG.x + 4}, ${VH - 52})` }, svg);
    [[BLUE, 'positive weight'], [ORG, 'negative weight']].forEach(([c, t], k) => {
      el('line', { x1: 0, y1: k * 22, x2: 22, y2: k * 22, stroke: c, 'stroke-width': 3, 'stroke-linecap': 'round' }, lg);
      el('text', { x: 30, y: k * 22 + 5, 'font-size': 14, fill: MUTE }, lg, t);
    });
    const di = document.createElement('div');
    di.className = 'stp fixed'; di.style.left = inX + 'px'; di.textContent = img ? `${N} pixels` : '2 inputs';
    stp.appendChild(di);
    G = { px, ins, cols, edges, nodes, fanLines };
    st.pin = null; st.hover = null; tip.classList.remove('show');
    $('#nlayers').textContent = st.hidden.length;
  }
  function placeTip(x, y, r) {
    tip.classList.add('show');
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = (x + r + 10 + w <= VW ? x + r + 10 : x - r - 10 - w) + 'px';
    tip.style.top = Math.max(0, Math.min(VH + 40 - h, y - h / 2)) + 'px';
  }
  /* digits: activations of every neuron on every test image, cached until the weights change */
  let acts = null, actsSeen = -1, actsNet = null, actsAt = 0;
  function testActs() {
    const now = performance.now();
    if (acts && actsNet === net && (actsSeen === st.seen || (st.running && now - actsAt < 700))) return acts;
    acts = net.sizes.map((n, l) => l ? new Float32Array(DS.nTe * n) : null);
    for (let k = 0; k < DS.nTe; k++) { forward(DS.teX, k * DS.N); for (let l = 1; l <= net.L; l++) acts[l].set(net.a[l], k * net.sizes[l]); }
    actsSeen = st.seen; actsNet = net; actsAt = now;
    return acts;
  }
  function drawTip() {
    if (!st.hover) return;
    const { c, j } = st.hover, l = c + 1, n = net.sizes[l], isOut = l === net.L;
    const wpart = $('.wpart', tip), tpart = $('.tpart', tip), mpart = $('.mpart', tip);
    wpart.style.display = DS.img && c === 0 ? '' : 'none';
    tpart.style.display = DS.img ? '' : 'none';
    mpart.style.display = DS.img ? 'none' : '';
    if (!DS.img) {
      // what this neuron outputs at every point of the plane
      const A = gridActs()[l], S = mctx.canvas.width;
      let m = 1e-6; for (let k = 0; k < GR * GR; k++) m = Math.max(m, Math.abs(A[k * n + j]));
      if (isOut || st.acts[c] === 'sigmoid') m = 1;
      mctx.fillStyle = '#fff'; mctx.fillRect(0, 0, S, S);
      paintMap(mctx, S, k => {
        const v = A[k * n + j] / m;
        return isOut ? [...CLS_RGB[j], v] : v >= 0 ? [31, 95, 214, v] : [224, 87, 15, -v];
      });
      drawAxes(mctx, S);
      $('.cap', mpart).innerHTML = isOut
        ? `Probability of ${CLS_NAME[j]}<br>at each point`
        : `Neuron ${j + 1}, hidden layer ${c + 1}:<br>its output at each point`;
      return;
    }
    // weight picture: only for neurons wired straight to the pixels
    if (c === 0) {
      const w = net.W[0], r = j * DS.N, cell = 140 / SIDE;
      let m = 1e-6; for (let i = 0; i < DS.N; i++) m = Math.max(m, Math.abs(w[r + i]));
      wctx.clearRect(0, 0, 140, 140);
      for (let i = 0; i < DS.N; i++) {
        const v = w[r + i] / m;
        wctx.fillStyle = v >= 0 ? `rgba(31,95,214,${v})` : `rgba(224,87,15,${-v})`;
        wctx.fillRect((i % SIDE) * cell, Math.floor(i / SIDE) * cell, cell, cell);
      }
      $('.cap', wpart).innerHTML = (isOut ? `Weights of output “${j}”` : `Weights of neuron ${j + 1}`) + '<br>blue = adds, orange = subtracts';
    }
    // the 9 test images on which this neuron fires most strongly
    const A = testActs()[l], top = [];
    for (let k = 0; k < DS.nTe; k++) {
      const v = A[k * n + j];
      if (top.length < 9 || v > top[8][0]) { top.push([v, k]); top.sort((p, q) => q[0] - p[0]); if (top.length > 9) top.pop(); }
    }
    const S = 300, g = 6, box = (S - 2 * g) / 3, px = box / SIDE;
    kctx.clearRect(0, 0, S, S);
    kctx.font = '600 22px Avenir, Helvetica, sans-serif'; kctx.textBaseline = 'top';
    top.forEach(([v, k], t) => {
      const ox = (t % 3) * (box + g), oy = Math.floor(t / 3) * (box + g);
      kctx.fillStyle = '#f3f5f8'; kctx.fillRect(ox, oy, box, box);
      for (let i = 0; i < DS.N; i++) {
        const p = DS.teX[k * DS.N + i]; if (p < .03) continue;
        kctx.fillStyle = `rgba(27,35,51,${p})`;
        kctx.fillRect(ox + (i % SIDE) * px, oy + Math.floor(i / SIDE) * px, px + .4, px + .4);
      }
      kctx.fillStyle = BLUE; kctx.fillText(DS.teY[k], ox + 5, oy + 4);
    });
  }

  /* ---------- edges: colour = sign of the weight, opacity = its size.
     Hovering a neuron (or clicking it, which pins the choice) leaves only that neuron's own connections visible. ---------- */
  function styleEdges() {
    const f = st.hover || st.pin;
    const mine = o => o.l === f.c && o.j === f.j || o.l === f.c + 1 && o.i === f.j;
    const maxW = []; G.edges.forEach(o => { const w = Math.abs(net.W[o.l][o.j * net.sizes[o.l] + o.i]); maxW[o.l] = Math.max(maxW[o.l] || 1e-6, w); });
    G.edges.forEach(o => {
      const w = net.W[o.l][o.j * net.sizes[o.l] + o.i], v = Math.abs(w) / maxW[o.l];
      const on = f && mine(o);
      o.e.setAttribute('stroke', w >= 0 ? BLUE : ORG);
      o.e.setAttribute('stroke-opacity', (!f ? .04 + .8 * v * v : on ? .2 + .8 * v : .015).toFixed(3));
      o.e.setAttribute('stroke-width', on ? 2.2 : 1.2);
    });
    G.fanLines.forEach(o => o.e.setAttribute('opacity', !f ? .7 : f.c === 0 && f.j === o.j ? 1 : .08));
    G.nodes.forEach((col, c) => col.forEach((nd, j) => nd && nd.circ.classList.toggle('focus', !!f && f.c === c && f.j === j)));
    G.nodes.forEach((col, c) => col.forEach((nd, j) => nd && nd.circ.classList.toggle('pinned', !!st.pin && st.pin.c === c && st.pin.j === j)));
  }
  svg.addEventListener('click', e => { e.stopPropagation(); if (st.pin) { st.pin = null; styleEdges(); } });

  /* ---------- refresh everything that depends on the weights or the input ---------- */
  const tint = v => v >= 0 ? `rgba(31,95,214,${Math.min(1, v).toFixed(3)})` : `rgba(224,87,15,${Math.min(1, -v).toFixed(3)})`;
  const dot = c => `<i class="dot" style="background:${CLS[c]}"></i>`;
  function drawViz() {
    if (DS.img && st.inputDirty && st.mode === 'draw') { padToInput(); st.inputDirty = false; }
    const p = forward(st.input, 0), a = net.a;
    if (DS.img) G.px.forEach((r, i) => { const v = st.input[i]; r.setAttribute('fill', v < .01 ? '#fff' : `rgba(27,35,51,${v.toFixed(3)})`); });
    else G.ins.forEach((r, i) => r.setAttribute('fill', tint(st.input[i])));
    G.cols.forEach((C, c) => {
      const act = a[c + 1];
      let m = 1e-6; if (!C.isOut) for (let j = 0; j < act.length; j++) m = Math.max(m, Math.abs(act[j]));
      if (!C.isOut && st.acts[c] === 'sigmoid') m = 1;
      G.nodes[c].forEach((nd, j) => {
        if (!nd) return;
        const v = C.isOut ? act[j] : act[j] / m;
        nd.circ.setAttribute('fill', C.isOut && !DS.img ? `rgba(${CLS_RGB[j]},${v.toFixed(3)})` : tint(v));
        if (nd.lab) nd.lab.setAttribute('fill', v > .5 ? '#fff' : INK);
        if (nd.bar) { nd.bar.setAttribute('width', (80 * act[j]).toFixed(1)); nd.pct.textContent = act[j] >= .005 ? Math.round(100 * act[j]) + '%' : ''; }
      });
    });
    styleEdges();
    const k = argmax(p), empty = DS.img && st.input.every(v => v === 0);
    G.nodes[G.cols.length - 1].forEach((nd, j) => {
      if (DS.img) nd.bar.setAttribute('fill', j === k && !empty ? BLUE : '#9fb6e6');
      else nd.bar.setAttribute('fill-opacity', j === k ? 1 : .4);
    });
    const t = $('#truth');
    if (DS.img) {
      $('#pdigit').textContent = empty ? '?' : k;
      $('#pconf').textContent = empty ? '–' : Math.round(100 * p[k]) + '%';
      if (st.mode === 'test') {
        const y = DS.teY[st.testIdx];
        t.innerHTML = `Answer: <b>${y}</b> &nbsp;` + (k === y ? '<span class="ok">✓ right</span>' : '<span class="no">✗ wrong</span>');
      } else t.innerHTML = empty ? 'Draw a digit above' : 'Your drawing';
    } else {
      if (st.mode === 'test') {
        const y = DS.teY[st.testIdx];
        t.innerHTML = `Answer: ${dot(y)} ${CLS_NAME[y]} &nbsp;` + (k === y ? '<span class="ok">✓ right</span>' : '<span class="no">✗ wrong</span>');
      } else t.innerHTML = `Your point (${st.input[0].toFixed(2)}, ${st.input[1].toFixed(2)})`;
      drawPlot(dctx, dataC.width, false);
      drawPlot(bctx, boundC.width, true);
    }
    $('#st-seen').textContent = st.seen.toLocaleString('en-US');
    $('#st-epoch').textContent = (st.seen / DS.nTr).toFixed(DS.img ? 2 : 0);
    $('#st-loss').textContent = st.diverged ? 'diverged!' : st.loss == null ? '–' : st.loss.toFixed(3);
    $('#st-loss').classList.toggle('bad', st.diverged);
    $('#st-acc').textContent = st.hist.length ? (100 * st.hist[st.hist.length - 1][1]).toFixed(1) + '%' : '–';
    drawChart(); drawTip();
  }

  /* ---------- test-accuracy curve ---------- */
  const ch = $('#chart'), cx = ch.getContext('2d');
  function drawChart() {
    const W = ch.width, H = ch.height, l = 60, r = 12, t = 14, b = 36;
    cx.clearRect(0, 0, W, H);
    cx.font = '22px Avenir, Helvetica, sans-serif'; cx.textBaseline = 'middle';
    const Y = v => t + (1 - v) * (H - t - b);
    [0, .5, .9, 1].forEach(v => {
      cx.strokeStyle = v === .9 ? '#c7d3ea' : '#eceef3'; cx.lineWidth = 2; cx.setLineDash(v === .9 ? [6, 6] : []);
      cx.beginPath(); cx.moveTo(l, Y(v)); cx.lineTo(W - r, Y(v)); cx.stroke();
      cx.fillStyle = MUTE; cx.textAlign = 'right'; if (v !== 1) cx.fillText(Math.round(v * 100) + '%', l - 8, Y(v));
    });
    cx.setLineDash([]);
    const xmax = Math.max(2000, st.seen), X = s => l + s / xmax * (W - l - r);
    const big = n => n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : n >= 1000 ? Math.round(n / 1000) + 'k' : n;
    cx.textAlign = 'left'; cx.fillText('test accuracy', l + 6, H - 14);
    cx.textAlign = 'right'; cx.fillText(big(xmax), W - r, H - 14);
    if (st.hist.length < 1) return;
    cx.strokeStyle = BLUE; cx.lineWidth = 4; cx.lineJoin = 'round';
    cx.beginPath(); st.hist.forEach(([s, v], i) => i ? cx.lineTo(X(s), Y(v)) : cx.moveTo(X(s), Y(v))); cx.stroke();
    const [s, v] = st.hist[st.hist.length - 1];
    cx.fillStyle = BLUE; cx.beginPath(); cx.arc(X(s), Y(v), 6, 0, 7); cx.fill();
  }

  /* ---------- controls ---------- */
  const stage = $('.nn-stage');
  function rebuild() { makeNet(); buildDiagram(); st.dirty = true; }
  function setProblem(kind) {
    setRunning(false);
    st.problem = kind; DS = makeData(kind);
    st.input = new Float32Array(DS.N);
    stage.classList.toggle('d2', !DS.img);
    ch.height = DS.img ? 500 : 300;   // the chart is shorter when the decision plot shares the column
    rebuild(); showTest();
  }
  function setRunning(on) {
    st.running = on && !st.diverged;
    const b = $('#b-train');
    b.classList.toggle('running', st.running);
    b.textContent = st.running ? '❚❚ Pause' : '▶ Train';
  }
  const btn = (id, fn) => $(id).addEventListener('click', e => { e.stopPropagation(); e.currentTarget.blur(); fn(); });
  btn('#b-train', () => { if (st.diverged) rebuild(); setRunning(!st.running); });
  btn('#b-reset', () => { rebuild(); });
  btn('#b-speed', () => { st.slow = !st.slow; $('#b-speed').classList.toggle('on', st.slow); });
  btn('#b-clear', clearPad);
  btn('#b-test', showTest);
  btn('#b-point', showTest);
  btn('#b-newdata', () => setProblem(st.problem));
  btn('#b-lminus', () => { if (st.hidden.length) { st.hidden.pop(); st.acts.pop(); rebuild(); } });
  btn('#b-lplus', () => { if (st.hidden.length < MAX_LAYERS) { st.hidden.push(8); st.acts.push(st.acts[st.acts.length - 1] || 'relu'); rebuild(); } });
  const lrSel = $('#lr'), dsSel = $('#ds');
  [lrSel, dsSel].forEach(s => s.addEventListener('keydown', e => e.stopPropagation()));   // keep the arrow keys inside the dropdown
  lrSel.addEventListener('change', () => { st.lr = Number(lrSel.value); lrSel.blur(); if (st.diverged) rebuild(); });
  dsSel.addEventListener('change', () => { dsSel.blur(); setProblem(dsSel.value); });

  /* ---------- main loop: train in ~12 ms slices per frame (or one batch per 150 ms in slow motion) ---------- */
  let lastViz = 0, lastSlow = 0;
  function loop(t) {
    requestAnimationFrame(loop);
    const active = !document.hidden;
    if (st.running && !active) setRunning(false);
    if (st.running) {
      if (!st.slow) {
        // the 2D problems are tiny, so cap the batches per frame to keep the learning visible
        const t0 = performance.now(), cap = DS.img ? Infinity : 20; let n = 0;
        do step(); while (st.running && ++n < cap && performance.now() - t0 < 12);
      } else if (t - lastSlow > 150) { lastSlow = t; step(); }
    }
    if (active && st.dirty && t - lastViz > (st.running ? 90 : 30)) { lastViz = t; st.dirty = false; drawViz(); }
  }

  // keyboard shortcuts: T train / pause, R reset, C clear the pad, N new test example
  addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === 't') $('#b-train').click();
    else if (k === 'r') $('#b-reset').click();
    else if (k === 'c') clearPad();
    else if (k === 'n') showTest();
    else return;
    e.preventDefault();
  });

  // open as nn-playground.html?problem=spiral (or clusters, circle, xor) to start on that problem
  const asked = new URLSearchParams(location.search).get('problem');
  const first = [...dsSel.options].some(o => o.value === asked) ? asked : 'digits';
  dsSel.value = first;
  setProblem(first);
  requestAnimationFrame(loop);
})();

/* ---------- optional lock: no text selection while drawing or dragging ---------- */
(function () {
  const box = document.getElementById('nn-lock'), stage = document.querySelector('.nn-stage');
  box.addEventListener('change', () => { stage.classList.toggle('locked', box.checked); box.blur(); });
})();

/* ---------- the playground is laid out at a fixed 1108 x 520 px and scaled to the page width ---------- */
(function () {
  const box = document.querySelector('.nn-fit'), stage = document.querySelector('.nn-stage');
  const fit = () => {
    const k = Math.min(1, box.clientWidth / 1108);
    stage.style.transform = `scale(${k})`;
    box.style.height = 520 * k + 'px';
  };
  addEventListener('resize', fit);
  fit();
})();
