import * as THREE from 'three';

const tau = Math.PI * 2;
const styles = [
  { name: 'gold-boxes', kind: 'box', count: 14, size: [.039, .082], color: '#d6b27b', light: '#f6dfb1', shade: '#947353', aura: '#e0ad78' },
  { name: 'evergreen-boxes', kind: 'box', count: 10, size: [.044, .087], color: '#245440', light: '#84ad8d', shade: '#1b3e31', aura: '#81b4a0' },
  { name: 'gold-spheres', kind: 'sphere', count: 11, size: [.045, .096], color: '#e5c693', light: '#fff0cd', shade: '#a48760', aura: '#e7c898' },
  { name: 'red-spheres', kind: 'sphere', count: 9, size: [.049, .10], color: '#a34a5d', light: '#e8b8af', shade: '#683445', aura: '#b76f80' },
  { name: 'candy-canes', kind: 'cane', count: 6, size: [.35, .56], color: '#ac5865', light: '#efddbb', aura: '#d2a687' },
];

export function makeOrnaments(treeRadius) {
  const random = THREE.MathUtils.seededRandom;
  random(8206);
  return styles.map((style, groupIndex) => ({ ...style, particles: Array.from({ length: style.count }, (_, index) => {
    const height = .07 + .83 * (1 - (1 - (index + .25 + random() * .5) / style.count) ** .78);
    const angle = (index + groupIndex * .6) * 2.39996 + random() * .58;
    const radius = treeRadius(height) * (style.kind === 'cane' ? .98 : .80 + random() * .18) + .012;
    const distance = .78 + random() * 2.86;
    const direction = random() * tau;
    return {
      x: Math.cos(angle) * radius, y: -1.64 + height * 4, z: Math.sin(angle) * radius,
      endX: Math.cos(direction) * distance, endY: (random() - .44) * 4.65, endZ: Math.sin(direction) * distance * .67,
      scale: THREE.MathUtils.lerp(...style.size, random() ** 1.35), phase: random() * tau,
      angle: Math.PI / 2 - angle, lean: (random() - .5) * .54,
    };
  }) }));
}

export function ornamentHighlights(ornaments) {
  return ornaments.flatMap(({ kind, aura, particles }) => particles.map(item => ({
    x: item.x, y: item.y, z: item.z, spreadX: item.endX, spreadY: item.endY, spreadZ: item.endZ,
    size: kind === 'cane' ? 14 : 9 + item.scale * 30, color: aura, glow: .38, group: 0, phase: item.phase,
  })));
}

function positionOrnament(out, item, time, spread) {
  const curl = spread * (.28 * Math.sin(time * .66 + item.phase) + .36 * item.endY);
  const sin = Math.sin(curl);
  const cos = Math.cos(curl);
  const breathe = 1 + Math.sin(time * .9 + item.y * 1.4) * .015;
  out.set(
    THREE.MathUtils.lerp(item.x, item.endX * cos - item.endZ * sin, spread) * breathe,
    THREE.MathUtils.lerp(item.y, item.endY, spread) + spread * Math.sin(time + item.phase) * .29,
    THREE.MathUtils.lerp(item.z, item.endX * sin + item.endZ * cos, spread) * breathe,
  );
}

function candyCane() {
  const path = new THREE.CurvePath();
  const point = (x, y) => new THREE.Vector3(x - .094, y, 0);
  path.add(new THREE.LineCurve3(point(0, -.21), point(0, .083)));
  path.add(new THREE.CubicBezierCurve3(point(0, .083), point(0, .237), point(.182, .237), point(.182, .083)));
  path.add(new THREE.LineCurve3(point(.182, .083), point(.182, .046)));

  const resolution = 128;
  const stripes = new Uint8Array(resolution * resolution * 4);
  const berry = [172, 88, 101, 255];
  const ivory = [239, 221, 187, 255];
  for (let y = 0; y < resolution; y++) {
    for (let x = 0; x < resolution; x++) {
      const offset = (y * resolution + x) * 4;
      const red = (6 * x / resolution + y / resolution) % 1 < .35;
      stripes.set(red ? berry : ivory, offset);
    }
  }
  const map = new THREE.DataTexture(stripes, resolution, resolution);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return new THREE.Mesh(new THREE.TubeGeometry(path, 26, .022, 8), new THREE.MeshStandardMaterial({ map, roughness: .54 }));
}

export function mountOrnaments(scene, tree, ornaments) {
  const box = new THREE.BoxGeometry();
  const sphere = new THREE.SphereGeometry(.5, 12, 9);
  const cane = candyCane();
  const batches = ornaments.map(group => {
    const { color, kind, name, particles } = group;
    const material = kind === 'box'
      ? new THREE.MeshStandardMaterial({ color, metalness: name === 'gold-boxes' ? .48 : .18, roughness: .49 })
      : kind === 'sphere'
        ? new THREE.MeshPhysicalMaterial({ color, metalness: name === 'gold-spheres' ? .46 : .11,
          roughness: .43, clearcoat: name === 'red-spheres' ? 1 : 0, clearcoatRoughness: .33 })
        : cane.material;
    const mesh = new THREE.InstancedMesh(kind === 'box' ? box : kind === 'sphere' ? sphere : cane.geometry, material, particles.length);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    tree.add(mesh);
    return { mesh, particles };
  });

  scene.add(new THREE.HemisphereLight('#fff0d8', '#597269', 1.27));
  const key = new THREE.DirectionalLight('#ffe9cb', 1.88);
  key.position.set(-2.8, 5, 5);
  const rim = new THREE.DirectionalLight('#b5dacf', 1.12);
  rim.position.set(3, 1.6, -3);
  scene.add(key, rim);

  const transform = new THREE.Object3D();
  return (time, spread) => {
    for (const { mesh, particles } of batches) {
      for (const [index, item] of particles.entries()) {
        positionOrnament(transform.position, item, time, spread);
        const spin = spread * (time * .28 + item.phase * .42);
        transform.rotation.set(Math.sin(item.phase) * .45 + spin * .43, item.angle + spin, item.lean + spin * .37);
        transform.scale.setScalar(item.scale * (1 + spread * .08));
        transform.updateMatrix();
        mesh.setMatrixAt(index, transform.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
}

function makeSprite(style) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const context = canvas.getContext('2d');
  if (style.kind === 'sphere') {
    const fill = context.createRadialGradient(22, 18, 1, 32, 32, 29);
    fill.addColorStop(0, style.light);
    fill.addColorStop(.39, style.color);
    fill.addColorStop(.85, style.shade);
    context.fillStyle = fill;
    context.beginPath();
    context.arc(32, 32, 28, 0, tau);
    context.fill();
  } else if (style.kind === 'box') {
    const faces = [
      { color: style.light, points: [[6, 20], [32, 6], [58, 20], [32, 34]] },
      { color: style.color, points: [[6, 20], [32, 34], [32, 61], [6, 47]] },
      { color: style.shade, points: [[32, 34], [58, 20], [58, 47], [32, 61]] },
    ];
    for (const face of faces) {
      context.beginPath();
      for (const [x, y] of face.points) context.lineTo(x, y);
      context.closePath();
      context.fillStyle = face.color;
      context.fill();
    }
  } else {
    context.beginPath();
    context.moveTo(21, 57);
    context.lineTo(21, 21);
    context.bezierCurveTo(21, 4, 46, 4, 46, 21);
    context.lineTo(46, 26);
    context.lineWidth = 8;
    context.lineCap = 'round';
    context.strokeStyle = style.light;
    context.stroke();
    context.lineWidth = 7;
    context.lineCap = 'butt';
    context.setLineDash([5, 5]);
    context.strokeStyle = style.color;
    context.stroke();
  }
  return canvas;
}

export function paintOrnaments(context, ornaments) {
  const sprites = ornaments.map(style => ({ ...style, sprite: makeSprite(style) }));
  const point = new THREE.Vector3();
  return (tree, camera, width, height, time, spread) => {
    context.globalCompositeOperation = 'source-over';
    context.globalAlpha = .8;
    const pixelsPerUnit = height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
    for (const { particles, kind, sprite, aura } of sprites) {
      for (const item of particles) {
        positionOrnament(point, item, time, spread);
        point.applyMatrix4(tree.matrixWorld);
        const size = pixelsPerUnit / camera.position.distanceTo(point) * item.scale * (kind === 'cane' ? .47 : 1) * (1 + spread * .08);
        point.project(camera);
        const x = (point.x + 1) * width / 2;
        const y = (1 - point.y) * height / 2;
        context.save();
        context.translate(x, y);
        context.rotate(item.lean + spread * Math.sin(time * .6 + item.phase) * .48);
        context.shadowColor = aura;
        context.shadowBlur = Math.min(5, size * .32);
        context.drawImage(sprite, -size / 2, -size / 2, size, size);
        context.restore();
      }
    }
    context.globalAlpha = 1;
  };
}
