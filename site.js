// Flight profile: the aircraft flies the call as you scroll through it.
(() => {
  const plot = document.getElementById('plot');
  const route = document.getElementById('route');
  const plane = document.getElementById('plane');
  const legs = document.querySelectorAll('.legs li');
  const length = route.getTotalLength();
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  function update() {
    const r = plot.getBoundingClientRect();
    const t = reduced ? 1 : Math.max(0, Math.min(1, (innerHeight * 0.9 - r.top) / (innerHeight * 0.7)));
    const sx = r.width / 1000, sy = r.height / 260;
    const d = t * length;
    const p = route.getPointAtLength(d);
    const a = route.getPointAtLength(Math.max(0, d - 4)), b = route.getPointAtLength(Math.min(length, d + 4));
    const angle = Math.atan2((b.y - a.y) * sy, (b.x - a.x) * sx);
    plane.style.transform = `translate(${p.x * sx}px, ${p.y * sy}px) rotate(${angle}rad)`;
    // the line is stretched by the viewBox, so reveal it with a clip rather than dashes
    route.style.clipPath = `inset(-20% ${100 - (p.x / 1000) * 100}% -20% 0)`;
    legs.forEach((li, i) => li.classList.toggle('on', t > i / legs.length));
  }

  addEventListener('scroll', update, { passive: true });
  addEventListener('resize', update);
  update();
})();
