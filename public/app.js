import { defaultMusic, defaultPhotoFrame, defaultTemplate, greetingSize, limits, photoFrames, templates } from './templates/catalog.js';
import { preloadGestureResources, startGestures } from './gestures.js';
import { setIcon } from './icons.js';
import { connectStudio } from './studio.js';

const $ = id => document.getElementById(id);
document.querySelectorAll('[data-icon]').forEach(element => setIcon(element));

const loaders = {
  'christmas-tree': () => import('./templates/christmas-tree.js'),
  'particle-heart': () => import('./templates/particle-heart.js'),
};
const base = new URL(document.baseURI);
const route = location.pathname.slice(base.pathname.length);
const viewing = route.startsWith('v/');
const assetUrl = path => new URL(path.replace(/^\//, ''), base).href;
const studioPath = 'api/studio/artworks';
const studioRequest = viewing ? null : connectStudio(assetUrl);
const audio = new Audio();
audio.loop = true;
audio.preload = 'none';
audio.volume = .7;
let template = defaultTemplate;
let photos = [];
let backgrounds = [];
let selectedBackground = null;
let mobileBackground;
let backgroundDevice = 'desktop';
let customMusic = null;
let music = null;
let scene;
let sceneTemplate;
let sceneRun = 0;
let scattered = false;
let toastTimeout;
let controlsTimeout;
let stopCamera;
let cameraStartup;
let openingCamera;
let cameraRun = 0;
let cameraPhotoOpen = false;
let publishing = false;
let processingImages = false;
let preview = false;
let activeArtwork = null;
let dirty = false;
let historyBusy = false;

function toast(message) {
  const output = $('toast');
  output.textContent = message;
  output.hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { output.hidden = true; }, 4400);
}

function buttonState(button, pressed, text, icon) {
  button.setAttribute('aria-pressed', String(pressed));
  button.setAttribute('aria-label', text);
  button.title = text;
  if (icon) setIcon(button.querySelector('[data-icon]'), icon);
}

function renderGreetingSize(size = greetingSize.default) {
  $('stage').style.setProperty('--greeting-scale', String(size / greetingSize.default));
  if (!viewing) {
    const label = `${size}%`;
    $('greeting-size-value').value = label;
    $('greeting-size').setAttribute('aria-valuetext', label);
  }
}

function renderGreeting(title, message, size) {
  $('greeting-title').textContent = title;
  $('greeting-message').textContent = message;
  $('greeting-message').hidden = !message;
  renderGreetingSize(size);
}

function currentArtwork() {
  return { template, title: $('title').value.trim() || templates[template].title, message: $('message').value.trim(),
    greetingSize: $('greeting-size').valueAsNumber, recipient: $('recipient').value.trim() };
}

function updateGreeting() {
  const { title, message, greetingSize: size } = currentArtwork();
  renderGreeting(title, message, size);
}

function renderTemplate() {
  const { name, icon, title, startsScattered } = templates[template];
  $('stage').dataset.template = template;
  $('stage-template-name').textContent = name;
  setIcon($('stage-meta').querySelector('[data-icon]'), icon);
  $('title').placeholder = title;
  $('scatter').toggleAttribute('data-primary', Boolean(startsScattered));
  for (const choice of $('template-options').querySelectorAll('input')) choice.checked = choice.value === template;
  setScatter(scattered);
  enableSceneKeyboard(viewing || preview);
  renderStageHint();
}

async function renderScene() {
  const run = ++sceneRun;
  const requested = template;
  if (scene && sceneTemplate === requested) return;
  scene?.dispose();
  scene = sceneTemplate = undefined;
  cameraPhotoOpen = false;
  const container = $('scene');
  container.replaceChildren();
  try {
    const animation = await loaders[requested]();
    if (run !== sceneRun) return;
    scene = animation.mount(container, $('ornaments'), tapScene);
    sceneTemplate = requested;
    scene.setScatter(scattered);
    scene.setPhotos(photos, showPhoto);
  } catch {
    if (run !== sceneRun) return;
    scene?.dispose();
    scene = sceneTemplate = undefined;
    const fallback = document.createElement('div');
    fallback.className = 'scene-fallback';
    fallback.textContent = '动画暂时无法渲染';
    container.replaceChildren(fallback);
  }
}

function renderStageHint() {
  $('stage-hint').textContent = templates[template].startsScattered ? '握拳或点击聚合按钮，聚成爱心'
    : photos.length ? '拖动旋转 · 点击照片查看' : '拖动旋转 · 点击场景散开粒子';
}

function renderPhotos() {
  cameraPhotoOpen = false;
  renderStageHint();
  if (sceneTemplate === template) scene?.setPhotos(photos, showPhoto);
  if (viewing) return;
  $('photo-count').textContent = `${photos.length} / ${limits.photos}`;
  $('photo-list').hidden = !photos.length;
  $('photo-drop').hidden = photos.length >= limits.photos;
  const thumbs = photos.map((item, index) => {
    const node = document.createElement('div');
    node.className = 'photo-item';
    const thumbnail = document.createElement('div');
    thumbnail.className = 'photo-thumbnail';
    const thumb = document.createElement('button');
    thumb.className = 'photo-thumb';
    thumb.type = 'button';
    thumb.setAttribute('aria-label', `预览第 ${index + 1} 张照片`);
    thumb.dataset.frame = item.frame || defaultPhotoFrame;
    const image = new Image();
    image.src = item.url;
    image.alt = '';
    thumb.append(image);
    thumb.onclick = () => showPhoto(index);
    const remove = removeImageButton(`删除第 ${index + 1} 张照片`, () => {
      photos = photos.filter(photo => photo !== item);
      releaseLocal(item);
      renderPhotos();
    });
    thumbnail.append(thumb, remove);

    const details = document.createElement('div');
    details.className = 'photo-details';
    const frameLabel = document.createElement('label');
    frameLabel.htmlFor = `photo-frame-${index}`;
    frameLabel.textContent = '相框';
    const frame = document.createElement('select');
    frame.id = frameLabel.htmlFor;
    frame.setAttribute('aria-label', `第 ${index + 1} 张照片的相框`);
    for (const [value, label] of Object.entries(photoFrames)) frame.add(new Option(label, value));
    frame.value = thumb.dataset.frame;
    frame.onchange = () => {
      item.frame = thumb.dataset.frame = frame.value;
      dirty = true;
    };
    const caption = document.createElement('textarea');
    caption.rows = 2;
    caption.maxLength = limits.photoCaption;
    caption.placeholder = '照片说明（选填）';
    caption.setAttribute('aria-label', `第 ${index + 1} 张照片的说明`);
    caption.value = item.caption || '';
    caption.oninput = () => { item.caption = caption.value; dirty = true; };
    details.append(frameLabel, frame, caption);
    node.append(thumbnail, details);
    return node;
  });
  $('photo-list').replaceChildren(...thumbs);
}

function releaseLocal(item) {
  if (item?.file) URL.revokeObjectURL(item.url);
}

function removeImageButton(label, remove) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'icon-button remove-photo';
  button.setAttribute('aria-label', label);
  const icon = document.createElement('span');
  icon.dataset.icon = 'x';
  setIcon(icon);
  button.append(icon);
  button.onclick = () => { dirty = true; remove(); };
  return button;
}

function setBackground(desktop, mobile = desktop) {
  const image = url => url ? `url(${JSON.stringify(assetUrl(url))})` : 'var(--artwork-background)';
  $('stage').style.setProperty('--stage-desktop-background', image(desktop));
  $('stage').style.setProperty('--stage-mobile-background', image(mobile));
}

function backgroundThumbnail(url, artworkTemplate) {
  const thumbnail = document.createElement(url ? 'img' : 'div');
  if (url) {
    thumbnail.src = assetUrl(url);
    thumbnail.alt = '';
  } else {
    thumbnail.className = 'background-swatch';
    thumbnail.dataset.template = artworkTemplate;
    thumbnail.setAttribute('aria-hidden', 'true');
  }
  return thumbnail;
}

function selectBackground(item, device) {
  if (device === 'mobile') mobileBackground = item;
  else selectedBackground = item;
}

function renderBackgrounds() {
  const isMobile = backgroundDevice === 'mobile';
  const selected = isMobile ? mobileBackground : selectedBackground;
  const displayed = selected === undefined ? selectedBackground : selected;
  setBackground(displayed?.url);
  $('stage').dataset.backgroundPreview = backgroundDevice;
  $('background-mobile').setAttribute('aria-pressed', String(isMobile));
  $('background-desktop').setAttribute('aria-pressed', String(!isMobile));
  $('background-count').textContent = `${backgrounds.length} / ${limits.backgrounds}`;
  $('background-upload').hidden = backgrounds.length >= limits.backgrounds;
  const choices = [{ item: null, name: '默认背景' }, ...backgrounds.map((item, index) => ({ item, name: `背景 ${index + 1}` }))];
  if (isMobile) choices.unshift({ item: undefined, name: '同电脑端' });
  const options = choices.map(({ item, name }, index) => {
    const node = document.createElement('div');
    node.className = 'background-item';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'background-thumb';
    button.setAttribute('aria-pressed', String(selected === item));
    const image = backgroundThumbnail((item === undefined ? selectedBackground : item)?.url, template);
    const label = document.createElement('span');
    label.textContent = name;
    button.append(image, label);
    button.onclick = () => {
      if (item === selected) return;
      dirty = true;
      selectBackground(item, backgroundDevice);
      renderBackgrounds();
      $('background-list').querySelectorAll('.background-thumb')[index]?.focus();
    };
    node.append(button);
    if (item) node.append(removeImageButton(`删除${name}`, () => {
      backgrounds = backgrounds.filter(background => background !== item);
      if (selectedBackground === item) selectedBackground = null;
      if (mobileBackground === item) mobileBackground = undefined;
      releaseLocal(item);
      renderBackgrounds();
    }));
    return node;
  });
  $('background-list').replaceChildren(...options);
}

function showPhoto(index) {
  const photo = photos[index];
  if (!photo) return;
  $('photo-paper').dataset.frame = photo.frame || defaultPhotoFrame;
  $('photo-large').src = photo.url;
  $('photo-large').alt = `第 ${index + 1} 张照片`;
  const caption = $('photo-caption');
  caption.textContent = photo.caption?.trim() || '';
  caption.hidden = !caption.textContent;
  if (!$('photo-dialog').open) $('photo-dialog').showModal();
}

async function preparePhoto(file, maxEdge) {
  if (!/\.(jpe?g|png|webp)$/i.test(file.name) || file.size > limits.photoBytes) {
    throw new Error('请选择 5 MB 以内的 JPG、PNG 或 WebP 照片。');
  }
  const image = new Image();
  const original = URL.createObjectURL(file);
  image.src = original;
  try {
    await image.decode();
    const scale = Math.min(1, maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    context.fillStyle = '#131d16';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .9));
    if (!blob) throw new Error('照片无法处理。');
    return { file: blob, url: URL.createObjectURL(blob) };
  } finally {
    URL.revokeObjectURL(original);
  }
}

async function addImages(files, kind) {
  if (processingImages || publishing || !files.length) return;
  const isBackground = kind === 'backgrounds';
  const device = backgroundDevice;
  const items = isBackground ? backgrounds : photos;
  const limit = limits[kind];
  const label = isBackground ? '背景图' : '照片';
  processingImages = true;
  for (const id of ['publish', 'photo-drop', 'background-upload']) $(id).disabled = true;
  try {
    const remaining = limit - items.length;
    const added = [];
    const messages = new Set();
    if (files.length > remaining) messages.add(`最多上传 ${limit} 张${label}。`);
    for (const file of [...files].slice(0, remaining)) {
      try { added.push(await preparePhoto(file, isBackground ? 1920 : 1600)); }
      catch { messages.add(`部分${label}无法读取，请检查格式和大小。`); }
    }
    if (added.length) {
      dirty = true;
      if (isBackground) {
        backgrounds.push(...added);
        selectBackground(added[0], device);
        renderBackgrounds();
      } else {
        photos.push(...added);
        renderPhotos();
      }
    }
    if (messages.size) toast([...messages].join(' '));
  } finally {
    processingImages = false;
    for (const id of ['publish', 'photo-drop', 'background-upload']) $(id).disabled = false;
  }
}

function setMusic(item) {
  if (music?.url !== item?.url) {
    audio.pause();
    if (item) audio.src = assetUrl(item.url);
    else audio.removeAttribute('src');
    audio.load();
  }
  music = item;
  $('sound').hidden = !item;
  $('music-preview').disabled = !item;
  renderAudio();
}

function selectMusic() {
  const mode = $('music-mode').value;
  $('music-upload').hidden = $('music-help').hidden = mode !== 'upload';
  $('music-filename').textContent = customMusic?.name || '上传音乐';
  setMusic(mode === 'default' ? defaultMusic : mode === 'upload' ? customMusic : null);
}

function renderAudio() {
  const playing = !audio.paused;
  buttonState($('sound'), playing, playing ? '暂停音乐' : '播放音乐', playing ? 'volume-on' : 'volume-off');
  buttonState($('music-preview'), playing, playing ? '暂停试听' : '试听音乐', playing ? 'pause' : 'play');
}

async function toggleAudio() {
  if (!music) return;
  if (!audio.paused) { audio.pause(); return; }
  try { await audio.play(); }
  catch { toast('音乐无法播放，请检查音频格式或重新尝试。'); }
}

function setScatter(value) {
  if (scattered !== value) cameraPhotoOpen = false;
  scattered = value;
  scene?.setScatter(value);
  buttonState($('scatter'), value, value ? `聚合成${templates[template].subject}` : '散开粒子');
}

function revealSceneControls() {
  if (!viewing && !preview) return;
  $('stage').setAttribute('data-show-controls', '');
  clearTimeout(controlsTimeout);
  controlsTimeout = setTimeout(() => $('stage').removeAttribute('data-show-controls'), 5000);
}

function tapScene() {
  if (!viewing && !preview) return;
  if (!cameraPhotoOpen) setScatter(!scattered);
  revealSceneControls();
}

function enableSceneKeyboard(enabled) {
  const stage = $('stage');
  if (enabled) {
    stage.tabIndex = 0;
    stage.setAttribute('aria-label', `${templates[template].name}动画，按回车切换粒子聚散`);
  } else {
    stage.removeAttribute('tabindex');
    stage.removeAttribute('aria-label');
  }
}

function closeCamera() {
  cameraRun++;
  cameraStartup?.abort();
  cameraStartup = undefined;
  stopCamera?.();
  stopCamera = undefined;
  openingCamera?.getTracks().forEach(track => track.stop());
  openingCamera = undefined;
  cameraPhotoOpen = false;
  scene?.releasePhoto();
  scene?.setPalmPose(null);
  $('camera-panel').hidden = true;
  buttonState($('gesture'), false, '开启手势');
  $('gesture').disabled = false;
}

async function toggleCamera() {
  if (stopCamera || cameraStartup) { closeCamera(); return; }
  if (!isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    toast('当前页面无法访问摄像头，请用系统浏览器打开 HTTPS 作品链接。');
    return;
  }
  const run = ++cameraRun;
  const startup = new AbortController();
  cameraStartup = startup;
  buttonState($('gesture'), true, '取消启动手势');
  $('camera-panel').hidden = false;
  const status = $('camera-status');
  status.textContent = '等待摄像头权限…';
  let stream;
  let previousWrist;
  let wristYaw = 0;
  let wristPitch = 0;

  function turnWithWrist(wrist) {
    if (!wrist) {
      if (previousWrist) scene?.setPalmPose(null);
      previousWrist = undefined;
      return;
    }
    if (previousWrist) {
      const yawStep = wrist.yaw - previousWrist.yaw;
      const pitchStep = wrist.pitch - previousWrist.pitch;
      if (Math.abs(yawStep) < .55) wristYaw += yawStep * .9;
      if (Math.abs(pitchStep) < .55) wristPitch = Math.max(-.54, Math.min(.54, wristPitch + pitchStep * .75));
    } else {
      wristYaw = wristPitch = 0;
    }
    scene?.setPalmPose({ reanchor: !previousWrist, yaw: wristYaw, pitch: wristPitch });
    previousWrist = wrist;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 } }, audio: false });
    if (run !== cameraRun) { stream.getTracks().forEach(track => track.stop()); return; }
    openingCamera = stream;
    const stop = await startGestures({
      stream,
      video: $('camera-video'),
      signal: startup.signal,
      onStatus(message) { if (run === cameraRun) status.textContent = message; },
      onFrame({ tracking, pinching, pinch, command, wrist }) {
        const dialogOpen = $('photo-dialog').open;
        const canInteract = tracking && !dialogOpen;
        if (!canInteract || pinch === 'end') {
          if (cameraPhotoOpen) scene?.releasePhoto();
          cameraPhotoOpen = false;
        } else if (pinch === 'start') {
          cameraPhotoOpen = Boolean(scene?.holdNextPhoto());
        } else if (command && !cameraPhotoOpen) {
          setScatter(command === 'open');
        }
        turnWithWrist(canInteract && !cameraPhotoOpen && scattered ? wrist : null);

        let message = photos.length ? '张手散开 · 握拳聚合 · 捏合看照片' : '张手散开 · 握拳聚合';
        if (!tracking) message = '请把手放入画面';
        else if (cameraPhotoOpen) message = '松手收回照片';
        else if (pinching && !photos.length) message = '当前作品没有照片';
        if (status.textContent !== message) status.textContent = message;
      },
      onError(message) { closeCamera(); toast(message); },
    });
    if (run !== cameraRun) { stop(); return; }
    openingCamera = undefined;
    stopCamera = stop;
    buttonState($('gesture'), true, '关闭手势');
    status.textContent = '请把手放入画面';
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    if (run !== cameraRun) return;
    closeCamera();
    const cameraErrors = {
      NotAllowedError: '摄像头权限被拒绝，请在浏览器的网站权限中允许后再试。',
      NotFoundError: '没有检测到摄像头。',
      NotReadableError: '摄像头可能被其他应用占用，请关闭后重试。',
    };
    toast(cameraErrors[error.name] || (stream ? error.message : '摄像头无法开启，请检查设备及浏览器权限。'));
  } finally {
    if (run === cameraRun) cameraStartup = undefined;
  }
}

function showShare(share) {
  $('qr-image').src = share.qr;
  $('share-url').value = share.shareUrl;
  $('open-link').href = share.shareUrl;
  $('download-qr').href = share.qr;
  $('share-hint').textContent = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/.test(new URL(share.shareUrl).hostname)
    ? '请让手机和电脑接入同一个网络，再扫码打开。' : '用手机扫码打开这份专属动画。';
  $('share-dialog').showModal();
}

async function publish(event) {
  event.preventDefault();
  if (publishing || processingImages || historyBusy) return;
  const settings = currentArtwork();
  const musicMode = $('music-mode').value;
  if (musicMode === 'upload' && !customMusic) { toast('请先选择要上传的音乐。'); return; }
  const existing = activeArtwork;
  const body = new FormData();
  for (const [key, value] of Object.entries(settings)) body.set(key, value);
  body.set('musicMode', musicMode);
  if (existing) body.set('revision', String(existing.revision));
  function attach(items, key) {
    return items.map((item, index) => {
      if (!item.file) return item.reference;
      body.append(key, item.file, `${key}-${index + 1}.jpg`);
      return null;
    });
  }
  body.set('media', JSON.stringify({
    photos: attach(photos, 'photos'), backgrounds: attach(backgrounds, 'backgrounds'),
    photoDetails: photos.map(({ frame, caption }) => ({ frame: frame || defaultPhotoFrame, caption: caption?.trim() || '' })),
    backgroundIndex: selectedBackground ? backgrounds.indexOf(selectedBackground) : null,
    mobileBackgroundIndex: mobileBackground ? backgrounds.indexOf(mobileBackground) : mobileBackground,
  }));
  if (musicMode === 'upload' && customMusic.file) body.append('music', customMusic.file, customMusic.name);
  publishing = true;
  $('publish').disabled = true;
  $('editor-form').inert = true;
  $('publish-label').textContent = existing ? '正在保存…' : '正在生成二维码…';
  try {
    const path = existing ? `${studioPath}/${existing.id}` : 'api/artworks';
    const result = existing && !dirty
      ? await studioRequest(`${path}/share`)
      : await studioRequest(path, { method: existing ? 'PUT' : 'POST', body });
    if (!result) return;
    if (result.artwork) openArtwork(result.artwork);
    showShare(result);
  } catch (error) {
    toast(error.message === 'Failed to fetch' ? '网络连接失败，请稍后重试。' : error.message);
  } finally {
    publishing = false;
    $('editor-form').inert = false;
    $('publish').disabled = false;
    renderPublishLabel();
  }
}

function storedItem(item) { return { ...item, reference: item.url, url: assetUrl(item.url) }; }

function renderPublishLabel() {
  $('publish-label').textContent = activeArtwork ? '保存修改并查看二维码' : '生成分享二维码';
  $('settings-title').textContent = activeArtwork ? '编辑已发布作品' : '个性化设置';
}

function openArtwork(artwork = null) {
  const released = [...photos, ...backgrounds, customMusic];
  activeArtwork = artwork;
  const artworkTemplate = artwork?.template || defaultTemplate;
  if (template !== artworkTemplate) scattered = Boolean(templates[artworkTemplate].startsScattered);
  template = artworkTemplate;
  photos = (artwork?.photos || []).map(storedItem);
  backgrounds = (artwork?.backgrounds || []).map(storedItem);
  selectedBackground = backgrounds[artwork?.backgroundIndex] || null;
  mobileBackground = artwork?.mobileBackgroundIndex === undefined ? undefined : backgrounds[artwork.mobileBackgroundIndex] || null;
  customMusic = artwork?.music && artwork.music.url !== defaultMusic.url ? storedItem(artwork.music) : null;
  $('title').value = artwork?.title || templates[template].title;
  $('message').value = artwork?.message || '';
  $('greeting-size').value = artwork?.greetingSize ?? greetingSize.default;
  $('recipient').value = artwork?.recipient || '';
  $('music-mode').value = artwork && !artwork.music ? 'none' : customMusic ? 'upload' : 'default';
  renderTemplate();
  updateGreeting();
  renderPhotos();
  renderBackgrounds();
  void renderScene();
  selectMusic();
  renderPublishLabel();
  released.forEach(releaseLocal);
  dirty = false;
}

function canSwitchArtwork() {
  return !publishing && !processingImages && (!dirty || window.confirm('当前修改还没有保存。确定切换作品吗？'));
}

function newArtwork() {
  if (historyBusy || !canSwitchArtwork()) return;
  if ($('history-dialog').open) $('history-dialog').close();
  openArtwork();
  $('title').focus();
}

function historyButton(label, action, destructive = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.className = destructive ? 'button delete-work' : 'button';
  button.onclick = action;
  return button;
}

const timestamp = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

function renderHistory(items) {
  $('history-status').textContent = items.length ? '' : '还没有保存的作品。';
  const rows = items.map(item => {
    const row = document.createElement('li');
    row.className = 'history-item';
    const image = backgroundThumbnail(item.background, item.template);
    image.classList.add('history-cover');
    if (item.background) image.loading = 'lazy';
    const info = document.createElement('div');
    info.className = 'history-info';
    const title = document.createElement('strong');
    title.textContent = item.title;
    const note = document.createElement('small');
    note.textContent = [templates[item.template]?.name, item.recipient && `收件人 ${item.recipient}`, timestamp.format(new Date(item.updatedAt))].filter(Boolean).join(' · ');
    info.append(title, note);
    const actions = document.createElement('div');
    actions.className = 'history-actions';
    actions.append(historyButton('编辑', () => editFromHistory(item)), historyButton('二维码', () => shareFromHistory(item)),
      historyButton('删除', () => deleteFromHistory(item), true));
    row.append(image, info, actions);
    return row;
  });
  $('history-list').replaceChildren(...rows);
}

async function historyAction(action) {
  if (historyBusy || publishing || processingImages) return;
  historyBusy = true;
  try { await action(); }
  catch (error) {
    const message = error.message === 'Failed to fetch' ? '网络连接失败，请重试。' : error.message;
    if ($('history-dialog').open) $('history-status').textContent = message;
    else toast(message);
  } finally { historyBusy = false; }
}

async function loadHistory() {
  const items = await studioRequest(studioPath);
  if (!items) return;
  renderHistory(items);
  if (!$('history-dialog').open) $('history-dialog').showModal();
}

function editFromHistory(item) {
  if (historyBusy || !canSwitchArtwork()) return;
  return historyAction(async () => {
    const work = await studioRequest(`${studioPath}/${item.id}`);
    if (!work) return;
    $('history-dialog').close();
    openArtwork(work);
    $('title').focus();
  });
}

function shareFromHistory(item) {
  return historyAction(async () => {
    const result = await studioRequest(`${studioPath}/${item.id}/share`);
    if (result) showShare(result);
  });
}

function deleteFromHistory(item) {
  if (historyBusy || publishing || processingImages || !window.confirm(`删除「${item.title}」？删除后此作品的二维码将无法打开。`)) return;
  return historyAction(async () => {
    const result = await studioRequest(`${studioPath}/${item.id}`, { method: 'DELETE', headers: { 'If-Match': `"${item.revision}"` } });
    if (!result) return;
    if (activeArtwork?.id === item.id) openArtwork();
    await loadHistory();
    $('history-status').textContent = '作品已删除。';
  });
}

async function copyLink() {
  const input = $('share-url');
  try {
    if (navigator.clipboard && isSecureContext) await navigator.clipboard.writeText(input.value);
    else {
      input.select();
      if (!document.execCommand('copy')) throw new Error('复制不可用');
    }
    $('share-hint').textContent = '分享链接已复制。';
  } catch {
    input.select();
    $('share-hint').textContent = '请长按或手动复制已选中的链接。';
  }
}

function showPreview(value) {
  preview = value;
  document.body.classList.toggle('viewer', preview);
  document.body.classList.toggle('previewing', preview);
  $('back-to-edit').hidden = !preview;
  enableSceneKeyboard(preview);
  $('stage').removeAttribute('data-show-controls');
  clearTimeout(controlsTimeout);
  setScatter(Boolean(templates[template].startsScattered));
  window.scrollTo(0, 0);
}

function bindTemplateChoices() {
  for (const [id, artwork] of Object.entries(templates)) {
    const card = document.createElement('label');
    card.className = 'template-choice';
    card.dataset.template = id;
    const choice = document.createElement('input');
    choice.type = 'radio';
    choice.name = 'template';
    choice.value = id;
    const icon = document.createElement('span');
    icon.className = 'template-icon';
    setIcon(icon, artwork.icon);
    card.append(choice, icon, document.createTextNode(artwork.name));
    $('template-options').append(card);
    choice.onchange = () => {
      const title = $('title');
      if (title.value.trim() === templates[template].title) title.value = artwork.title;
      template = id;
      scattered = Boolean(artwork.startsScattered);
      dirty = true;
      renderTemplate();
      updateGreeting();
      renderBackgrounds();
      void renderScene();
    };
  }
}

function bindEditor() {
  bindTemplateChoices();
  const sizeControl = $('greeting-size');
  Object.assign(sizeControl, { min: greetingSize.min, max: greetingSize.max, step: greetingSize.step });
  sizeControl.addEventListener('input', () => {
    dirty = true;
    renderGreetingSize(sizeControl.valueAsNumber);
  });
  for (const id of ['title', 'message', 'recipient']) $(id).addEventListener('input', () => { dirty = true; updateGreeting(); });
  $('new-work').onclick = $('history-new').onclick = newArtwork;
  $('open-history').onclick = () => historyAction(loadHistory);
  $('studio-logout').onclick = () => historyAction(async () => {
    await studioRequest('api/studio/session', { method: 'DELETE' });
    window.location.replace(base.href);
  });
  fetch(assetUrl('api/studio/session')).then(response => response.json()).then(session => {
    $('studio-logout').hidden = !session.protected;
  }).catch(() => {});
  $('preview-button').onclick = () => showPreview(true);
  $('back-to-edit').onclick = () => showPreview(false);
  $('photo-drop').onclick = () => $('photos').click();
  $('photos').onchange = event => {
    const files = [...event.currentTarget.files];
    event.currentTarget.value = '';
    void addImages(files, 'photos');
  };
  $('background-upload').onclick = () => $('background-input').click();
  for (const device of ['desktop', 'mobile']) {
    $(`background-${device}`).onclick = () => { backgroundDevice = device; renderBackgrounds(); };
  }
  $('background-input').onchange = event => {
    const files = [...event.currentTarget.files];
    event.currentTarget.value = '';
    void addImages(files, 'backgrounds');
  };
  for (const event of ['dragover', 'dragleave', 'drop']) {
    $('photo-drop').addEventListener(event, interaction => {
      interaction.preventDefault();
      $('photo-drop').classList.toggle('dragging', event === 'dragover');
      if (event === 'drop') void addImages(interaction.dataTransfer.files, 'photos');
    });
  }
  $('music-mode').onchange = () => { dirty = true; selectMusic(); };
  $('music-upload').onclick = () => $('music-file').click();
  $('music-file').onchange = event => {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    if (!/\.(mp3|m4a|wav|ogg)$/i.test(file.name) || !file.size || file.size > limits.musicBytes) {
      toast('请选择 15 MB 以内的 MP3、M4A、WAV 或 OGG 文件。');
      return;
    }
    const previous = customMusic;
    customMusic = { file, name: file.name, url: URL.createObjectURL(file) };
    dirty = true;
    selectMusic();
    releaseLocal(previous);
  };
  $('editor-form').onsubmit = publish;
  $('music-preview').onclick = toggleAudio;
  $('copy-link').onclick = copyLink;
  openArtwork();
}

async function loadViewer() {
  const id = route.split('/')[1];
  const response = await fetch(assetUrl(`api/artworks/${encodeURIComponent(id)}`));
  if (!response.ok) throw new Error(response.status === 404 ? '这份冬日来信没有找到' : '暂时无法打开这份冬日来信');
  const artwork = await response.json();
  if (!Object.hasOwn(loaders, artwork.template)) throw new Error('这个动画模板暂时无法加载');
  template = artwork.template;
  scattered = Boolean(templates[template].startsScattered);
  renderTemplate();
  document.title = artwork.title;
  renderGreeting(artwork.title, artwork.message, artwork.greetingSize);
  photos = artwork.photos.map(storedItem);
  setBackground(artwork.background, artwork.mobileBackground);
  setMusic(artwork.music);
}

for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => $(button.dataset.close).close();
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('click', event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
  });
}
$('scatter').onclick = () => { if (!cameraPhotoOpen) setScatter(!scattered); };
$('stage').addEventListener('keydown', event => {
  if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    tapScene();
  }
});
$('stage-footer').addEventListener('click', revealSceneControls);
$('gesture').onclick = toggleCamera;
$('sound').onclick = toggleAudio;
audio.addEventListener('play', renderAudio);
audio.addEventListener('pause', renderAudio);
window.addEventListener('pagehide', () => { closeCamera(); audio.pause(); });

function warmGestureResources() { void preloadGestureResources().catch(() => {}); }
if (document.readyState === 'complete') warmGestureResources();
else window.addEventListener('load', warmGestureResources, { once: true });

try {
  if (viewing) {
    await loadViewer();
    renderPhotos();
    await renderScene();
  } else bindEditor();
} catch (error) {
  document.body.classList.add('failed');
  $('error-title').textContent = error.message === 'Failed to fetch' ? '暂时无法打开这份冬日来信' : error.message;
  $('error-page').hidden = false;
}
