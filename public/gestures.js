const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const digits = [[5, 6, 8], [9, 10, 12], [13, 14, 16], [17, 18, 20]];
const shapeDelay = 190;
const trackingGrace = 260;
const maxSampleGap = 160;

function handPose(hand) {
  const [wrist] = hand;
  const palm = Math.max(.001, distance(wrist, hand[9]), distance(hand[5], hand[17]));
  const fingers = digits.map(([base, joint, tip]) => {
    const length = Math.max(.001, distance(hand[base], hand[joint]) + distance(hand[joint], hand[tip]));
    const straightness = distance(hand[base], hand[tip]) / length;
    const reach = distance(wrist, hand[tip]) / Math.max(.001, distance(wrist, hand[joint]));
    return { extended: straightness > .84 && reach > 1.08, curled: straightness < .81 && reach < 1.04 };
  });
  const index = fingers[0];
  const extended = fingers.filter(finger => finger.extended).length;
  const curled = fingers.filter(finger => finger.curled).length;
  const fist = index.curled && curled >= 3 && extended === 0;
  const gap = distance(hand[4], hand[8]) / palm;
  const open = gap > .46 && extended >= 3 && curled === 0;
  return { shape: open ? 'open' : fist ? 'fist' : '', gap, indexCurled: index.curled };
}

function wristPose(points) {
  const across = [points[5].x - points[17].x, points[5].y - points[17].y, points[5].z - points[17].z];
  const along = [points[9].x - points[0].x, points[9].y - points[0].y, points[9].z - points[0].z];
  const [nx, ny, nz] = [across[1] * along[2] - across[2] * along[1], across[2] * along[0] - across[0] * along[2],
    across[0] * along[1] - across[1] * along[0]];
  const facing = Math.abs(nz) > Math.hypot(nx, ny, nz) * .28;
  const side = Math.sign(nz);
  return facing ? { yaw: -Math.atan2(nx * side, Math.abs(nz)), pitch: Math.atan2(ny * side, Math.abs(nz)) } : null;
}

function confirmGesture(delay) {
  let candidate = '';
  let since = 0;
  let last = -Infinity;
  return (gesture, now) => {
    if (gesture !== candidate || now - last > maxSampleGap) {
      candidate = gesture;
      since = now;
    }
    last = now;
    return Boolean(gesture) && now - since >= delay;
  };
}

export function createGestureTracker() {
  const confirmShape = confirmGesture(shapeDelay);
  const confirmPinch = confirmGesture(55);
  const confirmNeutral = confirmGesture(110);
  let lastHand = -Infinity;
  let lastShape = '';
  let recognized = false;
  let reacquiring = false;
  let pinching = false;
  let ignoreShapeUntil = -Infinity;

  return (hand, world, now, resetTracking = false) => {
    if (resetTracking || !hand) {
      confirmPinch('', now);
      confirmShape('', now);
      confirmNeutral('', now);
      if (!resetTracking && now - lastHand < trackingGrace) return { tracking: true, pinching };
      const pinch = pinching ? 'end' : undefined;
      pinching = false;
      lastHand = -Infinity;
      lastShape = '';
      ignoreShapeUntil = -Infinity;
      reacquiring = recognized;
      return { tracking: false, pinch };
    }
    lastHand = now;

    const points = world || hand;
    const { shape, gap, indexCurled } = handPose(points);
    const closing = shape !== 'fist' && gap < (indexCurled ? .22 : .33);
    const pinchPose = pinching ? (gap >= .49 ? 'released' : '') : (closing ? 'closed' : '');
    let pinch;
    if (confirmPinch(pinchPose, now)) {
      pinching = !pinching;
      pinch = pinching ? 'start' : 'end';
      if (pinch === 'end') {
        lastShape = shape;
        ignoreShapeUntil = now + 140;
      }
    }

    // A palm opened to release the photo must not also switch the tree shape.
    const releasing = now < ignoreShapeUntil;
    if (releasing && !lastShape) lastShape = shape;
    const shapeBlocked = pinching || closing || releasing;
    const ready = confirmShape(shapeBlocked ? '' : shape, now);
    if (confirmNeutral(!shapeBlocked && !shape ? 'neutral' : '', now)) lastShape = '';
    let command;
    if (ready && (shape !== lastShape || reacquiring)) {
      if (!reacquiring) command = shape;
      lastShape = shape;
      recognized = true;
      reacquiring = false;
    }
    return { tracking: true, pinching, pinch, command, wrist: ready && shape === 'open' ? wristPose(points) : null };
  };
}

async function waitFor(promise, signal, milliseconds, timeoutMessage) {
  let timeout;
  let cancel;
  const interrupted = new Promise((resolve, reject) => {
    cancel = () => reject(signal.reason);
    timeout = setTimeout(() => reject(new Error(timeoutMessage)), milliseconds);
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  });
  try { return await Promise.race([promise, interrupted]); }
  finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
  }
}

async function downloadBytes(url, signal, progress) {
  let response;
  try { response = await fetch(url, { signal }); }
  catch (error) { throw new Error('无法下载手势资源，请检查网络后重试。', { cause: error }); }
  if (!response.ok) throw new Error(`手势资源下载失败（${response.status}），请重新开启手势。`);
  const expected = Number(response.headers.get('X-Uncompressed-Size'));
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    progress(bytes.length, bytes.length);
    return bytes;
  }
  const reader = response.body.getReader();
  const destination = Number.isSafeInteger(expected) && expected > 0 && expected <= 32 * 1024 ** 2
    ? new Uint8Array(expected) : null;
  const chunks = [];
  let size = 0;
  progress(0, expected);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (destination && size + value.length <= destination.length) destination.set(value, size);
      else if (destination) throw new Error('Unexpected size while reading the gesture asset.');
      else chunks.push(value);
      size += value.length;
      progress(size, expected);
    }
  } catch (error) {
    throw new Error('下载手势资源时连接中断，请重新开启手势。', { cause: error });
  } finally { reader.releaseLock(); }
  if (destination && size !== expected) throw new Error('手势资源下载不完整，请重新开启手势。');
  if (destination) return destination;
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  progress(size, size);
  return result;
}

let resourceDownload;
let resourceStatus = '';
const resourceListeners = new Set();

export function preloadGestureResources() {
  if (!resourceDownload) {
    const download = new AbortController();
    resourceDownload = downloadGestureResources(download.signal, message => {
      resourceStatus = message;
      for (const listener of resourceListeners) listener(message);
    }).catch(error => {
      resourceDownload = undefined;
      throw error;
    }).finally(() => {
      resourceStatus = '';
      download.abort();
    });
  }
  return resourceDownload;
}

async function downloadGestureResources(signal, onStatus) {
  const url = path => new URL(path, document.baseURI).href;
  onStatus('正在加载手势程序…');
  const vision = await waitFor(import(url('vendor/vision/vision_bundle.mjs')).catch(error => {
    throw new Error('手势程序加载失败，请检查网络后重试。', { cause: error });
  }), signal, 15000, '手势程序加载超时，请重新开启手势。');
  const files = await waitFor(vision.FilesetResolver.forVisionTasks(url('vendor/vision/wasm')), signal, 10000, '手势引擎检测超时，请使用手机系统浏览器重试。');
  const sizes = [{ received: 0, total: 0 }, { received: 0, total: 0 }];
  let lastStatus;
  function report(index, received, total) {
    sizes[index] = { received, total };
    const loaded = sizes[0].received + sizes[1].received;
    const progress = sizes.every(item => item.total > 0)
      ? `${Math.min(100, Math.floor(100 * loaded / (sizes[0].total + sizes[1].total)))}%`
      : `${(loaded / 1024 ** 2).toFixed(1)} MB`;
    const status = `正在下载手势资源 · ${progress}`;
    if (!signal.aborted && status !== lastStatus) onStatus(status);
    lastStatus = status;
  }
  onStatus('正在下载手势资源…');
  const [wasm, model] = await waitFor(Promise.all([
    downloadBytes(files.wasmBinaryPath, signal, (received, total) => report(0, received, total)),
    downloadBytes(url('assets/hand-landmarker-lite.task'), signal, (received, total) => report(1, received, total)),
    downloadBytes(files.wasmLoaderPath, signal, () => {}),
  ]), signal, 90000, '下载手势资源超时，请检查网络后重试。');
  return { vision, files, wasm, model };
}

async function loadHandLandmarker(signal, onStatus) {
  const download = preloadGestureResources();
  resourceListeners.add(onStatus);
  let resources;
  try {
    if (resourceStatus) onStatus(resourceStatus);
    resources = await waitFor(download, signal, 120000, '下载手势资源超时，请检查网络后重试。');
  } finally {
    resourceListeners.delete(onStatus);
  }

  onStatus('正在启动手势识别…');
  const { vision, files, wasm, model } = resources;
  const binaryUrl = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }));
  try {
    const initialization = vision.HandLandmarker.createFromOptions({ ...files, wasmBinaryPath: binaryUrl }, {
      baseOptions: { modelAssetBuffer: model, delegate: 'CPU' }, canvas: document.createElement('canvas'),
      runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: .45, minHandPresenceConfidence: .45,
    }).then(task => {
      if (!signal.aborted) return task;
      task.close();
      throw signal.reason;
    }).catch(error => {
      if (signal.aborted) throw signal.reason;
      throw new Error('手势引擎无法启动，请用手机系统浏览器打开链接后重试。', { cause: error });
    });
    return await waitFor(initialization, signal, 20000, '手势引擎启动超时，请关闭手势后重试。');
  } finally { URL.revokeObjectURL(binaryUrl); }
}

export async function startGestures({ stream, video, signal, onStatus, onFrame, onError }) {
  video.muted = true;
  video.playsInline = true;
  const lifecycle = new AbortController();
  video.srcObject = stream;
  let landmarker;
  let frame = 0;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    lifecycle.abort();
    signal.removeEventListener('abort', stop);
    cancelAnimationFrame(frame);
    for (const track of stream.getTracks()) {
      track.removeEventListener('ended', cameraEnded);
      track.stop();
    }
    if (video.srcObject === stream) {
      video.pause();
      video.srcObject = null;
    }
    try { landmarker?.close(); } catch { /* A lost graphics context can already be closed. */ }
  };
  function cameraEnded() {
    stop();
    onError('摄像头已断开，请重新开启。');
  }
  if (signal.aborted) {
    stop();
    throw signal.reason;
  }
  signal.addEventListener('abort', stop, { once: true });
  for (const track of stream.getVideoTracks()) track.addEventListener('ended', cameraEnded, { once: true });

  try {
    onStatus('正在打开摄像头画面…');
    await Promise.all([
      waitFor(video.play().catch(error => {
        throw new Error('摄像头画面无法播放，请重新开启手势。', { cause: error });
      }), lifecycle.signal, 12000, '摄像头没有返回画面，请重新开启手势。'),
      loadHandLandmarker(lifecycle.signal, onStatus).then(task => {
        if (stopped) { task.close(); throw lifecycle.signal.reason; }
        landmarker = task;
      }),
    ]);
  } catch (error) {
    stop();
    throw error;
  }

  let lastFrame = -1;
  let lastTime = 0;
  let lastVideo = 0;
  const trackGesture = createGestureTracker();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    onFrame(trackGesture(undefined, undefined, performance.now(), true));
  }, { signal: lifecycle.signal });
  function detect(timestamp) {
    frame = requestAnimationFrame(detect);
    if (document.hidden || timestamp - lastTime < 54) return;
    lastTime = timestamp;
    try {
      if (video.readyState < 2 || video.currentTime === lastFrame) {
        if (timestamp - lastVideo >= trackingGrace) onFrame(trackGesture(undefined, undefined, timestamp));
        return;
      }
      lastFrame = video.currentTime;
      lastVideo = timestamp;
      const result = landmarker.detectForVideo(video, timestamp);
      onFrame(trackGesture(result.landmarks[0], result.worldLandmarks?.[0], timestamp));
    } catch {
      stop();
      onError('手势识别中断，请重新开启。');
    }
  }
  frame = requestAnimationFrame(detect);
  return stop;
}
