const fireworks = [
  { delay: .08, rise: .76, x: .19, y: .31, tail: .28, size: .18, behind: true, colors: ['#ffb9ab', '#ffe9bb', '#fc7fa8'] },
  { delay: .30, rise: .92, x: .80, y: .24, tail: .69, size: .21, behind: true, colors: ['#df9eff', '#faacc8', '#fceac9'] },
  { delay: .64, rise: .72, x: .72, y: .47, tail: .85, size: .17, behind: false, colors: ['#ffdc96', '#fff3cf', '#ffa6a1'] },
  { delay: 1.04, rise: .85, x: .26, y: .44, tail: .13, size: .21, behind: false, colors: ['#ff85ac', '#ffc7dd', '#fff0db'] },
  { delay: 1.44, rise: .85, x: .52, y: .22, tail: .57, size: .15, behind: true, colors: ['#ffd7be', '#f9a7b9', '#ffebc4'] },
  { delay: 1.76, rise: .63, x: .85, y: .56, tail: .73, size: .13, behind: false, colors: ['#faacd7', '#efb4ff', '#fff1d8'] },
  { delay: 2.45, rise: .83, x: .16, y: .27, tail: .25, size: .20, behind: true, colors: ['#ffb2c7', '#ffe6bc', '#ffa0aa'] },
  { delay: 3.06, rise: .78, x: .75, y: .38, tail: .88, size: .17, behind: false, colors: ['#f7a9e0', '#f6cef9', '#fff0d7'] },
  { delay: 3.76, rise: .88, x: .41, y: .19, tail: .29, size: .19, behind: true, colors: ['#ffd693', '#fff1d6', '#ff9ca6'] },
  { delay: 4.53, rise: .74, x: .23, y: .52, tail: .10, size: .18, behind: false, colors: ['#ff9fbb', '#ffccb8', '#fff0df'] },
  { delay: 5.32, rise: .92, x: .86, y: .25, tail: .77, size: .21, behind: true, colors: ['#d9aaff', '#f4b5e2', '#fbe9c4'] },
  { delay: 6.14, rise: .78, x: .73, y: .55, tail: .80, size: .16, behind: false, colors: ['#ffdca0', '#ffe9bf', '#ffa8bc'] },
  { delay: 7.15, rise: .95, x: .25, y: .29, tail: .17, size: .24, behind: true, colors: ['#f9b0df', '#ffddba', '#fff4e1'] },
  { delay: 8.47, rise: .98, x: .69, y: .31, tail: .77, size: .25, behind: false, colors: ['#ffafcd', '#ffe5ad', '#fff3df'] },
];

const burstDuration = 2.65;
const fireworksEnd = Math.max(...fireworks.map(cue => cue.delay + cue.rise + burstDuration));
const blessingAppears = .88;
const blessingFades = blessingAppears + .78 + 2;
const blessingFadeDuration = 1.65;
const clamp = value => Math.max(0, Math.min(1, value));
const ease = value => 1 - (1 - clamp(value)) ** 3;

function makeLayer(container, position) {
  const canvas = document.createElement('canvas');
  canvas.className = `heart-effects heart-effects-${position}`;
  canvas.setAttribute('aria-hidden', 'true');
  container.append(canvas);
  return { canvas, context: canvas.getContext('2d') };
}

function makeSparks(cue) {
  const count = Math.round(54 + cue.size * 180);
  return Array.from({ length: count }, (_, index) => {
    const angle = index / count * Math.PI * 2 + Math.random() * .16;
    const reach = .26 + .74 * Math.sqrt(Math.random());
    return { x: Math.cos(angle) * reach, y: Math.sin(angle) * reach,
      twinkle: Math.random() * 12, brightness: .38 + Math.random() * .62 };
  });
}

function paintRocket(context, cue, elapsed, width, height) {
  const scale = Math.min(width, height);
  function position(age) {
    const heightProgress = clamp(age / cue.rise);
    const rise = 1 - (1 - heightProgress) ** 1.55;
    return { x: (cue.tail + (cue.x - cue.tail) * rise) * width,
      y: (1.03 + (cue.y - 1.03) * rise) * height };
  }

  context.strokeStyle = cue.colors[0];
  for (let index = 11; index > 0; index--) {
    const tail = elapsed - index * .027;
    if (tail < 0) continue;
    const from = position(tail);
    const to = position(tail + .027);
    context.globalAlpha = (1 - index / 12) * .85;
    context.lineWidth = (1 - index / 16) * Math.max(1.3, scale / 265);
    context.beginPath();
    context.moveTo(from.x, from.y);
    context.lineTo(to.x, to.y);
    context.stroke();
  }
  const head = position(elapsed);
  context.globalAlpha = .95;
  context.fillStyle = '#fff0d6';
  context.beginPath();
  context.arc(head.x, head.y, Math.max(2, scale / 171), 0, Math.PI * 2);
  context.fill();
}

function paintBurst(context, cue, sparks, elapsed, width, height) {
  const radius = Math.min(width, height) * cue.size;
  const x = cue.x * width;
  const y = cue.y * height;
  const progress = clamp(elapsed / burstDuration);
  const visible = (1 - progress) ** 1.55;
  const travel = (1 - Math.exp(-elapsed * 2.35)) * radius;
  const previousTime = Math.max(0, elapsed - .12);
  const tail = (1 - Math.exp(-previousTime * 2.35)) * radius;
  const gravity = elapsed ** 2 * radius * .10;
  const tailGravity = previousTime ** 2 * radius * .10;
  if (elapsed < .23) {
    const halo = context.createRadialGradient(x, y, 0, x, y, radius * .46);
    halo.addColorStop(0, cue.colors[1] + 'c9');
    halo.addColorStop(1, cue.colors[0] + '00');
    context.globalAlpha = (1 - elapsed / .23) * .63;
    context.fillStyle = halo;
    context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  }

  sparks.forEach((spark, index) => {
    const px = x + spark.x * travel;
    const py = y + spark.y * travel + gravity;
    const brightness = spark.brightness * (.68 + .32 * Math.sin(elapsed * 18 + spark.twinkle) ** 2);
    const color = cue.colors[index % cue.colors.length];
    context.globalAlpha = visible * brightness * .73;
    context.strokeStyle = color;
    context.lineWidth = index % 5 ? .9 : 1.45;
    context.beginPath();
    context.moveTo(x + spark.x * tail, y + spark.y * tail + tailGravity);
    context.lineTo(px, py);
    context.stroke();
    context.globalAlpha = Math.min(1, visible * brightness * 1.18);
    context.fillStyle = color;
    const size = index % 5 ? 1.5 : 2.65;
    context.fillRect(px - size / 2, py - size / 2, size, size);
  });
}

function greetingDots(mask, stage, words) {
  const box = stage.getBoundingClientRect();
  const textBox = words[0].parentElement.getBoundingClientRect();
  const x = textBox.left - box.left;
  const y = textBox.top - box.top;
  mask.width = Math.max(1, Math.ceil(textBox.width));
  mask.height = Math.max(1, Math.ceil(textBox.height));
  const ink = mask.getContext('2d', { willReadFrequently: true });
  if (!ink) return [];
  const range = document.createRange();
  ink.fillStyle = '#fff';
  ink.textBaseline = 'middle';
  for (const word of words) {
    const text = word.firstChild;
    if (word.hidden || !text) continue;
    const font = getComputedStyle(word);
    ink.font = `${font.fontStyle} ${font.fontWeight} ${font.fontSize} ${font.fontFamily}`;
    let offset = 0;
    for (const character of text.textContent) {
      range.setStart(text, offset);
      offset += character.length;
      if (!character.trim()) continue;
      range.setEnd(text, offset);
      const rect = range.getBoundingClientRect();
      ink.fillText(character, rect.left - textBox.left, rect.top - textBox.top + rect.height / 2);
    }
  }

  const { width, height } = mask;
  const pixels = ink.getImageData(0, 0, width, height).data;
  const dots = [];
  const step = Math.max(3, Math.ceil(Math.sqrt(width * height / 3700)));
  for (let py = 1; py < height; py += step) {
    for (let px = 1; px < width; px += step) {
      if (pixels[(py * width + px) * 4 + 3] < 95 || Math.random() > .70) continue;
      dots.push({ x: x + px, y: y + py, drift: (Math.random() - .5) * .38,
        rise: .04 + Math.random() * .24, delay: Math.random() * .55, phase: Math.random() * 6.28, size: .65 + Math.random() * 1.25 });
    }
  }
  return dots;
}

function paintGreeting(context, dots, elapsed, scale, fade) {
  for (const dot of dots) {
    const age = elapsed - .36 - dot.delay;
    if (age < 0) continue;
    const settling = 1 - ease(age / .98);
    const twinkle = .55 + .45 * Math.sin(age * 10 + dot.phase);
    const opacity = age < 1.2 ? Math.min(1, age * 4) : Math.max(.12, 1 - (age - 1.2) * .36);
    if (opacity <= .12 && twinkle < .92) continue;
    const x = dot.x + dot.drift * scale * settling;
    const y = dot.y + dot.rise * scale * settling;
    context.globalAlpha = twinkle * opacity * fade;
    context.fillStyle = dot.delay > .28 ? '#fff2d7' : '#ffacd2';
    context.fillRect(x, y, dot.size, dot.size);
  }
}

export function mountHeartCelebration(container, reduced) {
  const stage = container.parentElement;
  if (!stage?.querySelector) return undefined;
  const words = [stage.querySelector('#greeting-title'), stage.querySelector('#greeting-message')];
  const layers = reduced ? [] : [makeLayer(container, 'back'), makeLayer(container, 'front')];
  const sparks = reduced ? [] : fireworks.map(makeSparks);
  const mask = document.createElement('canvas');
  let width = 0;
  let height = 0;
  let wasPainted = false;
  let textKey;
  let dots = [];
  let lastPhase;
  let blessing = 'hidden';
  const invalidateText = () => { textKey = undefined; };
  document.fonts?.addEventListener('loadingdone', invalidateText);

  return {
    resize(w, h, ratio) {
      width = w;
      height = h;
      for (const { canvas, context } of layers) {
        canvas.width = Math.round(w * ratio);
        canvas.height = Math.round(h * ratio);
        context?.setTransform(ratio, 0, 0, ratio, 0, 0);
      }
      invalidateText();
    },
    draw(phase, elapsed) {
      if (phase !== lastPhase) {
        stage.dataset.heartPhase = lastPhase = phase;
        if (phase !== 'formed') invalidateText();
      }
      const fade = 1 - ease((elapsed - blessingFades) / blessingFadeDuration);
      let nextBlessing = 'hidden';
      if (phase === 'formed') {
        if (reduced && elapsed < 2) nextBlessing = 'visible';
        else if (!reduced && elapsed >= blessingAppears && fade > 0) nextBlessing = elapsed < blessingFades ? 'visible' : 'fading';
      }
      if (blessing !== nextBlessing) {
        blessing = nextBlessing;
        stage.toggleAttribute('data-heart-revealed', blessing !== 'hidden');
        stage.toggleAttribute('data-heart-blessing-fading', blessing === 'fading');
      }
      if (reduced || !width || !height) return;
      const paint = phase === 'formed' && elapsed < fireworksEnd;
      if (paint || wasPainted) {
        for (const { context } of layers) context?.clearRect(0, 0, width, height);
      }
      wasPainted = paint;
      if (!paint) return;

      fireworks.forEach((cue, index) => {
        const age = elapsed - cue.delay;
        if (age < 0 || age > cue.rise + burstDuration) return;
        const context = layers[cue.behind ? 0 : 1].context;
        if (!context) return;
        context.globalCompositeOperation = 'lighter';
        if (age < cue.rise) paintRocket(context, cue, age, width, height);
        else paintBurst(context, cue, sparks[index], age - cue.rise, width, height);
      });
      const foreground = layers[1].context;
      if (elapsed < .36 || fade <= 0 || !foreground || !words.every(Boolean)) return;
      const nextText = [stage.style.getPropertyValue('--greeting-scale'), ...words.map(word => word.textContent)].join('\n');
      if (nextText !== textKey) {
        textKey = nextText;
        dots = greetingDots(mask, stage, words);
      }
      foreground.globalCompositeOperation = 'lighter';
      paintGreeting(foreground, dots, elapsed, Math.min(width, height), fade);
    },
    dispose() {
      document.fonts?.removeEventListener('loadingdone', invalidateText);
      for (const { canvas } of layers) canvas.remove();
      delete stage.dataset.heartPhase;
      stage.removeAttribute('data-heart-revealed');
      stage.removeAttribute('data-heart-blessing-fading');
    },
  };
}
