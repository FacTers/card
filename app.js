/* FacTers — личная карточка: ссылки, QR, файлы и гостевые файлы. */

const $ = (id) => document.getElementById(id);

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

// Копирование ссылки из QR-диалога
const CARD_URL = 'https://facters.github.io/card/';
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
$('qrCopy').addEventListener('click', async (e) => {
  const btn = e.currentTarget;
  const original = 'Скопировать ссылку';
  const ok = await copyText(CARD_URL);
  if (!ok) selectNodeText($('qrUrl'));
  btn.textContent = ok ? 'Ссылка скопирована ✓' : 'Ссылка выделена — скопируйте';
  setTimeout(() => { btn.textContent = original; }, ok ? 1800 : 2600);
});
$('qrUrl').addEventListener('click', () => selectNodeText($('qrUrl')));

/* ── Хранилище токена ──────────────────────────────────────── */

const store = {
  get() { try { return localStorage.getItem('gh_token') || ''; } catch { return ''; } },
  set(v) { try { localStorage.setItem('gh_token', v); } catch { /* ignore */ } },
};

/* ── GitHub API и панель файлов ────────────────────────────── */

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
  if (!token) return setStatus('Для удаления нужен токен.', true);
  if (!confirm(`Удалить ${f.name}?`)) return;
  const r = await fetch(`${API}/${encodeURIComponent(f.name)}`, {
    method: 'DELETE',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers()),
    body: JSON.stringify({ message: `delete ${f.name}`, sha: f.sha }),
  });
  setStatus(r.ok ? `Удалено: ${f.name}` : `Не удалось удалить (${r.status})`, !r.ok);
  loadList();
}

/* ── QR и вход по паролю ───────────────────────────────────── */

const PW_HASH = 'ab7d31f429446f2a9ead9cbb6af8a971a005d69d457ba892d55d9c656e1f7e3e';

$('qrBtn').addEventListener('click', () => $('qrDialog').showModal());
$('qrClose').addEventListener('click', () => $('qrDialog').close());

$('filesBtn').addEventListener('click', () => {
  $('pw').value = '';
  $('pwErr').textContent = '';
  $('pwErr').className = 'hint';
  $('pwOut').innerHTML = '';
  $('pwDialog').showModal();
  $('pw').focus();
});
$('pwClose').addEventListener('click', () => $('pwDialog').close());

async function sha256(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function checkPw() {
  const value = $('pw').value;
  if (!value) return;
  if ((await sha256(value)) === PW_HASH) {
    $('pwDialog').close();
    openPanel();
  } else {
    guestOpen(value);
  }
}
$('pwOk').addEventListener('click', checkPw);
$('pw').addEventListener('keydown', (e) => { if (e.key === 'Enter') checkPw(); });

/* ── Гостевые файлы: шифруются в браузере, пароль знает только гость ── */

const enc = new TextEncoder();
const dec = new TextDecoder();
const b64s = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (t) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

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

async function ghPut(path, content, msg) {
  const r = await fetch(ROOT + path, {
    method: 'PUT',
    headers: Object.assign({ 'Content-Type': 'application/json' }, headers()),
    body: JSON.stringify({ message: msg, content }),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(r.status === 401 ? 'токен неверный (401)' : (j.message || r.status));
  }
}

$('gsend').addEventListener('click', async () => {
  const token = $('token').value.trim();
  const f = $('gpick').files[0];
  if (!token) return setStatus('Вставь токен GitHub.', true);
  if (!f) return setStatus('Выбери файл для гостя.', true);
  if (f.size > 25 * 1048576) return setStatus('Файл больше 25 МБ.', true);
  store.set(token);
  try {
    let pw = $('gpw').value.trim();
    if (!pw) { pw = genPw(); $('gpw').value = pw; }
    setStatus('Шифрую и загружаю…');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const ivM = crypto.getRandomValues(new Uint8Array(12));
    const ivB = crypto.getRandomValues(new Uint8Array(12));
    const key = await keyFrom(pw, salt);
    const meta = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: ivM },
      key,
      enc.encode(JSON.stringify({ n: f.name, i: b64s(ivB) })),
    );
    const bin = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivB }, key, await f.arrayBuffer());
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    await ghPut(`${GDIR}/${id}.bin`, await toBase64(new Blob([bin])), 'guest file');
    await ghPut(
      `${GDIR}/${id}.json`,
      btoa(JSON.stringify({ s: b64s(salt), i: b64s(ivM), m: b64s(meta) })),
      'guest meta',
    );
    $('gpick').value = '';
    setStatus(`Готово. Пароль для гостя: ${pw} (запиши, потом его не восстановить)`);
    loadGuest();
  } catch (e) {
    setStatus(`Ошибка: ${e.message}`, true);
  }
});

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
        if (!$('token').value.trim()) return setStatus('Для этого нужен токен.', true);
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

// Вход гостя: пароль подбирается к зашифрованным файлам, подошедший открывает свой файл
async function guestOpen(pw) {
  const err = $('pwErr');
  const out = $('pwOut');
  out.innerHTML = '';
  err.className = 'hint';
  err.textContent = 'Проверяю…';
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
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([plain]));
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
