import { palette, hex, lowContrast, iconUrl } from './palette.mjs';

export function initColorEditor({ document, settings, source, resolvedTheme, preview, commit, write }) {
  const byId = id => document.getElementById(id);
  const dialog = byId('colorDialog');
  const base = byId('colorBase');
  const save = byId('saveColors');
  const controls = new Map();
  let draft, link;
  const make = (tag, parent, cls) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    parent.append(node);
    return node;
  };

  function update(skip) {
    if (draft.linked) draft.palm = draft.accent;
    base.value = draft.base;
    link.checked = draft.linked;
    for (const [key, { picker, code }] of controls) {
      const locked = key === 'palm' && draft.linked;
      picker.disabled = code.disabled = locked;
      if (picker.value !== draft[key]) picker.value = draft[key];
      if (locked || (skip !== code && code.getAttribute('aria-invalid') !== 'true')) {
        code.value = draft[key].toUpperCase();
        code.removeAttribute('aria-invalid');
      }
    }
    const invalid = !!dialog.querySelector('[aria-invalid="true"]');
    save.disabled = invalid;
    const hint = byId('paletteHint');
    const message = invalid ? 'colorError' : lowContrast(draft) ? 'lowContrast' : 'colorHint';
    hint.classList.toggle('attention', message !== 'colorHint');
    write(hint, message);
    for (const key of ['panel', 'ink', 'secondary', 'accent', 'accent2', 'leftHand', 'rightHand']) {
      dialog.style.setProperty('--sample-' + key, draft[key]);
    }
    byId('paletteIcon').src = iconUrl(source, draft);
    preview('custom', draft);
  }
  function use(value) {
    draft = palette(value);
    for (const { code } of controls.values()) code.removeAttribute('aria-invalid');
    update();
  }
  for (const [name, keys] of [
    ['interfaceColors', ['accent', 'accent2', 'bg', 'panel', 'ink', 'secondary']],
    ['iconColors', ['palm', 'tile']],
    ['handColors', ['leftHand', 'rightHand']],
  ]) {
    const group = make('section', byId('colorGroups'), 'color-group');
    const header = make('div', group, 'color-heading');
    write(make('h3', header), name);
    if (name === 'iconColors') {
      const label = make('label', header, 'link-color');
      link = make('input', label);
      link.type = 'checkbox';
      link.id = 'linkIcon';
      write(make('span', label), 'matchAccent');
      link.addEventListener('change', () => { draft.linked = link.checked; update(); });
    }
    const grid = make('div', group, 'color-grid');
    for (const key of keys) {
      const row = make('div', grid, 'color-field');
      const label = make('label', row);
      label.id = 'label-' + key;
      label.htmlFor = 'pick-' + key;
      write(label, key);
      const picker = make('input', row);
      picker.id = label.htmlFor;
      picker.type = 'color';
      const code = make('input', row);
      code.type = 'text';
      code.id = 'hex-' + key;
      code.setAttribute('aria-labelledby', label.id);
      code.setAttribute('aria-describedby', 'paletteHint');
      code.autocomplete = 'off';
      code.spellcheck = false;
      controls.set(key, { picker, code });
      picker.addEventListener('input', () => {
        draft[key] = picker.value;
        code.removeAttribute('aria-invalid');
        update();
      });
      code.addEventListener('focus', () => code.select());
      code.addEventListener('input', () => {
        const value = hex(code.value);
        code.setAttribute('aria-invalid', String(!value));
        if (value) draft[key] = value;
        update(code);
      });
      code.addEventListener('blur', () => {
        if (hex(code.value)) code.value = draft[key].toUpperCase();
      });
    }
  }
  function open() {
    if (dialog.open) return;
    const start = settings.theme === 'custom' ? settings.colors : { base: resolvedTheme() };
    use(start);
    dialog.showModal();
    dialog.querySelector('.palette-body').scrollTop = 0;
  }
  function cancel() {
    dialog.close();
    preview(settings.theme, settings.colors);
  }
  byId('editColors').addEventListener('click', open);
  base.addEventListener('change', () => use({ base: base.value }));
  byId('resetColors').addEventListener('click', () => use({ base: draft.base }));
  byId('closeColors').addEventListener('click', cancel);
  byId('cancelColors').addEventListener('click', cancel);
  dialog.addEventListener('cancel', event => { event.preventDefault(); cancel(); });
  save.addEventListener('click', () => {
    if (save.disabled) return;
    dialog.close();
    commit(palette(draft));
  });
  return { open, get editing() { return dialog.open; } };
}
