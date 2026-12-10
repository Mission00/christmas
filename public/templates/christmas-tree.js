import * as THREE from 'three';
import { makeOrnaments, mountOrnaments, ornamentHighlights, paintOrnaments } from './christmas-ornaments.js';
import { mountParticleScene } from './particle-scene.js';

const tau = 2 * Math.PI;
const green = ['#70b98e', '#98d6af', '#4a9b74', '#c2ecc2'];
const gold = ['#ffe5ac', '#ffbf66', '#efa756', '#fff6dc'];
const ornamentHeights = [.49, .33, .68, .2, .56, .28, .74, .4];
const ornamentAngles = [1.35, 2.55, .63, 4.36, 3.08, 5.37, 4.94, .23];

function treeRadius(height) {
  const branch = ((height * 5.35 + .06) % 1);
  return 1.82 * (1 - height) ** .91 * (.73 + .27 * Math.exp(-branch * 4));
}

function makeParticles() {
  const random = THREE.MathUtils.seededRandom;
  random(2406);
  const points = [];
  function add(x, y, z, size, color, glow, group = 0) {
    const phi = random() * tau;
    const radius = 1.3 + random() * 3.4;
    points.push({ x, y, z, size, color, glow, group, phase: random() * tau,
      spreadX: Math.cos(phi) * radius, spreadY: (random() - .42) * 4.8, spreadZ: Math.sin(phi) * radius * .65 });
  }
  for (let index = 0; index < 6500; index++) {
    const height = 1 - random() ** .66;
    const angle = random() * tau;
    const needles = .86 + .14 * Math.sin(angle * 13 + height * 53);
    const radius = treeRadius(height) * needles * (.31 + .69 * random() ** .38);
    const light = random() > .948;
    const palette = light ? gold : green;
    add(Math.cos(angle) * radius, -1.64 + height * 4, Math.sin(angle) * radius,
      light ? 3.5 + random() * 5.5 : 1.05 + random() * 2.15, palette[Math.floor(random() * palette.length)], light ? .72 : 0);
  }
  for (let index = 0; index < 570; index++) {
    const height = index / 570 * .92 + .023;
    const angle = height * tau * 5.5;
    const radius = 1.77 * (1 - height) ** .92 * (.96 + random() * .08);
    add(Math.cos(angle) * radius, -1.64 + height * 4 + (random() - .5) * .075,
      Math.sin(angle) * radius, 3.1 + random() ** 2 * 6.8, gold[index % 4], .78);
  }
  for (let index = 0; index < 55; index++) {
    const height = random() * .86 + .035;
    const angle = index * 2.39996;
    const radius = treeRadius(height) + .04;
    add(Math.cos(angle) * radius, -1.64 + height * 4, Math.sin(angle) * radius,
      9 + random() * 13, index % 5 === 0 ? '#ed9a87' : gold[index % 4], 1);
  }
  for (let index = 0; index < 500; index++) {
    const phi = random() * tau;
    const ring = 1.5 + Math.floor(random() * 4) * .26 + random() * .12;
    add(Math.cos(phi) * ring, -1.7 + random() * .04, Math.sin(phi) * ring,
      1.2 + random() * 3.2, index % 3 === 0 ? '#f3ca85' : '#8fbba1', .55, 1);
  }
  for (let index = 0; index < 410; index++) {
    add((random() - .5) * 13, (random() - .5) * 7.4, (random() - .5) * 5,
      1.05 + random() ** 2 * 5.6, index % 5 ? '#d6e9db' : '#f9d99c', .42, 2);
  }
  return points;
}

function paintStar(context, x, y, radius, brightness = 1) {
  context.save();
  context.translate(x, y);
  context.globalAlpha = brightness;
  const shine = context.createRadialGradient(0, 0, 0, 0, 0, radius * 2.5);
  shine.addColorStop(0, '#fff9d7');
  shine.addColorStop(.17, '#f8cf73a0');
  shine.addColorStop(.44, '#f2b45d32');
  shine.addColorStop(1, '#e9a14500');
  context.fillStyle = shine;
  context.fillRect(-radius * 2.5, -radius * 2.5, radius * 5, radius * 5);
  context.beginPath();
  for (let index = 0; index < 10; index++) {
    const angle = index * tau / 10 - Math.PI / 2;
    const arm = index % 2 ? radius * .37 : radius;
    context.lineTo(Math.cos(angle) * arm, Math.sin(angle) * arm);
  }
  context.closePath();
  context.fillStyle = '#fff1b4';
  context.shadowColor = '#ffcc78';
  context.shadowBlur = radius / 1.4;
  context.fill();
  context.restore();
}

export function mount(container, ornaments, onTap) {
  const decorations = makeOrnaments(treeRadius);
  return mountParticleScene(container, ornaments, onTap, {
    points: makeParticles(),
    highlights: ornamentHighlights(decorations),
    addDetails(scene, tree) {
      const animateDecorations = mountOrnaments(scene, tree, decorations);
      const starCanvas = document.createElement('canvas');
      starCanvas.width = starCanvas.height = 160;
      paintStar(starCanvas.getContext('2d'), 80, 80, 29);
      const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(starCanvas), transparent: true, depthWrite: false }));
      star.position.set(0, 2.49, 0);
      star.scale.setScalar(1.5);
      tree.add(star);
      return (time, spread) => {
        star.material.opacity = (1 - spread) * (.92 + Math.sin(time * 2.4) * .075);
        animateDecorations(time, spread);
      };
    },
    paintDetails(context) {
      const drawDecorations = paintOrnaments(context, decorations);
      const marker = new THREE.Vector3();
      return (tree, camera, width, height, time, spread) => {
        drawDecorations(tree, camera, width, height, time, spread);
        marker.set(0, 2.49, 0).applyMatrix4(tree.matrixWorld).project(camera);
        if (spread < .99) paintStar(context, (marker.x + 1) * width / 2, (1 - marker.y) * height / 2, 15, 1 - spread);
      };
    },
    photoLayout(index) {
      const height = ornamentHeights[index];
      return { phase: ornamentAngles[index], radius: treeRadius(height) + .04, y: -1.64 + height * 4, orbitY: (height - .49) * 5.55 + .32 };
    },
  });
}
