import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createLocalizer, errorText, messages, preferredLanguage, setupKey, translate } from '../src/renderer/i18n.mjs';

const html = readFileSync(new URL('../src/renderer/index.html', import.meta.url), 'utf8');
const keys = [...html.matchAll(/data-i18n(?:-title|-placeholder)?="([^"]+)"/g)].map(match => match[1]);
for (const key of keys) assert.ok(Object.hasOwn(messages, key), key);
for (const [key, [en, ru]] of Object.entries(messages)) {
  const fields = s => s.match(/[{][a-zA-Z0-9_]+[}]/g)?.sort() || [];
  assert.ok(en?.trim() && ru?.trim(), key);
  assert.deepEqual(fields(en), fields(ru), key);
  assert.doesNotMatch(en, /[а-яё]/i, key);
}
assert.throws(() => translate('en', 'unknown'), /Unknown translation key/);
assert.equal(preferredLanguage('en-GB', 'ru', 'ru'), 'en');
assert.equal(preferredLanguage('', 'ru_RU', 'en'), 'ru');
assert.equal(preferredLanguage(null, null, 'RU-ru'), 'ru');
assert.equal(preferredLanguage('fr', '', 'de'), 'en');
assert.equal(errorText('en', new Error('MediaPipe не отвечает')), 'MediaPipe is not responding.');
assert.equal(errorText('en', 'Ошибка VMT (код 12)'), 'VMT error (code 12)');
assert.match(errorText('ru', { name: 'NotAllowedError' }), /Разрешите доступ/);
assert.equal(setupKey({ steamFound: false, vmtInstalled: false }), 'steamNotFound');
assert.equal(setupKey({ steamVrFound: false }), 'steamVrNotFound');
assert.equal(setupKey({ safeModeEnabled: true, blockedBySafeMode: true }), 'safeMode');
assert.equal(setupKey({ vmtEnabled: false }), 'vmtDisabled');
assert.equal(setupKey({ ready: true }), 'driverReady');

let language = 'en';
const element = { dataset: { i18n: 'preview' } };
const status = { dataset: {} };
const port = {
  dataset: { i18nTitle: 'port', i18nPlaceholder: 'port' },
  hasAttribute: name => name === 'aria-label',
  setAttribute(name, value) { this[name] = value; },
};
const document = {
  documentElement: {},
  querySelectorAll: selector => selector === '[data-i18n]' ? [element, status] : [port],
};
const { write, apply } = createLocalizer(document, () => language);
write(status, 'vmtCheckingError', { error: '<device>' });
apply();
assert.equal(status.textContent, 'Could not check VMT. <device>');
assert.equal(port.title, 'Port');
language = 'ru';
apply();
assert.equal(document.documentElement.lang, 'ru');
assert.equal(element.textContent, 'Предпросмотр до 30 FPS');
assert.equal(port.title, 'Порт');
assert.equal(port['aria-label'], 'Порт');
assert.equal(port.placeholder, 'Порт');
assert.equal(status.textContent, 'Не удалось проверить VMT. <device>');
console.log('TEST_I18N_OK');
