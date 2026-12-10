import * as THREE from 'three';
import { mountParticleScene } from './particle-scene.js';
import { mountHeartCelebration } from './heart-celebration.js';

const tau = Math.PI * 2;
const rose = ['#b3385c', '#df567f', '#f17197', '#ff9ab5', '#ffd0cd'];
const lights = ['#fba2c6', '#ffd1c0', '#ffe6d1', '#fff0ec'];
const photoLayout = [
  [1.11, 1.42, .88], [2.51, 1.46, .4], [5.38, 1.21, 1.03], [3.75, 1.37, -.24],
  [.23, 1.34, .14], [1.96, .91, -.67], [4.61, .92, .54], [3.11, 1.09, -.63],
];

function heartOutline(t) {
  const x = 1.88 * Math.sin(t) ** 3;
  const y = .108 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t) + 1.1) + .26;
  return new THREE.Vector2(x, y);
}

const outline = Array.from({ length: 144 }, (_, index) => heartOutline(index / 144 * tau));
const bottom = Math.min(...outline.map(point => point.y));
const top = Math.max(...outline.map(point => point.y));
let perimeter = 0;
const edges = outline.map((start, index) => {
  const end = outline[(index + 1) % outline.length];
  const length = start.distanceTo(end);
  perimeter += length;
  return { start, end, length, limit: perimeter };
});
let area = 0;
const triangles = THREE.ShapeUtils.triangulateShape(outline, []).map(indices => {
  const [a, b, c] = indices.map(index => outline[index]);
  area += Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) * .5;
  return { a, b, c, limit: area };
});

function interiorPoint(random) {
  const sample = random() * area;
  const { a, b, c } = triangles.find(triangle => sample < triangle.limit) || triangles.at(-1);
  let u = random();
  let v = random();
  if (u + v > 1) { u = 1 - u; v = 1 - v; }
  return { x: a.x + u * (b.x - a.x) + v * (c.x - a.x), y: a.y + u * (b.y - a.y) + v * (c.y - a.y) };
}

function distanceToEdge(x, y) {
  let nearest = Infinity;
  for (const { start, end, length } of edges) {
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const t = THREE.MathUtils.clamp(((x - start.x) * dx + (y - start.y) * dy) / (length ** 2), 0, 1);
    nearest = Math.min(nearest, (x - start.x - t * dx) ** 2 + (y - start.y - t * dy) ** 2);
  }
  return Math.sqrt(nearest);
}

function makeParticles() {
  const random = THREE.MathUtils.seededRandom;
  random(143);
  const points = [];
  function add(x, y, z, size, color, glow, group = 0) {
    const phi = random() * tau;
    const spreadRadius = 1.2 + random() * 3.55;
    points.push({ x, y, z, size, color, glow, group, phase: random() * tau,
      spreadX: Math.cos(phi) * spreadRadius, spreadY: (random() - .44) * 5.7, spreadZ: Math.sin(phi) * spreadRadius * .72 });
  }

  // Area-weighted sampling keeps the center from inheriting the outline's tightly spaced points.
  while (points.length < 6500) {
    const { x, y } = interiorPoint(random);
    const side = THREE.MathUtils.smoothstep(Math.abs(x), .08, .68);
    if (random() > .86 + .14 * side) continue;
    const depth = .12 + .74 * Math.sqrt(THREE.MathUtils.clamp(distanceToEdge(x, y) / .92, 0, 1));
    const z = (random() * 2 - 1) * depth;
    const lit = random() < .067 + .017 * side;
    const index = points.length;
    const color = lit ? lights[index % lights.length] : rose[index % rose.length];
    add(x, y, z, lit ? 3.2 + random() * 3.7 : 1.55 + random() * 1.8, color, lit ? .79 : .10);
  }
  let edgeIndex = 0;
  for (let index = 0; index < 700; index++) {
    const offset = (index + .5) / 700 * perimeter;
    while (edges[edgeIndex].limit <= offset) edgeIndex++;
    const { start, end, length, limit } = edges[edgeIndex];
    const t = 1 - (limit - offset) / length;
    const x = THREE.MathUtils.lerp(start.x, end.x, t) + (random() - .5) * .065;
    const y = THREE.MathUtils.lerp(start.y, end.y, t) + (random() - .5) * .065;
    const spark = index % 13 === 0;
    add(x, y, (random() - .5) * .48, spark ? 5.5 + random() * 6 : 2.4 + random() * 2.3,
      spark ? lights[index % lights.length] : rose[2 + index % 3], spark ? 1 : .44);
  }
  for (let index = 0; index < 300; index++) {
    add((random() - .5) * 11, (random() - .5) * 7.4, (random() - .5) * 5,
      1.1 + random() ** 2 * 4.5, index % 3 ? '#f5a9b8' : '#fad2ad', .45, 2);
  }
  return points;
}

export function mount(container, ornaments, onTap) {
  return mountParticleScene(container, ornaments, onTap, {
    points: makeParticles(),
    rotationSpeed: .21,
    startsScattered: true,
    formation: { duration: 3.35, bottom, height: top - bottom },
    mountCelebration: mountHeartCelebration,
    heartbeat(time) {
      const phase = (time / 1.62) % 1;
      return .04 * Math.exp(-(((phase - .17) / .064) ** 2)) + .022 * Math.exp(-(((phase - .33) / .076) ** 2));
    },
    photoLayout(index) {
      const [phase, radius, y] = photoLayout[index];
      return { phase, radius, y, depthScale: .72, orbitY: (y - .25) * 1.44 + .28 };
    },
  });
}
