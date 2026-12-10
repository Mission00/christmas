const paths = {
  sparkles: '<path d="M10 3l1.9 5.1L17 10l-5.1 1.9L10 17l-1.9-5.1L3 10l5.1-1.9L10 3ZM19 12l1.1 2.9L23 16l-2.9 1.1L19 20l-1.1-2.9L15 16l2.9-1.1L19 12ZM18 3v4m-2-2h4"/>',
  snowflake: '<path d="M12 2v20M4 7l16 10M4 17 20 7M9 4l3 3 3-3M9 20l3-3 3 3M4 10l4-.6L7 5m13 9-4 .6 1 4.4M4 14l4 .6L7 19m13-9-4-.6L17 5"/>',
  eye: '<path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="2.5"/>',
  monitor: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
  tree: '<path d="m12 2 5 6h-2l5 6h-3l4 5H3l4-5H4l5-6H7l5-6ZM12 19v3"/>',
  heart: '<path d="M12 20.5 4.7 13a5.2 5.2 0 0 1 7.3-7.4l.1.1a5.2 5.2 0 0 1 7.2 7.3Z"/>',
  edit: '<path d="M12 20h9M16.4 4.6l3 3M4 20l4-.8 12-12a2.1 2.1 0 0 0-3-3l-12 12L4 20Z"/>',
  images: '<rect x="6" y="3" width="15" height="15" rx="2"/><path d="M18 21H5a2 2 0 0 1-2-2V7m3 8 4-4 3 3 2-2 6 5"/><circle cx="15.5" cy="7.5" r="1"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3"/>',
  music: '<path d="M9 18V5l12-2v13M9 9l12-2"/><ellipse cx="6" cy="18" rx="3" ry="2.5"/><ellipse cx="18" cy="16" rx="3" ry="2.5"/>',
  play: '<path d="m8 5 12 7-12 7V5Z"/>',
  pause: '<path d="M9 5v14m6-14v14"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  history: '<path d="M3 11a9 9 0 1 1 2.7 7M3 5v6h6m3-4v5l3 2"/>',
  qr: '<rect x="3" y="3" width="6" height="6" rx=".5"/><rect x="15" y="3" width="6" height="6" rx=".5"/><rect x="3" y="15" width="6" height="6" rx=".5"/><path d="M13 13h4v4h4m-8 4v-4m8 4h-4m4-8v1m-9-5v1m-3 2H7m-4 0h1"/>',
  hand: '<path d="M7 11V6a1.5 1.5 0 0 1 3 0v4-6a1.5 1.5 0 0 1 3 0v6-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-7 7h-1c-3 0-5-3-7-6a1.6 1.6 0 0 1 2.5-2l2 2"/>',
  'volume-off': '<path d="M11 5 6 9H3v6h3l5 4V5Zm5 4 5 6m0-6-5 6"/>',
  'volume-on': '<path d="M11 5 6 9H3v6h3l5 4V5Zm4 4a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
};

export function setIcon(element, name = element.dataset.icon) {
  element.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name]}</svg>`;
}
