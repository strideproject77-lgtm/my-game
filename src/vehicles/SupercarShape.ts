/**
 * Original mid-engine supercar body, generated as plain vertex data (no external model,
 * no real-world brand or design). Space: +Z forward, +Y up, origin at the chassis CG.
 */
export type PartKind = 'paint' | 'glass' | 'carbon' | 'trim' | 'headlight' | 'taillight' | 'reverse' | 'chrome' | 'livery';

export interface ShapePart {
  kind: PartKind;
  positions: number[];
  indices: number[];
}

export interface SupercarDimensions {
  length: number;
  halfWidth: number;
  groundY: number;
  clearance: number;
  height: number;
  frontAxleZ: number;
  rearAxleZ: number;
  wheelY: number;
  frontRadius: number;
  rearRadius: number;
  profile?: 'muscle' | 'sport-sedan' | 'mid-engine';
}

type Point = [number, number, number];
type Key = [number, number];

/** Monotone-friendly Catmull-Rom through (t, value) keys. */
function curve(keys: Key[], t: number): number {
  if (t <= keys[0][0]) return keys[0][1];
  const last = keys.length - 1;
  if (t >= keys[last][0]) return keys[last][1];
  let i = 0;
  while (t > keys[i + 1][0]) i++;
  const [t0, v0] = keys[i];
  const [t1, v1] = keys[i + 1];
  const slope = (a: number, b: number) => (keys[b][1] - keys[a][1]) / (keys[b][0] - keys[a][0]);
  let m0 = slope(Math.max(0, i - 1), i + 1);
  let m1 = slope(i, Math.min(last, i + 2));
  const s = slope(i, i + 1);
  if (s === 0) m0 = m1 = 0;
  const h = t1 - t0;
  const u = (t - t0) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * v0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * v1 + (u3 - u2) * h * m1;
}

// t = z / length, -0.5 (tail) .. 0.5 (nose). Widths are fractions of halfWidth, heights of overall height.
const WIDTH: Key[] = [[-0.5, 0.86], [-0.44, 0.95], [-0.29, 1.0], [-0.14, 0.93], [0.02, 0.89], [0.18, 0.93], [0.31, 0.98], [0.42, 0.9], [0.47, 0.76], [0.5, 0.5]];
const SHOULDER: Key[] = [[-0.5, 0.6], [-0.42, 0.66], [-0.28, 0.68], [-0.12, 0.6], [0.05, 0.53], [0.2, 0.55], [0.31, 0.56], [0.4, 0.44], [0.47, 0.3], [0.5, 0.2]];
const DECK: Key[] = [[-0.5, 0.6], [-0.42, 0.66], [-0.3, 0.65], [-0.15, 0.62], [0.0, 0.57], [0.16, 0.55], [0.25, 0.49], [0.36, 0.39], [0.45, 0.26], [0.5, 0.17]];
const MUSCLE_WIDTH: Key[] = [[-0.5,0.9],[-0.4,0.98],[-0.22,1],[0,0.94],[0.2,0.98],[0.38,0.96],[0.5,0.56]];
const MUSCLE_SHOULDER: Key[] = [[-0.5,0.59],[-0.35,0.65],[-0.16,0.62],[0.02,0.56],[0.2,0.58],[0.38,0.57],[0.5,0.22]];
const MUSCLE_DECK: Key[] = [[-0.5,0.57],[-0.35,0.62],[-0.18,0.62],[0.02,0.61],[0.2,0.59],[0.38,0.5],[0.5,0.18]];
const SEDAN_WIDTH: Key[] = [[-0.5,0.87],[-0.4,0.96],[-0.2,1],[0,0.98],[0.2,0.98],[0.4,0.92],[0.5,0.58]];
const SEDAN_SHOULDER: Key[] = [[-0.5,0.61],[-0.34,0.67],[-0.12,0.63],[0.08,0.62],[0.26,0.62],[0.43,0.49],[0.5,0.22]];
const SEDAN_DECK: Key[] = [[-0.5,0.59],[-0.34,0.64],[-0.12,0.61],[0.08,0.6],[0.26,0.59],[0.43,0.42],[0.5,0.18]];
function profileKeys(profile: SupercarDimensions['profile'], standard: Key[]): Key[] {
  if (profile === 'muscle') return standard === WIDTH ? MUSCLE_WIDTH : standard === SHOULDER ? MUSCLE_SHOULDER : MUSCLE_DECK;
  if (profile === 'sport-sedan') return standard === WIDTH ? SEDAN_WIDTH : standard === SHOULDER ? SEDAN_SHOULDER : SEDAN_DECK;
  return standard;
}

function floorY(t: number, d: SupercarDimensions): number {
  const base = d.groundY + d.clearance;
  const rearKick = t < -0.38 ? ((-0.38 - t) / 0.12) * d.height * 0.14 : 0;
  return base + rearKick;
}

/** Lower edge of the side panel: sill height, lifted into a round opening over each wheel. */
function archY(z: number, t: number, d: SupercarDimensions): number {
  let y = floorY(t, d) + 0.03;
  for (const [axle, radius] of [[d.frontAxleZ, d.frontRadius], [d.rearAxleZ, d.rearRadius]]) {
    const r = radius + 0.075;
    const dz = z - axle;
    if (Math.abs(dz) < r) y = Math.max(y, d.wheelY + Math.sqrt(r * r - dz * dz));
  }
  return y;
}

/** Right-hand (+X) half cross-section, from floor centre over the top to roof centre. */
function section(t: number, d: SupercarDimensions): Point[] {
  const z = t * d.length;
  const w = curve(profileKeys(d.profile, WIDTH), t) * d.halfWidth;
  const floor = floorY(t, d);
  const arch = archY(z, t, d);
  const h = (v: number) => d.groundY + v * d.height;
  const shoulder = Math.max(h(curve(profileKeys(d.profile, SHOULDER), t)), arch + 0.05);
  const deck = Math.max(h(curve(profileKeys(d.profile, DECK), t)), arch + 0.04);
  const mid = arch + (shoulder - arch) * 0.5;
  return [
    [0, floor, z],
    [w * 0.6, floor, z],
    [w * 0.965, arch, z],
    [w * 1.0, mid, z],
    [w * 0.975, shoulder - (shoulder - mid) * 0.18, z],
    [w * 0.9, shoulder, z],
    [w * 0.74, shoulder + (t > 0.14 ? 0.012 : 0), z],
    [w * 0.5, deck + (shoulder - deck) * 0.3, z],
    [w * 0.26, deck, z],
    [0, deck, z]
  ];
}

const SEGMENT_KIND: PartKind[] = ['carbon', 'trim', 'paint', 'paint', 'paint', 'paint', 'paint', 'paint', 'paint'];

function mirror(p: Point): Point {
  return [-p[0], p[1], p[2]];
}

/** Skin a grid of rows[i][j]; `flip` reverses winding for the mirrored side. */
function skin(parts: ShapePart[], kind: PartKind, rows: Point[][], flip = false): void {
  const positions: number[] = [];
  const indices: number[] = [];
  const cols = rows[0].length;
  for (const row of rows) for (const p of row) positions.push(...p);
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j;
      const b = a + cols;
      if (flip) indices.push(a, b, a + 1, a + 1, b, b + 1);
      else indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  parts.push({ kind, positions, indices });
}

function skinBothSides(parts: ShapePart[], kind: PartKind, rows: Point[][]): void {
  skin(parts, kind, rows);
  skin(parts, kind, rows.map((r) => r.map(mirror)), true);
}

/** Closed box from four corners of the bottom face, extruded by `thick` upward. */
function slab(parts: ShapePart[], kind: PartKind, quad: Point[], thick: number): void {
  const pts = [...quad, ...quad.map(([x, y, z]): Point => [x, y + thick, z])];
  const faces = [[0, 1, 2, 3], [4, 7, 6, 5], [0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0]];
  const center = pts.reduce((c, p) => [c[0] + p[0] / 8, c[1] + p[1] / 8, c[2] + p[2] / 8], [0, 0, 0]);
  for (const f of faces) {
    const [a, b, c, e] = f.map((i) => pts[i]);
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const v = [e[0] - b[0], e[1] - b[1], e[2] - b[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const outward = n[0] * (a[0] + c[0] - 2 * center[0]) + n[1] * (a[1] + c[1] - 2 * center[1]) + n[2] * (a[2] + c[2] - 2 * center[2]);
    const order = outward >= 0 ? [a, b, c, e] : [a, e, c, b];
    parts.push({ kind, positions: order.flat(), indices: [0, 1, 2, 0, 2, 3] });
  }
}

export interface SupercarOptions {
  spoiler: 'none' | 'lip' | 'ducktail' | 'gt-wing' | 'swan-neck';
  stripe: boolean;
}

export function buildSupercarShape(d: SupercarDimensions, options: SupercarOptions): ShapePart[] {
  const parts: ShapePart[] = [];
  const L = d.length;
  const widthKeys = profileKeys(d.profile, WIDTH);
  const deckKeys = profileKeys(d.profile, DECK);
  const h = (v: number) => d.groundY + v * d.height;

  // ---- Main body loft ----
  const ts: number[] = [];
  for (let i = 0; i <= 220; i++) ts.push(-0.5 + i / 220);
  const body = ts.map((t) => section(t, d));
  for (let j = 0; j < SEGMENT_KIND.length; j++) {
    skinBothSides(parts, SEGMENT_KIND[j], body.map((s) => [s[j], s[j + 1]]));
  }
  // Nose and tail caps.
  for (const [s, front] of [[body[body.length - 1], true], [body[0], false]] as const) {
    const ring = [...s, ...s.slice(1, -1).reverse().map(mirror)];
    const cy = (s[0][1] + s[s.length - 1][1]) / 2;
    const positions = [0, cy, s[0][2], ...ring.flat()];
    const indices: number[] = [];
    for (let i = 0; i < ring.length; i++) {
      const a = 1 + i;
      const b = 1 + ((i + 1) % ring.length);
      if (front) indices.push(0, a, b);
      else indices.push(0, b, a);
    }
    parts.push({ kind: front ? 'paint' : 'trim', positions, indices });
  }

  // ---- Canopy: low, forward-set cockpit fading into the engine cover ----
  const ROOF: Key[] = d.profile === 'muscle'
    ? [[-0.34, 0.58], [-0.25, 0.76], [-0.15, 0.94], [-0.055, 1.0], [0.045, 0.94], [0.15, 0.72], [0.25, 0.48]]
    : [[-0.3, 0.655], [-0.18, 0.8], [-0.07, 0.975], [0.01, 1.0], [0.07, 0.95], [0.16, 0.73], [0.23, 0.52]];
  const BASE_W: Key[] = d.profile === 'muscle'
    ? [[-0.34, 0.32], [-0.25, 0.5], [-0.12, 0.67], [0.0, 0.67], [0.13, 0.56], [0.25, 0.42]]
    : [[-0.3, 0.3], [-0.18, 0.5], [0.0, 0.66], [0.12, 0.65], [0.23, 0.48]];
  const canopy: Point[][] = [];
  for (let i = 0; i <= 80; i++) {
    const t = -0.3 + (i / 80) * 0.53;
    const base = h(curve(deckKeys, t)) - 0.01;
    const top = Math.max(h(curve(ROOF, t)), base + 0.012);
    const bw = curve(BASE_W, t) * d.halfWidth;
    const rise = top - base;
    canopy.push([
      [bw, base, t * L],
      [bw * 0.93, base + rise * 0.45, t * L],
      [bw * 0.76, base + rise * 0.84, t * L],
      [bw * 0.56, base + rise * 0.965, t * L],
      [bw * 0.28, top - rise * 0.005, t * L],
      [0, top, t * L]
    ]);
  }
  const roofRows = canopy.slice(30, 59); // painted roof panel between windscreen and engine window
  skinBothSides(parts, 'glass', canopy.map((s) => s.slice(0, 4)));
  skinBothSides(parts, 'glass', canopy.slice(0, 31).map((s) => s.slice(3)));
  skinBothSides(parts, 'paint', roofRows.map((s) => s.slice(3)));
  skinBothSides(parts, 'glass', canopy.slice(58).map((s) => s.slice(3)));
  // A-pillar / roof rail
  skinBothSides(parts, 'carbon', canopy.slice(28, 77).map((s) => [
    [s[2][0] * 1.012, s[2][1] + 0.006, s[2][2]],
    [s[3][0] * 1.012, s[3][1] + 0.008, s[3][2]]
  ]));

  // Engine-cover louvres
  for (let i = 0; i < 5; i++) {
    const t = -0.335 - i * 0.026;
    const y = h(curve(DECK, t)) + 0.012;
    const w = d.halfWidth * 0.36;
    slab(parts, 'trim', [[-w, y, t * L - 0.035], [w, y, t * L - 0.035], [w, y, t * L + 0.035], [-w, y, t * L + 0.035]], 0.014);
  }

  /** Decal that follows the body surface between two profile columns. */
  const decal = (kind: PartKind, t0: number, t1: number, j: number, u0: number, u1: number, lift = 0.008) => {
    const rows: Point[][] = [];
    for (let i = 0; i <= 10; i++) {
      const s = section(t0 + ((t1 - t0) * i) / 10, d);
      const at = (u: number): Point => [
        s[j][0] + (s[j + 1][0] - s[j][0]) * u + (j < 5 ? lift : 0),
        s[j][1] + (s[j + 1][1] - s[j][1]) * u + (j >= 4 ? lift : 0),
        s[j][2]
      ];
      rows.push([at(u0), at(u1)]);
    }
    skinBothSides(parts, kind, rows);
  };

  decal('headlight', 0.395, 0.458, 6, 0.05, 0.55);
  decal('trim', 0.385, 0.468, 6, 0.55, 0.72);
  decal('trim', -0.17, -0.06, 2, 0.15, 0.9, 0.012); // side intake
  decal('trim', -0.16, -0.075, 3, 0.0, 0.75, 0.012);
  decal('trim', 0.02, 0.09, 4, 0.72, 0.88, 0.014); // flush door handle
  decal('headlight', 0.29, 0.325, 4, 0.1, 0.45, 0.014); // amber side indicator
  decal('trim', -0.13, -0.1, 5, 0.25, 0.6, 0.01); // rear quarter crease shadow gap
  decal('carbon', -0.12, 0.14, 2, 0.0, 0.22, 0.014); // side skirt
  decal('trim', 0.31, 0.375, 7, 0.3, 0.6); // bonnet vents
  if (options.stripe) decal('livery', -0.5, -0.3, 8, 0.35, 0.8, 0.01);
  if (options.stripe) decal('livery', 0.23, 0.5, 8, 0.35, 0.8, 0.01);

  // ---- Front: intakes and splitter ----
  const nose = L * 0.5;
  const nw = curve(widthKeys, 0.5) * d.halfWidth;
  const f = floorY(0.4, d);
  const tail = -L * 0.5;
  const tw = curve(WIDTH, -0.5) * d.halfWidth;
  slab(parts, 'carbon', [[-d.halfWidth * 0.86, f - 0.035, nose - 0.3], [d.halfWidth * 0.86, f - 0.035, nose - 0.3], [nw * 1.08, f - 0.035, nose + 0.07], [-nw * 1.08, f - 0.035, nose + 0.07]], 0.03);
  slab(parts, 'trim', [[-nw * 0.8, f + 0.015, nose - 0.02], [nw * 0.8, f + 0.015, nose - 0.02], [nw * 0.8, f + 0.015, nose + 0.012], [-nw * 0.8, f + 0.015, nose + 0.012]], (h(0.17) - f) * 0.7);

  if (d.profile === 'muscle') {
    const grilleY = h(0.31);
    slab(parts, 'trim', [[-nw*0.62,grilleY,nose-0.035],[nw*0.62,grilleY,nose-0.035],[nw*0.62,grilleY,nose+0.012],[-nw*0.62,grilleY,nose+0.012]], h(0.405)-grilleY);
    for (const sx of [-1, 1]) {
      const lampX = sx * nw * 0.73;
      for (let bar = 0; bar < 3; bar++) {
        const x = lampX + sx * (bar - 1) * 0.052;
        slab(parts, 'headlight', [[x-0.014,h(0.43),nose-0.015],[x+0.014,h(0.43),nose-0.015],[x+0.014,h(0.51),nose+0.018],[x-0.014,h(0.51),nose+0.018]], 0.018);
      }
      slab(parts, 'trim', [[sx*nw*0.89,h(0.48),L*0.19],[sx*nw*0.98,h(0.48),L*0.19],[sx*nw*0.98,h(0.54),L*0.12],[sx*nw*0.89,h(0.54),L*0.12]], 0.018);
      for (let bar = 0; bar < 3; bar++) {
        const x = sx * (tw * (0.58 + bar * 0.075));
        slab(parts, 'taillight', [[x-0.022,h(0.47),tail-0.018],[x+0.022,h(0.47),tail-0.018],[x+0.022,h(0.57),tail+0.018],[x-0.022,h(0.57),tail+0.018]], 0.024);
      }
    }
    for (const sx of [-1, 1]) {
      const x = sx * d.halfWidth * 0.31;
      slab(parts, 'paint', [[x-0.055,h(0.57),L*0.19],[x+0.055,h(0.57),L*0.19],[x+0.055,h(0.595),L*0.43],[x-0.055,h(0.595),L*0.43]], 0.018);
    }
  }

  // ---- Rear: light bar, diffuser, exhausts ----
  const face = (kind: PartKind, x0: number, x1: number, y: number, height: number, depth = 0.03) =>
    slab(parts, kind, [[x0, y, tail - depth], [x1, y, tail - depth], [x1, y, tail + 0.01], [x0, y, tail + 0.01]], height);
  face('taillight', -tw * 0.88, tw * 0.88, h(0.535), 0.028);
  for (const sx of [-1, 1]) {
    face('taillight', sx * tw * 0.88, sx * tw * 0.52, h(0.48), 0.04);
    face('reverse', sx * tw * 0.46, sx * tw * 0.34, h(0.48), 0.025);
    face('chrome', sx * 0.06, sx * 0.2, h(0.36), 0.085, 0.06);
    face('trim', sx * 0.08, sx * 0.18, h(0.36) + 0.017, 0.05, 0.065);
  }
  const df = floorY(-0.5, d);
  for (let i = -3; i <= 3; i++) {
    const x = (i / 3) * tw * 0.72;
    slab(parts, 'carbon', [[x - 0.012, df - 0.1, tail - 0.05], [x + 0.012, df - 0.1, tail - 0.05], [x + 0.012, df - 0.01, tail + 0.4], [x - 0.012, df - 0.01, tail + 0.4]], 0.1);
  }

  // ---- Mirrors ----
  for (const sx of [-1, 1]) {
    const z = 0.13 * L;
    const y = h(0.66);
    const x = d.halfWidth;
    slab(parts, 'carbon', [[sx * x * 0.62, y - 0.02, z - 0.02], [sx * x * 0.99, y, z - 0.07], [sx * x * 0.99, y, z - 0.03], [sx * x * 0.62, y - 0.02, z + 0.04]], 0.022);
    slab(parts, 'paint', [[sx * x * 0.93, y, z - 0.09], [sx * x * 1.1, y + 0.01, z - 0.1], [sx * x * 1.1, y + 0.01, z - 0.02], [sx * x * 0.93, y, z + 0.02]], 0.085);
  }

  // ---- Rear aero ----
  const deckY = h(curve(deckKeys, -0.46));
  if (options.spoiler === 'gt-wing' || options.spoiler === 'swan-neck') {
    const y = deckY + (options.spoiler === 'swan-neck' ? 0.27 : 0.2);
    const z = tail + 0.17;
    const w = d.halfWidth * 0.94;
    slab(parts, 'carbon', [[-w, y, z - 0.14], [w, y, z - 0.14], [w, y - 0.025, z + 0.14], [-w, y - 0.025, z + 0.14]], 0.028);
    for (const sx of [-1, 1]) {
      slab(parts, 'carbon', [[sx * w, y - 0.07, z - 0.17], [sx * (w + 0.02), y - 0.07, z - 0.17], [sx * (w + 0.02), y - 0.07, z + 0.15], [sx * w, y - 0.07, z + 0.15]], 0.14);
      slab(parts, 'trim', [[sx * 0.4, deckY - 0.03, z - 0.01], [sx * 0.43, deckY - 0.03, z - 0.01], [sx * 0.43, deckY - 0.03, z + 0.09], [sx * 0.4, deckY - 0.03, z + 0.09]], y - deckY + 0.04);
    }
  } else if (options.spoiler !== 'none') {
    const lift = options.spoiler === 'ducktail' ? 0.09 : 0.035;
    const w = tw * 0.93;
    slab(parts, 'paint', [[-w, deckY - 0.015 + lift, tail], [w, deckY - 0.015 + lift, tail], [w, deckY - 0.015, tail + 0.18], [-w, deckY - 0.015, tail + 0.18]], 0.025);
  }

  return parts;
}
