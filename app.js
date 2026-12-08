'use strict';

const APP_VERSION = '1.0.0';

/* ================================================================ helpers */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const store = {
  get(k, d) { try { const v = localStorage.getItem('lab.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('lab.' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
const fmtBytes = n => {
  if (n == null || isNaN(n)) return '—';
  const u = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ']; let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(i && n < 100 ? 1 : 0)} ${u[i]}`;
};
const fmtDate = ms => {
  const d = new Date(ms), now = new Date();
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return 'сегодня, ' + time;
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) + ', ' + time;
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function say(el, text, kind = '') { if (!el) return; el.className = 'out ' + kind; el.textContent = text; }

let toastTimer;
function toast(text, action, ms = 2600) {
  const el = $('#toast');
  el.innerHTML = `<span>${esc(text)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) $('button', el).onclick = () => { el.classList.remove('show'); action.fn(); };
  el.classList.add('show');
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

const unsupported = (text, hint = '') => `<p class="warn">${text}</p>${hint ? `<p class="hint">${hint}</p>` : ''}`;
function errText(e) {
  const map = {
    NotAllowedError: 'Доступ не разрешён. Разрешите его в Настройках iPhone (Safari или это приложение) и попробуйте снова.',
    NotFoundError: 'Нужное устройство не найдено.',
    NotReadableError: 'Устройство занято другим приложением.',
    SecurityError: 'Нужен HTTPS-адрес: на http:// эта функция не работает.',
    AbortError: 'Отменено.',
  };
  return map[e?.name] || e?.message || String(e);
}

/* ================================================================ theme */
const themeMedia = matchMedia('(prefers-color-scheme: dark)');
function applyTheme(t) {
  if (t === 'auto') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
  store.set('theme', t);
  syncThemeColor();
}
function isDark() {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : themeMedia.matches;
}
function syncThemeColor() { $('#themeColor').setAttribute('content', isDark() ? '#0b0d17' : '#f3f4fa'); }
themeMedia.addEventListener?.('change', syncThemeColor);

/* ================================================================ IndexedDB */
const db = {
  open() {
    return (this._p ||= new Promise((res, rej) => {
      const r = indexedDB.open('pwa-lab', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('notes', { keyPath: 'id' });
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }));
  },
  async run(mode, fn) {
    const d = await this.open();
    return new Promise((res, rej) => {
      const tx = d.transaction('notes', mode);
      const req = fn(tx.objectStore('notes'));
      tx.oncomplete = () => res(req?.result);
      tx.onerror = () => rej(tx.error);
      tx.onabort = () => rej(tx.error);
    });
  },
  all() { return this.run('readonly', s => s.getAll()); },
  count() { return this.run('readonly', s => s.count()); },
  put(n) { return this.run('readwrite', s => s.put(n)); },
  del(id) { return this.run('readwrite', s => s.delete(id)); },
  clear() { return this.run('readwrite', s => s.clear()); },
};
async function addNote(fields) {
  const now = Date.now();
  const note = { id: uid(), text: '', color: 'none', photo: null, created: now, updated: now, ...fields };
  await db.put(note);
  return note;
}

/* ================================================================ install prompt (Android / desktop Chrome) */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; });

/* ================================================================ features */
const FEATURES = [
  {
    id: 'install', group: 'Приложение', icon: '📲', title: 'Установка на экран «Домой»',
    sub: 'Своя иконка, окно без адресной строки',
    check: () => true,
    render(b) {
      const st = isStandalone();
      b.innerHTML = `
        <p>${st ? '✅ Вы в установленном приложении: нет адресной строки, отдельное окно в переключателе приложений и своё хранилище.' : 'Сейчас приложение открыто во вкладке браузера.'}</p>
        ${!st && isIOS() ? '<ol class="steps"><li>Нажмите <b>Поделиться</b> в Safari</li><li>Выберите <b>На экран «Домой»</b></li><li>Нажмите <b>Добавить</b></li></ol>' : ''}
        <div class="btns"><button class="btn primary ${deferredPrompt ? '' : 'hidden'}" data-a="prompt">Установить</button></div>
        <p class="hint">На Android и в Chrome браузер сам предлагает установку. На iPhone такого окна нет: установить можно только вручную через «Поделиться».</p>`;
      $('[data-a=prompt]', b).onclick = async () => {
        deferredPrompt.prompt();
        await deferredPrompt.userChoice;
        deferredPrompt = null; this.render(b);
      };
    },
  },
  {
    id: 'offline', group: 'Приложение', icon: '✈️', title: 'Работа без интернета',
    sub: 'Service Worker и кэш',
    check: () => 'serviceWorker' in navigator,
    render(b) {
      b.innerHTML = `
        <div class="kv"><span>Интернет</span><b data-k="net"></b></div>
        <div class="kv"><span>Service Worker</span><b data-k="sw"></b></div>
        <div class="kv"><span>Файлов в кэше</span><b data-k="cache">…</b></div>
        <p class="hint">Попробуйте: включите авиарежим, закройте приложение и откройте снова. Оно запустится, а заметки останутся на месте.</p>`;
      const upd = async () => {
        $('[data-k=net]', b).innerHTML = navigator.onLine ? '<span class="ok">есть</span>' : '<span class="warn">нет</span>';
        $('[data-k=sw]', b).innerHTML = navigator.serviceWorker?.controller ? '<span class="ok">активен</span>' : '<span class="warn">не активен</span>';
        let n = 0;
        try { for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; } catch { /* no caches */ }
        $('[data-k=cache]', b).textContent = n;
      };
      upd();
      addEventListener('online', upd); addEventListener('offline', upd);
      return () => { removeEventListener('online', upd); removeEventListener('offline', upd); };
    },
  },
  {
    id: 'storage', group: 'Приложение', icon: '💾', title: 'Хранение данных',
    sub: 'IndexedDB, квота, постоянное хранение',
    check: () => 'indexedDB' in window,
    render(b) {
      b.innerHTML = `
        <div class="kv"><span>Занято приложением</span><b data-k="use">…</b></div>
        <div class="kv"><span>Доступно приложению</span><b data-k="quota">…</b></div>
        <div class="kv"><span>Постоянное хранение</span><b data-k="persist">…</b></div>
        <div class="kv"><span>Заметок в базе</span><b data-k="notes">…</b></div>
        <div class="btns"><button class="btn" data-a="persist">Запросить постоянное хранение</button></div>
        <div class="out"></div>
        <p class="hint">Все данные лежат только на этом устройстве. Если на телефоне кончится место, iOS может их удалить; постоянное хранение снижает этот риск.</p>`;
      const upd = async () => {
        try {
          const e = await navigator.storage.estimate();
          $('[data-k=use]', b).textContent = fmtBytes(e.usage);
          $('[data-k=quota]', b).textContent = fmtBytes(e.quota);
        } catch { $('[data-k=use]', b).textContent = $('[data-k=quota]', b).textContent = 'неизвестно'; }
        try { $('[data-k=persist]', b).innerHTML = (await navigator.storage.persisted()) ? '<span class="ok">включено</span>' : 'нет'; } catch { $('[data-k=persist]', b).textContent = 'не поддерживается'; }
        $('[data-k=notes]', b).textContent = await db.count().catch(() => '—');
      };
      upd();
      $('[data-a=persist]', b).onclick = async () => {
        if (!navigator.storage?.persist) return say($('.out', b), 'Этот браузер не поддерживает запрос.', 'warn');
        const ok = await navigator.storage.persist();
        say($('.out', b), ok ? 'Готово: браузер обещает не удалять данные.' : 'Браузер отказал. Обычно разрешение дают установленным приложениям, которыми часто пользуются.', ok ? 'ok' : 'warn');
        upd();
      };
    },
  },
  {
    id: 'theme', group: 'Приложение', icon: '🌗', title: 'Тёмная и светлая тема',
    sub: 'Следует за системой или вручную',
    check: () => true,
    render(b) {
      const cur = store.get('theme', 'auto');
      b.innerHTML = `
        <div class="seg">${[['auto', 'Авто'], ['light', 'Светлая'], ['dark', 'Тёмная']].map(([k, v]) => `<button data-t="${k}" class="${cur === k ? 'on' : ''}">${v}</button>`).join('')}</div>
        <p class="hint">«Авто» следует за системной темой (prefers-color-scheme). Сейчас в системе: <b data-k="sys"></b>.</p>`;
      const sys = () => ($('[data-k=sys]', b).textContent = themeMedia.matches ? 'тёмная' : 'светлая');
      sys(); themeMedia.addEventListener?.('change', sys);
      $$('[data-t]', b).forEach(btn => (btn.onclick = () => {
        applyTheme(btn.dataset.t);
        $$('[data-t]', b).forEach(x => x.classList.toggle('on', x === btn));
      }));
      return () => themeMedia.removeEventListener?.('change', sys);
    },
  },
  {
    id: 'notify', group: 'Уведомления', icon: '🔔', title: 'Уведомления',
    sub: 'Системные уведомления iOS',
    check: () => 'Notification' in window,
    render(b) {
      if (!('Notification' in window)) {
        b.innerHTML = unsupported('Уведомления здесь недоступны.', isIOS() && !isStandalone()
          ? 'На iPhone уведомления работают только в установленном приложении (iOS 16.4+). Добавьте приложение на экран «Домой» и откройте эту карточку там.'
          : 'Этот браузер не поддерживает уведомления.');
        return;
      }
      b.innerHTML = `
        <div class="kv"><span>Разрешение</span><b data-k="perm"></b></div>
        <div class="btns"><button class="btn primary" data-a="ask">Разрешить</button><button class="btn" data-a="now">Показать сейчас</button><button class="btn" data-a="later">Через 10 секунд</button></div>
        <div class="out"></div>
        <p class="hint">Это локальные уведомления. Настоящие push-уведомления, которые приходят при закрытом приложении, отправляет сервер через Web Push; приложение к ним готово, но сервера у демо нет. Таймер «через 10 секунд» может не сработать, если свернуть приложение: iOS приостанавливает его в фоне.</p>`;
      const out = $('.out', b);
      const perm = () => {
        const p = Notification.permission;
        $('[data-k=perm]', b).innerHTML = p === 'granted' ? '<span class="ok">разрешено</span>' : p === 'denied' ? '<span class="bad">запрещено</span>' : 'не спрашивали';
      };
      const show = async () => {
        if (Notification.permission !== 'granted') return say(out, 'Сначала разрешите уведомления.', 'warn');
        const opts = { body: 'Привет из PWA Lab! Нажмите, чтобы открыть заметки.', icon: 'icons/icon-192.png', tag: 'demo-' + Date.now(), data: { url: './#notes' } };
        try {
          const reg = await navigator.serviceWorker?.getRegistration();
          if (reg) await reg.showNotification('PWA Lab', opts); else new Notification('PWA Lab', opts);
          say(out, 'Уведомление отправлено.', 'ok');
        } catch (e) { say(out, errText(e), 'bad'); }
      };
      perm();
      $('[data-a=ask]', b).onclick = async () => {
        const p = await Notification.requestPermission(); perm();
        if (p === 'denied') say(out, 'Запрещено. Включить можно в Настройки → Уведомления → PWA Lab.', 'bad');
      };
      $('[data-a=now]', b).onclick = show;
      $('[data-a=later]', b).onclick = () => { setTimeout(show, 10000); say(out, 'Уведомление придёт через 10 секунд…'); };
    },
  },
  {
    id: 'badge', group: 'Уведомления', icon: '🔴', title: 'Цифра на иконке',
    sub: 'Badging API',
    check: () => 'setAppBadge' in navigator,
    render(b) {
      if (!('setAppBadge' in navigator)) {
        b.innerHTML = unsupported('Значок на иконке здесь недоступен.', 'На iPhone работает только в установленном приложении и только после разрешения уведомлений.');
        return;
      }
      let n = store.get('badge', 3);
      b.innerHTML = `
        <div class="row2"><button class="btn" data-a="minus">−</button><span class="big" data-k="n">${n}</span><button class="btn" data-a="plus">+</button></div>
        <div class="btns"><button class="btn primary" data-a="set">Поставить на иконку</button><button class="btn" data-a="clear">Убрать</button></div>
        <div class="out"></div>
        <p class="hint">Сверните приложение, чтобы увидеть цифру на иконке. На iPhone для этого нужно разрешить уведомления.</p>`;
      const out = $('.out', b);
      const setN = v => { n = clamp(v, 0, 999); $('[data-k=n]', b).textContent = n; store.set('badge', n); };
      $('[data-a=minus]', b).onclick = () => setN(n - 1);
      $('[data-a=plus]', b).onclick = () => setN(n + 1);
      $('[data-a=set]', b).onclick = async () => {
        try { await navigator.setAppBadge(n); say(out, `На иконке: ${n}`, 'ok'); } catch (e) { say(out, errText(e), 'bad'); }
      };
      $('[data-a=clear]', b).onclick = async () => {
        try { await navigator.clearAppBadge(); say(out, 'Значок убран.', 'ok'); } catch (e) { say(out, errText(e), 'bad'); }
      };
    },
  },
  {
    id: 'camera', group: 'Устройство', icon: '📷', title: 'Камера',
    sub: 'Видео в реальном времени и снимки',
    check: () => !!navigator.mediaDevices?.getUserMedia,
    render(b) {
      if (!navigator.mediaDevices?.getUserMedia) { b.innerHTML = unsupported('Камера недоступна в этом браузере.', 'Нужен HTTPS-адрес.'); return; }
      b.innerHTML = `
        <div class="media"><video playsinline muted autoplay></video><img alt="Снимок" hidden></div>
        <div class="btns"><button class="btn primary" data-a="start">Включить камеру</button><button class="btn" data-a="flip" disabled>Сменить камеру</button><button class="btn" data-a="snap" disabled>Снимок</button><button class="btn" data-a="save" disabled>В заметки</button></div>
        <div class="out"></div>`;
      const video = $('video', b), img = $('img', b), out = $('.out', b);
      let stream = null, facing = 'environment', blob = null;
      const btn = a => $(`[data-a=${a}]`, b);
      const stop = () => {
        stream?.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null;
        btn('start').textContent = 'Включить камеру'; btn('flip').disabled = btn('snap').disabled = true;
      };
      const start = async () => {
        stop();
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 } }, audio: false });
          video.srcObject = stream; video.hidden = false; img.hidden = true;
          await video.play().catch(() => {});
          btn('start').textContent = 'Выключить'; btn('flip').disabled = btn('snap').disabled = false; say(out, '');
        } catch (e) { say(out, errText(e), 'bad'); }
      };
      btn('start').onclick = () => (stream ? stop() : start());
      btn('flip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; start(); };
      btn('snap').onclick = () => {
        const c = document.createElement('canvas');
        c.width = video.videoWidth; c.height = video.videoHeight;
        c.getContext('2d').drawImage(video, 0, 0);
        c.toBlob(bl => {
          blob = bl; img.src = URL.createObjectURL(bl); img.hidden = false; video.hidden = true;
          stop(); btn('save').disabled = false; say(out, `Снимок ${c.width}×${c.height}, ${fmtBytes(bl.size)}`, 'ok');
        }, 'image/jpeg', 0.85);
      };
      btn('save').onclick = async () => {
        await addNote({ text: 'Снимок с камеры', photo: blob });
        btn('save').disabled = true; toast('Сохранено в заметки', { label: 'Открыть', fn: () => (location.hash = '#notes') });
      };
      return stop;
    },
  },
  {
    id: 'files', group: 'Устройство', icon: '🖼️', title: 'Фото и файлы',
    sub: 'Выбор из галереи и «Файлов»',
    check: () => true,
    render(b) {
      b.innerHTML = `
        <div class="btns">
          <label class="btn primary">Из галереи<input type="file" accept="image/*" hidden></label>
          <label class="btn">Снять фото<input type="file" accept="image/*" capture="environment" hidden></label>
          <label class="btn">Любой файл<input type="file" hidden></label>
        </div>
        <div class="media contain" hidden><img alt="Выбранное фото"></div>
        <div class="out"></div>
        <div class="btns"><button class="btn hidden" data-a="save">В заметки</button></div>
        <p class="hint">Файлы выбираются через системное окно: приложение видит только то, что вы выбрали. Прямого доступа к галерее или файловой системе у веб-приложений нет.</p>`;
      let file = null;
      $$('input', b).forEach(inp => (inp.onchange = () => {
        file = inp.files[0]; inp.value = '';
        if (!file) return;
        const isImg = file.type.startsWith('image/');
        $('.media', b).hidden = !isImg;
        if (isImg) $('img', b).src = URL.createObjectURL(file);
        say($('.out', b), `${file.name || 'без имени'} · ${file.type || 'неизвестный тип'} · ${fmtBytes(file.size)}`, 'ok');
        $('[data-a=save]', b).classList.toggle('hidden', !isImg);
      }));
      $('[data-a=save]', b).onclick = async () => {
        await addNote({ text: file.name || 'Фото', photo: file });
        $('[data-a=save]', b).classList.add('hidden');
        toast('Сохранено в заметки', { label: 'Открыть', fn: () => (location.hash = '#notes') });
      };
    },
  },
  {
    id: 'geo', group: 'Устройство', icon: '📍', title: 'Геолокация',
    sub: 'GPS-координаты и точность',
    check: () => 'geolocation' in navigator,
    render(b) {
      if (!('geolocation' in navigator)) { b.innerHTML = unsupported('Геолокация недоступна.'); return; }
      b.innerHTML = `
        <div class="btns"><button class="btn primary" data-a="once">Где я?</button><button class="btn" data-a="watch">Следить</button></div>
        <div data-k="res"></div><div class="out"></div>
        <p class="hint">Координаты доступны, только пока приложение открыто: фонового отслеживания у веб-приложений на iOS нет.</p>`;
      const out = $('.out', b);
      let watchId = null;
      const show = p => {
        const { latitude: la, longitude: lo, accuracy, altitude, speed } = p.coords;
        $('[data-k=res]', b).innerHTML = `
          <div class="kv"><span>Широта</span><b>${la.toFixed(6)}</b></div>
          <div class="kv"><span>Долгота</span><b>${lo.toFixed(6)}</b></div>
          <div class="kv"><span>Точность</span><b>±${Math.round(accuracy)} м</b></div>
          ${altitude != null ? `<div class="kv"><span>Высота</span><b>${Math.round(altitude)} м</b></div>` : ''}
          ${speed != null ? `<div class="kv"><span>Скорость</span><b>${(speed * 3.6).toFixed(1)} км/ч</b></div>` : ''}
          <div class="kv"><span>Обновлено</span><b>${new Date(p.timestamp).toLocaleTimeString('ru-RU')}</b></div>
          <div class="btns"><a class="btn small" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${la}&mlon=${lo}#map=16/${la}/${lo}">Открыть на карте</a></div>`;
        say(out, '');
      };
      const fail = e => say(out, e.code === 1 ? 'Доступ к геолокации запрещён. Разрешите его в Настройках → Конфиденциальность → Службы геолокации.' : 'Не удалось определить местоположение.', 'bad');
      const stopWatch = () => { if (watchId != null) navigator.geolocation.clearWatch(watchId); watchId = null; $('[data-a=watch]', b).textContent = 'Следить'; };
      $('[data-a=once]', b).onclick = () => { say(out, 'Определяю…'); navigator.geolocation.getCurrentPosition(show, fail, { enableHighAccuracy: true, timeout: 20000 }); };
      $('[data-a=watch]', b).onclick = () => {
        if (watchId != null) return stopWatch();
        say(out, 'Слежу за перемещением…');
        watchId = navigator.geolocation.watchPosition(show, fail, { enableHighAccuracy: true });
        $('[data-a=watch]', b).textContent = 'Остановить';
      };
      return stopWatch;
    },
  },
  {
    id: 'motion', group: 'Устройство', icon: '🧭', title: 'Датчики: уровень и компас',
    sub: 'Гироскоп, акселерометр, встряхивание',
    check: () => 'DeviceOrientationEvent' in window,
    render(b) {
      if (!('DeviceOrientationEvent' in window)) { b.innerHTML = unsupported('Датчики ориентации недоступны.'); return; }
      b.innerHTML = `
        <div class="level"><div class="level-ring"></div><div class="level-ball"></div></div>
        <div class="kv"><span>Наклон вперёд-назад</span><b data-k="beta">—</b></div>
        <div class="kv"><span>Наклон влево-вправо</span><b data-k="gamma">—</b></div>
        <div class="kv"><span>Компас</span><b data-k="head">—</b></div>
        <div class="kv"><span>Встряхиваний</span><b data-k="shakes">0</b></div>
        <div class="btns"><button class="btn primary" data-a="start">Включить датчики</button></div>
        <div class="out"></div>
        <p class="hint">Положите телефон на стол: шарик встанет в центр и станет зелёным. Потрясите телефон, чтобы сработал счётчик. На iPhone доступ к датчикам нужно разрешить кнопкой.</p>`;
      const ball = $('.level-ball', b), out = $('.out', b);
      let shakes = 0, lastShake = 0, got = false, on = false;
      const orient = e => {
        if (e.beta == null) return;
        got = true;
        const R = 70, x = (clamp(e.gamma, -45, 45) / 45) * R, y = (clamp(e.beta, -45, 45) / 45) * R;
        ball.style.transform = `translate(${x}px, ${y}px)`;
        ball.classList.toggle('flat', Math.abs(e.beta) < 2 && Math.abs(e.gamma) < 2);
        $('[data-k=beta]', b).textContent = `${e.beta.toFixed(1)}°`;
        $('[data-k=gamma]', b).textContent = `${e.gamma.toFixed(1)}°`;
        const head = e.webkitCompassHeading ?? (e.absolute && e.alpha != null ? 360 - e.alpha : null);
        if (head != null) {
          const dirs = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
          $('[data-k=head]', b).textContent = `${Math.round(head)}° ${dirs[Math.round(head / 45) % 8]}`;
        }
      };
      const motion = e => {
        const a = e.acceleration;
        let m;
        if (a && a.x != null) m = Math.hypot(a.x, a.y, a.z);
        else if (e.accelerationIncludingGravity?.x != null) { const g = e.accelerationIncludingGravity; m = Math.abs(Math.hypot(g.x, g.y, g.z) - 9.8); }
        if (m > 14 && Date.now() - lastShake > 700) {
          lastShake = Date.now(); shakes++;
          $('[data-k=shakes]', b).textContent = shakes;
          navigator.vibrate?.(60);
        }
      };
      const stop = () => { removeEventListener('deviceorientation', orient); removeEventListener('devicemotion', motion); on = false; };
      $('[data-a=start]', b).onclick = async () => {
        if (on) return;
        try {
          if (typeof DeviceOrientationEvent.requestPermission === 'function') {
            const p = await DeviceOrientationEvent.requestPermission();
            if (p !== 'granted') return say(out, 'Доступ к датчикам не разрешён.', 'bad');
          }
          if (typeof DeviceMotionEvent?.requestPermission === 'function') await DeviceMotionEvent.requestPermission().catch(() => {});
        } catch (e) { return say(out, errText(e), 'bad'); }
        addEventListener('deviceorientation', orient); addEventListener('devicemotion', motion); on = true;
        $('[data-a=start]', b).disabled = true;
        say(out, 'Датчики включены.', 'ok');
        setTimeout(() => { if (!got) say(out, 'Данные от датчиков не приходят: похоже, на этом устройстве их нет (например, это компьютер).', 'warn'); }, 2000);
      };
      return stop;
    },
  },
  {
    id: 'faceid', group: 'Устройство', icon: '🔐', title: 'Face ID / Touch ID',
    sub: 'Вход по биометрии (passkeys)',
    check: () => 'PublicKeyCredential' in window,
    render(b) {
      if (!window.PublicKeyCredential) { b.innerHTML = unsupported('WebAuthn недоступен в этом браузере.'); return; }
      b.innerHTML = `
        <div class="kv"><span>Биометрия на устройстве</span><b data-k="uv">проверяю…</b></div>
        <div class="kv"><span>Тестовый ключ</span><b data-k="key">${store.get('credId') ? 'создан' : 'нет'}</b></div>
        <div class="btns"><button class="btn primary" data-a="create">Создать ключ</button><button class="btn" data-a="login">Войти по Face ID</button></div>
        <div class="out"></div>
        <p class="hint">Так работает вход без паролей (passkeys). Демо создаст тестовый ключ «PWA Lab» в Связке ключей iCloud; удалить его можно в Настройки → Пароли. Сервера здесь нет, поэтому подпись не проверяется: в настоящем приложении это делает сервер.</p>`;
      const out = $('.out', b);
      PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable?.()
        .then(ok => ($('[data-k=uv]', b).innerHTML = ok ? '<span class="ok">есть</span>' : '<span class="warn">нет</span>'))
        .catch(() => ($('[data-k=uv]', b).textContent = 'неизвестно'));
      const rand = n => crypto.getRandomValues(new Uint8Array(n));
      const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
      const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      $('[data-a=create]', b).onclick = async () => {
        try {
          const userId = store.get('userId') || b64(rand(16)); store.set('userId', userId);
          const cred = await navigator.credentials.create({ publicKey: {
            challenge: rand(32),
            rp: { name: 'PWA Lab', id: location.hostname },
            user: { id: unb64(userId), name: 'demo@pwa-lab', displayName: 'PWA Lab (демо)' },
            pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
            authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
            timeout: 60000,
          } });
          store.set('credId', b64(cred.rawId));
          $('[data-k=key]', b).textContent = 'создан';
          say(out, 'Ключ создан и сохранён в Связке ключей. Теперь нажмите «Войти по Face ID».', 'ok');
        } catch (e) { say(out, e.name === 'InvalidStateError' ? 'Такой ключ уже есть на устройстве.' : errText(e), 'bad'); }
      };
      $('[data-a=login]', b).onclick = async () => {
        try {
          const id = store.get('credId');
          const res = await navigator.credentials.get({ publicKey: {
            challenge: rand(32), rpId: location.hostname, userVerification: 'required', timeout: 60000,
            allowCredentials: id ? [{ type: 'public-key', id: unb64(id) }] : [],
          } });
          say(out, `✓ Личность подтверждена биометрией. Получена подпись (${res.response.signature.byteLength} байт), которую в настоящем приложении проверил бы сервер.`, 'ok');
        } catch (e) { say(out, errText(e), 'bad'); }
      };
    },
  },
  {
    id: 'vibrate', group: 'Устройство', icon: '📳', title: 'Вибрация',
    sub: 'Vibration API',
    check: () => 'vibrate' in navigator,
    render(b) {
      const ok = 'vibrate' in navigator;
      b.innerHTML = `
        <div class="btns"><button class="btn primary" data-a="v" ${ok ? '' : 'disabled'}>Вибрировать</button></div>
        <p class="hint">${ok ? 'Работает на Android.' : 'Safari не поддерживает Vibration API, поэтому веб-приложение на iPhone не может управлять вибромотором. Это одно из отличий от нативных приложений.'}</p>`;
      $('[data-a=v]', b).onclick = () => navigator.vibrate([100, 60, 100, 60, 300]);
    },
  },
  {
    id: 'share', group: 'Обмен', icon: '📤', title: 'Поделиться',
    sub: 'Системное меню «Поделиться»',
    check: () => 'share' in navigator,
    render(b) {
      if (!navigator.share) { b.innerHTML = unsupported('Web Share недоступен в этом браузере.'); return; }
      b.innerHTML = `
        <div class="btns"><button class="btn primary" data-a="link">Поделиться ссылкой</button><button class="btn" data-a="img">Поделиться картинкой</button></div>
        <div class="out"></div>
        <p class="hint">Открывается системное меню: Сообщения, Telegram, AirDrop и другие. Принимать файлы из меню «Поделиться» других приложений веб-приложения на iOS не умеют.</p>`;
      const out = $('.out', b);
      const share = async data => {
        try { await navigator.share(data); say(out, 'Готово.', 'ok'); } catch (e) { if (e.name !== 'AbortError') say(out, errText(e), 'bad'); }
      };
      $('[data-a=link]', b).onclick = () => share({ title: 'PWA Lab', text: 'Посмотри, что умеют веб-приложения на iPhone', url: location.href.split('#')[0] });
      $('[data-a=img]', b).onclick = async () => {
        const c = document.createElement('canvas'); c.width = c.height = 1080;
        const x = c.getContext('2d');
        const g = x.createLinearGradient(0, 0, 1080, 1080); g.addColorStop(0, '#6d4aff'); g.addColorStop(1, '#0ea5e9');
        x.fillStyle = g; x.fillRect(0, 0, 1080, 1080);
        x.fillStyle = '#fff'; x.textAlign = 'center';
        x.font = '800 140px -apple-system, system-ui, sans-serif'; x.fillText('PWA Lab', 540, 520);
        x.font = '500 52px -apple-system, system-ui, sans-serif'; x.fillText('сделано в веб-приложении', 540, 610);
        x.font = '400 40px -apple-system, system-ui, sans-serif'; x.globalAlpha = 0.8; x.fillText(new Date().toLocaleString('ru-RU'), 540, 690);
        const blob = await new Promise(r => c.toBlob(r, 'image/png'));
        const file = new File([blob], 'pwa-lab.png', { type: 'image/png' });
        if (navigator.canShare?.({ files: [file] })) return share({ files: [file], title: 'PWA Lab' });
        say(out, 'Этот браузер не умеет делиться файлами.', 'warn');
      };
    },
  },
  {
    id: 'clipboard', group: 'Обмен', icon: '📋', title: 'Буфер обмена',
    sub: 'Копировать и вставить',
    check: () => !!navigator.clipboard?.writeText,
    render(b) {
      if (!navigator.clipboard) { b.innerHTML = unsupported('Clipboard API недоступен (нужен HTTPS).'); return; }
      b.innerHTML = `
        <input data-k="txt" value="Привет из PWA Lab 👋">
        <div class="btns"><button class="btn primary" data-a="copy">Копировать</button><button class="btn" data-a="paste">Вставить из буфера</button></div>
        <div class="out"></div>
        <p class="hint">При вставке iOS покажет кнопку «Вставить»: без вашего нажатия приложение содержимое буфера не прочитает.</p>`;
      const out = $('.out', b), inp = $('input', b);
      $('[data-a=copy]', b).onclick = async () => {
        try { await navigator.clipboard.writeText(inp.value); say(out, 'Скопировано.', 'ok'); } catch (e) { say(out, errText(e), 'bad'); }
      };
      $('[data-a=paste]', b).onclick = async () => {
        try { inp.value = await navigator.clipboard.readText(); say(out, 'Вставлено из буфера.', 'ok'); } catch (e) { say(out, errText(e), 'bad'); }
      };
    },
  },
  {
    id: 'tts', group: 'Звук и речь', icon: '🗣️', title: 'Озвучка текста',
    sub: 'Голоса iOS',
    check: () => 'speechSynthesis' in window,
    render(b) {
      if (!('speechSynthesis' in window)) { b.innerHTML = unsupported('Синтез речи недоступен.'); return; }
      b.innerHTML = `
        <div class="field-gap">
          <textarea data-k="txt" rows="3">Привет! Я веб-приложение, но умею говорить вслух.</textarea>
          <select data-k="voice"></select>
          <label class="range">Скорость <input type="range" min="0.5" max="1.6" step="0.1" value="1" data-k="rate"></label>
        </div>
        <div class="btns"><button class="btn primary" data-a="speak">▶ Озвучить</button><button class="btn" data-a="stop">Стоп</button></div>
        <p class="hint">Используются голоса, установленные в iOS. Если звука нет, проверьте громкость.</p>`;
      const sel = $('[data-k=voice]', b);
      const fill = () => {
        const voices = speechSynthesis.getVoices().slice().sort((a, c) => (c.lang.startsWith('ru') - a.lang.startsWith('ru')) || a.name.localeCompare(c.name));
        sel.innerHTML = voices.length ? voices.map(v => `<option value="${esc(v.voiceURI)}">${esc(v.name)} (${esc(v.lang)})</option>`).join('') : '<option value="">Голос по умолчанию</option>';
      };
      fill(); speechSynthesis.addEventListener?.('voiceschanged', fill);
      $('[data-a=speak]', b).onclick = () => {
        speechSynthesis.cancel();
        const u = new SpeechSynthesisUtterance($('[data-k=txt]', b).value);
        const v = speechSynthesis.getVoices().find(x => x.voiceURI === sel.value);
        if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'ru-RU';
        u.rate = +$('[data-k=rate]', b).value;
        speechSynthesis.speak(u);
      };
      $('[data-a=stop]', b).onclick = () => speechSynthesis.cancel();
      return () => { speechSynthesis.cancel(); speechSynthesis.removeEventListener?.('voiceschanged', fill); };
    },
  },
  {
    id: 'stt', group: 'Звук и речь', icon: '🎙️', title: 'Распознавание речи',
    sub: 'Диктовка в текст',
    check: () => 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window,
    render(b) {
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) { b.innerHTML = unsupported('Распознавание речи недоступно в этом браузере.'); return; }
      b.innerHTML = `
        <div class="transcript" data-k="t"><i>Нажмите «Слушать» и скажите что-нибудь.</i></div>
        <div class="btns"><button class="btn primary" data-a="go">🎙 Слушать</button><button class="btn" data-a="save" disabled>В заметки</button></div>
        <div class="out"></div>
        <p class="hint">Речь распознаёт iOS. Понадобится разрешить доступ к микрофону и распознаванию речи.</p>`;
      const t = $('[data-k=t]', b), out = $('.out', b), go = $('[data-a=go]', b);
      let rec = null, finalText = '';
      go.onclick = () => {
        if (rec) { rec.stop(); return; }
        rec = new SR(); rec.lang = 'ru-RU'; rec.interimResults = true; rec.continuous = false;
        finalText = '';
        rec.onresult = e => {
          let interim = '';
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const r = e.results[i];
            if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
          }
          t.innerHTML = esc(finalText) + (interim ? ` <i>${esc(interim)}</i>` : '');
        };
        rec.onerror = e => say(out, e.error === 'not-allowed' ? 'Доступ к микрофону или распознаванию запрещён.' : e.error === 'no-speech' ? 'Ничего не услышал. Попробуйте ещё раз.' : 'Ошибка: ' + e.error, 'bad');
        rec.onend = () => { rec = null; go.textContent = '🎙 Слушать'; $('[data-a=save]', b).disabled = !finalText.trim(); };
        rec.start(); go.textContent = '■ Стоп'; say(out, '');
      };
      $('[data-a=save]', b).onclick = async () => {
        await addNote({ text: finalText.trim() });
        $('[data-a=save]', b).disabled = true;
        toast('Сохранено в заметки', { label: 'Открыть', fn: () => (location.hash = '#notes') });
      };
      return () => rec?.abort();
    },
  },
  {
    id: 'audio', group: 'Звук и речь', icon: '🎹', title: 'Синтезатор',
    sub: 'Web Audio API',
    check: () => 'AudioContext' in window || 'webkitAudioContext' in window,
    render(b) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) { b.innerHTML = unsupported('Web Audio недоступен.'); return; }
      const notes = [['До', 261.63], ['Ре', 293.66], ['Ми', 329.63], ['Фа', 349.23], ['Соль', 392], ['Ля', 440], ['Си', 493.88], ['До', 523.25]];
      b.innerHTML = `
        <div class="seg" data-k="wave">${[['sine', 'Мягкий'], ['triangle', 'Флейта'], ['square', '8-бит'], ['sawtooth', 'Синт']].map(([k, v], i) => `<button data-w="${k}" class="${i ? '' : 'on'}">${v}</button>`).join('')}</div>
        <div class="piano">${notes.map(([n, f]) => `<button data-f="${f}">${n}</button>`).join('')}</div>
        <p class="hint">Звук генерируется прямо в приложении. На iPhone Web Audio молчит, если включён переключатель «Без звука».</p>`;
      let ctx = null, wave = 'sine';
      $$('[data-w]', b).forEach(x => (x.onclick = () => { wave = x.dataset.w; $$('[data-w]', b).forEach(y => y.classList.toggle('on', y === x)); }));
      const play = f => {
        ctx ||= new AC();
        ctx.resume?.();
        const o = ctx.createOscillator(), g = ctx.createGain(), t0 = ctx.currentTime;
        o.type = wave; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(wave === 'sine' ? 0.35 : 0.15, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.2);
        o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + 1.25);
      };
      $$('.piano button', b).forEach(k => {
        k.addEventListener('pointerdown', e => { e.preventDefault(); k.classList.add('down'); play(+k.dataset.f); });
        const up = () => k.classList.remove('down');
        k.addEventListener('pointerup', up); k.addEventListener('pointerleave', up); k.addEventListener('pointercancel', up);
      });
      return () => { ctx?.close?.(); ctx = null; };
    },
  },
  {
    id: 'wakelock', group: 'Экран', icon: '💡', title: 'Не гасить экран',
    sub: 'Screen Wake Lock',
    check: () => 'wakeLock' in navigator,
    render(b) {
      if (!('wakeLock' in navigator)) { b.innerHTML = unsupported('Wake Lock недоступен.', 'На iPhone поддерживается с iOS 16.4; в установленном приложении — с iOS 18.4.'); return; }
      b.innerHTML = `
        <div class="kv"><span>Статус</span><b data-k="st">выключено</b></div>
        <div class="btns"><button class="btn primary" data-a="t">Не гасить экран</button></div>
        <div class="out"></div>
        <p class="hint">Удобно для рецептов, навигации и презентаций. Блокировка снимается, когда приложение сворачивается.</p>`;
      let lock = null;
      const upd = () => {
        const on = lock && !lock.released;
        $('[data-k=st]', b).innerHTML = on ? '<span class="ok">экран не погаснет</span>' : 'выключено';
        $('[data-a=t]', b).textContent = on ? 'Разрешить гаснуть' : 'Не гасить экран';
      };
      $('[data-a=t]', b).onclick = async () => {
        try {
          if (lock && !lock.released) { await lock.release(); lock = null; }
          else { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', upd); }
        } catch (e) { say($('.out', b), errText(e), 'bad'); }
        upd();
      };
      return () => { lock?.release().catch(() => {}); };
    },
  },
];

/* ================================================================ capability matrix */
const CAPS = [
  ['Service Worker (офлайн)', () => 'serviceWorker' in navigator, 'Запуск без интернета, кэш файлов'],
  ['IndexedDB', () => 'indexedDB' in window, 'Локальная база данных'],
  ['Квота хранилища', () => !!navigator.storage?.estimate, 'Сколько места доступно'],
  ['Постоянное хранение', () => !!navigator.storage?.persist, 'Защита данных от автоочистки'],
  ['Уведомления', () => 'Notification' in window, 'На iPhone только в установленном приложении'],
  ['Web Push', () => 'PushManager' in window, 'Push с сервера при закрытом приложении'],
  ['Цифра на иконке', () => 'setAppBadge' in navigator, 'Badging API'],
  ['Камера и микрофон', () => !!navigator.mediaDevices?.getUserMedia, 'getUserMedia'],
  ['Геолокация', () => 'geolocation' in navigator, 'Только пока приложение открыто'],
  ['Датчики ориентации', () => 'DeviceOrientationEvent' in window, 'Гироскоп, компас'],
  ['Датчики движения', () => 'DeviceMotionEvent' in window, 'Акселерометр'],
  ['Face ID / passkeys', () => 'PublicKeyCredential' in window, 'WebAuthn'],
  ['Поделиться', () => 'share' in navigator, 'Системное меню «Поделиться»'],
  ['Поделиться файлами', () => !!navigator.canShare, 'Картинки и документы'],
  ['Буфер обмена', () => !!navigator.clipboard?.writeText, 'Clipboard API'],
  ['Синтез речи', () => 'speechSynthesis' in window, 'Озвучка текста'],
  ['Распознавание речи', () => 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window, 'Диктовка'],
  ['Web Audio', () => 'AudioContext' in window || 'webkitAudioContext' in window, 'Генерация звука, эффекты'],
  ['Не гасить экран', () => 'wakeLock' in navigator, 'Screen Wake Lock'],
  ['Media Session', () => 'mediaSession' in navigator, 'Плеер на экране блокировки'],
  ['Apple Pay / Payment Request', () => 'PaymentRequest' in window, 'Оплата без ввода карты'],
  ['WebGL', () => { try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; } }, '3D-графика'],
  ['WebGPU', () => 'gpu' in navigator, 'Современная графика и вычисления'],
  ['WebAssembly', () => typeof WebAssembly === 'object', 'Быстрый код на C++/Rust'],
  ['Вибрация', () => 'vibrate' in navigator, 'Нет в Safari'],
  ['Bluetooth', () => 'bluetooth' in navigator, 'Нет в Safari'],
  ['NFC', () => 'NDEFReader' in window, 'Нет в Safari'],
  ['USB', () => 'usb' in navigator, 'Нет в Safari'],
  ['Serial-порт', () => 'serial' in navigator, 'Нет в Safari'],
  ['Фоновая синхронизация', () => 'SyncManager' in window, 'Отправка данных после появления сети'],
  ['Периодическая синхронизация', () => 'PeriodicSyncManager' in window, 'Обновление в фоне по расписанию'],
  ['Фоновая загрузка', () => 'BackgroundFetchManager' in window, 'Большие загрузки в фоне'],
  ['Уровень заряда', () => 'getBattery' in navigator, 'Battery Status API'],
  ['Тип сети', () => 'connection' in navigator, 'Wi-Fi / сотовая'],
  ['Выбор контактов', () => 'contacts' in navigator, 'Contact Picker'],
  ['Доступ к файловой системе', () => 'showOpenFilePicker' in window, 'Чтение и запись файлов на диске'],
  ['Окно «Установить приложение»', () => 'onbeforeinstallprompt' in window, 'На iPhone только вручную через «Поделиться»'],
  ['Приём из меню «Поделиться»', () => false, 'Share Target: на iOS не поддерживается'],
];

/* ================================================================ views */
const views = {};
let cleanups = [];
const runCleanups = () => { cleanups.forEach(f => { try { f(); } catch { /* ignore */ } }); cleanups = []; };

views.features = {
  title: 'Функции',
  mount(el) {
    const groups = [...new Set(FEATURES.map(f => f.group))];
    el.innerHTML = `<p class="hint" style="margin:2px 4px 4px">Это обычный сайт, установленный как приложение. Раскройте карточку, чтобы попробовать функцию на этом устройстве.</p>` +
      groups.map(g => `<div class="group-title">${esc(g)}</div>` + FEATURES.filter(f => f.group === g).map(f => {
        const ok = f.check();
        return `<details class="card feature" data-id="${f.id}">
          <summary><span class="f-icon">${f.icon}</span><span class="f-title"><b>${esc(f.title)}</b><span>${esc(f.sub)}</span></span>
          <span class="pill ${ok ? 'ok' : 'bad'}">${ok ? 'есть' : 'нет'}</span>
          <svg class="f-chev" width="8" height="13" viewBox="0 0 8 13"><path d="M1.5 1.5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></summary>
          <div class="f-body"></div></details>`;
      }).join('')).join('');
    const cardCleanups = {};
    $$('details.feature', el).forEach(d => d.addEventListener('toggle', () => {
      const f = FEATURES.find(x => x.id === d.dataset.id), body = $('.f-body', d);
      if (d.open) {
        const c = f.render(body);
        if (typeof c === 'function') cardCleanups[f.id] = c;
      } else {
        cardCleanups[f.id]?.(); delete cardCleanups[f.id];
        body.innerHTML = '';
      }
    }));
    cleanups.push(() => Object.values(cardCleanups).forEach(c => c()));
    const open = store.get('openCard');
    if (open) { store.set('openCard', null); const d = $(`details[data-id="${open}"]`, el); if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); } }
  },
};

views.notes = {
  title: 'Заметки',
  urls: [],
  mount(el) {
    el.innerHTML = `
      <div class="section-head"><input type="search" placeholder="Поиск" data-k="q" style="flex:1"><button class="btn primary" data-a="new">+ Новая</button></div>
      <div class="notes-grid" data-k="list"></div>
      <div class="btns" style="justify-content:center"><button class="btn small" data-a="export">Экспорт в файл</button></div>
      <p class="hint center">Заметки хранятся в IndexedDB на этом устройстве и доступны без интернета.</p>`;
    this.el = el; this.q = '';
    $('[data-a=new]', el).onclick = () => openEditor(null, () => this.load());
    $('[data-k=q]', el).oninput = e => { this.q = e.target.value.trim().toLowerCase(); this.render(); };
    $('[data-a=export]', el).onclick = () => this.export();
    $('[data-k=list]', el).onclick = e => {
      const n = e.target.closest('.note'); if (!n) return;
      openEditor(this.items.find(x => x.id === n.dataset.id), () => this.load());
    };
    cleanups.push(() => this.revoke());
    this.load();
  },
  revoke() { this.urls.forEach(u => URL.revokeObjectURL(u)); this.urls = []; },
  async load() {
    try { this.items = (await db.all()).sort((a, b) => b.updated - a.updated); }
    catch (e) { this.items = []; toast('Ошибка базы: ' + errText(e)); }
    this.render();
  },
  render() {
    this.revoke();
    const list = this.items.filter(n => !this.q || n.text.toLowerCase().includes(this.q));
    $('[data-k=list]', this.el).innerHTML = list.length ? list.map(n => {
      let img = '';
      if (n.photo) { const u = URL.createObjectURL(n.photo); this.urls.push(u); img = `<img src="${u}" alt="" loading="lazy">`; }
      return `<button class="note ${n.color !== 'none' ? 'c-' + n.color : ''}" data-id="${esc(n.id)}">${img}
        <div class="n-body">${n.text ? `<div class="n-text">${esc(n.text)}</div>` : ''}<div class="n-date">${fmtDate(n.updated)}</div></div></button>`;
    }).join('') : `<div class="empty"><b>${this.q ? '🔍' : '📝'}</b>${this.q ? 'Ничего не найдено' : 'Заметок пока нет.<br>Создайте первую или сохраните снимок с камеры.'}</div>`;
  },
  async export() {
    const data = JSON.stringify(this.items.map(({ photo, ...n }) => ({ ...n, hasPhoto: !!photo })), null, 2);
    const file = new File([data], `pwa-lab-notes-${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'Заметки PWA Lab' }); } catch (e) { if (e.name !== 'AbortError') toast(errText(e)); }
      return;
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  },
};

const COLORS = ['none', 'yellow', 'green', 'blue', 'pink', 'purple'];
function openEditor(note, onDone) {
  const isNew = !note;
  const draft = { color: 'none', text: '', photo: null, ...(note || {}) };
  const m = $('#modal');
  let photoUrl = null;
  m.innerHTML = `
    <div class="modal-bar"><button data-a="cancel">Отмена</button><b>${isNew ? 'Новая заметка' : 'Заметка'}</b><button data-a="save"><b>Готово</b></button></div>
    <div class="modal-body">
      <div class="photo-wrap" data-k="photo"></div>
      <textarea placeholder="Текст заметки…" data-k="text">${esc(draft.text)}</textarea>
      <div class="colors">${COLORS.map(c => `<button class="c-${c} ${draft.color === c ? 'on' : ''}" data-c="${c}" aria-label="${c}"></button>`).join('')}</div>
      <div class="btns"><label class="btn">📷 Фото<input type="file" accept="image/*" hidden></label>${isNew ? '' : '<button class="btn danger" data-a="del">Удалить</button>'}</div>
      ${isNew ? '' : `<p class="hint">Создана ${fmtDate(draft.created)}</p>`}
    </div>`;
  const showPhoto = () => {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    photoUrl = draft.photo ? URL.createObjectURL(draft.photo) : null;
    $('[data-k=photo]', m).innerHTML = photoUrl ? `<img src="${photoUrl}" alt=""><button aria-label="Убрать фото">✕</button>` : '';
    $('[data-k=photo] button', m)?.addEventListener('click', () => { draft.photo = null; showPhoto(); });
  };
  showPhoto();
  m.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  if (isNew) setTimeout(() => $('textarea', m).focus(), 300);
  const close = () => { m.classList.add('hidden'); m.innerHTML = ''; document.body.style.overflow = ''; if (photoUrl) URL.revokeObjectURL(photoUrl); onDone?.(); };
  $$('[data-c]', m).forEach(b => (b.onclick = () => { draft.color = b.dataset.c; $$('[data-c]', m).forEach(x => x.classList.toggle('on', x === b)); }));
  $('input[type=file]', m).onchange = e => { const f = e.target.files[0]; if (f) { draft.photo = f; showPhoto(); } };
  $('[data-a=cancel]', m).onclick = close;
  $('[data-a=save]', m).onclick = async () => {
    draft.text = $('textarea', m).value;
    if (!draft.text.trim() && !draft.photo) { if (!isNew) await db.del(draft.id); close(); return; }
    if (isNew) await addNote({ text: draft.text, color: draft.color, photo: draft.photo });
    else await db.put({ ...draft, updated: Date.now() });
    close();
  };
  $('[data-a=del]', m)?.addEventListener('click', async () => {
    if (!confirm('Удалить заметку?')) return;
    await db.del(draft.id); close(); toast('Заметка удалена');
  });
}

views.support = {
  title: 'Поддержка',
  mount(el) {
    const res = CAPS.map(([name, fn, note]) => { let ok = false; try { ok = !!fn(); } catch { /* treat as no */ } return { name, ok, note }; });
    const yes = res.filter(r => r.ok), no = res.filter(r => !r.ok);
    const r = 30, c = 2 * Math.PI * r, p = yes.length / res.length;
    const row = x => `<div class="cap"><span class="mark ${x.ok ? 'y' : 'n'}">${x.ok ? '✓' : '✕'}</span><div><b>${esc(x.name)}</b><span>${esc(x.note)}</span></div></div>`;
    el.innerHTML = `
      <section class="card pad score">
        <svg viewBox="0 0 74 74"><circle class="track" cx="37" cy="37" r="${r}"/><circle class="bar" cx="37" cy="37" r="${r}" stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${(c * (1 - p)).toFixed(1)}"/></svg>
        <div><b>${yes.length} из ${res.length}</b><span class="hint">веб-API работают на этом устройстве${isStandalone() ? ' в установленном приложении' : ' в браузере'}.</span></div>
      </section>
      ${!isStandalone() && isIOS() ? '<p class="hint" style="margin:0 4px 10px">Часть функций (уведомления, push, значок на иконке) появляется только после установки на экран «Домой». Откройте этот экран в установленном приложении, и цифры изменятся.</p>' : ''}
      <div class="group-title">Работает</div><section class="card">${yes.map(row).join('')}</section>
      <div class="group-title">Не поддерживается здесь</div><section class="card">${no.map(row).join('')}</section>
      <p class="hint center">Проверка выполняется прямо сейчас на вашем устройстве (feature detection).</p>`;
  },
};

views.info = {
  title: 'Устройство',
  mount(el) {
    const probe = getComputedStyle($('#safeProbe'));
    const scr = `${screen.width}×${screen.height} @${devicePixelRatio}x`;
    const orient = screen.orientation?.type?.startsWith('landscape') || innerWidth > innerHeight ? 'альбомная' : 'портретная';
    el.innerHTML = `
      <div class="group-title">Приложение</div>
      <section class="card pad">
        <div class="kv"><span>Режим</span><b>${isStandalone() ? 'установлено на экран «Домой»' : 'вкладка браузера'}</b></div>
        <div class="kv"><span>Версия</span><b>${APP_VERSION}</b></div>
        <div class="kv"><span>Service Worker</span><b data-k="sw">…</b></div>
        <div class="kv"><span>Занято данными</span><b data-k="use">…</b></div>
        <div class="btns"><button class="btn" data-a="update">Проверить обновления</button><button class="btn danger" data-a="wipe">Удалить все данные</button></div>
        <div class="out"></div>
      </section>
      <div class="group-title">Устройство</div>
      <section class="card pad">
        <div class="kv"><span>Экран</span><b>${scr}</b></div>
        <div class="kv"><span>Окно</span><b data-k="win">${innerWidth}×${innerHeight}</b></div>
        <div class="kv"><span>Ориентация</span><b>${orient}</b></div>
        <div class="kv"><span>Безопасные отступы</span><b>сверху ${probe.paddingTop}, снизу ${probe.paddingBottom}</b></div>
        <div class="kv"><span>Тема системы</span><b>${themeMedia.matches ? 'тёмная' : 'светлая'}</b></div>
        <div class="kv"><span>Язык</span><b>${esc(navigator.language)}</b></div>
        <div class="kv"><span>Часовой пояс</span><b>${esc(Intl.DateTimeFormat().resolvedOptions().timeZone)}</b></div>
        <div class="kv"><span>Сенсорный экран</span><b>${navigator.maxTouchPoints > 0 ? `да, до ${navigator.maxTouchPoints} касаний` : 'нет'}</b></div>
        <div class="kv"><span>Ядер процессора</span><b>${navigator.hardwareConcurrency || '—'}</b></div>
      </section>
      <div class="group-title">Чем PWA отличается от App Store</div>
      <section class="card pad hint" style="margin-bottom:0">
        <p>✅ Ставится за секунды, без ревью Apple и комиссии; обновляется мгновенно; один код для iPhone, Android и компьютера.</p>
        <p>⚠️ Нет работы в фоне, вибрации, Bluetooth, NFC, виджетов и Live Activities; нельзя попасть в App Store; push-уведомления — только после установки на экран «Домой».</p>
      </section>`;
    (async () => {
      const reg = await navigator.serviceWorker?.getRegistration().catch(() => null);
      $('[data-k=sw]', el).innerHTML = navigator.serviceWorker?.controller ? '<span class="ok">активен</span>' : reg ? 'устанавливается' : '<span class="warn">нет</span>';
      try { $('[data-k=use]', el).textContent = fmtBytes((await navigator.storage.estimate()).usage); } catch { $('[data-k=use]', el).textContent = '—'; }
    })();
    const out = $('.out', el);
    $('[data-a=update]', el).onclick = async () => {
      const reg = await navigator.serviceWorker?.getRegistration();
      if (!reg) return say(out, 'Service Worker не зарегистрирован.', 'warn');
      say(out, 'Проверяю…');
      try { await reg.update(); say(out, reg.installing || reg.waiting ? 'Найдена новая версия, сейчас предложу обновиться.' : 'У вас последняя версия.', 'ok'); } catch { say(out, 'Нет связи с сервером.', 'warn'); }
    };
    $('[data-a=wipe]', el).onclick = async () => {
      if (!confirm('Удалить все заметки, настройки и кэш приложения? Это нельзя отменить.')) return;
      await db.clear().catch(() => {});
      for (const k of await caches.keys().catch(() => [])) await caches.delete(k);
      localStorage.clear();
      await navigator.clearAppBadge?.().catch(() => {});
      location.reload();
    };
    const onResize = () => { const w = $('[data-k=win]', el); if (w) w.textContent = `${innerWidth}×${innerHeight}`; };
    addEventListener('resize', onResize);
    cleanups.push(() => removeEventListener('resize', onResize));
  },
};

/* ================================================================ routing & chrome */
function route() {
  const tab = (location.hash.slice(1) || 'features').split('?')[0];
  const view = views[tab] || views.features;
  runCleanups();
  $$('.tabbar a').forEach(a => a.classList.toggle('active', a.dataset.tab === (views[tab] ? tab : 'features')));
  $('#pageTitle').textContent = view.title;
  const el = $('#view'); el.innerHTML = ''; window.scrollTo(0, 0);
  view.mount(el);
}

function updateChips() {
  const net = $('#netChip');
  net.classList.toggle('off', !navigator.onLine);
  $('span', net).textContent = navigator.onLine ? 'онлайн' : 'офлайн';
  const mode = $('#modeChip');
  mode.textContent = isStandalone() ? 'приложение' : 'браузер';
  mode.classList.toggle('installed', isStandalone());
}

async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  try {
    const hadController = !!navigator.serviceWorker.controller;
    const reg = await navigator.serviceWorker.register('sw.js');
    const offer = w => toast('Доступна новая версия', { label: 'Обновить', fn: () => w.postMessage('skipWaiting') }, 0);
    if (reg.waiting && hadController) offer(reg.waiting);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); });
    });
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      reloading = true; location.reload();
    });
  } catch { /* SW unavailable (e.g. http) */ }
}

/* ================================================================ boot */
applyTheme(store.get('theme', 'auto'));
addEventListener('hashchange', route);
addEventListener('online', updateChips);
addEventListener('offline', updateChips);
updateChips();
route();
registerSW();
