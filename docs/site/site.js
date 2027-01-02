(() => {
  const $ = (selector) => document.querySelector(selector);
  const translations = [...document.querySelectorAll('[data-ru]')].map((el) => [el, el.textContent]);
  const languages = document.querySelectorAll('.langs button');
  const repo = 'https://github.com/NOR4ENS/VeyloHand';
  const previews = [...document.querySelectorAll('[data-preview]')];
  const image = $('.preview img');
  const viewer = $('dialog');
  const large = $('dialog img');
  const descriptions = {
    pose: ['VR view with two 3D hands', 'Две 3D-кисти в режиме «Вид в VR»'],
    app: ['Camera view with hand landmarks', 'Метки суставов на изображении с камеры'],
    physics: ['Knockdown physics test in VR view', 'Тестовая сцена «Сбить башню» в режиме «Вид в VR»'],
    colors: ['Customizing the interface and hand colors', 'Настройка цветов интерфейса и маркеров рук'],
  };
  let current = 0;

  function showPreview(index) {
    current = (index + previews.length) % previews.length;
    const lang = document.documentElement.lang;
    const preview = previews[current].dataset.preview;
    const dir = preview === 'app' ? 'docs/' : 'docs/site/';
    const src = dir + preview + '-' + lang + '.png';
    if (image.getAttribute('src') !== src) $('.preview a').href = image.src = src;
    image.alt = 'VeyloHand — ' + descriptions[preview][lang === 'ru' ? 1 : 0];
    for (const button of previews) {
      const active = button.dataset.preview === preview;
      button.setAttribute('aria-pressed', String(active));
      $('#caption-' + button.dataset.preview).hidden = !active;
    }
    if (viewer.open) {
      $('#shot-name').textContent = previews[current].textContent;
      $('.original').href = image.src;
      large.alt = image.alt;
      large.src = image.src;
    }
  }

  previews.forEach((button, i) => (button.onclick = () => showPreview(i)));
  $('.preview-switch').hidden = false;
  $('.preview a').onclick = (e) => {
    if (!viewer.showModal || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    viewer.showModal();
    showPreview(current);
  };
  $('.prev').onclick = () => showPreview(current - 1);
  $('.next').onclick = () => showPreview(current + 1);
  $('.close').onclick = () => viewer.close();
  viewer.addEventListener('click', (e) => {
    if (e.target === viewer) viewer.close();
  });
  viewer.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') showPreview(current - 1);
    if (e.key === 'ArrowRight') showPreview(current + 1);
  });

  function translate(lang) {
    const ru = lang === 'ru';
    document.documentElement.lang = lang;
    document.title = 'VeyloHand — ' + (ru ? 'Трекинг рук для SteamVR' : 'Webcam hand tracking for SteamVR');
    for (const [el, en] of translations) el.textContent = ru ? el.dataset.ru : en;
    for (const btn of languages) btn.setAttribute('aria-pressed', btn.lang === lang);
    for (const [name, en, russian] of [
      ['original', 'Open full-size image in a new tab', 'Открыть оригинал в новой вкладке'],
      ['prev', 'Previous screenshot', 'Предыдущий снимок'],
      ['next', 'Next screenshot', 'Следующий снимок'],
      ['close', 'Close', 'Закрыть'],
    ]) {
      const el = $('.' + name);
      el.title = ru ? russian : en;
      el.setAttribute('aria-label', el.title);
    }
    showPreview(current);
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
  function revealAnswer() {
    const answer = document.getElementById(location.hash.slice(1));
    if (answer?.matches('details')) answer.open = true;
  }
  revealAnswer();
  window.addEventListener('hashchange', revealAnswer);
  $('a[href="#phone"]').onclick = () => { $('#phone').open = true; };
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries)
        if (entry.isIntersecting) {
          entry.target.classList.add('entered');
          observer.unobserve(entry.target);
        }
    });
    document
      .querySelectorAll('.moves article, li, .diagram')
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
