import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlibConstants, gzip } from 'node:zlib';
import QRCode from 'qrcode';
import { defaultMusic, defaultTemplate, greetingSize, limits, photoFrames, templates } from './public/templates/catalog.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const publicDir = join(root, 'public');
const storage = resolve(process.env.DATA_DIR || join(root, 'data'));
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '0.0.0.0';
const publicOrigin = process.env.PUBLIC_BASE_URL ? new URL(process.env.PUBLIC_BASE_URL).origin : '';
const basePath = process.env.BASE_PATH || '';
if (basePath && !/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(basePath)) {
  throw new Error('BASE_PATH must be a path such as /christmas without a trailing slash.');
}
const maxBodyBytes = (limits.photos + limits.backgrounds) * limits.photoBytes + limits.musicBytes + 256 * 1024;
const maxConcurrentPublishes = 2;
const idPattern = '[a-f0-9]{32}';
const validId = new RegExp(`^${idPattern}$`);
const studioPassword = process.env.STUDIO_PASSWORD || '';
const sessionSeconds = 7 * 24 * 60 * 60;
const studioCookie = 'winter_postcard_studio';
if (publicOrigin && !studioPassword) throw new Error('STUDIO_PASSWORD is required with PUBLIC_BASE_URL.');
const lan = Object.entries(networkInterfaces()).flatMap(([name, addresses]) =>
  /virtual|vmware|loopback|docker|tailscale|vethernet/i.test(name) ? [] : addresses
).find(address => address.family === 'IPv4' && !address.internal)?.address;

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm', '.task': 'application/octet-stream', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wav': 'audio/wav', '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.woff2': 'font/woff2',
};

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

function digest(text) { return createHash('sha256').update(text).digest(); }

function signSession(expiry) {
  return createHmac('sha256', studioPassword).update(`winter-postcard/v1/${expiry}`).digest('hex');
}

function isStudioMember(request) {
  if (!studioPassword) return true;
  const cookie = request.headers.cookie?.split(';').map(item => item.trim()).find(item => item.startsWith(`${studioCookie}=`));
  const token = cookie?.slice(studioCookie.length + 1).match(/^(\d{10,13})\.([a-f0-9]{64})$/);
  return Boolean(token && Date.now() < Number(token[1]) && timingSafeEqual(Buffer.from(token[2], 'hex'), Buffer.from(signSession(token[1]), 'hex')));
}

function requireStudio(request) {
  if (!isStudioMember(request)) throw new RequestError(401, '请输入工作室管理口令。');
}

function verifyWriteOrigin(request, origin) {
  const supplied = request.headers.origin;
  if (supplied && (publicOrigin ? supplied !== publicOrigin : new URL(supplied).host !== new URL(origin).host)) {
    throw new RequestError(403, '请从工作室页面操作。');
  }
}

async function studioSession(request, response) {
  if (request.method === 'GET') return json(response, 200, { authorized: isStudioMember(request), protected: Boolean(studioPassword) });
  if (!['POST', 'DELETE'].includes(request.method)) throw new RequestError(405, '此操作不受支持。');
  const signingIn = request.method === 'POST';
  if (signingIn && studioPassword) {
    let body;
    const buffer = await readBody(request, response, 4096, '登录信息过长。');
    try { body = JSON.parse(buffer.toString('utf8')); } catch { throw new RequestError(400, '登录信息格式有误。'); }
    if (typeof body?.password !== 'string' || !timingSafeEqual(digest(body.password), digest(studioPassword))) {
      throw new RequestError(401, '管理口令有误。');
    }
  }
  const expiry = Date.now() + sessionSeconds * 1000;
  const value = signingIn && studioPassword ? `${expiry}.${signSession(expiry)}` : '';
  const secure = (publicOrigin || request.headers.origin || '').startsWith('https:') ? '; Secure' : '';
  response.setHeader('Set-Cookie', `${studioCookie}=${value}; Path=${basePath || '/'}; Max-Age=${value ? sessionSeconds : 0}; HttpOnly; SameSite=Strict${secure}`);
  return json(response, 200, { authorized: signingIn || !studioPassword });
}

async function sendFile(request, response, file, cache = 'no-cache', status = 200) {
  const { size } = await stat(file);
  const range = request.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  const headers = {
    'Content-Type': mime[extname(file)] || 'application/octet-stream',
    'Cache-Control': cache,
    'Accept-Ranges': 'bytes',
  };
  let start = 0;
  let end = size - 1;
  if (range) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(Number(range[2]), end);
    } else if (range[2]) {
      start = Math.max(0, size - Number(range[2]));
    }
    if ((!range[1] && !range[2]) || start > end) {
      response.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end();
      return;
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    status = 206;
  }
  headers['Content-Length'] = end - start + 1;
  response.writeHead(status, headers);
  if (request.method === 'HEAD' || !size) { response.end(); return; }
  const stream = createReadStream(file, { start, end });
  response.once('close', () => stream.destroy());
  stream.on('error', () => response.destroy());
  stream.pipe(response);
}

const visionEncoders = {
  br: input => promisify(brotliCompress)(input, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 } }),
  gzip: promisify(gzip),
};
const compressedVision = new Map();

async function sendVisionAsset(request, response, file) {
  const cache = 'public, max-age=604800';
  response.setHeader('Vary', 'Accept-Encoding');
  const encodingPreferences = new Map(String(request.headers['accept-encoding'] || '').split(',').map(part => {
    const [name, quality] = part.trim().toLowerCase().split(/\s*;\s*q\s*=\s*/);
    return [name, quality === undefined ? 1 : Number(quality)];
  }));
  const encoding = Object.keys(visionEncoders).find(name => (encodingPreferences.get(name) ?? encodingPreferences.get('*') ?? 0) > 0);
  if (!encoding || request.headers.range) {
    response.setHeader('X-Uncompressed-Size', (await stat(file)).size);
    return sendFile(request, response, file, cache);
  }

  const key = `${encoding}:${file}`;
  if (!compressedVision.has(key)) {
    const compressed = readFile(file).then(async bytes => ({ size: bytes.length, body: await visionEncoders[encoding](bytes) }));
    compressedVision.set(key, compressed);
    compressed.catch(() => compressedVision.delete(key));
  }
  const { size, body } = await compressedVision.get(key);
  response.writeHead(200, {
    'Content-Type': mime[extname(file)], 'Content-Encoding': encoding, 'Content-Length': body.length,
    'X-Uncompressed-Size': size, 'Cache-Control': cache,
  });
  response.end(request.method === 'HEAD' ? undefined : body);
}

function shareOrigin(request, origin) {
  if (publicOrigin) return publicOrigin;
  const address = new URL(`http://${request.headers.host}`);
  if (['localhost', '127.0.0.1', '[::1]'].includes(address.hostname) && lan && host === '0.0.0.0') {
    return `http://${lan}:${port}`;
  }
  // Same-origin browsers supply the public scheme even when TLS terminates at a proxy.
  if (request.headers.origin) {
    const caller = new URL(request.headers.origin);
    if (caller.host === address.host && ['http:', 'https:'].includes(caller.protocol)) return caller.origin;
  }
  return origin;
}

async function readBody(request, response, limit, message) {
  const tooLarge = () => new RequestError(413, message);
  if (Number(request.headers['content-length']) > limit) throw tooLarge();
  // Wait until the route's access and size checks have passed before accepting the body.
  if (request.headers.expect) response.writeContinue();
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) throw tooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, bytes);
}

async function uploadForm(request, response) {
  const contentType = request.headers['content-type'] || '';
  if (!contentType.startsWith('multipart/form-data;')) throw new RequestError(415, '请通过制作页上传素材。');
  const body = await readBody(request, response, maxBodyBytes, '素材总大小超出限制。');
  try {
    return await new Response(body, { headers: { 'Content-Type': contentType } }).formData();
  } catch {
    throw new RequestError(400, '上传内容有误，请重试。');
  }
}

function detectExtension(bytes, type) {
  const text = (from, to) => bytes.toString('ascii', from, to);
  if (type === 'photo') {
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return '.jpg';
    if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return '.png';
    if (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP') return '.webp';
    return '';
  }
  if (text(0, 4) === 'RIFF' && text(8, 12) === 'WAVE') return '.wav';
  if (text(0, 4) === 'OggS') return '.ogg';
  if (text(4, 8) === 'ftyp') return '.m4a';
  if (text(0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return '.mp3';
  return '';
}

async function saveUpload(directory, file, type, basename) {
  const isPhoto = type === 'photo';
  if (typeof file === 'string' || !file.size) throw new RequestError(400, '请选择有效素材。');
  if (file.size > (isPhoto ? limits.photoBytes : limits.musicBytes)) {
    throw new RequestError(413, isPhoto ? '每张照片最多 5 MB。' : '音乐文件最多 15 MB。');
  }
  const bytes = Buffer.from(await file.arrayBuffer());
  const extension = detectExtension(bytes, type);
  if (!extension) throw new RequestError(415, isPhoto ? '请使用 JPG、PNG 或 WebP 照片。' : '请使用 MP3、M4A、WAV 或 OGG 音乐。');
  const filename = basename + extension;
  await writeFile(join(directory, filename), bytes);
  return filename;
}

function field(form, key, max) {
  const value = form.get(key) ?? '';
  if (typeof value !== 'string' || value.length > max) throw new RequestError(400, '作品文字超出长度限制。');
  return value.trim();
}

let activePublishes = 0;
const mutations = new Set();

async function readArtwork(id) {
  const file = join(storage, id, 'artwork.json');
  const artwork = JSON.parse(await readFile(file, 'utf8'));
  const createdAt = artwork.createdAt || (await stat(file)).mtime.toISOString();
  return { template: defaultTemplate, greetingSize: greetingSize.default, recipient: '', revision: 1, backgrounds: [], backgroundIndex: null,
    ...artwork, createdAt, updatedAt: artwork.updatedAt || createdAt };
}

function publicArtwork(artwork) {
  const { id, template, version, title, message, greetingSize, photos, music, backgrounds, backgroundIndex, mobileBackgroundIndex } = artwork;
  const background = backgrounds[backgroundIndex]?.url ?? null;
  const mobileBackground = mobileBackgroundIndex === undefined ? background : backgrounds[mobileBackgroundIndex]?.url ?? null;
  return { id, template, version, title, message, greetingSize, photos, music, background, mobileBackground };
}

async function listArtworks() {
  const directories = await readdir(storage, { withFileTypes: true });
  const list = [];
  for (const entry of directories) {
    if (!entry.isDirectory() || !validId.test(entry.name)) continue;
    try {
      const { id, title, template, recipient, revision, updatedAt, backgrounds, backgroundIndex } = await readArtwork(entry.name);
      list.push({ id, title, template, recipient, revision, updatedAt, background: backgrounds[backgroundIndex]?.url ?? null });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  return list.sort((first, second) => second.updatedAt.localeCompare(first.updatedAt));
}

async function shareArtwork(request, origin, id) {
  const shareUrl = `${shareOrigin(request, origin)}${basePath}/v/${id}`;
  const qr = await QRCode.toDataURL(shareUrl, { errorCorrectionLevel: 'M', width: 560, margin: 4 });
  return { id, shareUrl, qr };
}

function parseMedia(form) {
  const empty = { photos: form.getAll('photos').map(() => null), backgrounds: [], backgroundIndex: null };
  if (!form.has('media')) return empty;
  let media;
  try { media = JSON.parse(field(form, 'media', 12 * 1024)); }
  catch { throw new RequestError(400, '素材配置有误。'); }
  const validSelection = index => index === null || (Number.isInteger(index) && index >= 0 && index < media.backgrounds.length);
  if (!Array.isArray(media?.photos) || !Array.isArray(media.backgrounds) || !validSelection(media.backgroundIndex) ||
      (media.mobileBackgroundIndex !== undefined && !validSelection(media.mobileBackgroundIndex))) {
    throw new RequestError(400, '素材配置有误。');
  }
  if (media.photoDetails !== undefined) {
    if (!Array.isArray(media.photoDetails) || media.photoDetails.length !== media.photos.length || media.photos.length > limits.photos) {
      throw new RequestError(400, '照片配置数量与照片不符。');
    }
    media.photoDetails = media.photoDetails.map(detail => {
      if (typeof detail?.frame !== 'string' || !Object.hasOwn(photoFrames, detail.frame) ||
          typeof detail.caption !== 'string' || detail.caption.length > limits.photoCaption) {
        throw new RequestError(400, '请选择有效相框，照片说明最多 120 字。');
      }
      return { frame: detail.frame, caption: detail.caption.trim() };
    });
  }
  return media;
}

async function saveImages(staging, id, references, files, previous, kind) {
  const limit = kind === 'photo' ? limits.photos : limits.backgrounds;
  if (references.length > limit) throw new RequestError(400, `最多上传 ${limit} 张${kind === 'photo' ? '照片' : '背景图'}。`);
  if (references.filter(reference => reference === null).length !== files.length) throw new RequestError(400, '上传素材的数量与配置不符。');
  const items = [];
  let next = 0;
  for (const reference of references) {
    if (reference === null) {
      const filename = await saveUpload(staging, files[next++], 'photo', `${kind}-${randomBytes(8).toString('hex')}`);
      items.push({ url: `/media/${id}/${filename}` });
    } else {
      const stored = previous.find(item => item.url === reference);
      if (!stored || items.some(item => item.url === reference)) throw new RequestError(400, '引用的素材无效。');
      items.push(stored);
    }
  }
  return items;
}

function savedMedia(artwork) {
  return [...artwork.photos, ...artwork.backgrounds, artwork.music].filter(Boolean).map(item => item.url)
    .filter(url => url.startsWith(`/media/${artwork.id}/`));
}

async function publish(request, response, origin, existingId) {
  if (activePublishes >= maxConcurrentPublishes) {
    throw new RequestError(503, '上传繁忙，请稍后重试。');
  }
  const id = existingId || randomBytes(16).toString('hex');
  if (mutations.has(id)) {
    throw new RequestError(409, '作品正在更新，请稍后重试。');
  }
  mutations.add(id);
  activePublishes++;
  let pending;
  let committed = false;
  const moved = [];
  const destination = join(storage, id);
  try {
    const previous = existingId ? await readArtwork(id) : null;
    const form = await uploadForm(request, response);
    if (previous && String(previous.revision) !== field(form, 'revision', 16)) {
      throw new RequestError(409, '作品已在别处更新，请从作品记录重新打开。');
    }
    const template = field(form, 'template', 40);
    if (!Object.hasOwn(templates, template)) throw new RequestError(400, '动画模板不可用。');
    const title = field(form, 'title', 40) || templates[template].title;
    const message = field(form, 'message', 120);
    const rawSize = form.get('greetingSize');
    const size = rawSize === null ? previous?.greetingSize ?? greetingSize.default
      : typeof rawSize === 'string' && /^\d{2,3}$/.test(rawSize) ? Number(rawSize) : NaN;
    if (!Number.isInteger(size) || size < greetingSize.min || size > greetingSize.max || (size - greetingSize.min) % greetingSize.step) {
      throw new RequestError(400, '祝福字号设置无效。');
    }
    const recipient = field(form, 'recipient', 40);
    const media = parseMedia(form);
    const musicMode = field(form, 'musicMode', 12);
    const musicFiles = form.getAll('music');
    const uploadedMusic = musicFiles[0];
    const retainedMusic = previous?.music?.url.startsWith(`/media/${id}/`) ? previous.music : null;
    if (!['none', 'default', 'upload'].includes(musicMode) || musicFiles.length > Number(musicMode === 'upload') ||
        (musicMode === 'upload' && !uploadedMusic && !retainedMusic)) {
      throw new RequestError(400, '请选择背景音乐。');
    }
    const share = await shareArtwork(request, origin, id);
    const staging = join(storage, `.pending-${id}-${randomBytes(5).toString('hex')}`);
    await mkdir(staging);
    pending = staging;
    const images = await saveImages(staging, id, media.photos, form.getAll('photos'), previous?.photos || [], 'photo');
    const photos = images.map((item, index) => ({ ...item, ...media.photoDetails?.[index] }));
    const backgrounds = await saveImages(staging, id, media.backgrounds, form.getAll('backgrounds'), previous?.backgrounds || [], 'background');
    let music = musicMode === 'default' ? defaultMusic : null;
    if (musicMode === 'upload' && uploadedMusic) {
      const filename = await saveUpload(staging, uploadedMusic, 'music', `music-${randomBytes(8).toString('hex')}`);
      music = { name: uploadedMusic.name.slice(0, 150), url: `/media/${id}/${filename}` };
    } else if (musicMode === 'upload') {
      music = retainedMusic;
    }
    const updatedAt = new Date().toISOString();
    const artwork = { id, template, version: templates[template].version, title, message, greetingSize: size, recipient, photos, music, backgrounds,
      backgroundIndex: media.backgroundIndex, mobileBackgroundIndex: media.mobileBackgroundIndex,
      createdAt: previous?.createdAt || updatedAt, updatedAt, revision: (previous?.revision || 0) + 1 };
    const manifestName = 'artwork.json';
    await writeFile(join(staging, manifestName), JSON.stringify(artwork));
    if (previous) {
      for (const name of await readdir(staging)) {
        if (name === manifestName) continue;
        await rename(join(staging, name), join(destination, name));
        moved.push(name);
      }
      await rename(join(staging, manifestName), join(destination, manifestName));
    } else {
      await rename(staging, destination);
      pending = undefined;
    }
    committed = true;
    if (previous) {
      const current = new Set(savedMedia(artwork));
      for (const url of savedMedia(previous)) {
        if (!current.has(url)) await rm(join(destination, url.split('/').at(-1)), { force: true }).catch(error => console.error(error.message));
      }
    }
    json(response, previous ? 200 : 201, { ...share, artwork });
  } finally {
    activePublishes--;
    if (!committed) {
      for (const name of moved) await rm(join(destination, name), { force: true }).catch(error => console.error(error.message));
    }
    if (pending) await rm(pending, { recursive: true, force: true }).catch(error => console.error(error.message));
    mutations.delete(id);
  }
}

async function deleteArtwork(request, response, id) {
  if (mutations.has(id)) throw new RequestError(409, '作品正在更新，请稍后重试。');
  mutations.add(id);
  try {
    const artwork = await readArtwork(id);
    if (request.headers['if-match'] !== `"${artwork.revision}"`) {
      throw new RequestError(409, '作品已在别处更新，请刷新列表后重试。');
    }
    const directory = join(storage, id);
    // Unpublish the manifest first. Active media streams can keep a file open on Windows.
    await rename(join(directory, 'artwork.json'), join(directory, '.removed.json'));
    await rm(directory, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }).catch(error => console.error(error.message));
    json(response, 200, { deleted: true });
  } finally {
    mutations.delete(id);
  }
}

const vendor = [
  [/^\/vendor\/three\/(three\.(?:module|core)\.min\.js)$/, 'three/build'],
  [/^\/vendor\/vision\/(vision_bundle\.mjs|wasm\/vision_wasm_(?:internal|nosimd_internal)\.(?:js|wasm))$/, '@mediapipe/tasks-vision'],
];

async function handle(request, response) {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
  response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' 'unsafe-inline'; connect-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'");
  const origin = new URL(`http://${request.headers.host || 'localhost'}`).origin;
  const url = new URL(request.url, origin);
  if (basePath && url.pathname === basePath) {
    response.writeHead(308, { Location: `${basePath}/${url.search}` }).end();
    return;
  }
  if (!url.pathname.startsWith(`${basePath}/`)) throw new RequestError(404, '页面不存在。');
  const path = url.pathname.slice(basePath.length);
  if (!['GET', 'HEAD'].includes(request.method)) verifyWriteOrigin(request, origin);
  if (path === '/api/studio/session') return studioSession(request, response);
  if (path === '/api/studio/artworks' && request.method === 'GET') {
    requireStudio(request);
    return json(response, 200, await listArtworks());
  }
  const studio = path.match(new RegExp(`^/api/studio/artworks/(${idPattern})(/share)?$`));
  if (studio) {
    requireStudio(request);
    const [, id, share] = studio;
    if (request.method === 'GET') {
      const record = await readArtwork(id);
      return json(response, 200, share ? await shareArtwork(request, origin, id) : record);
    }
    if (!share && request.method === 'PUT') return publish(request, response, origin, id);
    if (!share && request.method === 'DELETE') return deleteArtwork(request, response, id);
    throw new RequestError(405, '此操作不受支持。');
  }
  if (request.method === 'POST' && path === '/api/artworks') {
    requireStudio(request);
    return publish(request, response, origin);
  }
  if (!['GET', 'HEAD'].includes(request.method)) throw new RequestError(405, '此操作不受支持。');

  const artwork = path.match(new RegExp(`^/api/artworks/(${idPattern})$`));
  if (artwork) return json(response, 200, publicArtwork(await readArtwork(artwork[1])));
  const media = path.match(new RegExp(`^/media/(${idPattern})/((?:photo-(?:[1-8]|[a-f0-9]{16})|background-[a-f0-9]{16})\\.(?:jpg|png|webp)|music(?:-[a-f0-9]{16})?\\.(?:mp3|m4a|wav|ogg))$`));
  if (media) {
    const record = await readArtwork(media[1]);
    const visible = publicArtwork(record);
    const allowed = visible.background === path || visible.mobileBackground === path || visible.music?.url === path || visible.photos.some(photo => photo.url === path);
    if (!allowed && !(isStudioMember(request) && record.backgrounds.some(background => background.url === path))) {
      throw new RequestError(404, '这份作品或素材没有找到。');
    }
    return sendFile(request, response, join(storage, media[1], media[2]), 'private, no-cache');
  }
  if (path === '/' || /^\/v\/[^/]+\/?$/.test(path)) {
    const viewer = path !== '/';
    let status = 200;
    if (viewer) {
      const id = path.split('/')[2];
      if (!validId.test(id)) status = 404;
      else {
        try { await stat(join(storage, id, 'artwork.json')); }
        catch (error) { if (error.code !== 'ENOENT') throw error; status = 404; }
      }
    }
    const page = viewer || isStudioMember(request) ? 'index.html' : 'login.html';
    const html = (await readFile(join(publicDir, page), 'utf8'))
      .replace('__BASE_PATH__', basePath)
      .replace('__PAGE_CLASS__', viewer ? 'viewer' : '')
      .replace('__PAGE_TITLE__', viewer ? '专属动画' : '冬日来信 · 动画工作室');
    if (!viewer) response.setHeader('Vary', 'Cookie');
    response.writeHead(status, { 'Content-Type': mime['.html'], 'Cache-Control': viewer ? 'no-cache' : 'private, no-store' });
    response.end(request.method === 'HEAD' ? undefined : html);
    return;
  }
  for (const [pattern, directory] of vendor) {
    const match = path.match(pattern);
    if (!match) continue;
    const file = join(root, 'node_modules', directory, match[1]);
    return extname(file) === '.wasm' ? sendVisionAsset(request, response, file) : sendFile(request, response, file, 'public, max-age=86400');
  }
  if (path === '/assets/hand-landmarker-lite.task' || path === '/assets/hand_landmarker.task') {
    return sendVisionAsset(request, response, join(publicDir, 'assets', path.split('/').at(-1)));
  }
  const file = resolve(publicDir, `.${decodeURIComponent(path)}`);
  if (file.startsWith(publicDir + sep) && Object.hasOwn(mime, extname(file)) && extname(file) !== '.html') {
    if (extname(file) === '.woff2') return sendFile(request, response, file, 'public, max-age=604800');
    return sendFile(request, response, file);
  }
  throw new RequestError(404, '页面不存在。');
}

await mkdir(storage, { recursive: true });
function handleRequest(request, response) {
  handle(request, response).catch(error => {
    if (response.headersSent) { response.destroy(); return; }
    if (!request.complete) response.setHeader('Connection', 'close');
    if (error instanceof RequestError) return json(response, error.status, { error: error.message });
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return json(response, 404, { error: '这份作品或素材没有找到。' });
    if (error instanceof URIError) return json(response, 400, { error: '链接格式有误。' });
    console.error(error.message);
    return json(response, 500, { error: '服务暂时不可用，请重试。' });
  });
}
const server = createServer(handleRequest);
server.on('checkContinue', handleRequest);
server.listen(port, host, () => {
  console.log(`Local:   http://${host === '0.0.0.0' ? 'localhost' : host}:${port}${basePath}/`);
  if (lan && host === '0.0.0.0') console.log(`Network: http://${lan}:${port}${basePath}/`);
  if (publicOrigin) console.log(`Public:  ${publicOrigin}${basePath}/`);
});
