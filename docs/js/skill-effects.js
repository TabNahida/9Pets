// The stage supplies world-space anchors and a single clock for all effects.
// All motion is sampled analytically, including debris, so replay can seek or
// skip a frame without changing the shape or the timing of an impact.
const TAU = Math.PI * 2;
const { sin, cos, min, max, abs, sqrt } = Math;
const clamp = x => min(1, max(0, x));
const progress = (x, a, b) => b <= a ? +(x >= b) : clamp((x - a) / (b - a));
const smooth = x => x * x * (3 - x * 2);
const out = x => 1 - (1 - x) ** 3;
const ivory = "#fff6d9";

// Hash each numbered particle independently. Transient branches (for example,
// culling very short trails) must not change the remaining particle sequence.
function noise(n) {
  n = Math.imul(n ^ (n >>> 16), 0x7feb352d);
  n = Math.imul(n ^ (n >>> 15), 0x846ca68b);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function light(c, x, y, w, h, color, alpha) {
  if (alpha < .004 || w <= 0 || h <= 0) return;
  c.save();
  c.translate(x, y);
  c.scale(w, h);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, color);
  g.addColorStop(.24, color + "80");
  g.addColorStop(.64, color + "1e");
  g.addColorStop(1, color + "00");
  c.fillStyle = g;
  c.globalAlpha *= clamp(alpha);
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

function star(c, x, y, w, h, color) {
  c.beginPath();
  c.moveTo(x - w, y);
  c.quadraticCurveTo(x, y, x, y - h);
  c.quadraticCurveTo(x, y, x + w, y);
  c.quadraticCurveTo(x, y, x, y + h);
  c.quadraticCurveTo(x, y, x - w, y);
  c.fillStyle = color;
  c.fill();
}

// A paper fold rolls about its long axis; the crease changes illumination
// as the two faces pass the viewer. Smaller copies break away at contact.
function fold(c, x, y, size, yaw, roll, color) {
  c.save();
  c.translate(x, y);
  c.rotate(yaw);
  c.scale(size, size);
  for (const side of [-1, 1]) {
    const edge = side * .63 * cos(roll) + .21 * sin(roll);
    c.beginPath();
    c.moveTo(1.15, 0);
    c.lineTo(-.72, edge);
    c.lineTo(-.32, 0);
    c.closePath();
    c.fillStyle = side * sin(roll) > 0 ? ivory : color + "98";
    c.fill();
  }
  c.beginPath();
  c.moveTo(1.15, 0);
  c.lineTo(-.34, 0);
  c.lineTo(-.6, .27 * sin(roll));
  c.fillStyle = "#f6c26c";
  c.fill();
  c.restore();
}

// A calligraphic crescent in a tilted plane. The two offsets meet at each
// tip and separate in the middle, unlike an ellipse with a fixed lineWidth.
function crescent(c, x, y, rx, ry, angle, start, span, width, color) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  const n = rx > 145 ? 52 : 28;
  c.beginPath();
  for (let i = 0; i <= n; ++i) {
    const a = start + span * i / n;
    c.lineTo(cos(a) * rx, sin(a) * ry);
  }
  for (let i = n - 1; i >= 0; --i) {
    const a = start + span * i / n;
    const d = sin(Math.PI * i / n) * width;
    c.lineTo(cos(a) * (rx - d), sin(a) * (ry - d));
  }
  c.fillStyle = color;
  c.fill();
  c.restore();
}

function prism(c, x, y, r, a, sides, color, accent) {
  c.save();
  c.translate(x, y);
  c.rotate(a * .38);
  const tilt = .75 + .23 * sin(a);
  const points = [];
  for (let i = 0; i < sides; i++) {
    const theta = a + TAU * i / sides;
    const depth = 1 + .17 * cos(theta);
    points.push([r * cos(theta) * depth, r * tilt * sin(theta) * depth]);
  }
  c.strokeStyle = color;
  c.lineWidth = max(.8, r * .014);
  for (let i = 0; i < sides; i++) {
    const p = points[i], q = points[(i + 1) % sides];
    c.beginPath();
    c.moveTo(...p);
    c.lineTo(...q);
    c.lineTo(.16 * r * sin(a), -.22 * r * cos(a));
    c.fillStyle = i % 2 ? color + "23" : accent + "10";
    c.fill();
    c.stroke();
    star(c, ...p, .072 * r, .105 * r, ivory);
  }
  c.restore();
  crescent(c, x, y, r * 1.13, r * .97, a * .4, -a, 4.2, r * .029, accent);
}

// Approximate emission points on top of the moving root, in idle-body units.
// These represent the forward, upward and over-shoulder poses respectively.
function origin(s, math, power, r) {
  const {source: a, style, slot} = s;
  if (math) {
    const up = slot === "s2" || slot === "extra";
    const dx = s.ult ? .27 : slot === "s2" ? -.155 : up ? -.14 : -.44;
    const dy = s.ult ? 1.02 : up ? 1.04 : .65;
    return [a.x + a.height * dx * (.74 + .26 * power), a.feet - a.height * (.54 + (dy - .54) * power)];
  }
  return [a.x + (style === "enemy" ? 1 : -1) * r * .43, a.y - r * (.02 + .32 * power)];
}

function charge(c, p, s, r, power, alpha) {
  const { source: a, ult, kind, style, t } = s;
  const [x, y] = p.origin;
  const size = r * (.45 + .52 * power);
  c.save();
  c.globalAlpha *= alpha;
  light(c, a.x, a.feet, size, .17 * size, p.light, .62);
  for (let i = 0; i < 3; i++) {
    crescent(c, a.x, a.feet, size * (1 - .07 * i), size * .16,
      .015 * i, TAU * i / 3 + 2.7 * t, 1.95, r * .023, i ? p.light : ivory);
  }
  const magic = kind !== "strike" || ult;
  light(c, x, y, size * .78, size * .78, p.light, .7);
  const count = ult ? 27 : 14;
  for (let i = 0; i < count; i++) {
    const q = (noise(p.seed + i) + t * 1.13) % 1;
    const a = TAU * i / count + q * 1.22;
    const distance = size * (.12 + 1.25 * (1 - q));
    const w = sin(Math.PI * q) * r * (.014 + .029 * noise(321 + i));
    star(c, x + cos(a) * distance, y + sin(a) * distance, w, w * 1.8, i % 3 ? p.light : ivory);
  }
  if (p.sweep) {
    // Small stained-glass facets catch the light from the windows as they rise.
    for (let i = 0; i < 22; ++i) {
      const a = i * 2.4 + .54 * t;
      const step = (i * .618 + .6 * t) % 1;
      c.save();
      c.translate(s.source.x + .85 * size * cos(a), s.source.feet - step * size * 2.33);
      c.rotate(.33 * sin(a + step));
      const k = size * .085 * sin(Math.PI * step);
      c.scale(k * (.15 + .52 * abs(sin(a + 3 * t))), k);
      c.beginPath();
      c.moveTo(0, -1.4); c.lineTo(1, .12); c.lineTo(0, 1.4); c.lineTo(-1, .12);
      c.fillStyle = i % 3 ? "#d8a2ffbd" : "#fff1d1";
      c.fill();
      c.restore();
    }
  } else if (magic) {
    const radius = size * (ult ? .83 : .57);
    const a = t * 2.15;
    if (p.math || style === "intellect") {
      prism(c, x, y, radius, a, p.math ? 3 : 6, p.light, p.gold);
    } else {
      crescent(c, x, y, radius, radius * .34, -.6, a, 4.9, .048 * r, p.gold);
      crescent(c, x, y, radius, radius * .48, .46, -a, 4.7, .032 * r, p.light);
    }
  }
  if (!p.sweep) {
    light(c, x, y, .41 * size, .32 * size, ivory, .98);
    star(c, x, y, size * .39, size * .28, ivory);
  }
  c.restore();
}

// A tapered, flowing ribbon with a luminous edge. Local x always points at
// the destination, so the endpoint is still exact with extreme height offsets.
function stream(c, s, p, b, r, phase, index) {
  const [x, y] = p.origin;
  const dir = b.x < x ? -1 : 1;
  const dx = b.x - x, dy = b.y - y;
  const length = Math.hypot(dx, dy);
  if (length < r * .25) return;
  const mirror = sin(min(phase, 1) * Math.PI);
  const q = phase * phase * .48 + .52 * phase;
  const head = min(1, q), trail = max(0, q - (p.math || s.ult ? 1.1 : .74));
  const high = min(length * .36, r * (1.01 + index * .21));
  const wave = p.math && s.slot === "s2";
  const extra = p.math && s.slot === "extra";
  const slash = s.kind === "strike" && !p.math && !p.paper;
  const strands = wave || s.ult || s.slot === "extra" ? 3 : 2;
  c.save();
  c.translate(x, y);
  c.rotate(Math.atan2(dy, dx));
  c.scale(1, dir);
  // Keep the afterimage alive while the impact starts.
  c.globalAlpha *= 1 - smooth(progress(q, 1, 1.52));
  for (let k = strands - 1; k >= 0; k--) {
    const color = k === 1 ? p.gold : p.light;
    const bend = (k === 1 ? -.26 : k === 2 ? .65 : 1) * (index % 2 ? .67 : 1);
    const height = u => {
      const bow = sin(u * Math.PI);
      if (wave) return high * bow * (-.66 + (k === 1 ? .66 : .12 * k) - bend * .62 * sin(TAU * u + k * .87));
      if (extra) return high * bend * (1 - 4 * abs((u * 2 + .25) % 1 - .5)) * .57;
      if (p.math) return -high * bend * (u < .47 ? u / .47 : (1 - u) / .53);
      if (s.style === "intellect") return high * bend * bow * (-.51 + .13 * sin(16 * u) + .05 * sin(36 * u));
      return high * bend * bow * (slash ? -.32 : -.73);
    };
    const thick = r * (k ? .034 : slash ? .15 : .081) * (s.ult ? 1.5 : 1);
    const steps = 32;
    const points = [];
    for (let j = 0; j <= steps; j++) {
      const l = j / steps, u = trail + (head - trail) * l;
      points.push([length * u, height(u), thick * (1 - l) * l ** 2 * 6]);
    }
    const g = c.createLinearGradient(length * trail, 0, length * head + .01, 0);
    g.addColorStop(0, color + "00");
    g.addColorStop(.52, color + "6f");
    g.addColorStop(.84, color);
    g.addColorStop(1, ivory);
    c.beginPath();
    for (const [px, py, w] of points) c.lineTo(px, py - w);
    for (let j = steps; j >= 0; j--) {
      const [px, py, w] = points[j];
      c.lineTo(px, py + .25 * w);
    }
    c.fillStyle = g;
    c.fill();
    if (k === 0) {
      c.save();
      c.globalAlpha *= .16;
      c.beginPath();
      for (const [px, py, w] of points) c.lineTo(px, py - w * 2.25);
      for (let j = steps; j >= 0; j--) {
        const [px, py, w] = points[j];
        c.lineTo(px, py + 1.3 * w);
      }
      c.fill();
      c.restore();
    }
    c.beginPath();
    for (const [px, py, w] of points) c.lineTo(px, py + w * .41);
    c.strokeStyle = g;
    c.lineWidth = max(1, .013 * r);
    c.stroke();
    if (k === 0 && phase < 1) {
      const tip = head * length, tipY = height(head);
      light(c, tip, tipY, .7 * r, .57 * r, color, p.paper ? .44 : .92);
      if (p.paper) {
        const tilt = Math.atan2(height(head + .01) - tipY, .01 * length);
        fold(c, tip, tipY, r * .47, tilt, 5 * q, p.light);
        if (s.slot !== "s1") {
          for (let j = 1; j <= 3; j++) {
            const u = head * (1 - j * .085);
            fold(c, length * u, height(u) + sin(j * 2 + phase) * .33 * r, r * .18, tilt, j + 5 * q, p.gold);
          }
        }
      } else star(c, tip, tipY, r * .54, r * .17, ivory);
      if (p.math) prism(c, tip, tipY, r * .27, phase * 3, 3, p.gold, ivory);
      if (extra) {
        for (const u of [.125, .375, .625, .875]) {
          if (u > head || u < trail) continue;
          const d = .124 * r * (1 - head + u);
          star(c, length * u, height(u), d, d * 1.38, p.gold);
        }
      }
      for (let j = 0; j < 22; j++) {
        const v = noise(j + 49 + p.seed);
        const u = max(0, head - .58 * v);
        const py = height(u) + (noise(j + 731) - .5) * v * r;
        const w = r * (.016 + .062 * noise(j + 118)) * mirror;
        star(c, length * u, py, w, w * .65, j % 2 ? p.gold : ivory);
      }
    }
  }
  c.restore();
}

function floorWave(c, x, y, r, q, color) {
  const w = r * (.28 + out(q) * 1.37);
  const h = .159 * w;
  light(c, x, y, w, h * 1.4, color, 1 - q);
  for (let i = 0; i < 4; i++) {
    crescent(c, x, y, w, h, 0, i * TAU / 4 + q * .8, 1.6, .04 * r * (1 - q), i % 2 ? color : ivory);
  }
}

// Short contact lines taper into the debris. Dense sparks lean in the
// direction of motion; the rest draw a shallower fan across the ground.
function fan(c, p, b, r, q, dir, count) {
  if (q >= .72) return;
  const t = q / .72;
  c.save();
  c.translate(b.x, b.y);
  c.scale(dir, 1);
  c.globalAlpha *= (1 - t) ** 2;
  const leading = out(t);
  const trailing = smooth(t);
  for (let i = 0; i < count; i++) {
    const f = noise(p.seed + 211 * i + 7);
    const a = TAU * noise(p.seed + 173 * i + 13);
    const vx = r * (cos(a) * (1.45 + .68 * f) + .68);
    const vy = r * sin(a) * (1.18 + .39 * f);
    const width = r * (.007 + noise(12 + i) * .022);
    const start = .14 + trailing;
    const end = .56 + leading;
    c.beginPath();
    c.moveTo(vx * start, vy * start);
    c.lineTo(vx * end, vy * end);
    c.lineTo(vx * start - sin(a) * width, vy * start + cos(a) * width);
    c.fillStyle = i % 2 ? p.light : p.gold;
    c.fill();
  }
  c.restore();
}

// Oblique crystal flakes follow a ballistic path with air drag. Angular speed
// is fixed per shard. Terrain collisions fade out instead of falling below it.
function fragments(c, p, b, r, q, facing, count, organic) {
  for (let i = 0; i < count; i++) {
    const n = p.seed + i * 13;
    const t = q * (.95 + noise(n) * .66);
    if (t >= 1) continue;
    const a = (noise(n + 3) - .5) * TAU;
    const vx = r * (cos(a) * (1.2 + noise(n + 7)) + .47 * facing);
    const vy = r * (sin(a) - .42) * (1 + noise(n + 4));
    const travel = .9 * (1 - (1 - t) ** 2);
    const x = b.x + vx * travel;
    const y = b.y + vy * travel + r * t * t * (organic ? .52 : 1.65);
    if (y > b.feet + .045 * r) continue;
    const radius = r * (.028 + .115 * noise(n + 1)) * (1 - t);
    if (p.paper && i % 2 === 0) {
      fold(c, x, y, radius * 1.8, a + t * 1.8, t * 8 + i, p.light);
      continue;
    }
    c.save();
    c.translate(x, y);
    c.rotate(a + t * (organic ? 5 : 1.25));
    c.scale(radius, radius * (.2 + .36 * abs(sin(t * 7 + i))));
    if (organic) {
      c.beginPath();
      c.moveTo(-1, 0);
      c.quadraticCurveTo(-.24, -2, 1, 0);
      c.quadraticCurveTo(.24, 2, -1, 0);
    } else {
      c.beginPath();
      c.moveTo(-1.5, 0);
      c.lineTo(.4, -.57);
      c.lineTo(1.35, 0);
      c.lineTo(.8, .75);
    }
    c.fillStyle = i % 3 ? p.light : p.gold;
    c.fill();
    if (i % 4 === 0) star(c, .8, 0, 1.8, 2.4, ivory);
    c.restore();
  }
}

// Branches are built from the same style as the caster's windup. Each has a
// distinct silhouette even without color, and a single readable contact point.
function impact(c, p, s, b, r, q, multi) {
  const { x, y } = b;
  const dir = b.x >= s.source.x ? 1 : -1;
  const burst = out(min(1, q * 1.86)), spread = (.33 + .89 * burst) * r;
  const math = p.math;
  const hard = s.kind === "strike" && !math && !p.paper;
  const cut = s.slot === "s2" ? .57 : -.69;
  c.save();
  c.globalAlpha *= 1 - smooth(progress(q, .42, 1));
  floorWave(c, x, b.feet, r, q, p.light);
  light(c, x, y, spread * 1.33, spread, p.light, .68 * (1 - q));
  fan(c, p, b, r, q, dir, multi ? 14 : s.ult ? 33 : 22);
  if (math || s.style === "intellect") {
    prism(c, x, y, spread * .86, .32 + burst * .43 + q * .36, math ? 3 : 6, p.gold, p.light);
    if (math && s.slot === "extra") prism(c, x, y, spread * .62, 2.1 - .61 * q, 3, p.light, ivory);
  } else if (s.style === "mineral") {
    for (let k = -2; k <= 2; k++) {
      const height = (.68 - .16 * abs(k)) * spread;
      const px = x + k * .32 * spread;
      const py = b.feet;
      c.beginPath();
      c.moveTo(px - .16 * height, py);
      c.lineTo(px + k * .28 * height, py - height);
      c.lineTo(px + .13 * height, py);
      const g = c.createLinearGradient(0, py, 0, py - height);
      g.addColorStop(0, p.light + "03");
      g.addColorStop(1, p.gold);
      c.fillStyle = g;
      c.fill();
    }
  }
  if (hard || s.style === "enemy" || s.style === "beast") {
    const count = s.style === "enemy" || s.style === "beast" ? 3 : s.ult || s.slot === "s2" ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const tilt = dir * (count === 2 && i ? -cut : cut) + i * .092;
      const offset = count === 3 ? (i - 1) * r * .28 : 0;
      const span = 3.46 + q * 1.2;
      const start = -3.71 + burst * .56;
      const width = r * (.115 + .055 * (count === 1)) * (1 - q);
      crescent(c, x + offset, y + spread * .32, spread * 1.26, spread * .46, tilt, start, span, width, p.light);
      crescent(c, x + offset, y + spread * .32, spread * 1.24, spread * .44, tilt, start, span, width * .32, ivory);
    }
  } else {
    const count = math || s.style === "intellect" ? 1 : 3;
    for (let i = 0; i < count; i++) {
      const tilt = i * 1.19 + .44 * q;
      crescent(c, x, y, spread, spread * (.35 + .17 * i), tilt, q * TAU - 1.7 * i, 4.1,
        .039 * r * (1 - q), i === 1 ? p.gold : p.light);
    }
  }
  const energy = 1 - out(min(1, q * 1.84));
  if (energy > 0 && !p.sweep && !p.sun) {
    c.save();
    c.translate(x, y);
    c.rotate(hard ? cut * dir : -.08);
    light(c, 0, 0, 1.6 * r, .09 * r, ivory, energy);
    light(c, 0, 0, .62 * r, .62 * r, ivory, energy);
    star(c, 0, 0, r * 1.3 * sqrt(energy), .45 * r * energy, ivory);
    c.restore();
  }
  const count = multi ? 20 : s.ult ? 56 : 34;
  fragments(c, p, b, r, q, dir, count, s.style === "plant");
  c.restore();
}

function driftingLight(c, p, b, r, q) {
  // Distinguish wingbeats from the slow, six-pointed crystal drift.
  for (let j = 0; j < 6; j++) {
    const a = 2.4 * j + q * 2;
    const lift = (noise(j + 319) + q * .78) % 1;
    const x = b.x + r * sin(a) * (.52 + lift * .38);
    const y = b.feet - b.height * lift * 1.26 + .08 * r * cos(a);
    const size = (.095 + .025 * sin(a)) * r * sin(Math.PI * lift);
    c.save();
    c.translate(x, y);
    c.rotate(cos(a) * .5);
    if (p.snow) {
      c.strokeStyle = ivory;
      c.lineWidth = max(.72, r * .009);
      c.beginPath();
      for (let k = 0; k < 3; k++) {
        const theta = k * TAU / 6;
        c.moveTo(-cos(theta) * size, -sin(theta) * size);
        c.lineTo(cos(theta) * size, sin(theta) * size);
      }
      c.stroke();
    } else {
      const w = (.62 + .48 * sin(j * 4 + q * 35)) * size;
      for (const sign of [-1, 1]) {
        c.beginPath();
        c.ellipse(sign * w * .55, -size * .54, w * .55, size, sign * .64, 0, TAU);
        c.fillStyle = p.gold + "de";
        c.fill();
        c.beginPath();
        c.ellipse(sign * w * .48, size * .4, w * .48, size * .49, -sign * .8, 0, TAU);
        c.fillStyle = p.light;
        c.fill();
      }
    }
    c.restore();
  }
}

function blessing(c, p, b, r, q) {
  const { x, feet, height } = b;
  const rise = out(q);
  c.save();
  c.globalAlpha *= 1 - smooth(progress(q, .61, 1));
  floorWave(c, x, feet, .65 * r, q, p.gold);
  const y = feet - height * rise;
  const g = c.createLinearGradient(x, feet, x, y - .3 * r);
  g.addColorStop(0, p.light + "84");
  g.addColorStop(.5, p.light + "27");
  g.addColorStop(1, p.light + "00");
  for (let i = 0; i < 8; i++) {
    const dx = .67 * r * cos(2.4 * i + 2 * q);
    const top = y - noise(i + 840) * r * .38;
    c.beginPath();
    c.moveTo(x + dx - .064 * r, feet);
    c.lineTo(x + dx * 1.15, top);
    c.lineTo(x + dx + .064 * r, feet);
    c.fillStyle = g;
    c.fill();
    const size = r * (.028 + .046 * noise(i + 91));
    star(c, x + dx, top + .28 * r, size, size * 2, i % 3 ? ivory : p.gold);
  }
  for (let i = 0; i < 2; i++) {
    const angle = q * TAU + Math.PI * i;
    const cy = y + r * (.18 + .11 * i) * rise;
    crescent(c, x, cy, .74 * r, .157 * r, -.18, angle, 3.7, .042 * r, i ? p.gold : p.light);
    light(c, x, cy, .87 * r, .167 * r, p.light, .47);
  }
  if (p.snow || p.wings) driftingLight(c, p, b, r, q);
  c.restore();
}

// The ultimate unfolds a vault over a whole formation. It is shared across
// targets so a four-person buff doesn't draw four overlapping full-screen FX.
function vault(c, p, s, targets, phase, fade, r) {
  const left = min(...targets.map(b => b.x)), right = max(...targets.map(b => b.x));
  const x = (left + right) / 2;
  const y = min(...targets.map(b => b.y)) - .2 * r;
  const size = r * (1.07 + .46 * out(phase));
  const w = (right - left) * .55 + size;
  c.save();
  c.globalAlpha *= fade * smooth(phase);
  const angle = s.t * 1.48;
  for (let i = 0; i < 3; i++) {
    crescent(c, x, y, w, size * (.74 + .13 * i), .08 * (i - 1), angle + i * 2.1, 3.1, .022 * r, i ? p.light : p.gold);
  }
  const n = p.math ? 9 : 12;
  for (let i = 0; i < n; i++) {
    const theta = TAU * i / n + angle * .5;
    const px = x + cos(theta) * w;
    const py = y + sin(theta) * size;
    const d = .067 * r;
    star(c, px, py, d, 1.5 * d, ivory);
    if (p.math) {
      const a = theta + TAU / 3;
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(x + cos(a) * w, y + sin(a) * size);
      c.strokeStyle = p.gold + "74";
      c.lineWidth = r * .009;
      c.stroke();
    }
  }
  const cx = x, cy = max(s.h * .15, y - .87 * size);
  light(c, cx, cy, .93 * r, .52 * r, p.gold, .65);
  prism(c, cx, cy, .33 * r, -angle, p.math ? 3 : 6, p.light, p.gold);
  star(c, cx, cy, .85 * r, .19 * r, ivory);
  c.restore();
}

// One broad stroke connects both ends of the target line. The afterimage
// splits into two thin edges, drifting apart as the blade passes.
function moonSweep(c, s, p, targets, r, phase, tail) {
  const draw = smooth(progress(phase, .42, 1));
  const fade = 1 - smooth(progress(tail, .035, .44));
  if (!draw || !fade) return;
  const sorted = [...targets].sort((a, b) => a.x - b.x);
  const left = sorted[0], right = sorted.at(-1);
  const span = Math.hypot(right.x - left.x, right.y - left.y);
  const angle = span < 1 ? -.48 : Math.atan2(right.y - left.y, right.x - left.x);
  const radius = span * .5 + r * 2.3;
  const separation = out(min(1, tail * 2.2));
  c.save();
  c.translate((left.x + right.x) * .5, (left.y + right.y) * .5);
  c.rotate(angle);
  c.globalAlpha *= fade * draw;
  const ink = c.createLinearGradient(-radius, 0, radius, 0);
  ink.addColorStop(0, "#996ed900");
  ink.addColorStop(.26, "#9474fb82");
  ink.addColorStop(.55, "#ffdcfa");
  ink.addColorStop(.78, "#b386ffab");
  ink.addColorStop(1, "#765ee200");
  for (let k = -1; k <= 1; k++) {
    const width = r * (k === 0 ? .225 : .04) * (1 - .83 * separation);
    const y = u => r * (.36 * (u ** 2 - (span / (2 * radius)) ** 2)
      + k * (.14 + .92 * separation) * (1 - u ** 2) + .45 * (1 - draw));
    c.beginPath();
    for (let i = 0; i <= 48; i++) {
      const u = 1 - draw * i / 24;
      c.lineTo(u * radius, y(u));
    }
    c.lineWidth = k ? 1 : 2;
    c.strokeStyle = k ? p.light : ivory;
    c.stroke();
    for (let i = 48; i >= 0; i--) {
      const u = 1 - draw * i / 24;
      c.lineTo(u * radius, y(u) - width * sin(i / 48 * Math.PI) * (1 + .45 * u));
    }
    c.fillStyle = ink;
    c.fill();
  }
  light(c, radius * (1 - draw * 2), .36 * r, r * 1.2, r * .14, ivory, 1);
  if (s.t >= s.hit) {
    light(c, 0, 0, radius, r * .27, "#c597ff", fade);
    light(c, 0, 0, radius, r * .052, ivory, fade);
  }
  c.restore();
}

// Six rays close like an aperture. Their tips reach the subject on contact,
// then continue to the floor, leaving an upright reflection in the portal.
function sunPillars(c, p, b, r, phase, tail, height) {
  const open = smooth(progress(phase, .06, .65));
  const shut = smooth(progress(phase, .44, 1));
  const fade = 1 - smooth(progress(tail, .12, .77));
  if (!open || !fade) return;
  const tip = b.y - (1 - shut) * (height + r) + (b.feet - b.y) * out(min(1, tail * 9));
  c.save();
  c.globalAlpha *= open * fade;
  for (let i = 0; i < 6; i++) {
    const side = (i - 2.5) * .4;
    const x = b.x + side * r * (1.4 - 1.35 * shut + tail * 1.55);
    const top = x + r * side * (2.4 - shut);
    const w = r * (.027 + .09 * (1 - abs(side))) * fade;
    const color = i === 0 || i === 5 ? p.gold : p.light;
    const ink = c.createLinearGradient(0, tip - height, 0, tip);
    ink.addColorStop(0, color + "00");
    ink.addColorStop(.56, color + "39");
    ink.addColorStop(1, "#fff2c978");
    c.beginPath();
    c.moveTo(top - w * 4, tip - height); c.lineTo(top + w * 4, tip - height);
    c.lineTo(x + w, tip); c.lineTo(x - w, tip);
    c.fillStyle = ink;
    c.fill();
    c.beginPath();
    c.moveTo(top, tip - height); c.lineTo(x, tip);
    c.strokeStyle = color;
    c.lineWidth = 1.25;
    c.stroke();
    light(c, x, tip, .41 * r, .1 * r, color, .76);
  }
  for (let i = 0; i < 3; i++) {
    const d = (phase + i * .21 + tail) % 1;
    const y = tip - r * d * 2.3;
    const w = r * (.65 + .63 * d);
    crescent(c, b.x, y, w, .19 * w, 0, i * TAU / 3, 5.96, .035 * r, i ? p.light : ivory);
  }
  light(c, b.x, tip - .5 * r, r * .42, r * 1.96, "#ffac35", fade * .75);
  light(c, b.x, tip, r * 1.64, r * .06, ivory, fade);
  c.restore();
}

// APPLe's light volume is a mesh in the stage prefab. Rebuild the facets in
// camera space between its launch, first refraction and final contact.
function refraction(c,shot,targets) {
  const {t,hit,w,h}=shot;
  const contact=shot.beats?.[0]??hit*.82;
  const reveal=smooth(progress(t,contact*.45,contact*.83));
  const collapse=smooth(progress(t,hit-.46,hit+.08));
  if (reveal<=0 || collapse>=1) return;
  const x=targets.reduce((v,p)=>v+p.x,0)/targets.length;
  const y=targets.reduce((v,p)=>v+p.y,0)/targets.length;
  const radius=min(w*.19,h*.23)*reveal*(1-.88*collapse);
  const shift=h*(.235-.22*collapse);
  const top=y-shift;
  const point=y+h*.065+collapse*h*.07;
  const angle=.52*t+collapse*.9;
  c.save();
  c.globalAlpha*=reveal;
  const verts=[];
  for(let i=0;i<4;i++) {
    const theta=angle+i*TAU/4;
    verts.push([x+radius*cos(theta),top+radius*.21*sin(theta)]);
  }
  light(c,x,top,radius*1.4,radius*.38,"#e7fcff",.8);
  for(let i=0;i<4;i++) {
    const a=verts[i],b=verts[(i+1)%4];
    const g=c.createLinearGradient(a[0],a[1],x,point);
    g.addColorStop(0,["#9eeaff72","#fffdee96","#ffc6ee5c","#c5eeff99"][i]);
    g.addColorStop(.75,"#f5ffff42");
    g.addColorStop(1,"#ffffff");
    c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.lineTo(x,point); c.closePath();
    c.fillStyle=g; c.fill();
    c.strokeStyle="#f6fbff";
    c.lineWidth=max(1,radius*.014); c.stroke();
    star(c,...a,radius*.1,radius*.18,ivory);
  }
  const burst=smooth(progress(t,contact-.08,contact+.13));
  light(c,x,point,radius*.89,radius*.12,ivory,.86);
  if (burst>0) {
    for(const p of targets) {
      const beam=c.createLinearGradient(x,point,p.x,p.feet);
      beam.addColorStop(0,"#ffffff");beam.addColorStop(1,"#9cf4ff22");
      c.beginPath();c.moveTo(x,point);c.lineTo(p.x-.32*radius,p.feet);
      c.lineTo(p.x+.32*radius,p.feet);c.closePath();
      c.globalAlpha=burst*.8; c.fillStyle=beam;c.fill();
    }
  }
  c.restore();
}

export function drawSkillEffects(ctx, shot) {
  const { t, launch, hit, end, source, kind, ult, theme, reduced } = shot;
  if (t < 0 || t >= end || !source) return;
  const support = kind === "heal" || kind === "buff";
  const id = String(shot.heroId);
  const targets = shot.targets.length ? shot.targets : [source];
  const multi = targets.length > 1;
  const p = {
    light: kind === "heal" ? "#7befc4" : theme.primary,
    gold: kind === "heal" ? "#ffe9ae" : theme.secondary,
    math: id === "3066", paper: id === "3105",
    wings: id === "3053", snow: id === "3087",
    sweep: ult && !support && id === "3007", sun: ult && !support && id === "3079",
    prism: ult && (id==="3028" || id==="3999"),
    seed: Number(shot.seed) | 0,
  };
  const base = min(shot.w * .098, shot.h * .151);
  const size = base * (ult ? 1.34 : 1 + .083 * ((shot.rank || 1) - 1));
  const radius = size * (multi ? .84 : 1) * (shot.critical ? 1.08 : 1);
  const power = smooth(progress(t, 0, launch));
  p.origin = origin(shot, p.math, power, size);
  const windDown = progress(t, launch, hit);
  const tail = progress(t, hit, end);
  const alpha = smooth(progress(t, 0, min(.13, launch))) * (1 - smooth(windDown));
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  if (reduced) {
    const glow = t < hit ? power : 1 - tail;
    for (const a of t < hit ? [source] : targets) {
      light(ctx, a.x, a.y, radius, radius, p.light, .36 * glow);
      light(ctx, a.x, a.feet, radius, .18 * radius, p.gold, .6 * glow);
    }
    ctx.restore();
    return;
  }
  if (kind !== "dot" && alpha > 0) charge(ctx, p, shot, size, power, alpha);
  if (p.prism) {
    refraction(ctx,shot,targets);
  } else if (p.sweep) {
    moonSweep(ctx, shot, p, targets, size, windDown, tail);
  } else if (p.sun) {
    for (const target of targets) sunPillars(ctx, p, target, size, windDown, tail, shot.h);
  } else if (ult) {
    vault(ctx, p, shot, targets, progress(t, launch * .41, hit), 1 - smooth(tail), size);
  }
  for (let i = 0; i < targets.length; i++) {
    const target = targets[i];
    const r = min(radius, max(base * .68, target.height * .72));
    p.seed += 119 * i;
    if (kind === "dot") {
      const amount = t < hit ? progress(t, 0, hit) : 1 - tail;
      light(ctx, target.x, target.y, r, r, p.light, amount * .5);
      if (t >= hit) fragments(ctx, p, target, r * .67, tail, 0, 11, true);
      continue;
    }
    if (!support && !p.sweep && !p.sun && !p.prism && t >= launch && launch < hit && tail < .22) {
      const phase = t < hit ? windDown : 1 + tail * 2.3;
      stream(ctx, shot, p, target, r, phase, i);
    }
    if (t < hit) continue;
    if (kind === "debuff") {
      // A descending seal on opponents, without a hit flash or recoil.
      const f = 1 - smooth(tail);
      for (let k = 0; k < 3; k++) {
        const y = target.feet - target.height * (.86 - .18 * k) * f;
        const w = r * (.32 + .45 * f);
        crescent(ctx, target.x, y, w, .21 * w, 0, k + tail * TAU, 5.7, r * .055 * f, "#ce84ef");
        light(ctx, target.x, y, w, r * .19, "#9725d4", .46 * f);
      }
    } else if (support) blessing(ctx, p, target, r, tail);
    else impact(ctx, p, shot, target, r, tail, multi);
  }
  ctx.restore();
}
