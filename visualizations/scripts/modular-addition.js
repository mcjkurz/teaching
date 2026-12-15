// UI for modular-addition.html. The model lives in modular-addition-model.js.
(function () {
    'use strict';
    const { ModNet, pca, analyzeCircle } = window.ModMLP;
    const $ = (id) => document.getElementById(id);
    const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
    const C = {
        train: cssVar('--train'), test: cssVar('--test'), seen: cssVar('--seen'), ok: cssVar('--ok'),
        bad: cssVar('--bad'), line: cssVar('--line'), mute: cssVar('--mute'), ink: cssVar('--ink'), accent: cssVar('--accent'),
    };
    const NPC = 8;            // principal components computed
    const EVAL_EVERY = 20;    // steps between full train/test evaluations
    const CLEAN = 0.6;        // share of the spread explained by one rotation needed to call it a circle
    const SHARP = 0.85;       // above this the circle is clean, below it is blurred by another one
    const FONT = "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif";

    let net, history, running = false;
    let emb = null, circle = null, preds = null;
    let lastPca = 0, lastGrid = 0, stepCount = 0, speedT = 0;
    let pair = 0;             // which preset pair of PCs is shown (0 → PC1/PC2); -1 = custom
    let axes = [0, 1];        // components on the x and y axes (0-based)
    let plotPts = [];         // screen positions of the dots, for hit-testing

    const num = (id) => parseFloat($(id).value);
    // Learning rate must be positive and weight decay non-negative; fix the field if it is not.
    function lrVal() {
        let v = num('lr');
        if (!(v > 0)) { v = 0.0001; $('lr').value = v; }
        return v;
    }
    function wdVal() {
        let v = num('wd');
        if (!(v >= 0)) { v = 0; $('wd').value = v; }
        return v;
    }
    const mod = (x, P) => ((x % P) + P) % P;
    const fmtInt = (n) => n.toLocaleString('en-US');
    const hue = (n, P) => `hsl(${(360 * n) / P}, 72%, 46%)`;

    // ---------- model lifecycle ----------
    function build() {
        const P = Math.max(5, Math.min(113, Math.round(num('P')) || 59));
        $('P').value = P;
        net = new ModNet({
            P, d: Math.round(num('d')) || 32, H: Math.round(num('H')) || 128,
            trainFrac: Math.min(0.95, Math.max(0.05, num('frac') || 0.5)),
            lr: lrVal(), wd: wdVal(), batchSize: Math.round(num('bs')) || 0, seed: Math.round(num('seed')) || 0,
        });
        history = [];
        emb = circle = preds = null;
        setText('.P', P); setText('.Pm1', P - 1);
        setText('.nPairs', fmtInt(P * P));
        setText('.dval', net.d);
        const pc = net.paramCounts(), f = fmtInt;
        $('params').innerHTML = `<b>Learned numbers (parameters):</b><br>`
            + `embedding table ${P} × ${net.d} = ${f(pc.embed)}<br>`
            + `hidden layer ${2 * net.d} × ${net.H} + ${net.H} = ${f(pc.hidden)}<br>`
            + `output layer ${net.H} × ${P} + ${P} = ${f(pc.output)}<br>`
            + `<b>total ${f(pc.total)}</b><br>Training adjusts all of them.`;
        $('dimEmb').textContent = `2 × ${net.d} = ${2 * net.d} numbers`;
        $('dimOut').textContent = `${P} numbers`;
        const share = net.trainIdx.length / (P * P);
        setText('.nTrain', Math.abs(share - 0.5) < 0.01 ? 'half' : `${Math.round(share * 100)}% (${fmtInt(net.trainIdx.length)})`);
        record();
        refresh(true);
    }

    function setText(sel, v) { document.querySelectorAll(sel).forEach((e) => (e.textContent = v)); }

    function record() {
        const tr = net.evaluate(net.trainIdx), te = net.evaluate(net.testIdx);
        history.push({ step: net.t, trL: tr.loss, trA: tr.acc, teL: te.loss, teA: te.acc });
        $('stepN').textContent = fmtInt(net.t);
        $('trA').textContent = Math.round(tr.acc * 100) + '%';
        $('teA').textContent = Math.round(te.acc * 100) + '%';
        updateStatus();
    }

    function updateStatus() {
        const h = history[history.length - 1], el = $('status');
        let msg, done = false;
        if (net.t === 0) msg = 'Press <b>Train</b> to start. Right now the network is guessing at random.';
        else if (h.trA < 0.98) msg = 'Learning the training pairs…';
        else if (h.teA < 0.3) msg = '<b>Memorised</b> the training pairs, but it still cannot answer pairs it has not seen. Keep training: something changes inside.';
        else if (h.teA < 0.98) msg = '<b>Starting to understand</b>: accuracy on unseen pairs is climbing.';
        else if (h.teL > 1e-5) {
            msg = '<b>Getting unseen pairs right</b>, but it is not yet confident: the loss is still falling. Keep training, and watch the circles in section 4 become cleaner.';
        } else {
            done = true;
            msg = '<b>Solved</b>: it answers pairs it has never seen, and confidently. Look at section 4 to see the circles.';
        }
        el.innerHTML = msg;
        el.classList.toggle('done', done);
    }

    function trainFor(ms) {
        net.lr = lrVal(); net.wd = wdVal(); net.batchSize = Math.round(num('bs')) || 0;
        const t0 = performance.now();
        do {
            net.step();
            stepCount++;
            if (net.t % EVAL_EVERY === 0) record();
        } while (performance.now() - t0 < ms);
    }

    function loop() {
        if (!running) return;
        trainFor(16);
        const now = performance.now();
        if (now - speedT > 1000) {
            $('speed').textContent = Math.round((stepCount * 1000) / (now - speedT)) + ' steps per second on this device';
            stepCount = 0; speedT = now;
        }
        refresh(false);
        requestAnimationFrame(loop);
    }

    function setRunning(on) {
        running = on;
        $('runBtn').textContent = on ? '❚❚ Pause' : '▶ Train';
        $('runBtn').classList.toggle('running', on);
        if (on) { speedT = performance.now(); stepCount = 0; requestAnimationFrame(loop); }
    }

    // ---------- refresh scheduling ----------
    function refresh(force) {
        const now = performance.now();
        drawCurves();
        if (force || now - lastPca > 250) {
            computeEmb();
            drawPca(); updateReadout(); updateAdder(); drawSpectrum(); drawNet();
            lastPca = now;
        }
        if (force || now - lastGrid > 600) {
            if ($('gridCanvas').offsetParent) { preds = net.predictAll(); drawGrid(); }
            lastGrid = now;
        }
        if (!running) updateStatus();
    }

    // ---------- canvas helper ----------
    function ctx2d(canvas) {
        const dpr = window.devicePixelRatio || 1;
        const w = canvas.clientWidth, h = canvas.clientHeight;
        const W = Math.max(1, Math.round(w * dpr)), H = Math.max(1, Math.round(h * dpr));
        if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        return { ctx, w, h };
    }

    function niceStep(range, target) {
        const raw = range / target, mag = Math.pow(10, Math.floor(Math.log10(raw)));
        const n = raw / mag;
        return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
    }

    // ---------- training curves ----------
    function lineChart(canvas, keys, { log = false, yMin, yMax, fmt }) {
        const { ctx, w, h } = ctx2d(canvas);
        const m = { l: 50, r: 22, t: 8, b: 30 };
        const pw = w - m.l - m.r, ph = h - m.t - m.b;
        const xMax = Math.max(100, history[history.length - 1].step);
        const tf = log ? (v) => Math.log10(Math.max(v, 1e-6)) : (v) => v;
        let lo = yMin, hi = yMax;
        if (lo === undefined) {
            lo = Infinity; hi = -Infinity;
            for (const k of keys) for (const p of history) { const v = tf(p[k.key]); lo = Math.min(lo, v); hi = Math.max(hi, v); }
            lo = Math.floor(lo); hi = Math.ceil(hi); if (hi - lo < 1) hi = lo + 1;
        }
        const X = (s) => m.l + (s / xMax) * pw;
        const Y = (v) => m.t + ph - ((v - lo) / (hi - lo)) * ph;
        ctx.font = `11px ${FONT}`; ctx.fillStyle = C.mute; ctx.strokeStyle = C.line; ctx.lineWidth = 1;
        const ys = log ? Math.max(1, Math.round((hi - lo) / 4)) : niceStep(hi - lo, 4);
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
        for (let v = lo; v <= hi + 1e-9; v += ys) {
            ctx.beginPath(); ctx.moveTo(m.l, Y(v)); ctx.lineTo(w - m.r, Y(v)); ctx.stroke();
            ctx.fillText(log ? (v >= -4 ? String(+(10 ** v).toFixed(4)) : '1e' + v) : fmt(v), m.l - 6, Y(v));
        }
        const xs = niceStep(xMax, w < 400 ? 3 : 5);
        ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        for (let s = 0; s <= xMax + 1e-9; s += xs) ctx.fillText(fmtInt(Math.round(s)), X(s), h - m.b + 5);
        ctx.fillText('training step', m.l + pw / 2, h - 13);
        ctx.lineWidth = 2; ctx.lineJoin = 'round';
        for (const k of keys) {
            ctx.strokeStyle = k.color; ctx.beginPath();
            history.forEach((p, i) => { const x = X(p.step), y = Y(tf(p[k.key])); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
            ctx.stroke();
        }
    }

    function drawCurves() {
        lineChart($('accCanvas'), [{ key: 'trA', color: C.train }, { key: 'teA', color: C.test }],
            { yMin: 0, yMax: 1, fmt: (v) => Math.round(v * 100) + '%' });
        lineChart($('lossCanvas'), [{ key: 'trL', color: C.train }, { key: 'teL', color: C.test }], { log: true });
    }

    // ---------- PCA of the number embeddings ----------
    function computeEmb() {
        emb = pca(net.embeddings(), NPC, emb && emb.components[0].length === net.d ? emb : null);
        const [ix, iy] = axes;
        circle = iy < emb.k ? analyzeCircle(emb.projections, emb.k, ix, iy, net.P) : null;
        if ($('autoStep').checked) $('kstep').value = circle && circle.consistency >= CLEAN ? circle.step : 1;
        const ex = emb.explained;
        $('explained').textContent = ix < emb.k && iy < emb.k
            ? `These two directions hold ${((ex[ix] + ex[iy]) * 100).toFixed(0)}% of the spread of the embeddings (PC${ix + 1}: ${(ex[ix] * 100).toFixed(1)}%, PC${iy + 1}: ${(ex[iy] * 100).toFixed(1)}%).`
            : '';
    }

    function buildPairButtons() {
        const seg = $('pairSeg');
        seg.innerHTML = '';
        for (let p = 0; p < NPC / 2; p++) {
            const b = document.createElement('button');
            b.type = 'button';
            b.textContent = `PC${2 * p + 1} & PC${2 * p + 2}`;
            b.className = p === pair ? 'on' : '';
            b.onclick = () => { pair = p; axes = [2 * p, 2 * p + 1]; buildPairButtons(); refresh(true); };
            seg.appendChild(b);
        }
        const c = document.createElement('button');
        c.type = 'button';
        c.textContent = 'Custom';
        c.className = pair < 0 ? 'on' : '';
        c.onclick = () => { pair = -1; buildPairButtons(); refresh(true); };
        seg.appendChild(c);
        // custom: any component on each axis
        const row = $('customAxes');
        row.hidden = pair >= 0;
        ['axX', 'axY'].forEach((id, a) => {
            const sel = $(id);
            sel.innerHTML = '';
            for (let i = 0; i < NPC; i++) {
                const o = new Option(`PC${i + 1}`, i, false, i === axes[a]);
                o.disabled = i === axes[1 - a];   // the two axes must differ
                sel.add(o);
            }
            sel.onchange = () => { axes[a] = +sel.value; buildPairButtons(); refresh(true); };
        });
    }

    // Draws the projection; returns the screen geometry used.
    function drawPca() {
        if (!emb) return;
        const cv = $('pcaCanvas');
        const { ctx, w, h } = ctx2d(cv);
        const P = net.P, k = emb.k, proj = emb.projections;
        const ix = Math.min(axes[0], k - 1), iy = Math.min(axes[1], k - 1);
        let mx = 1e-9;
        for (let n = 0; n < P; n++) mx = Math.max(mx, Math.abs(proj[n * k + ix]), Math.abs(proj[n * k + iy]));
        const pad = w < 400 ? 22 : 30, s = (Math.min(w, h) / 2 - pad) / mx, cx = w / 2, cy = h / 2;
        const pts = [];
        for (let n = 0; n < P; n++) pts.push({ x: cx + proj[n * k + ix] * s, y: cy - proj[n * k + iy] * s, n });

        ctx.strokeStyle = C.line; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(8, cy); ctx.lineTo(w - 8, cy); ctx.moveTo(cx, 8); ctx.lineTo(cx, h - 8); ctx.stroke();
        ctx.fillStyle = C.mute; ctx.font = `11px ${FONT}`;
        ctx.textAlign = 'right'; ctx.textBaseline = 'bottom'; ctx.fillText(`PC${ix + 1} →`, w - 8, cy - 4);
        ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillText(`↑ PC${iy + 1}`, cx + 5, 8);

        // lines n → n + step
        if ($('lines').checked) {
            const step = mod(Math.round(num('kstep')) || 1, P) || 1;
            ctx.lineWidth = 1.5; ctx.globalAlpha = 0.5;
            for (let n = 0; n < P; n++) {
                const a = pts[n], b = pts[(n + step) % P];
                ctx.strokeStyle = hue(n, P);
                ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
            }
            ctx.globalAlpha = 1;
        }

        // the "add on the circle" demonstration
        const demo = adderState();
        if (demo && circle && circle.consistency >= CLEAN) {
            const r = circle.meanRadius * s;
            const a0 = circle.angles[demo.a];
            let sweep = circle.angles[demo.ans] - a0;
            while (sweep < 0) sweep += 2 * Math.PI;
            if (demo.seats === 0) sweep = 0;
            ctx.strokeStyle = C.accent; ctx.lineWidth = 3; ctx.globalAlpha = 0.35;
            ctx.beginPath(); ctx.arc(cx, cy, r, a0, a0 + sweep, false); ctx.stroke();
            ctx.globalAlpha = 1;
            if (sweep > 0.15) { // arrowhead at the end of the arc
                const e = a0 + sweep, ex = cx + r * Math.cos(e), ey = cy + r * Math.sin(e);
                const tx = -Math.sin(e), ty = Math.cos(e), nx = Math.cos(e), ny = Math.sin(e);
                ctx.fillStyle = C.accent; ctx.globalAlpha = 0.6;
                ctx.beginPath();
                ctx.moveTo(ex + tx * 4, ey + ty * 4);
                ctx.lineTo(ex - tx * 9 + nx * 6, ey - ty * 9 + ny * 6);
                ctx.lineTo(ex - tx * 9 - nx * 6, ey - ty * 9 - ny * 6);
                ctx.fill(); ctx.globalAlpha = 1;
            }
        }

        // dots
        const rDot = w < 400 ? 4.5 : 5.5;
        for (const p of pts) {
            ctx.fillStyle = hue(p.n, P);
            ctx.beginPath(); ctx.arc(p.x, p.y, rDot, 0, 2 * Math.PI); ctx.fill();
        }
        if (demo) {
            ring(ctx, pts[demo.a], rDot + 4, C.accent, 2.5);
            ring(ctx, pts[demo.ans], rDot + 4, C.ok, 2.5);
        }
        if ($('labels').checked) {
            ctx.fillStyle = C.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
            ctx.font = `${w < 400 ? 9 : 10.5}px ${FONT}`;
            for (const p of pts) ctx.fillText(String(p.n), p.x, p.y - rDot - 1);
        }
        if (demo) {
            ctx.font = `bold 12px ${FONT}`; ctx.textBaseline = 'top';
            tagLabel(ctx, pts[demo.a], 'start', C.accent, rDot);
            tagLabel(ctx, pts[demo.ans], 'answer', C.ok, rDot);
        }
        plotPts = pts.map((p) => ({ x: p.x, y: p.y, n: p.n }));
    }

    function ring(ctx, p, r, color, lw) {
        ctx.strokeStyle = color; ctx.lineWidth = lw;
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 2 * Math.PI); ctx.stroke();
    }
    function tagLabel(ctx, p, text, color, rDot) {
        ctx.fillStyle = color; ctx.textAlign = 'center';
        ctx.fillText(text, p.x, p.y + rDot + 5);
    }

    // ---------- the readout explaining the current circle ----------
    function updateReadout() {
        const el = $('readout'), P = net.P;
        if (!circle) { el.innerHTML = ''; return; }
        if (net.t === 0) {
            el.innerHTML = '<p class="big">The numbers start at <b>random</b> positions, so there is no pattern yet.</p><p>Press <b>Train</b> and watch the dots.</p>';
            return;
        }
        if (circle.consistency < CLEAN) {
            const solved = history[history.length - 1].teA >= 0.98;
            el.innerHTML = solved
                ? `<p class="big">This view is blurry.</p>
                <p>The network has built several circles of about the same size. When two circles are equally big, PCA cannot tell them apart, so this view shows a blend of both. Try the other buttons above the plot: another view usually shows a clean circle.</p>`
                : `<p class="big">No clean circle in this view yet.</p>
                <p>Keep training, or try another pair of components with the buttons above the plot. Circles usually appear once accuracy on unseen pairs starts to rise.</p>`;
            return;
        }
        const st = circle.step, p1 = circle.plusOne;
        const z = circle.numberAt;
        const seq = [0, 1, 2, 3, 4].map((i) => z[i]).join(', ');
        el.innerHTML = `
            <p class="big">The numbers sit on a <b>circle</b>.</p>
            <p>Going clockwise from 0: <b>${seq}, …</b><br>Each number is the one before it <b class="hl">+ ${st}</b>${st > 1 ? ` (wrapping around past ${P - 1})` : ''}. So <b>${st}</b> is the step: adding ${st} moves you one seat.</p>
            <p>Adding <b>1</b> moves you <b class="hl">${p1}</b> seat${p1 === 1 ? '' : 's'} clockwise, from any number. Adding <i>k</i> moves you ${p1} × <i>k</i> seats, minus ${P} for each full lap.</p>`
            + (circle.consistency < SHARP ? '<p class="hint">A few dots are out of place because this view mixes in a bit of another circle of similar size. If it stays blurry, try the other buttons.</p>' : '');
    }

    // ---------- add on the circle ----------
    function adderState() {
        if (!net) return null;
        const P = net.P;
        const a = mod(Math.round(num('qa')) || 0, P), b = mod(Math.round(num('qb')) || 0, P);
        const ans = (a + b) % P;
        const seats = circle ? mod(circle.seatOf[ans] - circle.seatOf[a], P) : 0;
        return { a, b, ans, seats };
    }

    function updateAdder() {
        const d = adderState(), P = net.P;
        const r = net.predict(d.a, d.b);
        const seen = net.isTrain[d.a * P + d.b];
        const right = r.pred === d.ans;
        let html = `<p>${d.a} + ${d.b} = ${d.a + d.b}${d.a + d.b >= P ? ` → ${d.a + d.b} − ${P} = <b>${d.ans}</b>` : ''}</p>
            <p>The network says <b>${r.pred}</b> (${Math.round(r.prob * 100)}% sure)
            <span class="${right ? 'ok' : 'bad'}">${right ? '✓ correct' : '✗ wrong'}</span><br>
            <span class="tag ${seen ? 'seen' : ''}">${seen ? 'a training pair' : 'a pair it never saw in training'}</span></p>`;
        if (circle && circle.consistency >= CLEAN && net.t > 0) {
            const raw = (circle.plusOne * d.b);
            const laps = Math.floor(raw / P);
            html += `<p><b>On the circle:</b> start at <b style="color:${C.accent}">${d.a}</b>. Adding ${d.b} moves ${circle.plusOne} × ${d.b} = ${raw} seats`
                + (laps ? `, which is ${laps} full lap${laps > 1 ? 's' : ''} plus <b>${raw - laps * P}</b>` : '')
                + `. You land on <b style="color:${C.ok}">${d.ans}</b>.</p>`;
        }
        $('addOut').innerHTML = html;
    }

    // ---------- network diagram ----------
    function cellColor(v, m) {
        const t = Math.max(-1, Math.min(1, v / (m || 1)));
        const [r, g, b] = t >= 0 ? [47, 111, 223] : [224, 118, 47];
        const a = Math.abs(t);
        return `rgb(${Math.round(255 + (r - 255) * a)},${Math.round(255 + (g - 255) * a)},${Math.round(255 + (b - 255) * a)})`;
    }

    // Draws values as a grid of coloured squares, at most `perRow` per row.
    function cells(canvas, vals, maxAbs, perRow) {
        const box = canvas.parentElement, cs = getComputedStyle(box);
        const label = box.classList.contains('emb') ? canvas.previousElementSibling.offsetWidth + 6 : 0;
        const avail = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - label;
        const cols = Math.min(vals.length, perRow), rows = Math.ceil(vals.length / cols);
        const cell = Math.max(4, Math.min(18, Math.floor(avail / cols)));
        canvas.style.width = cols * cell + 'px';
        canvas.style.height = rows * cell + 'px';
        const { ctx } = ctx2d(canvas);
        const gap = cell >= 7 ? 1 : 0;
        vals.forEach((v, i) => {
            ctx.fillStyle = cellColor(v, maxAbs);
            ctx.fillRect((i % cols) * cell, Math.floor(i / cols) * cell, cell - gap, cell - gap);
        });
        ctx.strokeStyle = C.line; ctx.lineWidth = 1;
        ctx.strokeRect(0.5, 0.5, cols * cell - 1, rows * cell - 1);
    }

    function drawNet() {
        if (!net) return;
        const P = net.P, a = mod(Math.round(num('na')) || 0, P), b = mod(Math.round(num('nb')) || 0, P);
        const t = net.trace(a, b), ans = (a + b) % P;
        $('labA').textContent = `a = ${a}`;
        $('labB').textContent = `b = ${b}`;
        let me = 1e-9;
        for (const v of t.ea.concat(t.eb)) me = Math.max(me, Math.abs(v));
        cells($('embA'), t.ea, me, 16);
        cells($('embB'), t.eb, me, 16);
        const mh = Math.max(1e-9, ...t.hidden);
        cells($('hidStrip'), t.hidden, mh, 16);
        const on = t.hidden.filter((v) => v > 0).length;
        $('dimHid').textContent = `${net.H} numbers · ${on} switched on`;

        // output probabilities as bars
        const cv = $('outBars');
        const { ctx, w, h } = ctx2d(cv);
        const m = { l: 2, r: 2, t: 16, b: 16 }, bw = (w - m.l - m.r) / P, ph = h - m.t - m.b;
        ctx.strokeStyle = C.line; ctx.beginPath(); ctx.moveTo(m.l, h - m.b + 0.5); ctx.lineTo(w - m.r, h - m.b + 0.5); ctx.stroke();
        for (let i = 0; i < P; i++) {
            const bh = Math.max(t.probs[i] > 0.005 ? 1 : 0, t.probs[i] * ph);
            ctx.fillStyle = i === t.pred ? (i === ans ? C.ok : C.bad) : C.accent;
            ctx.globalAlpha = i === t.pred ? 1 : 0.55;
            ctx.fillRect(m.l + i * bw + 0.5, h - m.b - bh, Math.max(1, bw - 1), bh);
        }
        ctx.globalAlpha = 1;
        ctx.font = `10px ${FONT}`; ctx.fillStyle = C.mute; ctx.textBaseline = 'top';
        ctx.textAlign = 'left'; ctx.fillText('0', m.l, h - m.b + 3);
        ctx.textAlign = 'right'; ctx.fillText(String(P - 1), w - m.r, h - m.b + 3);
        const px = m.l + (t.pred + 0.5) * bw;
        ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillStyle = C.ink; ctx.font = `bold 11px ${FONT}`;
        ctx.fillText(`${t.pred}: ${Math.round(t.prob * 100)}%`, Math.min(w - 22, Math.max(22, px)), h - m.b - Math.max(1, t.prob * ph) - 2);

        const right = t.pred === ans;
        $('netAns').textContent = t.pred;
        $('netAns').className = 'bigans ' + (right ? 'ok' : 'bad');
        $('netConf').innerHTML = `${Math.round(t.prob * 100)}% sure<br>${right ? '✓ correct' : `✗ should be ${ans}`}`;
    }

    // ---------- frequency spectrum ----------
    function drawSpectrum() {
        const cv = $('specCanvas');
        if (!cv.offsetParent) return;
        const { ctx, w, h } = ctx2d(cv);
        const { P, d } = net, E = net.params.E, F = Math.floor(P / 2);
        const pw = [];
        for (let f = 1; f <= F; f++) {
            let s = 0;
            for (let k = 0; k < d; k++) {
                let c = 0, sn = 0;
                for (let t = 0; t < P; t++) { const ang = (2 * Math.PI * f * t) / P, e = E[t * d + k]; c += e * Math.cos(ang); sn += e * Math.sin(ang); }
                s += c * c + sn * sn;
            }
            pw.push(s);
        }
        const mx = Math.max(...pw) || 1;
        const m = { l: 6, r: 6, t: 6, b: 30 }, bw = (w - m.l - m.r) / F;
        ctx.font = `10px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        for (let i = 0; i < F; i++) {
            const bh = (pw[i] / mx) * (h - m.t - m.b);
            ctx.fillStyle = C.accent; ctx.fillRect(m.l + i * bw + 1, h - m.b - bh, Math.max(1, bw - 2), bh);
            ctx.fillStyle = C.mute;
            if (bw > 14 || (i + 1) % 2 === 1) ctx.fillText(String(i + 1), m.l + (i + 0.5) * bw, h - m.b + 3);
        }
        ctx.fillText('frequency f', w / 2, h - 13);
    }

    // ---------- all-pairs grid ----------
    function drawGrid() {
        if (!preds) return;
        const cv = $('gridCanvas');
        const { ctx, w } = ctx2d(cv);
        const P = net.P, cell = w / P, gap = cell > 5 ? 0.6 : 0;
        for (let a = 0; a < P; a++) for (let b = 0; b < P; b++) {
            const i = a * P + b, ok = preds[i] === (a + b) % P;
            ctx.fillStyle = net.isTrain[i] ? (ok ? C.seen : '#9a6a6a') : (ok ? C.ok : C.bad);
            ctx.fillRect(b * cell, a * cell, cell - gap, cell - gap);
        }
    }

    // ---------- pointer interaction ----------
    const tip = $('tip');
    function showTip(e, html) {
        tip.innerHTML = html; tip.style.display = 'block';
        const x = Math.min(e.clientX + 14, window.innerWidth - tip.offsetWidth - 8);
        tip.style.left = x + 'px'; tip.style.top = e.clientY + 14 + 'px';
    }
    function hideTip() { tip.style.display = 'none'; }

    function nearestDot(e) {
        const r = e.target.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        let best = null, bd = e.pointerType === 'touch' ? 900 : 200;
        for (const p of plotPts) { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; best = p; } }
        return best;
    }
    $('pcaCanvas').addEventListener('pointermove', (e) => {
        if (e.pointerType === 'touch') return;
        const p = nearestDot(e);
        if (!p) return hideTip();
        let t = `number <b>${p.n}</b>`;
        if (circle && circle.consistency >= CLEAN && net.t > 0) t += ` · seat ${circle.seatOf[p.n]} clockwise from 0`;
        showTip(e, t);
    });
    $('pcaCanvas').addEventListener('pointerdown', (e) => {
        const p = nearestDot(e);
        if (!p) return;
        $('qa').value = $('na').value = p.n;
        refresh(true);
    });
    $('gridCanvas').addEventListener('pointermove', gridTip);
    $('gridCanvas').addEventListener('pointerdown', gridTip);
    function gridTip(e) {
        if (!preds) return;
        const r = e.target.getBoundingClientRect(), P = net.P;
        const b = Math.floor(((e.clientX - r.left) / r.width) * P), a = Math.floor(((e.clientY - r.top) / r.height) * P);
        if (a < 0 || b < 0 || a >= P || b >= P) return hideTip();
        const i = a * P + b, right = preds[i] === (a + b) % P;
        showTip(e, `${a} + ${b} → <b>${(a + b) % P}</b><br>network says ${preds[i]} ${right ? '✓' : '✗'}<br>${net.isTrain[i] ? 'training pair' : 'test pair (unseen)'}`);
    }
    for (const id of ['pcaCanvas', 'gridCanvas']) $(id).addEventListener('pointerleave', hideTip);
    document.addEventListener('scroll', hideTip, { passive: true });

    // ---------- controls ----------
    $('runBtn').onclick = () => setRunning(!running);
    $('resetBtn').onclick = () => { setRunning(false); build(); };
    for (const id of ['P', 'frac', 'd', 'H', 'seed']) $(id).addEventListener('change', () => { setRunning(false); build(); });
    $('kstep').addEventListener('input', () => { $('autoStep').checked = false; drawPca(); });
    $('autoStep').addEventListener('change', () => refresh(true));
    for (const id of ['lines', 'labels']) $(id).addEventListener('change', drawPca);
    const partner = { qa: 'na', na: 'qa', qb: 'nb', nb: 'qb' };
    for (const id of Object.keys(partner)) $(id).addEventListener('input', () => {
        $(partner[id]).value = $(id).value;
        updateAdder(); drawPca(); drawNet();
    });
    document.querySelectorAll('details').forEach((d) => d.addEventListener('toggle', () => refresh(true)));
    let resizeT;
    window.addEventListener('resize', () => { clearTimeout(resizeT); resizeT = setTimeout(() => refresh(true), 100); });

    buildPairButtons();
    build();

    // Optional: open the page as modular-addition.html?steps=3000 to start from a trained network.
    const pre = parseInt(new URLSearchParams(location.search).get('steps'), 10);
    if (pre > 0) {
        net.lr = lrVal(); net.wd = wdVal(); net.batchSize = Math.round(num('bs')) || 0;
        for (let i = 0; i < Math.min(pre, 20000); i++) { net.step(); if (net.t % EVAL_EVERY === 0) record(); }
        record();
        refresh(true);
    }
})();
