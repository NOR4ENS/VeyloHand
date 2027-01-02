(() => {
  const $ = (selector) => document.querySelector(selector);
  const translations = [...document.querySelectorAll('[data-ru]')].map((el) => [el, el.textContent]);
  const languages = document.querySelectorAll('.langs button');
  const repo = 'https://github.com/NOR4ENS/VeyloHand';
  let preview = 'pose';
  const previews = document.querySelectorAll('[data-preview]');
  function showPreview() {
    const lang = document.documentElement.lang;
    const ru = lang === 'ru';
    const image = $('.preview img');
    const src = 'docs/site/' + preview + '-' + lang + '.png';
    if (image.getAttribute('src') !== src) $('.preview a').href = image.src = src;
    image.alt = preview === 'pose'
      ? (ru ? 'Вид в VR в VeyloHand 1.6.3 на демоданных' : 'VeyloHand 1.6.3 VR view with sample data')
      : (ru ? 'Настройка цветов в VeyloHand 1.6.3' : 'VeyloHand 1.6.3 color editor');
    for (const button of previews) {
      const active = button.dataset.preview === preview;
      button.setAttribute('aria-pressed', String(active));
      $('#caption-' + button.dataset.preview).hidden = !active;
    }
  }
  for (const button of previews) button.onclick = () => {
    preview = button.dataset.preview;
    showPreview();
  };
  $('.preview-switch').hidden = false;
  function translate(lang) {
    const ru = lang === 'ru';
    document.documentElement.lang = lang;
    document.title = 'VeyloHand — ' + (ru ? 'Трекинг рук для SteamVR' : 'Webcam hand tracking for SteamVR');
    for (const [el, en] of translations) el.textContent = ru ? el.dataset.ru : en;
    for (const btn of languages) btn.setAttribute('aria-pressed', btn.lang === lang);
    showPreview();
    $('.doc').href = repo + '/blob/main/README' + (ru ? '.ru' : '') + '.md';
    document.dispatchEvent(new Event('translated'));
  }
  let saved;
  try {
    saved = localStorage.getItem('veylo-lang');
  } catch {}
  const choice = new URLSearchParams(location.search).get('lang') || saved;
  translate(['ru', 'en'].includes(choice) ? choice : navigator.language.startsWith('ru') ? 'ru' : 'en');
  $('.langs').hidden = false;
  for (const btn of languages)
    btn.onclick = () => {
      translate(btn.lang);
      try {
        localStorage.setItem('veylo-lang', btn.lang);
      } catch {}
      if (location.search.includes('lang=')) {
        const url = new URL(location.href);
        url.searchParams.set('lang', btn.lang);
        history.replaceState(null, '', url);
      }
    };
  const phone = $('#phone');
  if (location.hash === '#phone') phone.open = true;
  $('a[href="#phone"]').onclick = () => {
    phone.open = true;
  };
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          entry.target.classList.add('entered');
          observer.unobserve(entry.target);
        }
    });
    document
      .querySelectorAll('article, li, .preview, .kicker, details')
      .forEach((el) => observer.observe(el));
  }

  // Keep the pinned release intact if the API is offline or the next upload is incomplete.
  async function latest() {
    const res = await fetch('https://api.github.com/repos/NOR4ENS/VeyloHand/releases/latest', {
      signal: AbortSignal.timeout(6000),
      credentials: 'omit',
    });
    if (!res.ok) return;
    const release = await res.json();
    const match = /^v?(\d+\.\d+\.\d+)$/.exec(release.tag_name);
    if (!match || release.draft || release.prerelease) return;
    // A cached response for the previous release must not downgrade the links.
    if (match[1].localeCompare($('#version').textContent.slice(1), 'en', { numeric: true }) < 0) return;
    const prefix = repo + '/releases/download/' + release.tag_name + '/';
    const assets = new Set(
      release.assets
        .filter((a) => a.state === 'uploaded' && a.size > 0 && a.browser_download_url === prefix + a.name)
        .map((a) => a.name),
    );
    const setup = 'VeyloHand-' + match[1] + '-Setup-x64.exe';
    const portable = 'VeyloHand-' + match[1] + '-Portable-x64.exe';
    if (![setup, portable, 'SHA256SUMS.txt'].every((name) => assets.has(name))) return;
    $('#version').textContent = 'v' + match[1];
    $('.release').href = repo + '/releases/tag/' + release.tag_name;
    $('#installer').href = prefix + setup;
    $('#portable').href = prefix + portable;
    $('#checksums').href = prefix + 'SHA256SUMS.txt';
  }
  latest().catch(() => {});
})();
