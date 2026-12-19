/* FacTers — личная карточка: ссылки, QR, файлы и гостевые ссылки. */

const $ = (id) => document.getElementById(id);
const CARD_URL = 'https://facters.github.io/card/';
const LITTERBOX_API = 'https://litterbox.catbox.moe/resources/internals/api.php';
const UPLOAD_TIME_LABELS = { '1h': '1 час', '12h': '12 часов', '24h': '24 часа', '72h': '72 часа' };
const MAX_CLOUD_FILE = 500 * 1048576;
const QUICK_KEY = 'card_quick_links';

/* ── Мелкие улучшения интерфейса ───────────────────────────── */

// Тёплое свечение за курсором (только на устройствах с мышью)
const root = document.documentElement;
window.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'touch') return;
  root.style.setProperty('--cx', `${e.clientX}px`);
  root.style.setProperty('--cy', `${e.clientY}px`);
}, { passive: true });

// Клик по фону за пределами диалога закрывает его
document.querySelectorAll('dialog').forEach((dialog) => {
  dialog.addEventListener('click', (e) => {
    if (e.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside = e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom;
    if (!inside) dialog.close();
  });
});

// Копирование и выделение текста
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.append(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

function selectNodeText(el) {
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  } catch { /* ignore */ }
}

/* ── QR-код ────────────────────────────────────────────────── */

$('qrBtn').addEventListener('click', () => $('qrDialog').showModal());
$('qrClose').addEventListener('click', () => $('qrDialog').close());
$('qrUrl').addEventListener('click', () => selectNodeText($('qrUrl')));
$('qrCopy').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const ok = await copyText(CARD_URL);
  if (!ok) selectNodeText($('qrUrl'));
  btn.textContent = ok ? 'Ссылка скопирована ✓' : 'Ссылка выделена — скопируйте';
  setTimeout(() => { btn.textContent = 'Скопировать ссылку'; }, ok ? 1800 : 2600);
});

/* ── Хранилище токена ──────────────────────────────────────── */

const store = {
  get() { try { return localStorage.getItem('gh_token') || ''; } catch { return ''; } },
  set(v) { try { localStorage.setItem('gh_token', v); } catch { /* ignore */ } },
};

/* ── GitHub API: публичные файлы и необязательная загрузка ─── */

const OWNER = 'facters';
const REPO = 'card';
const DIR = 'files';
const API = `https://api.github.com/repos/${OWNER}/${REPO}/contents/${DIR}`;
const ROOT = `https://api.github.com/repos/${OWNER}/${REPO}/contents/`;
const GDIR = 'guest';

const panel = $('panel');
const statusEl = $('status');

function setStatus(msg, isErr) {
  statusEl.textContent = msg;
  statusEl.className = isErr ? 'err' : '';
}
function setQuickStatus(msg, isErr) {
  const el = $('quickStatus');
  el.textContent = msg;
  el.className = isErr ? 'err' : '';
}
function setGuestStatus(msg, isErr) {
  const el = $('guestStatus');
  el.textContent = msg;
  el.className = isErr ? 'err' : '';
}

function headers() {
  const h = { Accept: 'application/vnd.github+json' };
  const t = $('token').value.trim();
  if (t) h.Authorization = `Bearer ${t}`;
  return h;
}

function fmtSize(n) {
  return n > 1048576 ? `${(n / 1048576).toFixed(1)} МБ` : `${Math.max(1, Math.round(n / 1024))} КБ`;
}

function openPanel() {
  $('token').value = store.get();
  setStatus('');
  renderQuickHistory();
  panel.showModal();
  loadList();
  loadGuest();
}

$('close').addEventListener('click', () => panel.close());

async function loadList() {
  const ul = $('files');
  try {
    let r = await fetch(API, { headers: headers() });
    if (r.status === 401) r = await fetch(API, { headers: { Accept: 'application/vnd.github+json' } });
    if (r.status === 404) { ul.innerHTML = '<li><small>Пока пусто</small></li>'; return; }
    if (!r.ok) throw new Error(`GitHub ответил ${r.status}`);
    const items = (await r.json()).filter((f) => f.type === 'file' && f.name !== '.gitkeep');
    ul.innerHTML = '';
    if (!items.length) { ul.innerHTML = '<li><small>Пока пусто</small></li>'; return; }
    items.forEach((f) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = f.download_url;
      a.textContent = f.name;
      a.target = '_blank';
      a.rel = 'noopener';
      const sz = document.createElement('small');
      sz.textContent = fmtSize(f.size);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'ghost';
      del.textContent = 'Удалить';
      del.addEventListener('click', () => removeFile(f));
      li.append(a, sz, del);
      ul.append(li);
    });
  } catch (e) {
    ul.innerHTML = '';
    setStatus(`Не удалось загрузить список: ${e.message}`, true);
  }
}

$('refreshFiles').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  if (btn.disabled) return;
  btn.disabled = true;
  btn.textContent = 'Обновляю…';
  await loadList();
  btn.disabled = false;
  btn.textContent = 'Обновить';
});

function toBase64(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(String(fr.result).split(',')[1]);
    fr.onerror = () => rej(new Error('Не удалось прочитать файл'));
    fr.readAsDataURL(file);
  });
}

function safeName(n) {
  return n.replace(/[^\w.\-а-яА-ЯёЁ ]/g, '_');
}

$('send').addEventListener('click', async () => {
  const token = $('token').value.trim();
  const files = $('pick').files;
  if (!token) return setStatus('Вставь токен GitHub.', true);
  if (!files.length) return setStatus('Выбери файл.', true);
  store.set(token);
  for (const file of files) {
    try {
      if (file.size > 25 * 1048576) throw new Error('файл больше 25 МБ');
      setStatus(`Загружаю ${file.name}…`);
      const name = safeName(file.name);
      const url = `${API}/${encodeURIComponent(name)}`;
      let sha;
      const ex = await fetch(url, { headers: headers() });
      if (ex.ok) sha = (await ex.json()).sha;
      const body = { message: `upload ${name}`, content: await toBase64(file) };
      if (sha) body.sha = sha;
      const r = await fetch(url, {
        method: 'PUT',
        headers: Object.assign({ 'Content-Type': 'application/json' }, headers()),
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        throw new Error(
          r.status === 401
            ? 'токен неверный или скопирован не полностью (401)'
            : r.status === 403 || r.status === 404
              ? `у токена нет прав Contents: Read and write на репозиторий card (${r.status})`
              : (j.message || r.status),
        );
      }
      setStatus(`Загружено: ${name}`);
    } catch (e) {
      return setStatus(`Ошибка (${file.name}): ${e.message}`, true);
    }
  }
  $('pick').value = '';
  loadList();
});

async function removeFile(f) {
  const token = $('token').value.trim();
  if (!token) {
    $('tokenBox').open = true;
    $('token').focus();
    return setStatus('Для удаления нужен токен GitHub. Без него файл можно удалить вручную на GitHub.', true);
  }
  if (!confirm(`Удалить ${f.name}?`)) return;
  const r = await fetch(`${API}/${encodeURIComponent(f.name)}`, {
    method: 'DELETE',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers()),
    body: JSON.stringify({ message: `delete ${f.name}`, sha: f.sha }),
  });
  setStatus(r.ok ? `Удалено: ${f.name}` : `Не удалось удалить (${r.status})`, !r.ok);
  loadList();
}

/* ── Litterbox: загрузка без токена (до 72 часов) ──────────── */

function uploadToLitterbox(blob, filename, time, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', LITTERBOX_API);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) onProgress(ev.loaded / ev.total);
    };
    xhr.onerror = () => reject(new Error('Не удалось связаться с хостингом. Проверь интернет или блокировщик.'));
    xhr.onabort = () => reject(new Error('Загрузка отменена.'));
    xhr.onload = () => {
      const url = (xhr.responseText || '').trim();
      if (xhr.status >= 200 && xhr.status < 400 && /^https:\/\/litter\.catbox\.moe\/[A-Za-z0-9._-]+$/.test(url)) resolve(url);
      else reject(new Error(`Хостинг отклонил загрузку${xhr.status ? ` (${xhr.status})` : ''}. Возможно, этот тип файла запрещён.`));
    };
    const fd = new FormData();
    fd.append('reqtype', 'fileupload');
    fd.append('time', time);
    fd.append('fileToUpload', blob, filename);
    xhr.send(fd);
  });
}

function appendCopyRow(container, label, value, { secret = false, link = false } = {}) {
  const row = document.createElement('div');
  row.className = 'copy-row';
  const lab = document.createElement('span');
  lab.className = 'copy-label';
  lab.textContent = label;
  let val;
  if (link) {
    val = document.createElement('a');
    val.href = value;
    val.target = '_blank';
    val.rel = 'noopener';
    val.textContent = value;
  } else {
    val = document.createElement('span');
    val.className = `copy-value${secret ? ' is-secret' : ''}`;
    val.textContent = value;
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ghost';
  btn.textContent = 'Копировать';
  btn.addEventListener('click', async () => {
    const ok = await copyText(value);
    btn.textContent = ok ? 'Скопировано ✓' : 'Выделено';
    if (!ok) selectNodeText(val);
    setTimeout(() => { btn.textContent = 'Копировать'; }, 1900);
  });
  row.append(lab, val, btn);
  container.append(row);
}

/* ── Быстрая загрузка без токена + история на устройстве ──── */

function getQuickHistory() {
  try {
    const v = JSON.parse(localStorage.getItem(QUICK_KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch { return []; }
}

function saveQuickHistory(list) {
  try { localStorage.setItem(QUICK_KEY, JSON.stringify(list.slice(0, 10))); } catch { /* ignore */ }
}

function renderQuickHistory() {
  const list = getQuickHistory();
  const wrap = $('quickHistoryWrap');
  const ul = $('quickHistory');
  ul.innerHTML = '';
  if (!list.length) { wrap.hidden = true; return; }
  wrap.hidden = false;
  for (const item of list) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = item.url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = item.name || 'файл';
    const sz = document.createElement('small');
    sz.textContent = `${fmtSize(Number(item.size) || 0)} · ${UPLOAD_TIME_LABELS[item.time] || item.time || ''}`.trim();
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ghost';
    btn.textContent = 'Копировать';
    btn.addEventListener('click', async () => {
      const ok = await copyText(item.url);
      btn.textContent = ok ? 'Скопировано ✓' : 'Выделено';
      if (!ok) selectNodeText(a);
      setTimeout(() => { btn.textContent = 'Копировать'; }, 1900);
    });
    li.append(a, sz, btn);
    ul.append(li);
  }
}

$('quickClear').addEventListener('click', () => {
  try { localStorage.removeItem(QUICK_KEY); } catch { /* ignore */ }
  renderQuickHistory();
  setQuickStatus('История быстрых ссылок очищена.');
});

$('quickSend').addEventListener('click', async () => {
  const file = $('quickPick').files[0];
  const time = $('quickTime').value || '24h';
  const btn = $('quickSend');
  if (btn.disabled) return;
  if (!file) return setQuickStatus('Выбери файл.', true);
  if (file.size > MAX_CLOUD_FILE) return setQuickStatus('Файл больше 500 МБ — выбери файл поменьше.', true);

  btn.disabled = true;
  const out = $('quickOut');
  out.innerHTML = '';
  try {
    setQuickStatus('Загружаю… 0%');
    const url = await uploadToLitterbox(file, file.name, time, (p) => {
      setQuickStatus(`Загружаю… ${Math.round(p * 100)}%`);
    });
    setQuickStatus('Готово — ссылка ниже.');
    appendCopyRow(out, 'Ссылка', url, { link: true });
    const note = document.createElement('p');
    note.className = 'out-note';
    note.textContent = `Файл будет доступен ${UPLOAD_TIME_LABELS[time] || time}, потом удалится автоматически. Ссылка публичная — её можно отправить кому угодно.`;
    out.append(note);
    const list = getQuickHistory();
    list.unshift({ name: file.name, url, size: file.size, time, at: Date.now() });
    saveQuickHistory(list);
    renderQuickHistory();
    $('quickPick').value = '';
  } catch (e) {
    setQuickStatus(e.message || 'Не удалось загрузить файл.', true);
  } finally {
    btn.disabled = false;
  }
});

/* ── Гостевые файлы: ссылка + пароль, без токена и GitHub ──── */

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64s = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const b64urlEncode = (str) => btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64urlDecode = (str) => {
  let s = str.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return atob(s);
};

async function keyFrom(pw, salt) {
  const km = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' },
    km,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

function genPw() {
  const a = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => a[x % a.length]).join('');
}

$('gsend').addEventListener('click', async () => {
  const f = $('gpick').files[0];
  const btn = $('gsend');
  if (btn.disabled) return;
  if (!f) return setGuestStatus('Выбери файл для гостя.', true);
  if (f.size > MAX_CLOUD_FILE) return setGuestStatus('Файл больше 500 МБ — выбери файл поменьше.', true);

  const time = $('gtime').value || '24h';
  btn.disabled = true;
  const out = $('guestOut');
  out.innerHTML = '';
  out.hidden = true;
  try {
    let pw = $('gpw').value.trim();
    if (!pw) { pw = genPw(); $('gpw').value = pw; }

    setGuestStatus('Шифрую файл…');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const ivM = crypto.getRandomValues(new Uint8Array(12));
    const ivB = crypto.getRandomValues(new Uint8Array(12));
    const key = await keyFrom(pw, salt);
    const meta = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: ivM },
      key,
      enc.encode(JSON.stringify({ n: f.name, t: f.type || 'application/octet-stream', i: b64s(ivB) })),
    );
    const bin = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivB }, key, await f.arrayBuffer());

    setGuestStatus('Загружаю зашифрованный файл… 0%');
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const url = await uploadToLitterbox(new Blob([bin], { type: 'application/octet-stream' }), `guest-${id}.bin`, time, (p) => {
      setGuestStatus(`Загружаю зашифрованный файл… ${Math.round(p * 100)}%`);
    });

    const payload = { v: 1, u: url, s: b64s(salt), i: b64s(ivM), m: b64s(meta) };
    const link = `${location.origin}${location.pathname}#g=${b64urlEncode(JSON.stringify(payload))}`;

    setGuestStatus(`Готово. Ссылка действует ${UPLOAD_TIME_LABELS[time] || time}.`);
    out.hidden = false;
    appendCopyRow(out, 'Ссылка для гостя', link, { link: true });
    appendCopyRow(out, 'Пароль', pw, { secret: true });
    const note = document.createElement('p');
    note.className = 'out-note';
    note.textContent = 'Отправь гостю ссылку и пароль — лучше разными способами. Файл зашифрован в браузере: хостинг и GitHub видят только набор байтов.';
    out.append(note);
    $('gpick').value = '';
  } catch (e) {
    setGuestStatus(`Ошибка: ${e.message || 'не удалось подготовить файл'}`, true);
  } finally {
    btn.disabled = false;
  }
});

let pendingGuest = null;
let pwBlobUrl = null;

function clearPwOutput() {
  if (pwBlobUrl) {
    URL.revokeObjectURL(pwBlobUrl);
    pwBlobUrl = null;
  }
  $('pwOut').innerHTML = '';
}

function openGuestPrompt() {
  clearPwOutput();
  $('pw').value = '';
  $('pwErr').textContent = '';
  $('pwErr').className = 'hint';
  $('pwTitle').textContent = 'Вам файл';
  $('pwSub').textContent = 'Введите пароль, который вам передали. Файл расшифруется прямо в браузере и скачается.';
  const dialog = $('pwDialog');
  if (!dialog.open) dialog.showModal();
  $('pw').focus();
}

function parseGuestHash() {
  const raw = location.hash || '';
  if (!raw.startsWith('#g=')) return;
  let payload;
  try { payload = JSON.parse(b64urlDecode(raw.slice(3))); } catch { return; }
  if (!payload || payload.v !== 1) return;
  if (typeof payload.u !== 'string' || !/^https:\/\/litter\.catbox\.moe\/[A-Za-z0-9._-]+$/.test(payload.u)) return;
  if (typeof payload.s !== 'string' || typeof payload.i !== 'string' || typeof payload.m !== 'string') return;
  pendingGuest = payload;
  if ($('qrDialog').open) $('qrDialog').close();
  openGuestPrompt();
}

window.addEventListener('hashchange', parseGuestHash);

/* ── Пароль: гостевые ссылки и старые файлы из репозитория ── */

const PW_HASH = 'ab7d31f429446f2a9ead9cbb6af8a971a005d69d457ba892d55d9c656e1f7e3e';

$('filesBtn').addEventListener('click', () => {
  clearPwOutput();
  $('pw').value = '';
  $('pwErr').textContent = '';
  $('pwErr').className = 'hint';
  $('pwTitle').textContent = 'Пароль';
  $('pwSub').textContent = 'Введите пароль от файлов. Гостевой пароль откроет только предназначенный вам файл.';
  $('pwDialog').showModal();
  $('pw').focus();
});
$('pwClose').addEventListener('click', () => $('pwDialog').close());

async function sha256(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
}

let pwBusy = false;
async function checkPw() {
  if (pwBusy) return;
  const value = $('pw').value;
  const err = $('pwErr');
  if (!value) {
    err.className = 'hint err';
    err.textContent = 'Введите пароль.';
    $('pw').focus();
    return;
  }
  pwBusy = true;
  try {
    if ((await sha256(value)) === PW_HASH) {
      $('pwDialog').close();
      openPanel();
    } else {
      await guestOpen(value);
    }
  } finally {
    pwBusy = false;
  }
}
$('pwForm').addEventListener('submit', (e) => {
  e.preventDefault();
  checkPw();
});

async function guestOpen(pw) {
  const err = $('pwErr');
  const out = $('pwOut');
  clearPwOutput();
  err.className = 'hint';
  err.textContent = 'Проверяю…';

  // Новый формат: зашифрованный файл по ссылке (#g=...)
  if (pendingGuest) {
    let key;
    let meta;
    try {
      key = await keyFrom(pw, unb64(pendingGuest.s));
      meta = JSON.parse(dec.decode(await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: unb64(pendingGuest.i) }, key, unb64(pendingGuest.m),
      )));
    } catch {
      err.className = 'hint err';
      err.textContent = 'Неверный пароль.';
      return;
    }

    let buf;
    try {
      const res = await fetch(pendingGuest.u);
      if (!res.ok) throw new Error(`ответ ${res.status}`);
      buf = await res.arrayBuffer();
    } catch {
      err.className = 'hint err';
      err.textContent = 'Не удалось скачать файл: возможно, срок ссылки истёк.';
      return;
    }

    let plain;
    try {
      plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(meta.i) }, key, buf);
    } catch {
      err.className = 'hint err';
      err.textContent = 'Неверный пароль.';
      return;
    }

    pwBlobUrl = URL.createObjectURL(new Blob([plain], { type: meta.t || 'application/octet-stream' }));
    const a = document.createElement('a');
    a.href = pwBlobUrl;
    a.download = meta.n || 'file';
    a.textContent = `Скачать ${meta.n || 'файл'}`;
    out.append(a);
    err.className = 'hint';
    err.textContent = 'Пароль верный — файл готов.';
    pendingGuest = null;
    history.replaceState(null, '', location.pathname + location.search);
    setTimeout(() => { try { a.click(); } catch { /* ignore */ } }, 80);
    return;
  }

  // Старый формат: зашифрованные файлы в папке guest/ репозитория
  try {
    const r = await fetch(ROOT + GDIR, { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) {
      err.className = 'hint err';
      err.textContent = 'Неверный пароль.';
      return;
    }
    const all = await r.json();
    for (const jf of all.filter((f) => f.name.endsWith('.json'))) {
      const j = await (await fetch(jf.download_url)).json();
      let key;
      let meta;
      try {
        key = await keyFrom(pw, unb64(j.s));
        meta = JSON.parse(dec.decode(await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: unb64(j.i) }, key, unb64(j.m),
        )));
      } catch {
        continue;
      }
      const bf = all.find((f) => f.name === jf.name.replace(/\.json$/, '.bin'));
      if (!bf) continue;
      const buf = await (await fetch(bf.download_url)).arrayBuffer();
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(meta.i) }, key, buf);
      pwBlobUrl = URL.createObjectURL(new Blob([plain]));
      const a = document.createElement('a');
      a.href = pwBlobUrl;
      a.download = meta.n;
      a.textContent = `Скачать ${meta.n}`;
      out.append(a);
      err.textContent = '';
      return;
    }
    err.className = 'hint err';
    err.textContent = 'Неверный пароль.';
  } catch (e) {
    err.className = 'hint err';
    err.textContent = `Ошибка: ${e.message}`;
  }
}

async function loadGuest() {
  const ul = $('glist');
  try {
    let r = await fetch(ROOT + GDIR, { headers: headers() });
    if (r.status === 401) r = await fetch(ROOT + GDIR, { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) { ul.innerHTML = '<li><small>Пока пусто</small></li>'; return; }
    const all = await r.json();
    const jsons = all.filter((f) => f.name.endsWith('.json'));
    ul.innerHTML = '';
    if (!jsons.length) { ul.innerHTML = '<li><small>Пока пусто</small></li>'; return; }
    jsons.forEach((jf) => {
      const id = jf.name.replace(/\.json$/, '');
      const bf = all.find((f) => f.name === `${id}.bin`);
      const li = document.createElement('li');
      const t = document.createElement('a');
      t.textContent = `Файл гостя ${id}`;
      t.style.pointerEvents = 'none';
      const sz = document.createElement('small');
      sz.textContent = bf ? fmtSize(bf.size) : '';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'ghost';
      del.textContent = 'Отозвать';
      del.addEventListener('click', async () => {
        if (!$('token').value.trim()) {
          $('tokenBox').open = true;
          $('token').focus();
          return setStatus('Для отзыва нужен токен GitHub.', true);
        }
        if (!confirm('Отозвать доступ и удалить файл?')) return;
        for (const f of [jf, bf]) {
          if (!f) continue;
          await fetch(`${ROOT}${GDIR}/${f.name}`, {
            method: 'DELETE',
            headers: Object.assign({ 'Content-Type': 'application/json' }, headers()),
            body: JSON.stringify({ message: `revoke ${f.name}`, sha: f.sha }),
          });
        }
        loadGuest();
      });
      li.append(t, sz, del);
      ul.append(li);
    });
  } catch {
    ul.innerHTML = '<li><small>Не удалось загрузить</small></li>';
  }
}

// Разбор гостевой ссылки при открытии страницы
parseGuestHash();
