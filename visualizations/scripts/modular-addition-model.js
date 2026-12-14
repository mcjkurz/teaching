// Model for modular-addition.html.
// Tiny MLP for (a + b) mod P, trained with hand-written backprop + AdamW.
//
// Architecture:
//   E      : P x d   shared token embedding table (the thing we visualise)
//   z      = W1a·E[a] + W1b·E[b] + b1        (H)
//   h      = ReLU(z)                          (H)
//   logits = W2·h + b2                        (P)
//   loss   = cross-entropy(softmax(logits), (a+b) mod P)
//
// Works in the browser (window.ModMLP) and in Node (module.exports).
(function (root) {
  'use strict';

  function mulberry32(seed) {
    let s = seed >>> 0;
    return function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function makeRandn(rng) {
    return function () {
      let u = 0, v = 0;
      while (u === 0) u = rng();
      while (v === 0) v = rng();
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };
  }

  class ModNet {
    constructor(opts = {}) {
      this.P = opts.P ?? 59;
      this.d = opts.d ?? 32;
      this.H = opts.H ?? 128;
      this.trainFrac = opts.trainFrac ?? 0.5;
      this.lr = opts.lr ?? 5e-3;
      this.wd = opts.wd ?? 1.0;
      this.beta1 = 0.9;
      this.beta2 = 0.98;
      this.eps = 1e-8;
      this.batchSize = opts.batchSize ?? 512; // 0 = full batch
      this.seed = opts.seed ?? 1;
      this.rng = mulberry32(this.seed);
      this.randn = makeRandn(this.rng);
      this.t = 0;
      this._initParams();
      this._splitData();
      this._allocBuffers();
    }

    _initParams() {
      const { P, d, H, randn } = this;
      const init = (n, std) => {
        const a = new Float32Array(n);
        for (let i = 0; i < n; i++) a[i] = randn() * std;
        return a;
      };
      this.params = {
        E: init(P * d, 1.0),
        W1a: init(H * d, Math.sqrt(1 / (2 * d))),
        W1b: init(H * d, Math.sqrt(1 / (2 * d))),
        b1: new Float32Array(H),
        W2: init(P * H, Math.sqrt(1 / H)),
        b2: new Float32Array(P),
      };
      this.decay = { E: true, W1a: true, W1b: true, W2: true, b1: false, b2: false };
      this.grads = {};
      this.m = {};
      this.v = {};
      for (const k in this.params) {
        const n = this.params[k].length;
        this.grads[k] = new Float32Array(n);
        this.m[k] = new Float32Array(n);
        this.v[k] = new Float32Array(n);
      }
    }

    _splitData() {
      const { P, rng } = this;
      const all = new Int32Array(P * P);
      for (let i = 0; i < P * P; i++) all[i] = i;
      for (let i = all.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = all[i]; all[i] = all[j]; all[j] = tmp;
      }
      const nTrain = Math.max(1, Math.round(this.trainFrac * P * P));
      this.trainIdx = all.slice(0, nTrain);
      this.testIdx = all.slice(nTrain);
      this.isTrain = new Uint8Array(P * P);
      for (const i of this.trainIdx) this.isTrain[i] = 1;
    }

    _allocBuffers() {
      const { P, H } = this;
      this.A = new Float32Array(H * P); // W1a·E^T  (pre-activation contribution of token as "a")
      this.B = new Float32Array(H * P); // W1b·E^T
      this.gA = new Float32Array(H * P);
      this.gB = new Float32Array(H * P);
      this.zb = new Float32Array(H);
      this.hb = new Float32Array(H);
      this.dh = new Float32Array(H);
      this.logits = new Float64Array(P);
    }

    // Precompute first-layer contributions for every token: A[j,t] = sum_k W1a[j,k] E[t,k]
    _precompute() {
      const { P, d, H, A, B } = this;
      const { E, W1a, W1b } = this.params;
      for (let j = 0; j < H; j++) {
        const ro = j * d;
        for (let t = 0; t < P; t++) {
          const eo = t * d;
          let sa = 0, sb = 0;
          for (let k = 0; k < d; k++) {
            const e = E[eo + k];
            sa += W1a[ro + k] * e;
            sb += W1b[ro + k] * e;
          }
          A[j * P + t] = sa;
          B[j * P + t] = sb;
        }
      }
    }

    // Forward a single pair into this.hb / this.logits. Returns nothing.
    _forward(a, b) {
      const { P, H, A, B, zb, hb, logits } = this;
      const { b1, W2, b2 } = this.params;
      for (let j = 0; j < H; j++) {
        const z = A[j * P + a] + B[j * P + b] + b1[j];
        zb[j] = z;
        hb[j] = z > 0 ? z : 0;
      }
      for (let i = 0; i < P; i++) {
        let s = b2[i];
        const ro = i * H;
        for (let j = 0; j < H; j++) s += W2[ro + j] * hb[j];
        logits[i] = s;
      }
    }

    _sampleBatch() {
      const n = this.trainIdx.length;
      if (!this.batchSize || this.batchSize >= n) return this.trainIdx;
      const out = new Int32Array(this.batchSize);
      for (let i = 0; i < this.batchSize; i++) out[i] = this.trainIdx[Math.floor(this.rng() * n)];
      return out;
    }

    // One optimisation step. Returns {loss, acc} on the batch (before the update).
    step() {
      const { P, d, H, A, B, gA, gB, zb, hb, dh, logits } = this;
      const { E, W1a, W1b, W2 } = this.params;
      const g = this.grads;
      for (const k in g) g[k].fill(0);
      gA.fill(0);
      gB.fill(0);
      this._precompute();

      const batch = this._sampleBatch();
      const n = batch.length;
      const inv = 1 / n;
      let loss = 0, correct = 0;
      const gW2 = g.W2, gb2 = g.b2, gb1 = g.b1;

      for (let bi = 0; bi < n; bi++) {
        const idx = batch[bi];
        const a = (idx / P) | 0, b = idx % P, y = (a + b) % P;
        this._forward(a, b);

        let mx = -Infinity, am = 0;
        for (let i = 0; i < P; i++) if (logits[i] > mx) { mx = logits[i]; am = i; }
        if (am === y) correct++;
        let sum = 0;
        for (let i = 0; i < P; i++) { logits[i] = Math.exp(logits[i] - mx); sum += logits[i]; }
        loss -= Math.log(logits[y] / sum);

        dh.fill(0);
        for (let i = 0; i < P; i++) {
          const gi = (logits[i] / sum - (i === y ? 1 : 0)) * inv;
          gb2[i] += gi;
          const ro = i * H;
          for (let j = 0; j < H; j++) {
            gW2[ro + j] += gi * hb[j];
            dh[j] += gi * W2[ro + j];
          }
        }
        for (let j = 0; j < H; j++) {
          if (zb[j] <= 0) continue;
          const dz = dh[j];
          gb1[j] += dz;
          gA[j * P + a] += dz;
          gB[j * P + b] += dz;
        }
      }

      // Back through the precomputed first layer.
      const gW1a = g.W1a, gW1b = g.W1b, gE = g.E;
      for (let j = 0; j < H; j++) {
        const ro = j * d, go = j * P;
        for (let t = 0; t < P; t++) {
          const ga = gA[go + t], gbv = gB[go + t];
          if (ga === 0 && gbv === 0) continue;
          const eo = t * d;
          for (let k = 0; k < d; k++) {
            gW1a[ro + k] += ga * E[eo + k];
            gW1b[ro + k] += gbv * E[eo + k];
            gE[eo + k] += ga * W1a[ro + k] + gbv * W1b[ro + k];
          }
        }
      }

      this._adamw();
      return { loss: loss / n, acc: correct / n };
    }

    _adamw() {
      this.t++;
      const { lr, wd, beta1, beta2, eps } = this;
      const bc1 = 1 - Math.pow(beta1, this.t);
      const bc2 = 1 - Math.pow(beta2, this.t);
      for (const k in this.params) {
        const p = this.params[k], gr = this.grads[k], m = this.m[k], v = this.v[k];
        const decay = this.decay[k] ? 1 - lr * wd : 1;
        for (let i = 0; i < p.length; i++) {
          const gi = gr[i];
          m[i] = beta1 * m[i] + (1 - beta1) * gi;
          v[i] = beta2 * v[i] + (1 - beta2) * gi * gi;
          p[i] = p[i] * decay - lr * (m[i] / bc1) / (Math.sqrt(v[i] / bc2) + eps);
        }
      }
    }

    // Loss/accuracy over a set of pair indices (no update).
    evaluate(indices) {
      const { P, logits } = this;
      this._precompute();
      let loss = 0, correct = 0;
      for (let bi = 0; bi < indices.length; bi++) {
        const idx = indices[bi];
        const a = (idx / P) | 0, b = idx % P, y = (a + b) % P;
        this._forward(a, b);
        let mx = -Infinity, am = 0;
        for (let i = 0; i < P; i++) if (logits[i] > mx) { mx = logits[i]; am = i; }
        if (am === y) correct++;
        let sum = 0;
        for (let i = 0; i < P; i++) sum += Math.exp(logits[i] - mx);
        loss -= logits[y] - mx - Math.log(sum);
      }
      const n = Math.max(1, indices.length);
      return { loss: loss / n, acc: correct / n };
    }

    predict(a, b) {
      const { P, logits } = this;
      this._precompute();
      this._forward(((a % P) + P) % P, ((b % P) + P) % P);
      let mx = -Infinity;
      for (let i = 0; i < P; i++) mx = Math.max(mx, logits[i]);
      const probs = new Float64Array(P);
      let sum = 0;
      for (let i = 0; i < P; i++) { probs[i] = Math.exp(logits[i] - mx); sum += probs[i]; }
      let am = 0;
      for (let i = 0; i < P; i++) { probs[i] /= sum; if (probs[i] > probs[am]) am = i; }
      return { pred: am, prob: probs[am], probs };
    }

    // Everything the network computes for one pair, for drawing the diagram.
    trace(a, b) {
      const { P, d, H } = this;
      a = ((a % P) + P) % P; b = ((b % P) + P) % P;
      const E = this.params.E;
      const ea = Array.from(E.subarray(a * d, (a + 1) * d));
      const eb = Array.from(E.subarray(b * d, (b + 1) * d));
      const r = this.predict(a, b); // runs the forward pass, filling this.hb
      return { ea, eb, hidden: Array.from(this.hb), probs: Array.from(r.probs), pred: r.pred, prob: r.prob };
    }

    paramCounts() {
      const { P, d, H } = this;
      return { embed: P * d, hidden: 2 * d * H + H, output: H * P + P, total: P * d + 2 * d * H + H + H * P + P };
    }

    // Argmax prediction for every pair (a,b), indexed a*P + b.
    predictAll() {
      const { P, logits } = this;
      this._precompute();
      const out = new Int32Array(P * P);
      for (let a = 0; a < P; a++) {
        for (let b = 0; b < P; b++) {
          this._forward(a, b);
          let am = 0;
          for (let i = 1; i < P; i++) if (logits[i] > logits[am]) am = i;
          out[a * P + b] = am;
        }
      }
      return out;
    }

    // P x d embedding matrix as rows (Float64Array, row-major).
    embeddings() {
      return { data: Float64Array.from(this.params.E), rows: this.P, cols: this.d };
    }

    // Hidden activations (post-ReLU) for every pair (a,b): (P*P) x H.
    hiddenAll() {
      const { P, H, A, B } = this;
      const b1 = this.params.b1;
      this._precompute();
      const out = new Float64Array(P * P * H);
      for (let a = 0; a < P; a++) {
        for (let b = 0; b < P; b++) {
          const o = (a * P + b) * H;
          for (let j = 0; j < H; j++) {
            const z = A[j * P + a] + B[j * P + b] + b1[j];
            out[o + j] = z > 0 ? z : 0;
          }
        }
      }
      return { data: out, rows: P * P, cols: H };
    }
  }

  // ---------- PCA ----------

  // Cyclic Jacobi eigen-decomposition of a symmetric n x n matrix.
  function jacobiEigen(S, n) {
    const A = Float64Array.from(S);
    const V = new Float64Array(n * n);
    for (let i = 0; i < n; i++) V[i * n + i] = 1;
    let scale = 0;
    for (let i = 0; i < n * n; i++) scale += A[i] * A[i];
    for (let sweep = 0; sweep < 60; sweep++) {
      let off = 0;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += A[p * n + q] * A[p * n + q];
      if (off <= 1e-22 * scale || off === 0) break;
      for (let p = 0; p < n - 1; p++) {
        for (let q = p + 1; q < n; q++) {
          const apq = A[p * n + q];
          if (Math.abs(apq) < 1e-300) continue;
          const app = A[p * n + p], aqq = A[q * n + q];
          const theta = (aqq - app) / (2 * apq);
          const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
          const c = 1 / Math.sqrt(t * t + 1), s = t * c;
          for (let k = 0; k < n; k++) {
            const akp = A[k * n + p], akq = A[k * n + q];
            A[k * n + p] = c * akp - s * akq;
            A[k * n + q] = s * akp + c * akq;
          }
          for (let k = 0; k < n; k++) {
            const apk = A[p * n + k], aqk = A[q * n + k];
            A[p * n + k] = c * apk - s * aqk;
            A[q * n + k] = s * apk + c * aqk;
          }
          for (let k = 0; k < n; k++) {
            const vkp = V[k * n + p], vkq = V[k * n + q];
            V[k * n + p] = c * vkp - s * vkq;
            V[k * n + q] = s * vkp + c * vkq;
          }
        }
      }
    }
    const order = Array.from({ length: n }, (_, i) => i).sort((i, j) => A[j * n + j] - A[i * n + i]);
    const values = order.map((i) => Math.max(0, A[i * n + i]));
    const vectors = order.map((i) => {
      const v = new Float64Array(n);
      for (let k = 0; k < n; k++) v[k] = V[k * n + i];
      return v;
    });
    return { values, vectors };
  }

  // PCA of a row-major matrix X (rows x cols). Returns the top-k components,
  // explained-variance ratios and projections of every row onto them.
  // `prev` (an earlier result) is used to keep component signs stable between calls.
  function pca(X, k, prev) {
    const { data, rows, cols } = X;
    const mean = new Float64Array(cols);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) mean[c] += data[r * cols + c];
    for (let c = 0; c < cols; c++) mean[c] /= rows;
    const Xc = new Float64Array(rows * cols);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) Xc[r * cols + c] = data[r * cols + c] - mean[c];
    const C = new Float64Array(cols * cols);
    for (let r = 0; r < rows; r++) {
      const o = r * cols;
      for (let i = 0; i < cols; i++) {
        const xi = Xc[o + i];
        if (xi === 0) continue;
        const ci = i * cols;
        for (let j = i; j < cols; j++) C[ci + j] += xi * Xc[o + j];
      }
    }
    for (let i = 0; i < cols; i++) for (let j = i; j < cols; j++) {
      C[i * cols + j] /= Math.max(1, rows - 1);
      C[j * cols + i] = C[i * cols + j];
    }
    const { values, vectors } = jacobiEigen(C, cols);
    const total = values.reduce((s, v) => s + v, 0) || 1;
    k = Math.min(k, cols);
    const comps = vectors.slice(0, k);
    if (prev && prev.components && prev.components.length >= k && prev.components[0].length === cols) {
      for (let c = 0; c < k; c++) {
        let dot = 0;
        for (let i = 0; i < cols; i++) dot += comps[c][i] * prev.components[c][i];
        if (dot < 0) for (let i = 0; i < cols; i++) comps[c][i] = -comps[c][i];
      }
    }
    const proj = new Float64Array(rows * k);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < k; c++) {
        let s = 0;
        const v = comps[c];
        for (let i = 0; i < cols; i++) s += Xc[r * cols + i] * v[i];
        proj[r * k + c] = s;
      }
    }
    return {
      components: comps,
      explained: values.slice(0, k).map((v) => v / total),
      projections: proj,
      k,
      rows,
    };
  }

  // Reads the circle (if any) in a 2-D projection of the P number embeddings.
  // Each number n is treated as the point z_n = x_n + i·y_n, using screen orientation
  // (y pointing down), so that increasing angle means clockwise on screen.
  // If the numbers sit on a circle where adding 1 moves you s seats clockwise,
  // then z_n ≈ r·exp(i·(φ + 2π·s·n/P)): a single Fourier frequency s dominates.
  //   plusOne     = s, the number of seats clockwise that "+1" moves you
  //   step        = the number you add to move exactly one seat (s⁻¹ mod P)
  //   seatOf[n]   = s·n mod P, seats clockwise from 0;  numberAt is its inverse
  //   consistency = share of the points' spread explained by that one rotation (0…1)
  function analyzeCircle(proj, k, ix, iy, P) {
    const xs = new Float64Array(P), ys = new Float64Array(P), ang = new Float64Array(P);
    let mr = 0;
    for (let n = 0; n < P; n++) {
      xs[n] = proj[n * k + ix];
      ys[n] = -proj[n * k + iy];
      ang[n] = Math.atan2(ys[n], xs[n]);
      mr += Math.hypot(xs[n], ys[n]) / P;
    }
    let best = 1, bestPow = -1, total = 0;
    for (let f = 0; f < P; f++) {
      let re = 0, im = 0;
      for (let n = 0; n < P; n++) {
        const t = (-2 * Math.PI * f * n) / P, c = Math.cos(t), s = Math.sin(t);
        re += xs[n] * c - ys[n] * s;
        im += xs[n] * s + ys[n] * c;
      }
      const pw = re * re + im * im;
      total += pw;
      if (f > 0 && pw > bestPow) { bestPow = pw; best = f; }
    }
    const seatOf = new Int32Array(P), numberAt = new Int32Array(P);
    for (let n = 0; n < P; n++) { seatOf[n] = (best * n) % P; numberAt[seatOf[n]] = n; }
    let step = 1;
    for (let m = 1; m < P; m++) if ((best * m) % P === 1) { step = m; break; }
    return {
      seatOf, numberAt, angles: ang, meanRadius: mr,
      plusOne: best, step,
      consistency: total > 0 ? bestPow / total : 0,
    };
  }

  const api = { ModNet, pca, jacobiEigen, analyzeCircle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ModMLP = api;
})(typeof window !== 'undefined' ? window : globalThis);
