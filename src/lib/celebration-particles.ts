import { CELEBRATION_MS, type CelebrationKind } from "./celebrate";

type Shape = "paper" | "dot" | "star" | "coin" | "tick" | "plus-one";
export type Particle = {
  shape: Shape; color: string; size: number;
  x: number; y: number; vx: number; vy: number;
  /** Air drag and gravity, per second. */
  drag: number; gravity: number;
  angle: number; spin: number; flip: number; sway: number;
  /** Milliseconds after the effect starts. */
  delay: number; life: number;
};
export type Stage = { width: number; height: number; origin: { x: number; y: number } };

const PAPER = ["#ef4444", "#f97316", "#facc15", "#22c55e", "#06b6d4", "#3b82f6", "#a855f7", "#ec4899"];
const FIRE = ["#facc15", "#fb7185", "#38bdf8", "#a78bfa", "#34d399"];
const SPARK = ["#facc15", "#fde68a", "#a78bfa"];

export function createParticles(kind: CelebrationKind, { width, height, origin }: Stage, random: () => number = Math.random): Particle[] {
  const between = (min: number, max: number) => min + random() * (max - min);
  const pick = (colors: string[]) => colors[Math.floor(random() * colors.length)];
  const amount = (count: number) => Math.round(width < 640 ? count * 0.6 : count);
  const particles: Particle[] = [];
  const add = (shape: Shape, x: number, y: number, rest: Partial<Particle> = {}) => {
    const delay = rest.delay ?? 0;
    particles.push({
      shape, x, y, color: pick(PAPER), size: between(6, 11), vx: 0, vy: 0, drag: 3, gravity: 900,
      angle: between(0, Math.PI * 2), spin: between(-7, 7), flip: between(5, 12), sway: between(4, 16),
      ...rest, delay, life: Math.min(rest.life ?? CELEBRATION_MS, CELEBRATION_MS - delay),
    });
  };
  /** Shoots party paper from a point. `reach` is how far the fastest piece flies before it starts to fall. */
  const cannon = (count: number, x: number, y: number, direction: number, spread: number, reach: number, rest: Partial<Particle> = {}) => {
    for (let i = 0; i < count; i++) {
      const angle = direction + between(-spread, spread);
      const speed = between(0.3, 1) * reach * 3;
      add(random() < 0.85 ? "paper" : "dot", x, y, { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, ...rest });
    }
  };
  const up = -Math.PI / 2;
  const fullScreen = () => {
    const reach = Math.min(height, 1100);
    cannon(amount(70), width / 2, height + 10, up, 0.45, reach * 1.25);
    cannon(amount(50), -10, height * 0.9, up + 0.55, 0.35, reach * 1.1, { delay: 120 });
    cannon(amount(50), width + 10, height * 0.9, up - 0.55, 0.35, reach * 1.1, { delay: 120 });
  };

  switch (kind) {
    case "task":
      cannon(amount(40), origin.x, origin.y, up, 0.9, 260, { life: 1500 });
      break;
    case "regular-task":
      add("tick", origin.x, origin.y - 34, { size: 24, color: "#16a34a", gravity: 0, sway: 0, life: 1200 });
      cannon(amount(26), origin.x, origin.y - 34, up, 1.4, 170, { life: 1300 });
      break;
    case "follow-up":
      add("tick", origin.x, origin.y - 30, { size: 18, color: "#16a34a", gravity: 0, sway: 0, life: 1000 });
      add("plus-one", origin.x + 34, origin.y - 34, { size: 26, color: "#16a34a", vy: -150, drag: 1.2, gravity: 0, sway: 0, life: 1400 });
      break;
    case "lead":
      for (let i = 0; i < 18; i++) {
        const angle = between(0, Math.PI * 2);
        const speed = between(90, 330);
        add("star", origin.x, origin.y, { color: pick(SPARK), size: between(5, 12), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, gravity: 120, sway: 0, delay: between(0, 250), life: between(600, 1100) });
      }
      break;
    case "daily-log":
      cannon(amount(55), -10, height * 0.7, up + 0.75, 0.4, Math.max(320, Math.min(width, height) * 0.8));
      cannon(amount(55), width + 10, height * 0.7, up - 0.75, 0.4, Math.max(320, Math.min(width, height) * 0.8));
      break;
    case "paid":
      for (let i = 0; i < amount(46); i++)
        add("coin", between(0.04, 0.96) * width, -30, { color: "#f59e0b", size: between(11, 17), vy: between(0.35, 0.7) * height, drag: 0.4, gravity: height * 0.5, sway: 0, delay: between(0, 600) });
      break;
    case "goal":
      for (let burst = 0; burst < 6; burst++) {
        const x = between(0.15, 0.85) * width, y = between(0.15, 0.5) * height, color = pick(FIRE), delay = burst * 170;
        for (let i = 0; i < amount(36); i++) {
          const angle = (i / amount(36)) * Math.PI * 2;
          const speed = between(0.75, 1) * (i % 2 ? 560 : 340);
          add("dot", x, y, { color, size: between(5, 9), vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed, gravity: 260, sway: 0, delay, life: 1100 });
        }
      }
      break;
    case "streak":
      cannon(amount(50), width / 2, height * 0.3, up, Math.PI, 300, { life: 1700 });
      break;
    default: // all-tasks, won, new-client
      fullScreen();
  }
  return particles;
}

/** Position, size and opacity of one piece `ms` after the effect started, or null while it is not on screen. */
export function particleAt(p: Particle, ms: number) {
  const age = ms - p.delay;
  if (age < 0 || age >= p.life) return null;
  const t = age / 1000;
  const glide = (1 - Math.exp(-p.drag * t)) / p.drag;
  return {
    x: p.x + p.vx * glide + Math.sin(t * 4 + p.angle) * p.sway * Math.min(1, t * 2),
    y: p.y + p.vy * glide + (p.gravity / p.drag) * (t - glide),
    alpha: Math.min(1, (p.life - age) / (p.life * 0.3)),
    grow: Math.min(1, age / 160),
    t,
  };
}

export function drawParticles(ctx: CanvasRenderingContext2D, particles: Particle[], ms: number) {
  for (const p of particles) {
    const at = particleAt(p, ms);
    if (!at) continue;
    ctx.save();
    ctx.translate(at.x, at.y);
    ctx.globalAlpha = at.alpha;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    if (p.shape === "paper") {
      ctx.rotate(p.angle + p.spin * at.t);
      ctx.scale(1, Math.cos(p.angle + p.flip * at.t));
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size / 1.5);
    } else if (p.shape === "dot") {
      ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.shape === "star") {
      ctx.rotate(p.spin * at.t * 0.3);
      for (let i = 0; i < 8; i++) {
        const radius = i % 2 ? p.size * 0.28 : p.size;
        ctx.lineTo(Math.cos((i * Math.PI) / 4) * radius, Math.sin((i * Math.PI) / 4) * radius);
      }
      ctx.fill();
    } else if (p.shape === "coin") {
      ctx.scale(Math.max(0.12, Math.abs(Math.cos(p.angle + p.flip * 0.6 * at.t))), 1);
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.fillStyle = "#fde047";
      ctx.arc(0, 0, p.size * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#92400e";
      ctx.font = `bold ${Math.round(p.size * 1.1)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("₹", 0, 1);
    } else if (p.shape === "tick") {
      ctx.scale(at.grow, at.grow);
      ctx.arc(0, 0, p.size, 0, Math.PI * 2);
      ctx.fill();
      // The white tick draws itself after the circle pops in.
      const drawn = Math.min(1, Math.max(0, (at.t - 0.12) / 0.25));
      const s = p.size;
      const points = [[-0.42, 0.02], [-0.12, 0.34], [0.46, -0.32]].map(([x, y]) => [x * s, y * s]);
      const first = Math.min(1, drawn / 0.35), second = Math.max(0, (drawn - 0.35) / 0.65);
      if (drawn > 0) {
        ctx.beginPath();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = s * 0.2;
        ctx.lineCap = ctx.lineJoin = "round";
        ctx.moveTo(points[0][0], points[0][1]);
        ctx.lineTo(points[0][0] + (points[1][0] - points[0][0]) * first, points[0][1] + (points[1][1] - points[0][1]) * first);
        if (second > 0) ctx.lineTo(points[1][0] + (points[2][0] - points[1][0]) * second, points[1][1] + (points[2][1] - points[1][1]) * second);
        ctx.stroke();
      }
    } else {
      ctx.font = `bold ${p.size}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 4;
      ctx.strokeStyle = "#ffffff";
      ctx.strokeText("+1", 0, 0);
      ctx.fillText("+1", 0, 0);
    }
    ctx.restore();
  }
}
