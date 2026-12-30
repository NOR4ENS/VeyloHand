const fields = ['accent', 'accent2', 'bg', 'panel', 'ink', 'secondary', 'palm', 'tile', 'leftHand', 'rightHand'];
const presets = {
  dark:   ['#5fe2ce', '#99b9ff', '#0b111a', '#141d29', '#eef5fd', '#acbccd', '#5fe2ce', '#102431'],
  light:  ['#006f65', '#4758a6', '#edf2f5', '#ffffff', '#142634', '#526777', '#006f65', '#ebfffb'],
  forest: ['#b5e883', '#77d8c0', '#0b1715', '#142722', '#f1f8ea', '#b2c8b8', '#b5e883', '#143425'],
  gray:   ['#dfdfdf', '#b8b8b8', '#171717', '#242424', '#f7f7f7', '#c4c4c4', '#dfdfdf', '#303030'],
};
export function hex(value) {
  const match = typeof value === 'string' && /^#?([a-f0-9]{6})$/i.exec(value.trim());
  return match ? '#' + match[1].toLowerCase() : null;
}
export function palette(raw) {
  const base = typeof raw?.base === 'string' && Object.hasOwn(presets, raw.base) ? raw.base : 'dark';
  const result = { base, linked: raw?.linked !== false };
  const defaults = [...presets[base], '#ffc850', '#50ff78'];
  fields.forEach((key, i) => { result[key] = hex(raw?.[key]) || defaults[i]; });
  if (result.linked) result.palm = result.accent;
  return result;
}

function luminance(color) {
  const [r, g, b] = color.slice(1).match(/../g).map(pair => {
    const x = parseInt(pair, 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}
function contrast(a, b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export function lowContrast(p) {
  return [p.ink, p.secondary, p.accent, p.accent2].some(c => contrast(c, p.panel) < 3 || contrast(c, p.bg) < 3)
    || contrast(p.palm, p.tile) < 2;
}

export function variables(p) {
  const light = luminance(p.panel) > 0.35;
  const mix = (a, b, percent) => 'color-mix(in srgb, ' + a + ' ' + percent + '%, ' + b + ')';
  return {
    bg: p.bg, panel: p.panel, ink: p.ink, secondary: p.secondary, accent: p.accent, accent2: p.accent2,
    'accent-ink': luminance(p.accent) > 0.179 ? '#000000' : '#ffffff',
    line: mix(p.ink, p.panel, 14), 'strong-line': mix(p.ink, p.panel, 35),
    field: mix(p.bg, p.panel, 65), raised: mix(p.ink, p.panel, 7),
    stage: mix(p.bg, '#000', 83), 'stage-ink': p.ink, 'stage-accent': p.accent2,
    warn: light ? '#805000' : '#ffd18c', danger: light ? '#a6273f' : '#ffb2ad',
  };
}

const keys = Object.keys(variables(palette()));
export function paint(root, theme, colors) {
  root.dataset.theme = theme;
  if (theme === 'custom') {
    for (const [key, value] of Object.entries(variables(colors))) root.style.setProperty('--' + key, value);
    root.style.colorScheme = luminance(colors.panel) > 0.35 ? 'light' : 'dark';
  } else {
    for (const key of keys) root.style.removeProperty('--' + key);
    root.style.removeProperty('color-scheme');
  }
}

export function iconUrl(source, colors) {
  const svg = source.replaceAll('"#fff"', '"' + colors.palm + '"').replaceAll('"#000"', '"' + colors.tile + '"');
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
