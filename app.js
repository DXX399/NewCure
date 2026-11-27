(function () {
  'use strict';


  var PALETTE = ['#6F8FA3', '#8FA37B', '#C2A878', '#A98BA0', '#B5837E', '#7E8FA6', '#9AA37E', '#C39A8B', '#8C9B9A', '#B0A08A'];
  var DEFAULT_GOAL = '第一季\n先稳住睡眠和烟；学习线只开一条，它是替代行为，不是新任务。';
  var DB_NAME = 'newcure-pwa';
  var DB_VER = 1;
  var MAX_PHOTOS = 9;
  var DEMO = new URLSearchParams(location.search).has('demo');

  var db = null;
  var state = null;
  var currentDate = fmtDate(new Date());
  var editor = null;
  var deferredPrompt = null;
  var saveTimer = null;
  var photoCache = new Map();

  function $(id) { return document.getElementById(id); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function fmtDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDate(s) { var p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function addDays(s, n) { var d = parseDate(s); d.setDate(d.getDate() + n); return fmtDate(d); }
  function weekLabel(s) { var d = parseDate(s); return (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + '日一二三四五六'[d.getDay()]; }
  function hhmmss(iso) { var d = new Date(iso); return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function fullTime(iso) { var d = new Date(iso); return fmtDate(d) + ' ' + hhmmss(iso); }
  function localInput(iso) { var d = new Date(iso); return fmtDate(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fromInput(v) { var d = new Date(v); if (isNaN(d.getTime())) return new Date().toISOString(); return d.toISOString(); }
  function rgba(hex, a) { var n = parseInt(hex.slice(1), 16); return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')'; }
  function byAt(a, b) { return String(a.at).localeCompare(String(b.at)); }
  function entriesSorted(t) { return t.entries.slice().sort(byAt); }
  function threadsSorted(day) {
    return day.threads.slice().sort(function (a, b) {
      var aa = entriesSorted(a)[0], bb = entriesSorted(b)[0];
      return String(aa ? aa.at : '').localeCompare(String(bb ? bb.at : ''));
    });
  }
  function threadLabel(t) {
    var e = entriesSorted(t)[0];
    if (!e) return '未命名';
    var s = String(e.text || '').replace(/\s+/g, ' ').trim();
    return s.length > 24 ? s.slice(0, 24) + '…' : s;
  }
  function ensureDay(date) {
    if (!state.days[date]) state.days[date] = { date: date, threads: [] };
    return state.days[date];
  }
  function findThread(day, id) {
    if (!day) return null;
    return day.threads.filter(function (t) { return t.id === id; })[0] || null;
  }
  function pickColor(day, exclude) {
    var used = new Set(day.threads.map(function (t) { return t.color; }));
    for (var i = 0; i < PALETTE.length; i++) {
      if (!used.has(i) && i !== exclude) return i;
    }
    var j = (exclude + 3) % PALETTE.length;
    if (j === exclude) j = (j + 1) % PALETTE.length;
    return j;
  }
  function photoName(id) { return 'images/' + id + '.jpg'; }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // ---------- IndexedDB ----------
  function openDB() {
    return new Promise(function (resolve, reject) {
      if (!('indexedDB' in window)) return reject(new Error('no indexedDB'));
      var req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
        if (!d.objectStoreNames.contains('photos')) d.createObjectStore('photos');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idbGet(store, key) {
    return new Promise(function (resolve, reject) {
      if (!db) return reject(new Error('no db'));
      var r = db.transaction(store, 'readonly').objectStore(store).get(key);
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
    });
  }
  function idbPut(store, val, key) {
    return new Promise(function (resolve, reject) {
      if (!db) return reject(new Error('no db'));
      var r = db.transaction(store, 'readwrite').objectStore(store).put(val, key);
      r.onsuccess = function () { resolve(); };
      r.onerror = function () { reject(r.error); };
    });
  }
  function idbDelete(store, key) {
    return new Promise(function (resolve, reject) {
      if (!db) return reject(new Error('no db'));
      var r = db.transaction(store, 'readwrite').objectStore(store).delete(key);
      r.onsuccess = function () { resolve(); };
      r.onerror = function () { reject(r.error); };
    });
  }

  // ---------- state ----------
  function defaultState() { return { version: 2, goal: DEFAULT_GOAL, days: {}, lastExport: null }; }

  function normalizeState(s) {
    if (!s.days) s.days = {};
    if (!s.goal) s.goal = DEFAULT_GOAL;
    Object.keys(s.days).forEach(function (date) {
      var day = s.days[date];
      if (!day.threads) day.threads = [];
      day.threads.forEach(function (t) {
        if (!t.entries) t.entries = [];
        t.entries.forEach(function (e) {
          if (!e.photos) e.photos = [];
          if (!e.supplements) e.supplements = [];
          e.supplements.forEach(function (sup) { if (!sup.photos) sup.photos = []; });
        });
      });
    });
    return s;
  }

  function demoState() {
    var d = fmtDate(new Date());
    function at(h, m, s) { return new Date(d + 'T' + pad(h) + ':' + pad(m) + ':' + pad(s || 0)).toISOString(); }
    var days = {};
    days[d] = { date: d, threads: [
      { id: 't1', color: 0, entries: [
        { id: 'e1', text: '吃早餐。', at: at(8, 15, 3), photos: [], supplements: [
          { id: 's1', text: '吃完顺路买了瓶水。', at: at(8, 40, 12), photos: [] }
        ] },
        { id: 'e2', text: '看DBSCAN，烦，想抽。', at: at(9, 20, 0), photos: [], supplements: [] },
        { id: 'e3', text: '起来走了几分钟，没抽。', at: at(9, 50, 0), photos: [], supplements: [] }
      ] },
      { id: 't2', color: 1, entries: [
        { id: 'e4', text: '午饭。', at: at(12, 10, 0), photos: [], supplements: [] },
        { id: 'e5', text: '吃完回来，想抽一根。', at: at(12, 40, 0), photos: [], supplements: [] }
      ] }
    ] };
    return { version: 2, goal: DEFAULT_GOAL, days: days, lastExport: null };
  }

  async function loadState() {
    if (DEMO) return normalizeState(demoState());
    try {
      var s = await idbGet('kv', 'state');
      if (s && s.days) return normalizeState(s);
    } catch (e) { console.warn('load state failed', e); }
    return normalizeState(defaultState());
  }

  function saveState() {
    if (DEMO || !db) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      idbPut('kv', state, 'state').catch(function (e) {
        console.warn('save failed', e);
        showWarn('保存失败：浏览器可能不允许本地存储，请先导出备份。');
      });
    }, 150);
  }

  function showWarn(msg) { el.storageWarn.hidden = false; el.storageWarn.textContent = msg; }
  function hideWarn() { el.storageWarn.hidden = true; }

  function syncViewport() {
    if (!window.visualViewport) return;
    var vv = window.visualViewport;
    var kb = Math.max(0, window.innerHeight - vv.height - (vv.offsetTop || 0));
    document.documentElement.style.setProperty('--kb', kb + 'px');
    document.documentElement.style.setProperty('--vvh', vv.height + 'px');
  }

  // ---------- photos ----------
  function loadImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('image load failed')); };
      img.src = url;
    });
  }

  async function compressImage(file) {
    var src;
    try { src = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { src = await loadImage(file); }
    var w0 = src.width || src.naturalWidth;
    var h0 = src.height || src.naturalHeight;
    var max = 1600;
    var scale = Math.min(1, max / Math.max(w0, h0));
    var w = Math.max(1, Math.round(w0 * scale));
    var h = Math.max(1, Math.round(h0 * scale));
    var canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    var ctx = canvas.getContext('2d');
    ctx.drawImage(src, 0, 0, w, h);
    if (src.close) src.close();
    var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, 'image/jpeg', 0.82); });
    if (!blob) throw new Error('compress failed');
    return blob;
  }

  async function photoURL(id) {
    if (!id) return '';
    if (photoCache.has(id)) return photoCache.get(id);
    if (!db) return '';
    try {
      var rec = await idbGet('photos', id);
      if (!rec || !rec.blob) return '';
      var url = URL.createObjectURL(rec.blob);
      photoCache.set(id, url);
      return url;
    } catch (e) { return ''; }
  }

  function photoStrip(ids) {
    var wrap = document.createElement('div');
    wrap.className = 'photo-strip';
    (ids || []).forEach(function (id) {
      photoURL(id).then(function (url) {
        if (!url) return;
        var img = document.createElement('img');
        img.className = 'thumb';
        img.loading = 'lazy';
        img.alt = '';
        img.src = url;
        img.addEventListener('click', function () { openViewer(url); });
        wrap.appendChild(img);
      });
    });
    return wrap;
  }

  async function addPhotoFiles(files) {
    if (!editor) return;
    if (!db) { toast('照片存储不可用，先只记文字吧'); return; }
    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      if (!file.type || file.type.indexOf('image/') !== 0) continue;
      if (editor.photos.length >= MAX_PHOTOS) { toast('每条最多 ' + MAX_PHOTOS + ' 张照片'); break; }
      try {
        var blob = await compressImage(file);
        var id = uid();
        await idbPut('photos', { id: id, blob: blob, createdAt: new Date().toISOString() }, id);
        editor.photos.push(id);
        editor.newPhotoIds.push(id);
      } catch (e) {
        console.warn('photo failed', e);
        toast('这张照片处理失败');
      }
    }
    renderComposerPhotos();
  }

  function renderComposerPhotos() {
    el.composerPhotos.innerHTML = '';
    if (!editor) return;
    editor.photos.forEach(function (id) {
      photoURL(id).then(function (url) {
        if (!url || !editor) return;
        var wrap = document.createElement('div');
        wrap.className = 'thumb-wrap';
        var img = document.createElement('img');
        img.className = 'thumb';
        img.alt = '';
        img.src = url;
        var rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'remove-photo';
        rm.textContent = '×';
        rm.addEventListener('click', function () { removeComposerPhoto(id); });
        wrap.appendChild(img);
        wrap.appendChild(rm);
        el.composerPhotos.appendChild(wrap);
      });
    });
  }

  function removeComposerPhoto(id) {
    if (!editor) return;
    editor.photos = editor.photos.filter(function (x) { return x !== id; });
    if (editor.newPhotoIds.indexOf(id) >= 0) {
      editor.newPhotoIds = editor.newPhotoIds.filter(function (x) { return x !== id; });
      if (db) idbDelete('photos', id).catch(function () {});
    }
    var url = photoCache.get(id);
    if (url) { URL.revokeObjectURL(url); photoCache.delete(id); }
    renderComposerPhotos();
  }

  function openViewer(url) {
    el.viewerImg.src = url;
    el.viewer.hidden = false;
  }
  function closeViewer() {
    el.viewer.hidden = true;
    el.viewerImg.src = '';
  }

  // ---------- render ----------
  function render() {
    var lines = String(state.goal || '').split('\n');
    el.goalSeason.textContent = lines[0] || '当前阶段';
    el.goalText.textContent = lines.slice(1).join('\n');
    el.dayLabel.textContent = weekLabel(currentDate);

    var day = state.days[currentDate];
    el.stream.innerHTML = '';
    if (!day || !day.threads.length) {
      var empty = document.createElement('div');
      empty.className = 'empty';
      empty.innerHTML = currentDate === fmtDate(new Date())
        ? '<p>今天还没有记录。</p><p>点下面的“+ 新的一件事”，写第一句。</p>'
        : '<p>这一天还没有记录。</p><p>点下面的“+ 新的一件事”补记。</p>';
      el.stream.appendChild(empty);
      return;
    }

    threadsSorted(day).forEach(function (t) {
      var c = PALETTE[t.color] || PALETTE[0];
      var card = document.createElement('section');
      card.className = 'thread';
      card.style.setProperty('--c', c);
      card.style.setProperty('--cA', rgba(c, 0.05));
      card.style.setProperty('--cB', rgba(c, 0.18));
      card.style.setProperty('--cS', rgba(c, 0.09));

      entriesSorted(t).forEach(function (e, i) {
        card.appendChild(renderEntry(t, e, i));
        (e.supplements || []).slice().sort(byAt).forEach(function (s, si) {
          card.appendChild(renderSupplement(t, s, si));
        });
      });

      var add = document.createElement('button');
      add.className = 'add';
      add.textContent = '+ 继续记';
      add.addEventListener('click', function () { openComposer('addEntry', { threadId: t.id }); });
      card.appendChild(add);
      el.stream.appendChild(card);
    });
  }

  function renderEntry(t, e, i) {
    var row = document.createElement('div');
    row.className = 'entry ' + (i % 2 ? 'b' : 'a');
    var dot = document.createElement('span'); dot.className = 'dot';
    var body = document.createElement('div'); body.className = 'body';
    var text = document.createElement('div'); text.className = 'text'; text.textContent = e.text || '';
    var photos = photoStrip(e.photos || []);
    var meta = document.createElement('div'); meta.className = 'meta';
    var time = document.createElement('span'); time.textContent = hhmmss(e.at);
    var sup = document.createElement('button');
    sup.className = 'supp-btn';
    sup.type = 'button';
    sup.textContent = '＋补充';
    sup.addEventListener('click', function () { openComposer('addSupplement', { threadId: t.id, entryId: e.id }); });
    meta.appendChild(time);
    meta.appendChild(sup);
    body.appendChild(text);
    body.appendChild(photos);
    body.appendChild(meta);
    row.appendChild(dot);
    row.appendChild(body);
    return row;
  }

  function renderSupplement(t, s, si) {
    var row = document.createElement('div');
    row.className = 'supplement';
    var c = PALETTE[t.color] || PALETTE[0];
    row.style.setProperty('--c', c);
    row.style.setProperty('--cS', rgba(c, (si || 0) % 2 ? 0.14 : 0.07));
    var dot = document.createElement('span'); dot.className = 'dot';
    var body = document.createElement('div'); body.className = 'body';
    var text = document.createElement('div'); text.className = 'text'; text.textContent = s.text || '';
    var photos = photoStrip(s.photos || []);
    var meta = document.createElement('div'); meta.className = 'meta';
    var time = document.createElement('span'); time.textContent = hhmmss(s.at);
    meta.appendChild(time);
    body.appendChild(text);
    body.appendChild(photos);
    body.appendChild(meta);
    row.appendChild(dot);
    row.appendChild(body);
    return row;
  }

  // ---------- composer ----------
  function openComposer(mode, opts) {
    opts = opts || {};
    var now = new Date();
    var base = currentDate + 'T' + pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
    editor = {
      mode: mode,
      threadId: opts.threadId || null,
      entryId: opts.entryId || null,
      exactAt: new Date(base).toISOString(),
      photos: [],
      newPhotoIds: []
    };

    var title = '补充一条';
    var parentText = '';
    if (mode === 'newThread') title = '新的一件事';
    if (mode === 'addEntry') title = '继续记';
    if (mode === 'addSupplement') {
      title = '补充一条';
      var day = state.days[currentDate];
      var t = findThread(day, opts.threadId);
      var e = t && t.entries.filter(function (x) { return x.id === opts.entryId; })[0];
      if (!e) return;
      parentText = String(e.text || '').replace(/\s+/g, ' ').trim();
      if (parentText.length > 60) parentText = parentText.slice(0, 60) + '…';
    }

    el.sheetTitle.textContent = title;
    el.parentQuote.hidden = !parentText;
    el.parentQuote.textContent = parentText;
    el.sheetText.value = '';
    el.sheetTime.value = localInput(editor.exactAt);
    renderComposerPhotos();
    el.sheet.classList.add('open');
    setTimeout(function () {
      el.sheetText.focus();
      syncViewport();
    }, 60);
    setTimeout(syncViewport, 320);
  }

  function closeComposer(deleteNew) {
    if (editor && deleteNew && editor.newPhotoIds.length) {
      editor.newPhotoIds.forEach(function (id) {
        if (db) idbDelete('photos', id).catch(function () {});
        var url = photoCache.get(id);
        if (url) { URL.revokeObjectURL(url); photoCache.delete(id); }
      });
    }
    editor = null;
    el.sheet.classList.remove('open');
    setTimeout(syncViewport, 120);
  }

  function saveComposer() {
    if (!editor) return;
    var text = el.sheetText.value.trim();
    if (!text && !editor.photos.length) { el.sheetText.focus(); return; }
    var raw = el.sheetTime.value;
    var at = (editor.exactAt && raw === localInput(editor.exactAt))
      ? editor.exactAt
      : fromInput(raw || localInput(new Date().toISOString()));
    var day = ensureDay(currentDate);

    if (editor.mode === 'newThread') {
      var last = day.threads.length ? day.threads[day.threads.length - 1].color : -1;
      day.threads.push({
        id: uid(),
        color: pickColor(day, last),
        entries: [{ id: uid(), text: text, at: at, photos: editor.photos.slice(), supplements: [] }]
      });
    } else if (editor.mode === 'addEntry') {
      var t = findThread(day, editor.threadId);
      if (!t) return;
      t.entries.push({ id: uid(), text: text, at: at, photos: editor.photos.slice(), supplements: [] });
    } else if (editor.mode === 'addSupplement') {
      var t2 = findThread(day, editor.threadId);
      if (!t2) return;
      var e = t2.entries.filter(function (x) { return x.id === editor.entryId; })[0];
      if (!e) return;
      if (!e.supplements) e.supplements = [];
      e.supplements.push({ id: uid(), text: text, at: at, photos: editor.photos.slice() });
    }

    closeComposer(false);
    saveState();
    render();
  }

  // ---------- export ----------
  function csvEsc(s) { return '"' + String(s).replace(/"/g, '""') + '"'; }

  function buildCSV() {
    var rows = [['日期', '事序号', '事标题', '层级', '父条目时间', '时间', '文本', '图片']];
    Object.keys(state.days).sort().forEach(function (date) {
      var day = state.days[date];
      threadsSorted(day).forEach(function (t, ti) {
        var title = threadLabel(t);
        entriesSorted(t).forEach(function (e) {
          rows.push([date, '事' + (ti + 1), title, '条目', '', fullTime(e.at), e.text || '', (e.photos || []).map(photoName).join(';')]);
          (e.supplements || []).slice().sort(byAt).forEach(function (s) {
            rows.push([date, '事' + (ti + 1), title, '补充', fullTime(e.at), fullTime(s.at), s.text || '', (s.photos || []).map(photoName).join(';')]);
          });
        });
      });
    });
    return '\ufeff' + rows.map(function (r) { return r.map(csvEsc).join(','); }).join('\r\n');
  }

  function buildJSON() {
    return JSON.stringify({ app: 'NewCure', exportedAt: new Date().toISOString(), state: state }, null, 2);
  }

  function readingPhotos(ids) {
    if (!ids || !ids.length) return '';
    return '<div class="photos">' + ids.map(function (id) {
      return '<img src="' + photoName(id) + '" alt="" loading="lazy">';
    }).join('') + '</div>';
  }

  function buildReadingHTML() {
    var css = 'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;max-width:760px;margin:0 auto;padding:24px 16px;background:#f6f4ef;color:#22211e;line-height:1.7}' +
      'h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;color:#8d877c;margin:30px 0 8px;font-weight:600}' +
      '.goal{background:#fff;border-radius:12px;padding:12px 14px;white-space:pre-wrap;font-size:14px}' +
      '.thread{background:#fff;border-left:4px solid #999;border-radius:12px;margin:12px 0;padding:10px 12px}' +
      '.entry,.supp{padding:7px 0;border-bottom:1px solid #eee}.entry:last-child,.supp:last-child{border-bottom:none}' +
      '.supp{margin-left:18px;border-left:2px dashed #ddd;padding-left:10px}' +
      '.time{font-size:11px;color:#8d877c;margin-bottom:2px}.text{white-space:pre-wrap;font-size:15px}' +
      '.photos img{width:90px;height:90px;object-fit:cover;border-radius:8px;margin:6px 6px 0 0}';

    var out = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>NewCure 记录</title><style>' + css + '</style></head><body>' +
      '<h1>NewCure 记录</h1>' +
      '<div class="goal">' + escapeHtml(state.goal).replace(/\n/g, '<br>') + '</div>';

    Object.keys(state.days).sort().forEach(function (date) {
      out += '<h2>' + escapeHtml(date) + '</h2>';
      var day = state.days[date];
      threadsSorted(day).forEach(function (t) {
        var c = PALETTE[t.color] || PALETTE[0];
        out += '<section class="thread" style="border-left-color:' + c + '">';
        entriesSorted(t).forEach(function (e) {
          out += '<div class="entry"><div class="time">' + escapeHtml(fullTime(e.at)) + '</div>' +
            '<div class="text">' + escapeHtml(e.text || '').replace(/\n/g, '<br>') + '</div>' +
            readingPhotos(e.photos) + '</div>';
          (e.supplements || []).slice().sort(byAt).forEach(function (s) {
            out += '<div class="supp"><div class="time">' + escapeHtml(fullTime(s.at)) + '</div>' +
              '<div class="text">' + escapeHtml(s.text || '').replace(/\n/g, '<br>') + '</div>' +
              readingPhotos(s.photos) + '</div>';
          });
        });
        out += '</section>';
      });
    });
    return out + '</body></html>';
  }

  function collectPhotoIds() {
    var set = new Set();
    Object.keys(state.days).forEach(function (date) {
      state.days[date].threads.forEach(function (t) {
        t.entries.forEach(function (e) {
          (e.photos || []).forEach(function (id) { set.add(id); });
          (e.supplements || []).forEach(function (s) {
            (s.photos || []).forEach(function (id) { set.add(id); });
          });
        });
      });
    });
    return Array.from(set);
  }

  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function makeZip(files) {
    var enc = new TextEncoder();
    var chunks = [];
    var central = [];
    var offset = 0;
    var now = new Date();
    var time = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
    var date = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

    files.forEach(function (f) {
      var name = enc.encode(f.name);
      var data = f.data;
      var crc = crc32(data);

      var lh = new Uint8Array(30 + name.length);
      var lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, time, true);
      lv.setUint16(12, date, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, name.length, true);
      lv.setUint16(28, 0, true);
      lh.set(name, 30);
      chunks.push(lh);
      chunks.push(data);

      var ch = new Uint8Array(46 + name.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, time, true);
      cv.setUint16(14, date, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });

    var centralSize = central.reduce(function (a, c) { return a + c.length; }, 0);
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    var parts = chunks.concat(central);
    parts.push(end);
    return new Blob(parts, { type: 'application/zip' });
  }

  async function buildZip() {
    var files = [];
    files.push({ name: 'data.csv', data: new TextEncoder().encode(buildCSV()) });
    files.push({ name: 'data.json', data: new TextEncoder().encode(buildJSON()) });
    files.push({ name: 'index.html', data: new TextEncoder().encode(buildReadingHTML()) });
    var ids = collectPhotoIds();
    for (var i = 0; i < ids.length; i++) {
      if (!db) break;
      var rec = await idbGet('photos', ids[i]).catch(function () { return null; });
      if (rec && rec.blob) {
        var buf = await rec.blob.arrayBuffer();
        files.push({ name: photoName(ids[i]), data: new Uint8Array(buf) });
      }
    }
    return makeZip(files);
  }

  function downloadBlob(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
  }

  async function exportZip() {
    try {
      var zip = await buildZip();
      var filename = 'NewCure_' + fmtDate(new Date()) + '.zip';
      var file;
      try { file = new File([zip], filename, { type: 'application/zip' }); }
      catch (e) { file = null; }
      state.lastExport = new Date().toISOString();
      saveState();

      var canShare = false;
      try {
        canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] }));
      } catch (e) { canShare = false; }

      if (canShare && navigator.share && file) {
        try {
          await navigator.share({ files: [file], title: 'NewCure 记录' });
          toast('已打开分享');
          closeExport();
          return;
        } catch (e) {
          if (e && e.name === 'AbortError') return;
        }
      }
      downloadBlob(zip, filename);
      toast('已下载 ZIP');
      closeExport();
    } catch (e) {
      console.error('export failed', e);
      toast('导出失败：' + (e && e.message ? e.message : e));
    }
  }

  // ---------- import old CSV ----------
  function readFileText(file) {
    return new Promise(function (resolve, reject) {
      if (file.text) { file.text().then(resolve, reject); return; }
      var reader = new FileReader();
      reader.onload = function () { resolve(String(reader.result || '')); };
      reader.onerror = function () { reject(reader.error || new Error('read failed')); };
      reader.readAsText(file, 'utf-8');
    });
  }

  function parseCSVText(text) {
    text = String(text).replace(/^\uFEFF/, '');
    var rows = [], row = [], field = '', inQuotes = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else {
          field += c;
        }
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === ',') {
        row.push(field); field = '';
      } else if (c === '\n') {
        row.push(field); field = '';
        rows.push(row); row = [];
      } else if (c !== '\r') {
        field += c;
      }
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) {
      return r && r.some(function (x) { return String(x).trim() !== ''; });
    });
  }

  function parseWhen(value) {
    var s = String(value || '').trim();
    if (!s) return null;
    var d = new Date(s.indexOf(' ') >= 0 ? s.replace(' ', 'T') : s);
    if (isNaN(d.getTime())) return null;
    return d.toISOString();
  }

  function importCSVText(text) {
    var rows = parseCSVText(text);
    if (rows.length < 2) throw new Error('文件里没有记录');
    var header = rows[0].map(function (s) { return String(s).trim(); });
    function col(name) { return header.indexOf(name); }
    var dateIdx = col('日期');
    var timeIdx = col('时间');
    var textIdx = col('文本');
    var thingIdx = col('事');
    var titleIdx = col('事标题');
    var levelIdx = col('层级');
    var parentIdx = col('父条目时间');
    if (dateIdx < 0 || timeIdx < 0 || textIdx < 0) {
      throw new Error('找不到“日期 / 时间 / 文本”列，可能不是旧版 CSV');
    }

    var imported = 0, skipped = 0, threadsCreated = 0;
    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      var date = String(row[dateIdx] || '').trim();
      var timeStr = String(row[timeIdx] || '').trim();
      var text = String(row[textIdx] || '');
      var at = parseWhen(timeStr);
      if (!at) { skipped++; continue; }
      if (!date) date = fmtDate(new Date(at));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { skipped++; continue; }
      if (!text.trim()) { skipped++; continue; }

      var label = thingIdx >= 0 ? String(row[thingIdx] || '').trim()
        : (titleIdx >= 0 ? String(row[titleIdx] || '').trim() : '未命名');
      if (!label) label = '未命名';
      var level = levelIdx >= 0 ? String(row[levelIdx] || '').trim() : '条目';

      var day = ensureDay(date);
      var key = date + '|' + label;
      var thread = day.threads.filter(function (t) { return t.legacyKey === key; })[0];
      if (!thread) {
        var last = day.threads.length ? day.threads[day.threads.length - 1].color : -1;
        thread = { id: uid(), color: pickColor(day, last), legacyKey: key, entries: [] };
        day.threads.push(thread);
        threadsCreated++;
      }

      if (level.indexOf('补充') >= 0 && parentIdx >= 0) {
        var parentAt = parseWhen(row[parentIdx]);
        var parent = parentAt && thread.entries.filter(function (e) { return e.at === parentAt; }).slice(-1)[0];
        if (parent) {
          if (!parent.supplements) parent.supplements = [];
          var dupSup = parent.supplements.some(function (s) { return s.at === at && s.text === text; });
          if (!dupSup) { parent.supplements.push({ id: uid(), text: text, at: at, photos: [] }); imported++; }
          else skipped++;
          continue;
        }
      }

      var exists = thread.entries.some(function (e) { return e.at === at && e.text === text; });
      if (exists) { skipped++; continue; }
      thread.entries.push({ id: uid(), text: text, at: at, photos: [], supplements: [] });
      imported++;
    }

    if (!imported) throw new Error('没有可导入的新记录');
    saveState();
    render();
    return { imported: imported, skipped: skipped, threads: threadsCreated };
  }

  async function importCSVFile(file) {
    try {
      var text = await readFileText(file);
      var res = importCSVText(text);
      closeExport();
      toast('导入 ' + res.imported + ' 条，跳过 ' + res.skipped + ' 条');
    } catch (e) {
      toast('导入失败：' + (e && e.message ? e.message : e));
    }
  }

  // ---------- goal ----------
  function openGoal() {
    el.goalInput.value = state.goal || DEFAULT_GOAL;
    el.goalSheet.classList.add('open');
    setTimeout(function () { el.goalInput.focus(); }, 60);
  }
  function closeGoal() { el.goalSheet.classList.remove('open'); }
  function saveGoal() {
    var v = el.goalInput.value.trim();
    state.goal = v || DEFAULT_GOAL;
    saveState();
    closeGoal();
    render();
  }

  // ---------- export sheet ----------
  function openExport() {
    el.exportLast.textContent = state.lastExport ? ('上次导出：' + fullTime(state.lastExport)) : '还没有导出过';
    el.exportSheet.classList.add('open');
  }
  function closeExport() { el.exportSheet.classList.remove('open'); }

  // ---------- install ----------
  function setupInstall() {
    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      el.installBtn.hidden = false;
    });
    el.installBtn.addEventListener('click', async function () {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      try { await deferredPrompt.userChoice; } catch (e) {}
      deferredPrompt = null;
      el.installBtn.hidden = true;
    });
    window.addEventListener('appinstalled', function () {
      deferredPrompt = null;
      el.installBtn.hidden = true;
    });
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) {
      el.installBtn.hidden = true;
    }
  }

  // ---------- toast ----------
  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 1900);
  }

  // ---------- init ----------
  var el = {
    goalSeason: $('goalSeason'),
    goalText: $('goalText'),
    dayLabel: $('dayLabel'),
    stream: $('stream'),
    storageWarn: $('storageWarn'),
    sheet: $('sheet'),
    sheetTitle: $('sheetTitle'),
    parentQuote: $('parentQuote'),
    sheetText: $('sheetText'),
    sheetTime: $('sheetTime'),
    composerPhotos: $('composerPhotos'),
    photoInput: $('photoInput'),
    sheetSave: $('sheetSave'),
    sheetCancel: $('sheetCancel'),
    goalSheet: $('goalSheet'),
    goalInput: $('goalInput'),
    exportSheet: $('exportSheet'),
    exportLast: $('exportLast'),
    importInput: $('importInput'),
    viewer: $('viewer'),
    viewerImg: $('viewerImg'),
    installBtn: $('installBtn')
  };

  function bindEvents() {
    $('prevDay').addEventListener('click', function () { currentDate = addDays(currentDate, -1); render(); });
    $('nextDay').addEventListener('click', function () { currentDate = addDays(currentDate, 1); render(); });
    $('todayBtn').addEventListener('click', function () { currentDate = fmtDate(new Date()); render(); });
    $('newThread').addEventListener('click', function () { openComposer('newThread'); });
    $('editGoal').addEventListener('click', openGoal);
    $('exportBtn').addEventListener('click', openExport);
    el.sheetSave.addEventListener('click', saveComposer);
    el.sheetCancel.addEventListener('click', function () { closeComposer(true); });
    el.photoInput.addEventListener('change', function () {
      if (el.photoInput.files && el.photoInput.files.length) addPhotoFiles(Array.prototype.slice.call(el.photoInput.files));
      el.photoInput.value = '';
    });
    $('goalSave').addEventListener('click', saveGoal);
    $('goalCancel').addEventListener('click', closeGoal);
    $('exportClose').addEventListener('click', closeExport);
    $('exportShare').addEventListener('click', exportZip);
    el.importInput.addEventListener('change', function () {
      if (el.importInput.files && el.importInput.files[0]) importCSVFile(el.importInput.files[0]);
      el.importInput.value = '';
    });
    $('viewerClose').addEventListener('click', closeViewer);
    el.viewer.addEventListener('click', closeViewer);

    el.sheet.addEventListener('click', function (ev) { if (ev.target === el.sheet) closeComposer(true); });
    el.goalSheet.addEventListener('click', function (ev) { if (ev.target === el.goalSheet) closeGoal(); });
    el.exportSheet.addEventListener('click', function (ev) { if (ev.target === el.exportSheet) closeExport(); });

    window.addEventListener('pagehide', function () {
      if (db && !DEMO) idbPut('kv', state, 'state').catch(function () {});
    });
  }

  async function init() {
    bindEvents();
    try {
      db = await openDB();
    } catch (e) {
      console.warn('db failed', e);
      db = null;
      showWarn('本地数据库不可用：记录只能保存在当前页面，关掉就会丢；请先导出备份，或用 Chrome 打开 HTTPS 地址。');
    }
    state = await loadState();
    render();
    setupInstall();

    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncViewport);
      window.visualViewport.addEventListener('scroll', syncViewport);
    }
    syncViewport();

    if (navigator.storage && navigator.storage.persist) {
      navigator.storage.persist().catch(function () {});
    }
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.protocol === 'http:')) {
      navigator.serviceWorker.register('./sw.js').catch(function (e) { console.warn('sw failed', e); });
    }
  }

  init();
})();
