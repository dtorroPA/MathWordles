/*
 * graph.js — draws polynomial curves on a canvas with grid, axes,
 * end-behavior arrowheads, and optional marked points.
 */
(function (global) {
  'use strict';
  const P = global.Poly;

  function niceStep(range) {
    const raw = range / 8;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  }

  /** Pick a symmetric window that shows the interesting parts of every polynomial. */
  function autoWindow(polys) {
    let xm = 0, ym = 0;
    for (const p of polys) {
      const a = P.analyze(p);
      const xs = [0, ...a.roots, ...a.turning.map((t) => t.x)].filter((x) => Math.abs(x) < 50);
      xm = Math.max(xm, ...xs.map(Math.abs));
    }
    const xMax = Math.min(25, Math.max(5, Math.ceil(xm * 1.3 + 1)));
    for (const p of polys) {
      const a = P.analyze(p);
      const pts = [0, ...a.turning.map((t) => t.x)].filter((x) => Math.abs(x) <= xMax);
      for (const x of pts) ym = Math.max(ym, Math.abs(P.evaluate(p, x)));
    }
    const yMax = Math.min(500, Math.max(6, Math.ceil(ym * 1.35 + 1)));
    return { xMax, yMax };
  }

  function draw(canvas, series, opts) {
    const o = Object.assign({ zoom: 1, marks: [] }, opts || {});
    const dpr = global.devicePixelRatio || 1;
    const cssW = canvas.clientWidth || canvas.width;
    const cssH = canvas.clientHeight || canvas.height;
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const W = cssW, H = cssH;
    const styles = getComputedStyle(document.documentElement);
    const col = (name, fb) => (styles.getPropertyValue(name).trim() || fb);

    ctx.fillStyle = col('--graph-bg', '#fff');
    ctx.fillRect(0, 0, W, H);

    const win = o.window || autoWindow(series.map((s) => s.poly));
    let xMax = win.xMax * o.zoom;
    let yMax = win.yMax * o.zoom;
    // keep grid squares roughly proportional to the canvas
    const X = (x) => ((x + xMax) / (2 * xMax)) * W;
    const Y = (y) => H - ((y + yMax) / (2 * yMax)) * H;

    // grid
    const sx = niceStep(2 * xMax), sy = niceStep(2 * yMax);
    ctx.lineWidth = 1;
    ctx.strokeStyle = col('--grid', '#e5e5e5');
    ctx.beginPath();
    for (let x = Math.ceil(-xMax / sx) * sx; x <= xMax; x += sx) { ctx.moveTo(X(x), 0); ctx.lineTo(X(x), H); }
    for (let y = Math.ceil(-yMax / sy) * sy; y <= yMax; y += sy) { ctx.moveTo(0, Y(y)); ctx.lineTo(W, Y(y)); }
    ctx.stroke();

    // axes
    ctx.strokeStyle = col('--axis', '#555');
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(X(0), 0); ctx.lineTo(X(0), H);
    ctx.moveTo(0, Y(0)); ctx.lineTo(W, Y(0));
    ctx.stroke();

    // tick labels
    ctx.fillStyle = col('--muted', '#777');
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const fmt = (v) => String(+v.toFixed(6)).replace('-', '−');
    for (let x = Math.ceil(-xMax / sx) * sx; x <= xMax; x += sx) {
      if (Math.abs(x) < sx / 2 || Math.abs(X(x) - W) < 12 || X(x) < 12) continue;
      ctx.fillText(fmt(x), X(x), Math.min(H - 14, Math.max(2, Y(0) + 3)));
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    for (let y = Math.ceil(-yMax / sy) * sy; y <= yMax; y += sy) {
      if (Math.abs(y) < sy / 2 || Y(y) < 8 || Y(y) > H - 8) continue;
      ctx.fillText(fmt(y), Math.min(W - 30, Math.max(2, X(0) + 4)), Y(y));
    }

    // curves
    const N = 800;
    for (const s of series) {
      const pts = [];
      for (let i = 0; i <= N; i++) {
        const x = -xMax + (2 * xMax * i) / N;
        const y = P.evaluate(s.poly, x);
        pts.push([X(x), Math.max(-1e5, Math.min(1e5, Y(y)))]);
      }
      ctx.save();
      ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.width || 2.5;
      ctx.setLineDash(s.dashed ? [8, 6] : []);
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
      if (s.arrows !== false) drawEndArrows(ctx, pts, W, H, s.color);
    }

    // marked points
    for (const m of o.marks) {
      const px = X(m.x), py = Y(m.y);
      if (px < -5 || px > W + 5 || py < -5 || py > H + 5) continue;
      ctx.beginPath();
      ctx.arc(px, py, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = m.color || '#000';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = col('--graph-bg', '#fff');
      ctx.stroke();
      if (m.label) {
        ctx.fillStyle = col('--text', '#111');
        ctx.font = '11px system-ui, sans-serif';
        ctx.textAlign = px > W - 80 ? 'right' : 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(m.label, px + (px > W - 80 ? -6 : 6), py - 4);
      }
    }
    return { xMax, yMax };
  }

  /** Arrowheads where the curve leaves the visible window, pointing the way it travels. */
  function drawEndArrows(ctx, pts, W, H, color) {
    const inside = ([x, y]) => x >= 0 && x <= W && y >= 0 && y <= H;
    const first = pts.findIndex(inside);
    if (first < 0) return;
    let last = pts.length - 1;
    while (last > 0 && !inside(pts[last])) last--;
    const head = (a, b) => {
      // a is the edge point, b is a point a bit further inside
      const dx = a[0] - b[0], dy = a[1] - b[1];
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const tip = [a[0] - ux * 2, a[1] - uy * 2];
      const s = 12;
      ctx.beginPath();
      ctx.moveTo(tip[0], tip[1]);
      ctx.lineTo(tip[0] - ux * s - uy * s * 0.55, tip[1] - uy * s + ux * s * 0.55);
      ctx.lineTo(tip[0] - ux * s + uy * s * 0.55, tip[1] - uy * s - ux * s * 0.55);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    };
    const back = (i, dir) => {
      // walk inward until the point is at least ~10px away for a stable direction
      let j = i;
      while (j + dir >= 0 && j + dir < pts.length && Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]) < 10) j += dir;
      return pts[j];
    };
    head(pts[first], back(first, 1));
    head(pts[last], back(last, -1));
  }

  global.Graph = { draw, autoWindow };
})(window);
