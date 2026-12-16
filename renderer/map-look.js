// What both views of a map share: icons, a colour per floor, and where each box sits. Same rows in 2D and 3D, so switching
// between them never loses your place.
export const ICONS = {
  plane: '<path d="m21 3-9.5 18-2.5-8L2 9.5z"/><path d="M21 3 9 13"/>', chat: '<path d="M21 12a8 8 0 0 1-8 8H4l2-3a8 8 0 1 1 15-5Z"/>', inbox: '<path d="M3 13h5l2 3h4l2-3h5"/><path d="M5 5h14l2 8v6H3v-6z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2 19 19M5 19l2.8-2.8M16.2 7.8 19 5"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.300l-1 1"/><path d="M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1"/>', bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.500 7.500 2.500 7.500h-17S6 15 6 9M10 20a2 2 0 0 0 4 0"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', spark: '<path d="M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z"/>', card: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/>',
  tap: '<path d="M9 11V5a2 2 0 0 1 4 0v5l5 1.500a2 2 0 0 1 1.500 2.300L18 21h-7l-5-6a1.700 1.700 0 0 1 2.600-2.100z"/>', form: '<rect x="4" y="3" width="16" height="18" rx="3"/><path d="M8 8h8M8 12h8M8 16h4"/>', plug: '<path d="M9 2v6M15 2v6M6 8h12v3a6 6 0 0 1-12 0zM12 17v5"/>',
  data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.700 3.600 3 8 3s8-1.300 8-3V5M4 12c0 1.700 3.600 3 8 3s8-1.300 8-3"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m4 7 8 6 8-6"/>', book: '<path d="M4 5a2 2 0 0 1 2-2h14v18H6a2 2 0 0 1-2-2zM4 18a2 2 0 0 1 2-2h14"/>', key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3"/>', shield: '<path d="M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  gauge: '<path d="M4 18a9 9 0 1 1 16 0"/><path d="m12 14 4-5"/>', check: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>', stop: '<circle cx="12" cy="12" r="9"/><path d="M9 9h6v6H9z"/>', brain: '<rect x="5" y="7" width="14" height="12" rx="4"/><path d="M12 7V3M9 12v2M15 12v2M2 12v3M22 12v3"/>',
  tool: '<path d="M14.500 6a4 4 0 0 1 5-1l-3 3 .5 2 2 .5 3-3a4 4 0 0 1-6 5L9 20a2.100 2.100 0 0 1-3-3z"/>', loop: '<path d="M20 11a8 8 0 0 0-14-4L3 10M4 13a8 8 0 0 0 14 4l3-3M3 4v6h6M21 20v-6h-6"/>', pin: '<path d="M12 22s7-6.500 7-12a7 7 0 0 0-14 0c0 5.500 7 12 7 12z"/><circle cx="12" cy="10" r="2.500"/>', box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
};
export const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.box}</svg>`;
const DARK = ['#7cc4ff', '#b49cff', '#f0c36b', '#f19ac7', '#6fd7a8', '#f5a66b'], LIGHT = ['#1f7ac4', '#7a5ad8', '#a8710c', '#c43c86', '#1a8a5b', '#c06a1d'];
export const light = () => matchMedia('(prefers-color-scheme: light)').matches;
export const floorColor = i => (light() ? LIGHT : DARK)[i % DARK.length];

// Wide maps for big projects, so the building never gets much taller than the window.
const perRow = map => Math.max(4, Math.min(8, Math.ceil(Math.sqrt(map.nodes.length * 0.75))));
// Rows on one shared set of columns, so the gaps between boxes line up and lines can run through them.
export function rows(map) {
  const spots = new Map(), floors = [], PER_ROW = perRow(map);
  let top = 0;
  map.floors.forEach((f, floor) => {
    const nodes = map.nodes.filter(n => n.floor === f.id), count = Math.max(1, Math.ceil(nodes.length / PER_ROW)), size = Math.ceil(nodes.length / count);
    floors.push({ id: f.id, name: f.name, does: f.does, first: top, count });
    nodes.forEach((n, i) => {
      const row = Math.floor(i / size), inRow = Math.min(size, nodes.length - row * size);
      spots.set(n.id, { col: (i % size) + Math.floor((PER_ROW - inRow) / 2), row: top + row, floor });
    });
    top += count;
  });
  return { spots, floors, cols: PER_ROW, total: top };
}
