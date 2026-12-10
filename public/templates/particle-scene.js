import * as THREE from 'three';

const colors = new Map();

function pointCloud(points, pixelRatio, formation) {
  const geometry = new THREE.BufferGeometry();
  const position = [];
  const dispersed = [];
  const tint = [];
  const properties = [];
  for (const particle of points) {
    position.push(particle.x, particle.y, particle.z);
    dispersed.push(particle.spreadX, particle.spreadY, particle.spreadZ);
    if (!colors.has(particle.color)) colors.set(particle.color, new THREE.Color(particle.color).convertLinearToSRGB());
    tint.push(...colors.get(particle.color).toArray());
    properties.push(particle.size, particle.phase, particle.glow, particle.group);
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('dispersed', new THREE.Float32BufferAttribute(dispersed, 3));
  geometry.setAttribute('tint', new THREE.Float32BufferAttribute(tint, 3));
  geometry.setAttribute('properties', new THREE.Float32BufferAttribute(properties, 4));
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, spread: { value: 0 }, pixelRatio: { value: pixelRatio }, sizeScale: { value: 1 },
      formation: { value: new THREE.Vector2(formation?.bottom ?? 0, formation?.height ?? 0) } },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 dispersed;
      attribute vec3 tint;
      attribute vec4 properties;
      uniform float time, spread, pixelRatio, sizeScale;
      uniform vec2 formation;
      varying vec3 lightColor;
      varying float glow, brightness;
      void main() {
        float phase = properties.y;
        float group = properties.w;
        float drift = spread;
        float arrival = 0.0;
        vec3 point = position;
        if (group < 0.5) {
          if (formation.y > 0.0) {
            float start = clamp((position.y - formation.x) / formation.y, 0.0, 1.0) * 0.64;
            drift = 1.0 - smoothstep(start, start + 0.36, 1.0 - spread);
            arrival = sin(drift * 3.14159) * .26;
          }
          vec3 dust = dispersed;
          float curl = drift * (.28 * sin(time * .66 + phase) + .36 * dispersed.y);
          dust.xz = mat2(cos(curl), sin(curl), -sin(curl), cos(curl)) * dust.xz;
          point = mix(point, dust, drift);
          point.xz *= 1.0 + sin(time * .9 + position.y * 1.4) * .015;
          point.y += drift * sin(time + phase) * .29;
        }
        if (group > 1.5) {
          point.y = mod(point.y + 3.7 - time * (.14 + phase * .018), 7.4) - 3.7;
          point.x += sin(time * .7 + phase) * .22;
        }
        vec4 mv = modelViewMatrix * vec4(point, 1.0);
        float twinkle = .62 + sin(time * (1.35 + phase * .32) + phase * 6.0) * .38;
        float wave = pow(.5 + .5 * sin(point.y * 3.4 - time * 2.8), 8.0);
        float flash = group < .5 ? properties.z * (.44 * wave + .38 * drift) + arrival : 0.0;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = properties.x * sizeScale * pixelRatio * (7.8 / -mv.z) * (1.0 + .48 * flash);
        lightColor = tint;
        glow = properties.z;
        brightness = twinkle * (group > 1.5 ? .65 : group > .5 ? .57 : .94) + flash;
      }
    `,
    fragmentShader: `
      varying vec3 lightColor;
      varying float glow, brightness;
      void main() {
        vec2 fragment = (gl_PointCoord - .5) * 2.0;
        float radius = length(fragment);
        if (radius > 1.0) discard;
        float core = exp(-radius * radius * mix(3.9, 15.0, glow));
        float halo = glow * .6 * exp(-radius * radius * 5.0);
        vec2 rays = exp(-abs(fragment) * 38.0);
        float flare = smoothstep(.86, 1.0, glow) * (rays.x + rays.y) * .62 * exp(-radius * 2.7);
        vec3 tint = mix(lightColor, vec3(1.0, .98, .88), core * glow * .3);
        gl_FragColor = vec4(tint, min(1.0, (core + halo + flare) * brightness) * (1.0 - smoothstep(.75, 1.0, radius)));
      }
    `,
  });
  const cloud = new THREE.Points(geometry, material);
  cloud.frustumCulled = false;
  return cloud;
}

function glowTexture(color) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const context = canvas.getContext('2d');
  const glow = context.createRadialGradient(16, 16, 0, 16, 16, 16);
  glow.addColorStop(0, '#fff7d9');
  glow.addColorStop(.2, color);
  glow.addColorStop(.55, `${color}55`);
  glow.addColorStop(1, `${color}00`);
  context.fillStyle = glow;
  context.fillRect(0, 0, 32, 32);
  return canvas;
}

export function mountParticleScene(container, ornaments, onTap, template) {
  const canvas = document.createElement('canvas');
  const scene = new THREE.Scene();
  const shape = new THREE.Group();
  scene.add(shape);
  const camera = new THREE.PerspectiveCamera(42, 1, .1, 40);
  const halfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const { points, highlights = [], rotationSpeed = .24, formation, startsScattered = false } = template;
  const marker = new THREE.Vector3();
  const pixelRatio = Math.min(devicePixelRatio || 1, 1.8);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let renderer;
  let cloud;
  let animateDetails;
  try {
    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: false });
    renderer.setPixelRatio(pixelRatio);
    cloud = pointCloud([...points, ...highlights], pixelRatio, formation);
    shape.add(cloud);
    animateDetails = template.addDetails?.(scene, shape);
    container.append(renderer.domElement);
  } catch {
    renderer?.dispose();
    renderer = undefined;
    cloud = undefined;
    container.append(canvas);
  }
  const context = renderer ? null : canvas.getContext('2d');
  const drawDetails = context && template.paintDetails?.(context);
  const celebration = template.mountCelebration?.(container, reduced);
  const fallbackGlows = new Map();
  const dragTarget = renderer?.domElement || canvas;
  let width = 1;
  let height = 1;
  let zoom = 0;
  let angle = .18;
  let pitch = 0;
  let pitchTarget = 0;
  let palmTracking = false;
  let palmYaw = 0;
  let palmYawTarget = 0;
  let palmPitch = 0;
  let palmPitchTarget = 0;
  let palmPitchOrigin = 0;
  let goal = Number(startsScattered);
  let spread = startsScattered ? 1 : reduced ? 0 : .96;
  let heading;
  let formedAt;
  let lastTime = 0;
  let time = 0;
  let particleScale = 1;
  let drag;
  let photos = [];
  let heldPhoto;
  let nextPhotoIndex = 0;
  let frame;
  const observer = new ResizeObserver(() => {
    width = container.clientWidth;
    height = container.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    particleScale = THREE.MathUtils.clamp(Math.min(width, height) / 440, .84, 1.32);
    if (cloud) cloud.material.uniforms.sizeScale.value = particleScale;
    if (renderer) renderer.setSize(width, height, false);
    else {
      canvas.width = width * pixelRatio;
      canvas.height = height * pixelRatio;
      context?.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    }
    celebration?.resize(width, height, pixelRatio);
  });
  observer.observe(container);

  dragTarget.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    heading = undefined;
    dragTarget.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, travel: 0 };
  });
  dragTarget.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    drag.travel += Math.hypot(dx, dy);
    angle += dx * .009;
    pitchTarget = THREE.MathUtils.clamp(pitchTarget + dy * .007, -.7, .7);
    drag.x = event.clientX;
    drag.y = event.clientY;
  });
  dragTarget.addEventListener('pointerup', event => {
    if (drag?.id !== event.pointerId) return;
    const tapped = drag.travel + Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8;
    drag = undefined;
    if (tapped) onTap?.();
  });
  dragTarget.addEventListener('lostpointercapture', event => {
    if (drag?.id === event.pointerId) drag = undefined;
  });
  dragTarget.addEventListener('wheel', event => {
    if (!event.ctrlKey && !event.shiftKey) return;
    event.preventDefault();
    zoom = THREE.MathUtils.clamp(zoom + event.deltaY * .007, -1.5, 3.2);
  }, { passive: false });

  function drawFallback() {
    if (!context) return;
    context.clearRect(0, 0, width, height);
    context.globalCompositeOperation = 'lighter';
    for (let index = 0; index < points.length; index += 3) {
      const particle = points[index];
      const { x, y, z, group, phase } = particle;
      marker.set(x, y, z);
      let drift = spread;
      if (group === 0) {
        if (formation) {
          const start = THREE.MathUtils.clamp((y - formation.bottom) / formation.height, 0, 1) * .64;
          drift = 1 - THREE.MathUtils.smoothstep(1 - spread, start, start + .36);
        }
        marker.x = THREE.MathUtils.lerp(x, particle.spreadX, drift);
        marker.y = THREE.MathUtils.lerp(y, particle.spreadY, drift);
        marker.z = THREE.MathUtils.lerp(z, particle.spreadZ, drift);
      }
      if (group === 2) marker.y = THREE.MathUtils.euclideanModulo(y + 3.7 - time * .22, 7.4) - 3.7;
      marker.applyMatrix4(shape.matrixWorld).project(camera);
      const wave = Math.pow(.5 + .5 * Math.sin(y * 3.4 - time * 2.8), 8);
      const twinkle = .64 + .34 * Math.sin(time * 2 + phase * 6);
      const flash = group === 0 ? particle.glow * (.33 * wave + .24 * drift) + (formation ? Math.sin(drift * Math.PI) * .26 : 0) : 0;
      context.globalAlpha = Math.min(1, twinkle * (group === 2 ? .58 : .9) + flash);
      const screenX = (marker.x + 1) * width / 2;
      const screenY = (1 - marker.y) * height / 2;
      if (particle.glow > .6) {
        if (!fallbackGlows.has(particle.color)) fallbackGlows.set(particle.color, glowTexture(particle.color));
        const size = particle.size * particleScale * (1 + flash);
        context.drawImage(fallbackGlows.get(particle.color), screenX - size / 2, screenY - size / 2, size, size);
      } else {
        context.fillStyle = particle.color;
        const size = particle.size * particleScale * .68;
        context.fillRect(screenX, screenY, size, size);
      }
    }
    drawDetails?.(shape, camera, width, height, time, spread);
    context.globalAlpha = 1;
  }

  function draw(now) {
    frame = requestAnimationFrame(draw);
    if (!width || !height || document.hidden) return;
    const delta = lastTime ? Math.min((now - lastTime) / 1000, .05) : 0;
    lastTime = now;
    if (!reduced) time += delta;
    const growingPhoto = heldPhoto || photos.some(photo => photo.growth > .02);
    pitch = reduced ? pitchTarget : THREE.MathUtils.damp(pitch, pitchTarget, 10, delta);
    palmYaw = reduced ? palmYawTarget : THREE.MathUtils.damp(palmYaw, palmYawTarget, 13, delta);
    palmPitch = reduced ? palmPitchTarget : THREE.MathUtils.damp(palmPitch, palmPitchTarget, 13, delta);
    if (reduced) spread = goal;
    else if (formation && !goal) spread = Math.max(0, spread - delta / formation.duration);
    else spread = THREE.MathUtils.damp(spread, goal, goal ? 3.8 : 2.4, delta);
    if (heading) {
      const progress = 1 - spread / heading.spread;
      angle = THREE.MathUtils.lerp(heading.start, heading.finish, THREE.MathUtils.smoothstep(progress, 0, 1)) - palmYaw;
      if (!spread) heading = undefined;
    } else if (!drag && !reduced && !growingPhoto) angle += delta * rotationSpeed;
    const treeTilt = palmPitch * THREE.MathUtils.smoothstep(spread, .04, .78);
    // Fit the boughs horizontally on a portrait phone and vertically on wider screens.
    const distance = Math.max(7.6, 1.1 + 1.94 / (halfFov * camera.aspect)) + zoom;
    camera.position.set(0, .86 + pitch, distance);
    camera.lookAt(0, .04, 0);
    camera.updateMatrixWorld();
    const rotation = angle + palmYaw;
    shape.rotation.set(treeTilt, rotation, 0, 'YXZ');
    if (template.heartbeat && !reduced) shape.scale.setScalar(1 + template.heartbeat(time) * (1 - spread));
    shape.updateMatrixWorld();
    if (cloud) {
      cloud.material.uniforms.time.value = time;
      cloud.material.uniforms.spread.value = spread;
      animateDetails?.(time, spread);
      renderer.render(scene, camera);
    } else drawFallback();

    if (celebration) {
      const phase = goal ? 'dispersed' : spread > 0 ? 'forming' : 'formed';
      const celebrationTime = reduced ? now / 1000 : time;
      if (phase === 'formed') formedAt ??= celebrationTime;
      else formedAt = undefined;
      celebration.draw(phase, formedAt === undefined ? 0 : celebrationTime - formedAt);
    }

    const floating = THREE.MathUtils.smoothstep(spread, .12, .86);
    const orbitRadius = Math.min(2.8, halfFov * camera.aspect * distance * .69);
    for (const photo of photos) {
      // Both positions share the same azimuth, so the photo moves out along its branch into orbit.
      const radius = THREE.MathUtils.lerp(photo.radius, orbitRadius * photo.orbitScale, floating);
      const bob = Math.sin(time * 1.15 + photo.phase) * .10;
      const vertical = THREE.MathUtils.lerp(photo.y, photo.orbitY + bob, floating);
      const depthScale = THREE.MathUtils.lerp(photo.depthScale, 1, floating);
      marker.set(photo.dirX * radius, vertical, photo.dirZ * radius * depthScale).applyMatrix4(shape.matrixWorld);
      const facing = THREE.MathUtils.clamp(marker.z / radius, -1, 1);
      const frontness = THREE.MathUtils.smoothstep(facing, -1, 1);
      const opacity = THREE.MathUtils.lerp(THREE.MathUtils.smoothstep(facing, .06, .66), .43 + frontness * .57, floating);
      marker.applyMatrix4(camera.matrixWorldInverse);
      const depth = -marker.z;
      const hangingSize = THREE.MathUtils.clamp(.33 * height / (2 * halfFov * depth), 17, 32);
      const floatingSize = THREE.MathUtils.clamp(width * .133, 40, 68) * THREE.MathUtils.clamp(distance / depth, .8, 1.22);
      const restingSize = THREE.MathUtils.lerp(hangingSize, floatingSize, floating);
      marker.applyMatrix4(camera.projectionMatrix);
      const x = (marker.x + 1) * width / 2;
      const y = (1 - marker.y) * height / 2;
      const open = photo === heldPhoto;
      photo.growth = reduced ? Number(open) : THREE.MathUtils.damp(photo.growth, Number(open), 13, delta);
      const growth = THREE.MathUtils.smoothstep(photo.growth, 0, 1);
      photo.button.toggleAttribute('data-growing', growth > .02);
      photo.button.hidden = !open && opacity < .04 && photo.growth < .025;
      if (photo.button.hidden) continue;

      const largeSize = Math.min(width * .49, height * .45, 260);
      const size = THREE.MathUtils.lerp(restingSize, largeSize, growth);
      const safeX = THREE.MathUtils.clamp(x, size * .54 + 6, width - size * .54 - 6);
      const safeY = THREE.MathUtils.clamp(y, size * .64 + 6, height - size * .64 - 6);
      const screenX = THREE.MathUtils.lerp(x, safeX, growth);
      const screenY = THREE.MathUtils.lerp(y, safeY, growth);
      const tilt = (9 + 3 * floating) * Math.cos(photo.phase - rotation) + 3 * bob * floating;
      photo.button.style.transform = `translate3d(${screenX}px, ${screenY}px, 0) translate(-50%, -50%) rotate(${tilt * (1 - growth * .78)}deg)`;
      photo.button.style.setProperty('--ornament-size', `${size}px`);
      const faceWidth = THREE.MathUtils.lerp(.72 + facing * .28, .75 + frontness * .25, floating);
      photo.button.style.setProperty('--ornament-width', `${THREE.MathUtils.lerp(faceWidth, 1, growth)}`);
      photo.button.toggleAttribute('data-floating', floating > .25);
      photo.button.style.zIndex = growth > .02 ? '12' : String(Math.round(frontness * 8));
      photo.button.style.opacity = String(THREE.MathUtils.lerp(opacity, 1, growth));
    }
  }
  frame = requestAnimationFrame(draw);

  return {
    setScatter(value) {
      if (goal !== Number(value)) {
        heldPhoto = undefined;
        heading = undefined;
        formedAt = undefined;
        if (formation && !value && !reduced && spread > 0) {
          const start = angle + palmYaw;
          const finish = Math.ceil((start + spread * .24) / Math.PI) * Math.PI;
          heading = { start, finish, spread };
        }
      }
      goal = Number(value);
      if (!goal) pitchTarget = palmPitchOrigin = palmPitchTarget = 0;
    },
    setPalmPose(pose) {
      if (!pose || !palmTracking || pose.reanchor) {
        angle += palmYaw;
        palmYaw = palmYawTarget = 0;
        palmPitchOrigin = palmPitchTarget = goal ? palmPitch : 0;
      }
      palmTracking = Boolean(pose);
      if (pose) {
        palmYawTarget = pose.yaw;
        if (goal) palmPitchTarget = THREE.MathUtils.clamp(palmPitchOrigin + pose.pitch, -.54, .54);
      }
    },
    holdNextPhoto() {
      if (!photos.length || heldPhoto) return false;
      heading = undefined;
      heldPhoto = photos[nextPhotoIndex];
      nextPhotoIndex = (nextPhotoIndex + 1) % photos.length;
      return true;
    },
    releasePhoto() { heldPhoto = undefined; },
    setPhotos(items, onOpen) {
      heldPhoto = undefined;
      nextPhotoIndex = 0;
      photos = items.map((item, index) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ornament';
        button.hidden = true;
        button.setAttribute('aria-label', `查看第 ${index + 1} 张照片`);
        const face = document.createElement('span');
        face.className = 'ornament-face';
        const image = new Image();
        image.src = item.url;
        image.alt = '';
        face.append(image);
        button.append(face);
        button.addEventListener('click', () => { if (!heldPhoto) onOpen(index); });
        const { phase, radius, y, orbitY, depthScale = 1 } = template.photoLayout(index);
        return { button, phase, radius, y, orbitY, depthScale, dirX: Math.cos(phase), dirZ: Math.sin(phase),
          orbitScale: .9 + (index % 3) * .05, growth: 0 };
      });
      ornaments.replaceChildren(...photos.map(photo => photo.button));
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      celebration?.dispose();
      dragTarget.remove();
      ornaments.replaceChildren();
      if (!renderer) return;
      const resources = new Set();
      scene.traverse(object => {
        if (object.geometry) resources.add(object.geometry);
        if (object.material) {
          resources.add(object.material);
          if (object.material.map) resources.add(object.material.map);
        }
      });
      for (const resource of resources) resource.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
