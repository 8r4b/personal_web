// Wind tunnel: 2D potential flow around a Joukowski airfoil (Kutta condition),
// drawn as smoke lines. Microphone input displaces the smoke rakes, so a voice
// travels downstream as a wave. Audio never leaves the browser.
(() => {
  const canvas = document.getElementById('flow');
  const ctx = canvas.getContext('2d');
  const slider = document.getElementById('aoa');
  const aoaOut = document.getElementById('aoaOut');
  const clOut = document.getElementById('clOut');
  const stateOut = document.getElementById('stateOut');
  const micBtn = document.getElementById('mic');
  const micText = document.getElementById('micText');
  const hint = document.getElementById('hint');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Mapping z = zeta + 1/zeta of a circle centred at (mx, my) passing through (1, 0)
  const mx = -0.09, my = 0.07;
  const R = Math.hypot(1 - mx, my);
  const beta = Math.asin(my / R);
  const STALL = 15;

  let W = 0, H = 0, unit = 1, cx = 0, cy = 0;
  let aoa = 6, target = 6;
  let lines = [], outline = [];

  for (let i = 0; i <= 160; i++) {
    const t = (i / 160) * Math.PI * 2;
    const x = mx + R * Math.cos(t), y = my + R * Math.sin(t), d = x * x + y * y;
    outline.push([x + x / d, y - y / d]);
  }

  // Inverse map: of the two roots, the exterior one lies farther from the circle centre
  function toCircle(x, y) {
    const a = x * x - y * y - 4, b = 2 * x * y;
    const r = Math.hypot(a, b);
    const sr = Math.sqrt(Math.max(0, (r + a) / 2));
    const si = (b < 0 ? -1 : 1) * Math.sqrt(Math.max(0, (r - a) / 2));
    const p = [(x + sr) / 2, (y + si) / 2], q = [(x - sr) / 2, (y - si) / 2];
    return Math.hypot(p[0] - mx, p[1] - my) >= Math.hypot(q[0] - mx, q[1] - my) ? p : q;
  }

  // Velocity in the wing frame, freestream speed 1 arriving at angle al
  function velocity(x, y, al, gamma) {
    const [px, py] = toCircle(x, y);
    const dx = px - mx, dy = py - my, d2 = dx * dx + dy * dy;
    const ix = dx / d2, iy = -dy / d2;                       // 1/(zeta - mu)
    const i2x = ix * ix - iy * iy, i2y = 2 * ix * iy;        // 1/(zeta - mu)^2
    const c = Math.cos(al), s = Math.sin(al), R2 = R * R, g = gamma / (2 * Math.PI);
    let nx = c - R2 * (c * i2x - s * i2y) - g * iy;
    let ny = -s - R2 * (c * i2y + s * i2x) + g * ix;
    const z2 = px * px + py * py;
    const ex = 1 - (px * px - py * py) / (z2 * z2), ey = 2 * px * py / (z2 * z2); // 1 - 1/zeta^2
    const e2 = ex * ex + ey * ey || 1e-9;
    let u = (nx * ex + ny * ey) / e2, v = -(ny * ex - nx * ey) / e2;
    const sp = Math.hypot(u, v);
    if (sp > 3) { u *= 3 / sp; v *= 3 / sp; }                // tame the leading-edge spike
    return [u, v];
  }

  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const r = canvas.getBoundingClientRect();
    W = r.width; H = r.height;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const narrow = W < 900;
    unit = narrow ? W / 6.2 : Math.min(W / 10, H / 6);
    cx = narrow ? W * 0.52 : W * 0.66;
    cy = H * (narrow ? 0.63 : 0.62);
    const gap = narrow ? 13 : 17;
    const count = Math.ceil(H / gap);
    lines = Array.from({ length: count }, (_, i) => ({ y: (i + 0.5) * gap, pts: [] }));
    for (let i = 0; i < 260; i++) step(true);
    draw();
  }

  // ── Voice ──────────────────────────────────
  let analyser = null, samples = null, stream = null, audio = null, level = 0, frame = 0;

  async function toggleMic() {
    if (stream) {
      stream.getTracks().forEach(t => t.stop());
      audio.close();
      stream = analyser = audio = null;
      level = 0;
      micBtn.setAttribute('aria-pressed', 'false');
      micText.textContent = 'Speak into the tunnel';
      return;
    }
    micText.textContent = 'Waiting for permission…';
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audio = new AudioContext();
      analyser = audio.createAnalyser();
      analyser.fftSize = 1024;
      samples = new Float32Array(analyser.fftSize);
      audio.createMediaStreamSource(stream).connect(analyser);
      micBtn.setAttribute('aria-pressed', 'true');
      micText.textContent = 'Listening — tap to stop';
      hint.textContent = 'Your voice is riding the airflow. Nothing is recorded or sent anywhere.';
    } catch {
      micText.textContent = 'Speak into the tunnel';
      hint.textContent = 'No microphone access. You can still fly the wing.';
    }
  }

  function voiceOffset() {
    if (!analyser) return 0;
    analyser.getFloatTimeDomainData(samples);
    let sum = 0;
    for (const v of samples) sum += v * v;
    level += (Math.min(1, Math.sqrt(sum / samples.length) * 7) - level) * 0.3;
    return Math.sin(frame * 0.42) * level * 26;
  }

  // ── Simulation ─────────────────────────────
  const stallAmount = () => Math.max(0, Math.min(1, (aoa - STALL) / 5));

  function step(warmup) {
    frame++;
    aoa += (target - aoa) * (warmup ? 1 : 0.08);
    const al = aoa * Math.PI / 180;
    const stall = stallAmount();
    const gamma = 4 * Math.PI * R * Math.sin(al + beta) * (1 - 0.6 * stall);
    const c = Math.cos(al), s = Math.sin(al);
    const speed = 0.0065 * Math.max(W, 700) / unit;           // world units per frame
    const wave = warmup ? 0 : voiceOffset();

    for (const line of lines) {
      for (const p of line.pts) {
        const wx = (p.x - cx) / unit, wy = (cy - p.y) / unit;
        const bx = wx * c - wy * s, by = wx * s + wy * c;     // screen → wing frame
        let [u, v] = velocity(bx, by, al, gamma);
        let U = u * c + v * s, V = -u * s + v * c;
        // Separated wake: slow, churning air above and behind a stalled wing
        if (stall && wx > -1.4 && wx < 6 && wy > -0.3 - wx * s && wy < 0.5 + (wx + 2) * s * 0.8) {
          // travelling eddies: smooth in space and time, so the smoke rolls up instead of fizzing
          const phase = wx * 3.1 - frame * 0.07;
          U *= 1 - 0.55 * stall;
          U += Math.cos(wy * 4.3 + phase * 0.7) * 0.25 * stall;
          V += Math.sin(phase + wy * 1.7) * 0.34 * stall;
        }
        p.x += U * speed * unit;
        p.y -= V * speed * unit;
      }
      line.pts.unshift({ x: -20, y: line.y + wave });
      while (line.pts.length && (line.pts.length > 420 || line.pts[line.pts.length - 1].x > W + 40)) line.pts.pop();
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = 1.1;
    lines.forEach((line, i) => {
      const hot = i % 6 === 3;
      ctx.strokeStyle = analyser && level > 0.06 ? `rgba(255,${150 - level * 60},90,${hot ? 0.9 : 0.55})`
        : `rgba(206,222,236,${hot ? 0.62 : 0.26})`;
      ctx.beginPath();
      let prev = null;
      for (const p of line.pts) {
        // break the thread where neighbours have been torn apart, so the wake has no stray chords
        if (prev && Math.abs(p.x - prev.x) + Math.abs(p.y - prev.y) < 26) ctx.lineTo(p.x, p.y);
        else ctx.moveTo(p.x, p.y);
        prev = p;
      }
      ctx.stroke();
    });

    const al = aoa * Math.PI / 180, c = Math.cos(al), s = Math.sin(al);
    const toScreen = (x, y) => [cx + (x * c + y * s) * unit, cy - (-x * s + y * c) * unit];
    ctx.beginPath();
    outline.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](...toScreen(x, y)));
    ctx.closePath();
    ctx.fillStyle = '#06080b';
    ctx.fill();
    ctx.strokeStyle = aoa > STALL ? '#ff5a1f' : '#e9eef2';
    ctx.lineWidth = 2;
    ctx.stroke();

    // chord line
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(...toScreen(-2.6, 0));
    ctx.lineTo(...toScreen(2.6, 0));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  function readout() {
    const al = aoa * Math.PI / 180;
    // Thin-section lift with a rough viscous correction, falling away after stall
    const attached = Math.min(al, STALL * Math.PI / 180);
    const cl = 0.75 * 2 * Math.PI * R * Math.sin(attached + beta) * (1 - 0.45 * stallAmount());
    clOut.textContent = cl.toFixed(2);
    const stalled = target > STALL;
    stateOut.textContent = stalled ? 'Stall' : 'Attached';
    stateOut.classList.toggle('warn', stalled);
  }

  function setAngle(v) {
    target = Math.max(-8, Math.min(24, v));
    slider.value = target;
    aoaOut.textContent = `${target.toFixed(1)}°`;
    if (reduced) {
      aoa = target;
      lines.forEach(l => (l.pts = []));
      for (let i = 0; i < 260; i++) step(true);
      draw();
    }
    readout();
  }

  slider.addEventListener('input', () => setAngle(+slider.value));
  micBtn.addEventListener('click', toggleMic);

  let drag = null;
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') return;                    // touch scrolls; use the slider
    drag = { y: e.clientY, a: target };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => { if (drag) setAngle(drag.a + (drag.y - e.clientY) / 8); });
  canvas.addEventListener('pointerup', () => (drag = null));
  canvas.addEventListener('pointercancel', () => (drag = null));

  let visible = true, running = false;
  function loop() {
    if (!visible || reduced) { running = false; return; }
    step(false);
    draw();
    readout();
    requestAnimationFrame(loop);
  }
  function start() { if (!running) { running = true; requestAnimationFrame(loop); } }
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) start(); }).observe(canvas);

  let lastW = 0;
  addEventListener('resize', () => {
    // phones resize when the address bar hides; only rebuild when the width changes
    if (canvas.clientWidth !== lastW) { lastW = canvas.clientWidth; resize(); }
  });
  lastW = canvas.clientWidth;
  resize();
  setAngle(6);
  start();
})();
