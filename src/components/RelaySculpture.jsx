import { useEffect, useRef } from 'react';

// A single loop of individually machined fins. Projecting simple planar
// profiles keeps the masthead interactive without WebGL, assets or a render loop.
const TAU = Math.PI * 2;
const fins = Array.from({ length: 112 }, (_, i) => {
  const t = TAU * i / 112;
  const c = Math.cos(t), s = Math.sin(t);
  const twist = t * 1.5 + .4, ct = Math.cos(twist), st = Math.sin(twist);
  const center = [1.32 * c, 1.04 * s, .28 * Math.sin(2 * t - .35)];
  const point = (u, v) => [
    center[0] + c * (u * ct - v * st),
    center[1] + s * (u * ct - v * st),
    center[2] + u * st + v * ct,
  ];
  // Rounded rectangles with squared shoulders read as stamped sheets, not wires.
  const profile = Array.from({ length: 28 }, (_, j) => {
    const a = TAU * j / 28;
    const softSquare = n => Math.sign(n) * Math.pow(Math.abs(n), .34);
    return point(.53 * softSquare(Math.cos(a)), .235 * softSquare(Math.sin(a)));
  });
  return { center, profile, t };
});

function draw(canvas, yaw, pitch) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width, h = canvas.height;
  const scale = Math.min(w * .269, h * .328);
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cx = Math.cos(pitch), sx = Math.sin(pitch);
  const roll = -.29, cr = Math.cos(roll), sr = Math.sin(roll);
  const project = ([x, y, z]) => {
    const ax = x * cy + z * sy, az = z * cy - x * sy;
    const ay = y * cx - az * sx, depth = y * sx + az * cx;
    const k = scale * 7 / (7 - depth);
    return [w / 2 + (ax * cr - ay * sr) * k, h * .49 - (ax * sr + ay * cr) * k, depth];
  };
  ctx.clearRect(0, 0, w, h);
  const faces = fins.map(fin => ({ ...fin, depth: project(fin.center)[2] }))
    .sort((a, b) => a.depth - b.depth);
  ctx.lineJoin = 'round';
  for (const { profile, depth, t } of faces) {
    const pts = profile.map(project);
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const grad = ctx.createLinearGradient(Math.min(...xs), Math.min(...ys), Math.max(...xs) + 1, Math.max(...ys));
    const light = (1 + Math.cos(t - yaw - .5)) * .5;
    const lit = (n, k) => Math.round(n + k * light + depth * 2);
    grad.addColorStop(0,   `rgb(${lit(127, 88)}, ${lit(68, 61)}, ${lit(44, 44)})`);
    grad.addColorStop(.24, `rgb(${lit(221, 25)}, ${lit(143, 59)}, ${lit(94, 70)})`);
    grad.addColorStop(.50, `rgb(${lit(192, 52)}, ${lit(93, 49)}, ${lit(44, 35)})`);
    grad.addColorStop(1,   `rgb(${lit(88, 72)}, ${lit(45, 28)}, ${lit(34, 13)})`);
    ctx.beginPath();
    pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.strokeStyle = `rgba(97, 52, 33, ${.35 + light * .18})`;
    ctx.lineWidth = scale * .005;
    ctx.stroke();
  }
}

export default function RelaySculpture() {
  const surface = useRef(null);
  useEffect(() => {
    const canvas = surface.current;
    let frame = 0, x = 0, y = 0;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const paint = () => {
      frame = 0;
      const bounds = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(bounds.width * ratio), h = Math.round(bounds.height * ratio);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      draw(canvas, -.35 + x * .17, .66 - y * .14);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(paint); };
    const reset = () => { x = y = 0; schedule(); };
    const move = event => {
      if (motion.matches || event.pointerType !== 'mouse') return;
      const b = canvas.getBoundingClientRect();
      x = 2 * (event.clientX - b.left) / b.width - 1;
      y = 2 * (event.clientY - b.top) / b.height - 1;
      schedule();
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(canvas);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerleave', reset);
    motion.addEventListener('change', reset);
    paint();
    return () => {
      resize.disconnect(); cancelAnimationFrame(frame);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerleave', reset);
      motion.removeEventListener('change', reset);
    };
  }, []);
  return <div className="relay-sculpture" aria-hidden="true"><canvas ref={surface} /></div>;
}
