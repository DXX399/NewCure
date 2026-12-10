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
  var eventEditor = null;
  var deferredPrompt = null;
  var saveTimer = null;
  var photoCache = new Map();
  var ui = { open: {}, checkinOpen: false, planEditors: null, classifyOtherId: null, classifyValue: '', knowledgeParent: null, knowledgeMode: 'leaf', earlyChildId: null, todoRange: 'today', todoEditingId: null, todoShowCompleted: false, manageBase: {}, counterParentId: null, counterEditId: null };

  // ---------- utils ----------
  function $(id) { return document.getElementById(id); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function pad(n) { return String(n).padStart(2, '0'); }
  function fmtDate(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseDate(s) { var p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function addDays(s, n) { var d = parseDate(s); d.setDate(d.getDate() + n); return fmtDate(d); }
  function weekLabel(s) { var d = parseDate(s); return (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + '日一二三四五六'[d.getDay()]; }
  function hhmm(iso) { var d = new Date(iso); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fullTime(iso) { var d = new Date(iso); return fmtDate(d) + ' ' + hhmm(iso); }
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
    var e = t.entries[0];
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
  function isToday(date) { return date === fmtDate(new Date()); }
  function weekStart(date) {
    var d = parseDate(date);
    var day = d.getDay(); // 0 Sun
    var diff = (day + 6) % 7; // Monday start
    d.setDate(d.getDate() - diff);
    return fmtDate(d);
  }
  function nowMinutes() { var d = new Date(); return d.getHours() * 60 + d.getMinutes(); }
  function cutoffMinutes(s) {
    var p = String(s || '22:10').split(':').map(Number);
    return (p[0] || 0) * 60 + (p[1] || 0);
  }

  // ---------- default checklist ----------
  function defaultChecklist() {
    function counter(id, label) { return { id: id, label: label, type: 'counter' }; }
    function early(id, label, cutoff) { return { id: id, label: label, type: 'early', cutoff: cutoff || '22:10' }; }
    return {
      version: 1,
      title: '第一季打卡清单',
      base: [
        { id: '健康', label: '健康', type: 'base', children: [
          counter('健康/少久坐', '少久坐'),
          counter('健康/体态意识', '体态意识'),
          counter('健康/发现有害想法并制止', '发现有害想法并制止')
        ] },
        { id: '精力', label: '精力', type: 'base', children: [
          early('精力/早睡', '早睡', '22:10'),
          counter('精力/小憩', '小憩')
        ] },
        { id: '身材', label: '身材', type: 'base', children: [
          counter('身材/胸', '胸'),
          counter('身材/背', '背'),
          counter('身材/腿', '腿'),
          counter('身材/肩', '肩'),
          counter('身材/腹', '腹')
        ] }
      ],
      crafts: [
        { id: '专业', label: '专业', type: 'curriculum', priority: 'T1', children: [] },
        { id: '逻辑', label: '逻辑', type: 'curriculum', priority: 'T2', children: [] },
        { id: '文言', label: '文言', type: 'curriculum', children: [
          { id: '文言/古诗词', label: '古诗词', type: 'group', priority: 'T1', children: [] },
          { id: '文言/古文', label: '古文', type: 'group', priority: 'T3', children: [] }
        ] },
        { id: '历史', label: '历史', type: 'curriculum', priority: 'T4', children: [] },
        { id: '写字', label: '写字', type: 'accumulation', unit: 'day', priority: 'T4' },
        { id: '英语', label: '英语', type: 'accumulation', unit: 'day', priority: 'T1' },
        { id: '阅读', label: '阅读', type: 'accumulation', unit: 'day', priority: 'T1' },
        { id: '其他', label: '其他', type: 'record' }
      ]
    };
  }

  // ---------- state ----------
  function defaultStages() {
    var lines = DEFAULT_GOAL.split('\n');
    return [{
      id: 'stage-1',
      title: lines[0] || '第一季',
      text: lines.slice(1).join('\n'),
      start: '2026-11-26',
      end: null
    }];
  }

  function defaultState() {
    return {
      version: 5,
      goal: DEFAULT_GOAL,
      season: { start: '2026-11-26', end: null },
      stages: defaultStages(),
      days: {},
      checklist: defaultChecklist(),
      checkins: {},
      progress: {},
      plan: { weekStart: null, days: {}, overrides: {} },
      todos: [],
      lastExport: null
    };
  }

  function normalizeState(s) {
    if (!s.days) s.days = {};
    if (!s.goal) s.goal = DEFAULT_GOAL;
    if (!s.season) {
      var keys = Object.keys(s.days).sort();
      s.season = { start: keys[0] || '2026-11-26', end: null };
    }
    if (!s.checklist || !s.checklist.base || !s.checklist.crafts) s.checklist = defaultChecklist();
    if (!s.checkins) s.checkins = {};
    if (!s.progress) s.progress = {};
    if (!s.plan) s.plan = { weekStart: null, days: {}, overrides: {} };
    if (!s.plan.overrides) s.plan.overrides = {};
    if (!s.todos) s.todos = [];
    var oldVersion = Number(s.version || 0);
    if (oldVersion < 5) {
      if (!s.stages || !s.stages.length) {
        var seasonStart = (s.season && s.season.start) || '2026-11-26';
        var currentLines = String(s.goal || DEFAULT_GOAL).split('\n');
        var currentStage = {
          id: 'stage-current',
          title: currentLines[0] || '当前阶段',
          text: currentLines.slice(1).join('\n'),
          start: seasonStart,
          end: null
        };
        if (seasonStart > '2026-11-26') {
          var firstLines = DEFAULT_GOAL.split('\n');
          s.stages = [
            {
              id: 'stage-1',
              title: firstLines[0] || '第一季',
              text: firstLines.slice(1).join('\n'),
              start: '2026-11-26',
              end: addDays(seasonStart, -1)
            },
            Object.assign({}, currentStage, { id: 'stage-2' })
          ];
        } else {
          s.stages = [currentStage];
        }
      }
      if (!s.checklist.crafts.some(function (c) { return c.id === '阅读' || c.label === '阅读'; })) {
        var reading = { id: '阅读', label: '阅读', type: 'accumulation', unit: 'day', priority: 'T1' };
        var otherIdx = -1;
        s.checklist.crafts.forEach(function (c, i) { if (c.id === '其他' || c.label === '其他') otherIdx = i; });
        if (otherIdx >= 0) s.checklist.crafts.splice(otherIdx, 0, reading);
        else s.checklist.crafts.push(reading);
      }
      if (s.plan) {
        s.plan.weekStart = null;
        s.plan.days = {};
        if (!s.plan.overrides) s.plan.overrides = {};
      }
    }
    s.stages = (s.stages || []).map(function (st, i) {
      return {
        id: st.id || ('stage-' + (i + 1)),
        title: st.title || ('第' + (i + 1) + '季'),
        text: st.text || '',
        start: st.start || '2026-11-26',
        end: st.end || null
      };
    }).sort(function (a, b) { return String(a.start).localeCompare(String(b.start)); });
    if (!s.stages.length) s.stages = defaultStages();
    if (!s.stages.some(function (st) { return !st.end; })) {
      s.stages[s.stages.length - 1].end = null;
    }
    if (oldVersion < 4) {
      Object.keys(s.checkins).forEach(function (date) {
        var ci = s.checkins[date];
        if (!ci) return;
        if (!ci.counterNotes) ci.counterNotes = {};
        Object.keys(ci.counters || {}).forEach(function (itemId) {
          var events = ci.counters[itemId] || [];
          var kept = [];
          events.forEach(function (e) {
            var text = String(e.text || '').trim();
            kept.push({ id: e.id || uid(), at: e.at || new Date().toISOString() });
            if (text) {
              if (!ci.counterNotes[itemId]) ci.counterNotes[itemId] = [];
              var exists = ci.counterNotes[itemId].some(function (n) {
                return n.at === e.at && String(n.text || '') === text;
              });
              if (!exists) ci.counterNotes[itemId].push({ id: uid(), at: e.at || new Date().toISOString(), text: text });
            }
          });
          ci.counters[itemId] = kept;
        });
      });
    }
    s.version = 5;
    return s;
  }

  function emptyCheckin() {
    return { base: {}, counters: {}, counterNotes: {}, earlySleep: null, accumulated: {}, passedToday: {}, other: [] };
  }
  function getCheckin(date) {
    return state.checkins[date] || emptyCheckin();
  }
  function ensureCheckin(date) {
    if (!state.checkins[date]) state.checkins[date] = emptyCheckin();
    return state.checkins[date];
  }
  function hasCheckinActivity(ci) {
    if (!ci) return false;
    if (Object.keys(ci.base || {}).some(function (k) { return !!ci.base[k]; })) return true;
    if (Object.keys(ci.counters || {}).some(function (k) { return (ci.counters[k] || []).length > 0; })) return true;
    if (Object.keys(ci.counterNotes || {}).some(function (k) { return (ci.counterNotes[k] || []).length > 0; })) return true;
    if (ci.earlySleep) return true;
    if (Object.keys(ci.accumulated || {}).some(function (k) { return !!ci.accumulated[k]; })) return true;
    if (Object.keys(ci.passedToday || {}).some(function (k) { return !!ci.passedToday[k]; })) return true;
    if ((ci.other || []).length > 0) return true;
    return false;
  }
  function pruneEmptyCheckins() {
    Object.keys(state.checkins || {}).forEach(function (d) {
      if (!hasCheckinActivity(state.checkins[d])) delete state.checkins[d];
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
      pruneEmptyCheckins();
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

  // ---------- photos (main log, unchanged) ----------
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

  // ---------- checklist helpers ----------
  function leavesOf(node) {
    if (!node) return [];
    if (node.type === 'leaf') return [node];
    var out = [];
    (node.children || []).forEach(function (c) { out = out.concat(leavesOf(c)); });
    return out;
  }
  function progressOf(node, date) {
    var leaves = leavesOf(node);
    if (!leaves.length) return { passed: 0, total: 0, pct: 0 };
    var passed = leaves.filter(function (l) {
      var p = state.progress[l.id];
      return p && p <= date;
    }).length;
    return { passed: passed, total: leaves.length, pct: Math.round(passed / leaves.length * 100) };
  }
  function anyPassedOn(node, date) {
    return leavesOf(node).some(function (l) { return state.progress[l.id] === date; });
  }
  function accumDays(id, date) {
    var n = 0;
    Object.keys(state.checkins).forEach(function (d) {
      if (d > date) return;
      var ci = state.checkins[d];
      if (ci && ci.accumulated && ci.accumulated[id]) n++;
    });
    return n;
  }
  function otherEntries(date) {
    var out = [];
    Object.keys(state.checkins).forEach(function (d) {
      if (d > date) return;
      var ci = state.checkins[d];
      (ci.other || []).forEach(function (e) {
        out.push({ id: e.id, at: e.at, text: e.text, category: e.category || null, date: fmtDate(new Date(e.at)) });
      });
    });
    out.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    return out;
  }
  function otherToday(date) {
    return otherEntries(date).some(function (e) { return e.date === date; });
  }
  function touchedCount(date) {
    var ci = getCheckin(date);
    var n = 0;
    state.checklist.base.forEach(function (g) { if (ci.base[g.id]) n++; });
    state.checklist.crafts.forEach(function (c) {
      if (c.type === 'curriculum') {
        if (anyPassedOn(c, date)) n++;
      } else if (c.type === 'accumulation') {
        if (ci.accumulated && ci.accumulated[c.id]) n++;
      } else if (c.type === 'record') {
        if (otherToday(date)) n++;
      }
    });
    return n;
  }
  function totalCategories() {
    return state.checklist.base.length + state.checklist.crafts.length;
  }

  // ---------- plan ----------
  var PRIORITY_BY_LABEL = { '专业': 'T1', '英语': 'T1', '阅读': 'T1', '古诗词': 'T1', '逻辑': 'T2', '古文': 'T3', '历史': 'T4', '写字': 'T4' };
  var PRIORITY_ORDER = { 'T1': 1, 'T2': 2, 'T3': 3, 'T4': 4, 'T5': 5 };
  function planUnits() {
    var units = [];
    state.checklist.crafts.forEach(function (c) {
      if (c.type === 'record') return;
      if (c.type === 'curriculum') {
        var kids = (c.children || []).filter(function (x) { return x.type === 'group' && x.priority; });
        if (kids.length) {
          kids.forEach(function (k) {
            units.push({ id: k.id, label: k.label, priority: k.priority || PRIORITY_BY_LABEL[k.label] });
          });
          return;
        }
      }
      var p = c.priority || PRIORITY_BY_LABEL[c.label];
      if (p) units.push({ id: c.id, label: c.label, priority: p });
    });
    return units;
  }
  function seeded(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () {
      h += 0x6D2B79F5;
      var t = h;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function generatePlan(ws) {
    var units = planUnits();
    var days = {};
    if (!units.length) {
      state.plan = { weekStart: ws, days: {}, overrides: state.plan.overrides || {} };
      return;
    }
    var targets = { '专业': 4, '英语': 3, '阅读': 3, '古诗词': 2, '逻辑': 3, '古文': 2, '历史': 2, '写字': 2 };
    var counts = {};
    units.forEach(function (u) {
      var n = targets[u.label];
      if (!n) n = 1;
      counts[u.id] = n;
    });
    var total = Object.keys(counts).reduce(function (a, k) { return a + counts[k]; }, 0);
    while (total < 21) {
      var extra = units[total % units.length];
      counts[extra.id] = (counts[extra.id] || 0) + 1;
      total++;
    }
    while (total > 21) {
      var last = units[units.length - 1];
      if (!counts[last.id]) break;
      counts[last.id]--;
      total--;
    }
    var rnd = seeded(ws);
    var dayLists = [];
    for (var d0 = 0; d0 < 7; d0++) dayLists.push({ date: addDays(ws, d0), list: [] });
    units.forEach(function (u) {
      var n = counts[u.id] || 0;
      for (var k = 0; k < n; k++) {
        var candidates = dayLists.filter(function (d) {
          return d.list.length < 3 && !d.list.some(function (x) { return x.label === u.label; });
        });
        if (!candidates.length) {
          candidates = dayLists.filter(function (d) { return d.list.length < 3; });
        }
        candidates.sort(function (a, b) {
          if (a.list.length !== b.list.length) return a.list.length - b.list.length;
          return rnd() - 0.5;
        });
        if (candidates.length) candidates[0].list.push(u);
      }
    });
    dayLists.forEach(function (d) {
      while (d.list.length < 3) {
        var fill = units.filter(function (u) { return !d.list.some(function (x) { return x.label === u.label; }); })[0] || units[0];
        d.list.push(fill);
      }
      for (var i = d.list.length - 1; i > 0; i--) {
        var j = Math.floor(rnd() * (i + 1));
        var tmp = d.list[i]; d.list[i] = d.list[j]; d.list[j] = tmp;
      }
    });
    var outDays = {};
    dayLists.forEach(function (d) {
      outDays[d.date] = d.list.map(function (x) { return x.id; });
    });
    state.plan = { weekStart: ws, days: outDays, overrides: state.plan.overrides || {} };
  }
  function ensurePlan(date) {
    var ws = weekStart(date);
    var need = !state.plan || state.plan.weekStart !== ws || !state.plan.days;
    if (!need) {
      for (var i = 0; i < 7; i++) {
        if (!state.plan.days[addDays(ws, i)]) { need = true; break; }
      }
    }
    if (need) generatePlan(ws);
  }
  function todayUnits(date) {
    ensurePlan(date);
    var ids = (state.plan.overrides && state.plan.overrides[date]) || state.plan.days[date] || [];
    var all = planUnits();
    return ids.map(function (id) {
      return all.filter(function (u) { return u.id === id; })[0];
    }).filter(Boolean);
  }

  // ---------- stages / season ----------
  function stageForDate(date) {
    var stages = (state.stages || []).slice().sort(function (a, b) { return String(a.start).localeCompare(String(b.start)); });
    if (!stages.length) return null;
    for (var i = 0; i < stages.length; i++) {
      var st = stages[i];
      if (date >= st.start && (!st.end || date <= st.end)) return st;
    }
    if (date < stages[0].start) return stages[0];
    return stages[stages.length - 1];
  }
  function activeStage() {
    var stages = state.stages || [];
    return stages.filter(function (st) { return !st.end; })[0] || stages[stages.length - 1] || null;
  }
  function stageEditable(stage) {
    return !!stage && !stage.end && isToday(currentDate) && currentDate >= stage.start;
  }
  function stageRange(stage) {
    if (!stage) return '';
    return stage.start + '----' + (stage.end || '');
  }
  function renderSeasonRange() {
    el.seasonRange.textContent = stageRange(stageForDate(currentDate));
  }

  // ---------- startup ----------
  function renderStartup() {
    el.adjustPlan.disabled = !isToday(currentDate);
    var line = el.startupLine;
    line.innerHTML = '';
    function add(text, cls) {
      var s = document.createElement('span');
      if (cls) s.className = cls;
      s.textContent = text;
      line.appendChild(s);
      return s;
    }
    add('底座', 'tag');
    state.checklist.base.forEach(function (g, i) {
      if (i) add('·', 'sep');
      add(g.label);
    });
    add('｜', 'sep');
    add('手艺', 'tag');
    var units = todayUnits(currentDate);
    if (!units.length) {
      add('未安排');
    } else {
      units.forEach(function (u, i) {
        if (i) add('·', 'sep');
        add(u.label, 'unit');
      });
    }
  }

  // ---------- todos ----------
  function todoToday() { return currentDate; }
  function actualToday() { return fmtDate(new Date()); }
  function todoDateLabel(date) {
    var day = todoToday();
    if (date === day) return day === actualToday() ? '今天' : '当天';
    if (date === addDays(day, -1)) return '昨天';
    if (date === addDays(day, 1)) return '明天';
    return weekLabel(date);
  }
  function todoSort(a, b) {
    if (a.date !== b.date) return String(a.date).localeCompare(String(b.date));
    var at = a.time || '99:99';
    var bt = b.time || '99:99';
    if (at !== bt) return String(at).localeCompare(String(bt));
    return String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
  }
  function isTodoOverdue(t) { return !t.done && t.date < todoToday(); }
  function todoRangeTasks(range) {
    var today = todoToday();
    var ws = weekStart(today);
    var we = addDays(ws, 6);
    return (state.todos || []).filter(function (t) {
      if (range === 'today') return t.date === today;
      if (range === 'week') return t.date >= ws && t.date <= we;
      return true;
    }).sort(todoSort);
  }
  function todoUnfinishedToday() {
    return (state.todos || []).filter(function (t) { return t.date === todoToday() && !t.done; }).sort(todoSort);
  }
  function todoOverdue() {
    return (state.todos || []).filter(isTodoOverdue).sort(todoSort);
  }
  function renderTodoCard() {
    var today = todoToday();
    var todayAll = (state.todos || []).filter(function (t) { return t.date === today; });
    var unfinished = todayAll.filter(function (t) { return !t.done; });
    var overdue = todoOverdue();
    var summary = todoDateLabel(today) + ' ' + todayAll.length + ' 件';
    if (unfinished.length) summary += ' · 未完成 ' + unfinished.length;
    if (overdue.length) summary += ' · 逾期 ' + overdue.length;
    el.todoSummary.textContent = summary;
    el.todoPreview.innerHTML = '';
    var preview = unfinished.slice(0, 2);
    if (!preview.length) preview = overdue.slice(0, 2);
    if (!preview.length) {
      var empty = document.createElement('div');
      empty.className = 'todo-empty';
      empty.textContent = todoDateLabel(today) + '没有未完成的待办。点“全部”加一条。';
      el.todoPreview.appendChild(empty);
      return;
    }
    preview.forEach(function (t) {
      var row = document.createElement('div');
      row.className = 'todo-preview-row' + (isTodoOverdue(t) ? ' todo-overdue' : '');
      row.appendChild(ckText('tdot', ''));
      row.appendChild(ckText('ttext', t.text || ''));
      var meta = [];
      if (t.time) meta.push(t.time);
      if (isTodoOverdue(t)) meta.push('逾期');
      if (meta.length) row.appendChild(ckText('tmeta', meta.join(' · ')));
      el.todoPreview.appendChild(row);
    });
  }
  function openTodoSheet() {
    ui.todoRange = 'today';
    ui.todoEditingId = null;
    ui.todoShowCompleted = false;
    el.todoText.value = '';
    el.todoDate.value = todoToday();
    el.todoTime.value = '';
    el.todoSave.textContent = '添加';
    el.todoCancelEdit.hidden = true;
    renderTodoSheet();
    el.todoSheet.classList.add('open');
    setTimeout(function () { el.todoText.focus(); }, 60);
  }
  function closeTodoSheet() {
    el.todoSheet.classList.remove('open');
    ui.todoEditingId = null;
  }
  function setTodoRange(range) {
    ui.todoRange = range;
    renderTodoSheet();
  }
  function todoTaskRow(t) {
    var row = document.createElement('div');
    row.className = 'todo-item' + (t.done ? ' is-done' : '');
    var box = document.createElement('button');
    box.className = 'tbox';
    box.type = 'button';
    box.textContent = t.done ? '✓' : '';
    box.addEventListener('click', function () { toggleTodo(t.id); });
    row.appendChild(box);
    var body = document.createElement('div');
    body.className = 'tbody';
    body.appendChild(ckText('ttext', t.text || ''));
    var meta = document.createElement('div');
    meta.className = 'tmeta';
    var bits = [todoDateLabel(t.date)];
    if (t.time) bits.push(t.time);
    if (isTodoOverdue(t)) bits.push('逾期');
    meta.textContent = bits.join(' · ');
    body.appendChild(meta);
    row.appendChild(body);
    var actions = document.createElement('div');
    actions.className = 'tactions';
    var edit = document.createElement('button');
    edit.className = 'tact-edit';
    edit.type = 'button';
    edit.textContent = '改';
    edit.addEventListener('click', function () { startTodoEdit(t.id); });
    var del = document.createElement('button');
    del.className = 'tact-del';
    del.type = 'button';
    del.textContent = '×';
    del.addEventListener('click', function () { deleteTodo(t.id); });
    actions.appendChild(edit);
    actions.appendChild(del);
    row.appendChild(actions);
    return row;
  }
  function renderTodoSheet() {
    ['today', 'week', 'all'].forEach(function (r) {
      var btn = $('todoRange' + r.charAt(0).toUpperCase() + r.slice(1));
      if (btn) btn.classList.toggle('is-active', ui.todoRange === r);
    });
    var dayLabel = todoDateLabel(todoToday());
    var todayBtn = $('todoRangeToday');
    if (todayBtn) todayBtn.textContent = dayLabel;
    var title = el.todoSheet.querySelector('.sheet-title');
    if (title) title.textContent = '待办 · ' + dayLabel;
    el.todoList.innerHTML = '';
    var range = ui.todoRange || 'today';
    var tasks = todoRangeTasks(range);
    var overdue = range === 'today' ? todoOverdue() : [];
    var open = range === 'today' ? tasks : tasks.filter(function (t) { return !t.done; });
    var done = range === 'today' ? [] : tasks.filter(function (t) { return t.done; });
    function section(title, list) {
      if (!list.length) return;
      var box = document.createElement('div');
      box.className = 'todo-section';
      if (title) box.appendChild(ckText('todo-section-title', title));
      list.forEach(function (t) { box.appendChild(todoTaskRow(t)); });
      el.todoList.appendChild(box);
    }
    if (overdue.length) section('逾期', overdue);
    if (range === 'today') {
      section(dayLabel, open);
    } else {
      section('', open);
    }
    if (!overdue.length && !tasks.length) {
      var empty = document.createElement('div');
      empty.className = 'todo-empty';
      empty.textContent = '这个范围没有待办。';
      el.todoList.appendChild(empty);
    }
    if (done.length) {
      var toggle = document.createElement('button');
      toggle.className = 'todo-done-toggle';
      toggle.type = 'button';
      toggle.textContent = (ui.todoShowCompleted ? '收起已完成' : '已完成 ' + done.length + ' 件') + (ui.todoShowCompleted ? '' : ' · 展开');
      toggle.addEventListener('click', function () {
        ui.todoShowCompleted = !ui.todoShowCompleted;
        renderTodoSheet();
      });
      el.todoList.appendChild(toggle);
      if (ui.todoShowCompleted) section('已完成', done);
    }
  }
  function saveTodo() {
    var text = el.todoText.value.trim();
    if (!text) { el.todoText.focus(); return; }
    var date = el.todoDate.value || todoToday();
    var time = el.todoTime.value || '';
    if (ui.todoEditingId) {
      var t = (state.todos || []).filter(function (x) { return x.id === ui.todoEditingId; })[0];
      if (t) { t.text = text; t.date = date; t.time = time; }
    } else {
      if (!state.todos) state.todos = [];
      state.todos.push({ id: uid(), text: text, date: date, time: time, done: false, createdAt: new Date().toISOString() });
    }
    cancelTodoEdit();
    saveState();
    renderTodoCard();
    renderTodoSheet();
  }
  function startTodoEdit(id) {
    var t = (state.todos || []).filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    ui.todoEditingId = id;
    el.todoText.value = t.text || '';
    el.todoDate.value = t.date;
    el.todoTime.value = t.time || '';
    el.todoSave.textContent = '保存';
    el.todoCancelEdit.hidden = false;
    el.todoText.focus();
  }
  function cancelTodoEdit() {
    ui.todoEditingId = null;
    el.todoText.value = '';
    el.todoDate.value = todoToday();
    el.todoTime.value = '';
    el.todoSave.textContent = '添加';
    el.todoCancelEdit.hidden = true;
  }
  function toggleTodo(id) {
    var t = (state.todos || []).filter(function (x) { return x.id === id; })[0];
    if (!t) return;
    t.done = !t.done;
    t.doneAt = t.done ? new Date().toISOString() : null;
    saveState();
    renderTodoCard();
    renderTodoSheet();
  }
  function deleteTodo(id) {
    if (!confirm('删除这条待办？')) return;
    state.todos = (state.todos || []).filter(function (x) { return x.id !== id; });
    if (ui.todoEditingId === id) cancelTodoEdit();
    saveState();
    renderTodoCard();
    renderTodoSheet();
  }

  // ---------- checkin render ----------
  function ckRow(className) {
    var row = document.createElement('div');
    row.className = className || 'ck-row';
    return row;
  }
  function ckBox(done, interactive, onClick) {
    var b = document.createElement(interactive ? 'button' : 'span');
    b.className = 'ck-box';
    if (interactive) b.type = 'button';
    b.textContent = done ? '✓' : '';
    if (onClick) {
      b.addEventListener('click', function (ev) {
        ev.stopPropagation();
        onClick();
      });
    }
    return b;
  }
  function ckLabel(text) {
    var s = document.createElement('span');
    s.className = 'ck-label';
    s.textContent = text;
    return s;
  }
  function ckText(cls, text) {
    var s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    return s;
  }
  function expandableText(text, cls) {
    var wrap = document.createElement('div');
    wrap.className = 'ck-text-wrap';
    var body = document.createElement('div');
    body.className = cls;
    body.textContent = text || '';
    var long = String(text || '').length > 90 || (String(text || '').match(/\n/g) || []).length >= 3;
    if (long) {
      body.classList.add('is-clamped');
      var btn = document.createElement('button');
      btn.className = 'ck-expand';
      btn.type = 'button';
      btn.textContent = '展开';
      btn.addEventListener('click', function (ev) {
        ev.stopPropagation();
        var clamped = body.classList.toggle('is-clamped');
        btn.textContent = clamped ? '展开' : '收起';
      });
      wrap.appendChild(body);
      wrap.appendChild(btn);
    } else {
      wrap.appendChild(body);
    }
    return wrap;
  }
  function entryText(text) {
    var wrap = document.createElement('div');
    wrap.className = 'entry-text-wrap';
    var body = document.createElement('div');
    body.className = 'text';
    body.textContent = text || '';
    var s = String(text || '');
    var long = s.length > 150 || (s.match(/\n/g) || []).length >= 5;
    if (long) {
      body.classList.add('is-clamped');
      var btn = document.createElement('button');
      btn.className = 'entry-expand';
      btn.type = 'button';
      btn.textContent = '展开';
      btn.addEventListener('click', function () {
        var clamped = body.classList.toggle('is-clamped');
        btn.textContent = clamped ? '展开' : '收起';
      });
      wrap.appendChild(body);
      wrap.appendChild(btn);
    } else {
      wrap.appendChild(body);
    }
    return wrap;
  }

  function ckChev(open) {
    var s = document.createElement('span');
    s.className = 'ck-chev';
    s.textContent = open ? '▾' : '›';
    return s;
  }
  function toggleOpen(id) {
    ui.open[id] = !ui.open[id];
    renderCheckin();
  }

  function renderCheckin() {
    var editable = isToday(currentDate);
    var date = currentDate;
    var ci = getCheckin(date);
    el.checkinCount.textContent = touchedCount(date) + ' / ' + totalCategories();
    el.pastNote.hidden = editable;
    el.checkinToggle.textContent = ui.checkinOpen ? '收起 ▴' : '展开 ▾';
    el.checkinBody.style.display = ui.checkinOpen ? '' : 'none';
    if (!ui.checkinOpen) return;

    el.checkinBody.innerHTML = '';

    state.checklist.base.forEach(function (g) {
      el.checkinBody.appendChild(renderBaseGroup(g, ci, editable, date));
    });
    state.checklist.crafts.forEach(function (c) {
      if (c.type === 'curriculum') el.checkinBody.appendChild(renderCurriculum(c, ci, editable, date));
      else if (c.type === 'accumulation') el.checkinBody.appendChild(renderAccumulation(c, ci, editable, date));
      else if (c.type === 'record') el.checkinBody.appendChild(renderOther(ci, editable, date));
    });

    var hint = document.createElement('div');
    hint.className = 'ck-hint';
    hint.textContent = '底座计数只看今天；导出会汇总所有天。知识点学过一次就变浅锁定；其他只累计条数，今天记的在上、以前的浅色。';
    el.checkinBody.appendChild(hint);
  }

  function baseHasActivity(g, ci) {
    return (g.children || []).some(function (child) {
      if (child.archived) return false;
      if (child.type === 'early') return !!ci.earlySleep;
      var cnt = (ci.counters && ci.counters[child.id]) ? ci.counters[child.id].length : 0;
      var notes = (ci.counterNotes && ci.counterNotes[child.id]) ? ci.counterNotes[child.id].length : 0;
      return cnt > 0 || notes > 0;
    });
  }

  function renderBaseGroup(g, ci, editable, date) {
    var open = !!ui.open[g.id];
    var row = ckRow('ck-row' + (open ? ' is-open' : ''));
    var done = !!ci.base[g.id];
    if (done) row.classList.add('is-done');
    row.appendChild(ckBox(done, editable, function () {
      if (!editable) return;
      var c = ensureCheckin(date);
      c.base[g.id] = !c.base[g.id];
      saveState(); renderCheckin();
    }));
    row.appendChild(ckLabel(g.label));
    if (baseHasActivity(g, ci)) row.appendChild(ckText('ck-dot', ''));
    row.appendChild(ckChev(open));
    row.addEventListener('click', function () { toggleOpen(g.id); });
    var wrap = document.createElement('div');
    wrap.appendChild(row);
    if (open) {
      var detail = document.createElement('div');
      detail.className = 'ck-detail';
      var manageable = !!ui.manageBase[g.id];
      (g.children || []).filter(function (c) { return !c.archived; }).forEach(function (child) {
        if (child.type === 'early') detail.appendChild(renderEarly(child, ci, editable, date));
        else detail.appendChild(renderCounter(g, child, ci, editable, date));
      });
      var mrow = document.createElement('div');
      mrow.className = 'ck-manage-row';
      var add = document.createElement('button');
      add.className = 'ck-manage-btn';
      add.type = 'button';
      add.textContent = '＋ 计数';
      add.addEventListener('click', function () { openCounterSheet(g.id, null); });
      var manage = document.createElement('button');
      manage.className = 'ck-manage-btn';
      manage.type = 'button';
      manage.textContent = manageable ? '完成管理' : '管理计数';
      manage.addEventListener('click', function () {
        ui.manageBase[g.id] = !ui.manageBase[g.id];
        renderCheckin();
      });
      mrow.appendChild(add);
      mrow.appendChild(manage);
      if (editable) detail.appendChild(mrow);
      if (manageable && editable) {
        var archived = (g.children || []).filter(function (c) { return c.archived && c.type === 'counter'; });
        if (archived.length) {
          detail.appendChild(ckText('ck-archive-title', '已归档'));
          archived.forEach(function (c) {
            var ar = document.createElement('div');
            ar.className = 'ck-archive-row';
            ar.appendChild(ckText('', c.label));
            var restore = document.createElement('button');
            restore.type = 'button';
            restore.textContent = '恢复';
            restore.addEventListener('click', function () { restoreCounter(c.id); });
            ar.appendChild(restore);
            detail.appendChild(ar);
          });
        }
      }
      wrap.appendChild(detail);
    }
    return wrap;
  }

  function renderCounter(parent, child, ci, editable, date) {
    var events = (ci.counters[child.id] || []).slice().sort(byAt);
    var notes = (ci.counterNotes && ci.counterNotes[child.id] ? ci.counterNotes[child.id] : []).slice().sort(byAt);
    var box = document.createElement('div');
    box.className = 'ck-counter';
    var head = document.createElement('div');
    head.className = 'ck-counter-head';
    var name = document.createElement('span'); name.className = 'ck-counter-name'; name.textContent = child.label;
    var countText = '今日 ' + events.length + ' 次';
    if (events.length) countText += ' · 最后 ' + hhmm(events[events.length - 1].at);
    var count = document.createElement('span'); count.className = 'ck-counter-count'; count.textContent = countText;
    head.appendChild(name); head.appendChild(count);
    if (editable) {
      var actions = document.createElement('span');
      actions.className = 'ck-counter-actions';
      var minus = document.createElement('button');
      minus.className = 'ck-counter-btn';
      minus.type = 'button';
      minus.textContent = '−';
      minus.disabled = !events.length;
      minus.setAttribute('aria-label', '减少一次');
      minus.addEventListener('click', function () { minusCount(child.id); });
      var plus = document.createElement('button');
      plus.className = 'ck-counter-btn ck-counter-plus';
      plus.type = 'button';
      plus.textContent = '+';
      plus.setAttribute('aria-label', '增加一次');
      plus.addEventListener('click', function () { addCount(child.id); });
      var noteBtn = document.createElement('button');
      noteBtn.className = 'ck-counter-note';
      noteBtn.type = 'button';
      noteBtn.textContent = '备注';
      noteBtn.addEventListener('click', function () {
        openNoteComposer('counterNote', child.id, null, child.label + ' · 备注');
      });
      actions.appendChild(minus); actions.appendChild(plus); actions.appendChild(noteBtn);
      head.appendChild(actions);
    }
    box.appendChild(head);
    if (editable && ui.manageBase[parent.id]) {
      var mng = document.createElement('div');
      mng.className = 'ck-counter-manage';
      var editCount = document.createElement('button');
      editCount.type = 'button';
      editCount.textContent = '改';
      editCount.addEventListener('click', function () { openCounterSheet(parent.id, child); });
      var archiveCount = document.createElement('button');
      archiveCount.type = 'button';
      archiveCount.textContent = '归档';
      archiveCount.addEventListener('click', function () { archiveCounter(child.id); });
      mng.appendChild(editCount);
      mng.appendChild(archiveCount);
      box.appendChild(mng);
    }

    if (notes.length) {
      var list = document.createElement('div');
      list.className = 'ck-notes';
      notes.forEach(function (n) {
        var row = document.createElement('div');
        row.className = 'ck-note';
        row.appendChild(ckText('ck-note-time', hhmm(n.at)));
        row.appendChild(expandableText(n.text || '', 'ck-note-text'));
        if (editable) {
          var edit = document.createElement('button');
          edit.className = 'ck-note-act';
          edit.type = 'button';
          edit.textContent = '改';
          edit.addEventListener('click', function () {
            openNoteComposer('counterNote', child.id, n, child.label + ' · 改备注');
          });
          var del = document.createElement('button');
          del.className = 'ck-note-act';
          del.type = 'button';
          del.textContent = '×';
          del.addEventListener('click', function () { deleteNote('counterNote', child.id, n.id); });
          row.appendChild(edit); row.appendChild(del);
        }
        list.appendChild(row);
      });
      box.appendChild(list);
    }
    return box;
  }

  function addCount(itemId) {
    if (!isToday(currentDate)) return;
    var ci = ensureCheckin(currentDate);
    if (!ci.counters[itemId]) ci.counters[itemId] = [];
    ci.counters[itemId].push({ id: uid(), at: new Date().toISOString() });
    saveState(); renderCheckin();
  }
  function minusCount(itemId) {
    if (!isToday(currentDate)) return;
    var ci = ensureCheckin(currentDate);
    var arr = ci.counters[itemId] || [];
    if (!arr.length) return;
    arr.pop();
    saveState(); renderCheckin();
  }

  function migrateCounterData(oldId, newId) {
    if (!oldId || !newId || oldId === newId) return;
    Object.keys(state.checkins || {}).forEach(function (date) {
      var ci = state.checkins[date];
      if (!ci) return;
      if (ci.counters && ci.counters[oldId]) {
        if (!ci.counters[newId]) ci.counters[newId] = [];
        ci.counters[newId] = ci.counters[newId].concat(ci.counters[oldId]);
        delete ci.counters[oldId];
      }
      if (ci.counterNotes && ci.counterNotes[oldId]) {
        if (!ci.counterNotes[newId]) ci.counterNotes[newId] = [];
        ci.counterNotes[newId] = ci.counterNotes[newId].concat(ci.counterNotes[oldId]);
        delete ci.counterNotes[oldId];
      }
    });
  }
  function openCounterSheet(parentId, child) {
    if (!isToday(currentDate)) return;
    var parent = findChecklistNode(parentId);
    if (!parent) return;
    ui.counterParentId = parentId;
    ui.counterEditId = child ? child.id : null;
    el.counterTitle.textContent = child ? '修改计数条目' : '添加计数';
    el.counterName.value = child ? child.label : '';
    el.counterParentLabel.textContent = '所属：' + parent.label;
    el.counterSheet.classList.add('open');
    setTimeout(function () { el.counterName.focus(); }, 60);
  }
  function closeCounterSheet() {
    el.counterSheet.classList.remove('open');
    ui.counterParentId = null;
    ui.counterEditId = null;
  }
  function saveCounter() {
    if (!isToday(currentDate)) return;
    var label = el.counterName.value.trim();
    if (!label) { el.counterName.focus(); return; }
    if (label.indexOf('/') >= 0) { toast('名称里不要带 /'); return; }
    var parent = findChecklistNode(ui.counterParentId);
    if (!parent) { toast('找不到所属组'); return; }
    var newId = parent.id + '/' + label;
    if (ui.counterEditId) {
      var child = findChecklistNode(ui.counterEditId);
      if (!child) { closeCounterSheet(); return; }
      if (ui.counterEditId !== newId) {
        if (findChecklistNode(newId)) { toast('这个名称已经存在'); return; }
        migrateCounterData(ui.counterEditId, newId);
        child.id = newId;
      }
      child.label = label;
    } else {
      if (findChecklistNode(newId)) { toast('这个名称已经存在'); return; }
      if (!parent.children) parent.children = [];
      parent.children.push({ id: newId, label: label, type: 'counter' });
    }
    ui.open[parent.id] = true;
    ui.manageBase[parent.id] = true;
    saveState();
    closeCounterSheet();
    renderCheckin();
  }
  function archiveCounter(id) {
    if (!isToday(currentDate)) return;
    var child = findChecklistNode(id);
    if (!child) return;
    if (!confirm('归档“' + child.label + '”？历史计数会保留，只是不再显示在每日打卡里。')) return;
    child.archived = true;
    saveState();
    renderCheckin();
    toast('已归档，历史保留');
  }
  function restoreCounter(id) {
    if (!isToday(currentDate)) return;
    var child = findChecklistNode(id);
    if (!child) return;
    child.archived = false;
    saveState();
    renderCheckin();
    toast('已恢复');
  }

  function renderEarly(child, ci, editable, date) {
    var checked = !!ci.earlySleep;
    var cutoff = child.cutoff || '22:10';
    var allowed = editable && !checked && nowMinutes() <= cutoffMinutes(cutoff);
    var row = document.createElement('div');
    row.className = 'ck-early' + (checked ? ' is-done' : '');
    function toggle() {
      if (!allowed) return;
      var c = ensureCheckin(date);
      c.earlySleep = { at: new Date().toISOString() };
      saveState(); renderCheckin();
    }
    row.appendChild(ckBox(checked, allowed, toggle));
    row.appendChild(ckText('ck-early-name', child.label));
    if (checked) row.appendChild(ckText('ck-early-when', hhmm(ci.earlySleep.at)));
    var gate;
    if (checked) gate = '已锁定';
    else if (!editable) gate = '未勾';
    else if (nowMinutes() <= cutoffMinutes(cutoff)) gate = cutoff + ' 前可勾';
    else gate = '已过 ' + cutoff;
    row.appendChild(ckText('ck-early-gate', gate));
    if (editable) {
      var set = document.createElement('button');
      set.className = 'ck-early-set';
      set.type = 'button';
      set.textContent = '设置';
      set.addEventListener('click', function (ev) { ev.stopPropagation(); openEarlyConfig(child); });
      row.appendChild(set);
    }
    if (allowed) row.addEventListener('click', toggle);
    return row;
  }

  function openEarlyConfig(child) {
    if (!isToday(currentDate)) return;
    ui.earlyChildId = child.id;
    el.earlyCutoff.value = child.cutoff || '22:10';
    el.earlySheet.classList.add('open');
  }
  function closeEarlyConfig() {
    el.earlySheet.classList.remove('open');
    ui.earlyChildId = null;
  }
  function saveEarlyConfig() {
    if (!ui.earlyChildId) { closeEarlyConfig(); return; }
    var node = findChecklistNode(ui.earlyChildId);
    if (node) node.cutoff = el.earlyCutoff.value || '22:10';
    saveState();
    closeEarlyConfig();
    renderCheckin();
  }

  function renderCurriculum(c, ci, editable, date) {
    var open = !!ui.open[c.id];
    var pr = progressOf(c, date);
    var done = anyPassedOn(c, date);
    var row = ckRow('ck-row' + (open ? ' is-open' : '') + (done ? ' is-done' : ''));
    row.appendChild(ckBox(done, false, null));
    row.appendChild(ckLabel(c.label));
    row.appendChild(ckText('ck-pct', pr.total ? (pr.pct + '%') : '0%'));
    row.appendChild(ckChev(open));
    row.addEventListener('click', function () { toggleOpen(c.id); });
    var wrap = document.createElement('div');
    wrap.appendChild(row);
    if (open) {
      var detail = document.createElement('div');
      detail.className = 'ck-detail';
      var hasGroups = (c.children || []).some(function (x) { return x.type === 'group'; });
      if (!pr.total && !hasGroups) {
        var empty = document.createElement('div');
        empty.className = 'ck-empty';
        empty.textContent = '还没有具体知识点。点下面添加，或点“导入清单”。';
        detail.appendChild(empty);
        appendAddButtons(detail, c);
      } else {
        renderCurriculumNode(c, detail, editable, date);
      }
      var rel = relatedOtherNotes(c);
      if (rel.length) {
        var relBox = document.createElement('div');
        relBox.className = 'ck-related';
        relBox.appendChild(ckText('ck-related-title', '相关笔记 ' + rel.length + ' 条（不计进度）'));
        rel.forEach(function (e) {
          var row = document.createElement('div');
          row.className = 'ck-related-entry';
          row.appendChild(ckText('ck-related-time', fullTime(e.at)));
          row.appendChild(ckText('ck-related-text', e.text || ''));
          relBox.appendChild(row);
        });
        detail.appendChild(relBox);
      }
      wrap.appendChild(detail);
    }
    return wrap;
  }

  function renderCurriculumNode(node, parent, editable, date) {
    var children = node.children || [];
    var groups = children.filter(function (x) { return x.type === 'group'; });
    var leaves = children.filter(function (x) { return x.type === 'leaf'; });
    if (leaves.length) {
      var list = document.createElement('div');
      list.className = 'ck-leaves';
      var rest = [];
      leaves.forEach(function (leaf, idx) {
        if (idx < 4) list.appendChild(renderLeaf(leaf, editable, date));
        else rest.push(leaf);
      });
      parent.appendChild(list);
      if (rest.length) {
        var more = document.createElement('button');
        more.className = 'ck-show-more';
        more.type = 'button';
        more.textContent = '显示全部 ' + leaves.length + ' 个（还有 ' + rest.length + ' 个）';
        more.addEventListener('click', function () {
          rest.forEach(function (leaf) { list.appendChild(renderLeaf(leaf, editable, date)); });
          more.remove();
        });
        parent.appendChild(more);
      }
    }
    groups.forEach(function (g) {
      var pr = progressOf(g, date);
      var open = !!ui.open[g.id];
      var sub = document.createElement('div');
      sub.className = 'ck-sub';
      var head = document.createElement('div');
      head.className = 'ck-sub-head';
      head.appendChild(ckLabel(g.label));
      head.appendChild(ckText('ck-sub-pct', pr.total ? (pr.passed + ' / ' + pr.total + ' · ' + pr.pct + '%') : '0 / 0 · 0%'));
      head.appendChild(ckChev(open));
      head.addEventListener('click', function () { toggleOpen(g.id); });
      sub.appendChild(head);
      if (open) {
        renderCurriculumNode(g, sub, editable, date);
      }
      parent.appendChild(sub);
    });
    appendAddButtons(parent, node);
  }

  function renderLeaf(leaf, editable, date) {
    var pdate = state.progress[leaf.id];
    var passed = pdate && pdate <= date;
    var today = pdate === date;
    var row = document.createElement('div');
    row.className = 'ck-leaf' + (today ? ' is-today' : (passed ? ' is-passed' : ''));
    var canToggle = editable && (!passed || today);
    function toggle() {
      if (!editable) return;
      if (passed && !today) return;
      var ci = ensureCheckin(date);
      if (today) {
        if (state.progress[leaf.id] === date) delete state.progress[leaf.id];
        if (ci.passedToday) delete ci.passedToday[leaf.id];
      } else {
        state.progress[leaf.id] = date;
        if (!ci.passedToday) ci.passedToday = {};
        ci.passedToday[leaf.id] = true;
      }
      saveState(); renderCheckin();
    }
    row.appendChild(ckBox(!!passed, canToggle, toggle));
    row.appendChild(ckText('ck-leaf-name', leaf.label));
    if (today) {
      row.appendChild(ckText('ck-leaf-today', '今日'));
    } else if (passed) {
      row.appendChild(ckText('ck-leaf-when', pdate));
    }
    if (canToggle) row.addEventListener('click', toggle);
    return row;
  }

  function renderAccumulation(c, ci, editable, date) {
    var done = !!ci.accumulated[c.id];
    var n = accumDays(c.id, date);
    var row = ckRow('ck-row' + (done ? ' is-done' : ''));
    function toggle() {
      if (!editable) return;
      var cc = ensureCheckin(date);
      cc.accumulated[c.id] = !cc.accumulated[c.id];
      saveState(); renderCheckin();
    }
    row.appendChild(ckBox(done, editable, toggle));
    row.appendChild(ckLabel(c.label));
    row.appendChild(ckText('ck-pct', '累计 ' + n + ' 天'));
    if (editable) row.addEventListener('click', toggle);
    return row;
  }

  function renderOther(ci, editable, date) {
    var open = !!ui.open['其他'];
    var entries = otherEntries(date);
    var todayCount = entries.filter(function (e) { return e.date === date; }).length;
    var row = ckRow('ck-other-row' + (open ? ' is-open' : ''));
    row.appendChild(ckText('ck-other-dot', ''));
    row.appendChild(ckLabel('其他'));
    row.appendChild(ckText('ck-other-count', '累计 ' + entries.length + ' 条'));
    if (todayCount) row.appendChild(ckText('ck-todaytag', '今日'));
    row.appendChild(ckChev(open));
    row.addEventListener('click', function () { toggleOpen('其他'); });
    var wrap = document.createElement('div');
    wrap.appendChild(row);
    if (open) {
      var list = document.createElement('div');
      list.className = 'ck-other-list';
      if (!entries.length) {
        list.appendChild(ckText('ck-other-empty', '还没有记录。'));
      }
      entries.forEach(function (e) {
        var isTodayEntry = e.date === date;
        var er = document.createElement('div');
        er.className = 'ck-other-entry' + (isTodayEntry ? '' : ' is-past');
        er.appendChild(ckText('ck-other-time', isTodayEntry ? hhmm(e.at) : fullTime(e.at)));
        if (e.category) er.appendChild(ckText('ck-other-cat', categoryLabel(e.category)));
        er.appendChild(expandableText(e.text || '', 'ck-other-text'));
        if (editable && isTodayEntry) {
          var cat = document.createElement('button');
          cat.className = 'ck-event-del';
          cat.type = 'button';
          cat.textContent = '归类';
          cat.addEventListener('click', function () { openClassify(e.id); });
          var edit = document.createElement('button');
          edit.className = 'ck-event-del';
          edit.type = 'button';
          edit.textContent = '改';
          edit.addEventListener('click', function () {
            openNoteComposer('other', '其他', e, '其他 · 改一条');
          });
          var del = document.createElement('button');
          del.className = 'ck-event-del';
          del.type = 'button';
          del.textContent = '×';
          del.addEventListener('click', function () { deleteEvent('other', '其他', e.id); });
          er.appendChild(cat);
          er.appendChild(edit);
          er.appendChild(del);
        }
        list.appendChild(er);
      });
      if (editable) {
        var add = document.createElement('button');
        add.className = 'ck-other-add';
        add.type = 'button';
        add.textContent = '+ 记一条';
        add.addEventListener('click', function () { openEventComposer('other', '其他', '其他 +1'); });
        list.appendChild(add);
      }
      wrap.appendChild(list);
    }
    return wrap;
  }

  function categoryLabel(id) {
    var c = state.checklist.crafts.filter(function (x) { return x.id === id; })[0];
    return c ? c.label : id;
  }
  function openClassify(otherId) {
    if (!isToday(currentDate)) return;
    var ci = ensureCheckin(currentDate);
    var entry = (ci.other || []).filter(function (x) { return x.id === otherId; })[0];
    if (!entry) return;
    ui.classifyOtherId = otherId;
    ui.classifyValue = entry.category || '';
    el.classifyOptions.innerHTML = '';
    var opts = [{ id: '', label: '不归类' }];
    state.checklist.crafts.forEach(function (c) {
      if (c.type === 'curriculum') opts.push({ id: c.id, label: c.label });
    });
    opts.forEach(function (o) {
      var label = document.createElement('label');
      label.className = 'plan-option';
      var radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'classify';
      radio.value = o.id;
      radio.checked = ui.classifyValue === o.id;
      radio.addEventListener('change', function () { ui.classifyValue = o.id; });
      label.appendChild(radio);
      var span = document.createElement('span');
      span.textContent = o.label;
      label.appendChild(span);
      el.classifyOptions.appendChild(label);
    });
    el.classifySheet.classList.add('open');
  }
  function closeClassify() {
    el.classifySheet.classList.remove('open');
    ui.classifyOtherId = null;
    ui.classifyValue = '';
  }
  function saveClassify() {
    if (!ui.classifyOtherId) { closeClassify(); return; }
    var ci = ensureCheckin(currentDate);
    ci.other = (ci.other || []).map(function (e) {
      if (e.id !== ui.classifyOtherId) return e;
      var copy = Object.assign({}, e);
      if (ui.classifyValue) copy.category = ui.classifyValue;
      else delete copy.category;
      return copy;
    });
    saveState();
    closeClassify();
    renderCheckin();
  }
  function relatedOtherNotes(node) {
    var out = [];
    Object.keys(state.checkins).forEach(function (date) {
      if (date > currentDate) return;
      var ci = state.checkins[date];
      (ci.other || []).forEach(function (e) {
        if (!e.category) return;
        if (e.category === node.id || e.category.indexOf(node.id + '/') === 0) {
          out.push({ id: e.id, at: e.at, text: e.text, date: fmtDate(new Date(e.at)) });
        }
      });
    });
    out.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
    return out;
  }

  function findChecklistNode(id) {
    var found = null;
    function walk(n) {
      if (found || !n) return;
      if (n.id === id) { found = n; return; }
      (n.children || []).forEach(walk);
    }
    state.checklist.base.forEach(walk);
    state.checklist.crafts.forEach(walk);
    return found;
  }
  function appendAddButtons(parent, node) {
    if (!isToday(currentDate)) return;
    var row = document.createElement('div');
    row.className = 'ck-add-row';
    var leafBtn = document.createElement('button');
    leafBtn.className = 'ck-add-btn';
    leafBtn.type = 'button';
    leafBtn.textContent = '＋ ' + node.label + ' · 知识点';
    leafBtn.addEventListener('click', function () { openKnowledge(node.id, 'leaf'); });
    var groupBtn = document.createElement('button');
    groupBtn.className = 'ck-add-btn';
    groupBtn.type = 'button';
    groupBtn.textContent = '＋ ' + node.label + ' · 子类';
    groupBtn.addEventListener('click', function () { openKnowledge(node.id, 'group'); });
    row.appendChild(leafBtn);
    row.appendChild(groupBtn);
    parent.appendChild(row);
  }
  function openKnowledge(parentId, mode) {
    if (!isToday(currentDate)) return;
    ui.knowledgeParent = parentId;
    ui.knowledgeMode = mode;
    el.knowledgeTitle.textContent = mode === 'group' ? '添加子类' : '添加知识点';
    el.knowledgeName.value = '';
    el.knowledgePriority.value = '';
    el.knowledgePriorityWrap.hidden = mode !== 'group';
    el.knowledgeSheet.classList.add('open');
    setTimeout(function () { el.knowledgeName.focus(); }, 60);
  }
  function closeKnowledge() {
    el.knowledgeSheet.classList.remove('open');
    ui.knowledgeParent = null;
  }
  function saveKnowledge() {
    if (!ui.knowledgeParent) { closeKnowledge(); return; }
    var label = el.knowledgeName.value.trim();
    if (!label) { el.knowledgeName.focus(); return; }
    if (label.indexOf('/') >= 0) { toast('名称里不要带 /'); return; }
    var parent = findChecklistNode(ui.knowledgeParent);
    if (!parent) { toast('找不到这个分类'); return; }
    var id = parent.id + '/' + label;
    if (findChecklistNode(id)) { toast('这个名称已经存在'); return; }
    var node = { id: id, label: label, type: ui.knowledgeMode === 'group' ? 'group' : 'leaf' };
    if (ui.knowledgeMode === 'group') {
      node.children = [];
      node.priority = el.knowledgePriority.value || null;
    }
    if (!parent.children) parent.children = [];
    parent.children.push(node);
    ui.open[parent.id] = true;
    saveState();
    closeKnowledge();
    renderCheckin();
  }

  // ---------- note composer ----------
  function openEventComposer(kind, itemId, title) {
    openNoteComposer(kind, itemId, null, title);
  }
  function openNoteComposer(kind, itemId, note, title) {
    if (!isToday(currentDate)) return;
    eventEditor = {
      kind: kind,
      itemId: itemId,
      noteId: note ? note.id : null,
      exactAt: note ? note.at : new Date().toISOString()
    };
    el.eventTitle.textContent = title;
    el.eventText.value = note ? (note.text || '') : '';
    el.eventTime.value = localInput(eventEditor.exactAt);
    el.eventSheet.classList.add('open');
    setTimeout(function () { el.eventText.focus(); syncViewport(); }, 60);
    setTimeout(syncViewport, 320);
  }
  function closeEventComposer() {
    eventEditor = null;
    el.eventSheet.classList.remove('open');
    setTimeout(syncViewport, 120);
  }
  function saveEvent() {
    if (!eventEditor) return;
    if (!isToday(currentDate)) return;
    var text = el.eventText.value.trim();
    if (!text) { el.eventText.focus(); return; }
    var raw = el.eventTime.value;
    var at = (eventEditor.exactAt && raw === localInput(eventEditor.exactAt))
      ? eventEditor.exactAt
      : fromInput(raw || localInput(new Date().toISOString()));
    var ci = ensureCheckin(currentDate);
    if (eventEditor.kind === 'counterNote') {
      if (!ci.counterNotes) ci.counterNotes = {};
      if (!ci.counterNotes[eventEditor.itemId]) ci.counterNotes[eventEditor.itemId] = [];
      if (eventEditor.noteId) {
        ci.counterNotes[eventEditor.itemId] = ci.counterNotes[eventEditor.itemId].map(function (n) {
          return n.id === eventEditor.noteId ? { id: n.id, at: at, text: text } : n;
        });
      } else {
        ci.counterNotes[eventEditor.itemId].push({ id: uid(), at: at, text: text });
      }
    } else if (eventEditor.kind === 'other') {
      if (!ci.other) ci.other = [];
      if (eventEditor.noteId) {
        ci.other = ci.other.map(function (n) {
          return n.id === eventEditor.noteId ? Object.assign({}, n, { at: at, text: text }) : n;
        });
      } else {
        ci.other.push({ id: uid(), at: at, text: text });
      }
    }
    saveState();
    closeEventComposer();
    renderCheckin();
  }
  function deleteEvent(kind, itemId, eventId) {
    if (!isToday(currentDate)) return;
    var ci = ensureCheckin(currentDate);
    if (kind === 'counterNote') {
      if (!ci.counterNotes) ci.counterNotes = {};
      ci.counterNotes[itemId] = (ci.counterNotes[itemId] || []).filter(function (e) { return e.id !== eventId; });
    } else {
      ci.other = (ci.other || []).filter(function (e) { return e.id !== eventId; });
    }
    saveState();
    renderCheckin();
  }
  function deleteNote(kind, itemId, noteId) {
    deleteEvent(kind, itemId, noteId);
  }

  // ---------- plan adjust ----------
  function openPlanSheet() {
    ensurePlan(currentDate);
    var units = planUnits();
    var ws = weekStart(currentDate);
    var today = fmtDate(new Date());
    el.planOptions.innerHTML = '';
    ui.planEditors = [];
    var title = el.planSheet.querySelector('.sheet-title');
    if (title) title.textContent = '本周启动项（今天和未来可改）';
    for (var i = 0; i < 7; i++) {
      var date = addDays(ws, i);
      var row = document.createElement('div');
      row.className = 'plan-day';
      var head = document.createElement('div');
      head.className = 'plan-day-head';
      head.textContent = weekLabel(date) + (date === today ? ' · 今天' : '');
      row.appendChild(head);
      var selected = todayUnits(date).map(function (u) { return u.id; });
      if (date < today) {
        var ro = document.createElement('div');
        ro.className = 'plan-day-ro';
        ro.textContent = selected.length ? selected.map(function (id) {
          var u = units.filter(function (x) { return x.id === id; })[0];
          return u ? u.label : id;
        }).join(' · ') : '未安排';
        row.appendChild(ro);
      } else {
        var wrap = document.createElement('div');
        wrap.className = 'plan-day-selects';
        var selects = [];
        for (var k = 0; k < 3; k++) {
          var sel = document.createElement('select');
          sel.className = 'plan-select';
          var blank = document.createElement('option');
          blank.value = '';
          blank.textContent = '未选';
          sel.appendChild(blank);
          units.forEach(function (u) {
            var opt = document.createElement('option');
            opt.value = u.id;
            opt.textContent = u.label;
            sel.appendChild(opt);
          });
          sel.value = selected[k] || '';
          wrap.appendChild(sel);
          selects.push(sel);
        }
        row.appendChild(wrap);
        ui.planEditors.push({ date: date, selects: selects });
      }
      el.planOptions.appendChild(row);
    }
    el.planSheet.classList.add('open');
  }
  function closePlanSheet() {
    el.planSheet.classList.remove('open');
    ui.planEditors = null;
  }
  function savePlan() {
    if (!ui.planEditors) { closePlanSheet(); return; }
    var overrides = {};
    for (var i = 0; i < ui.planEditors.length; i++) {
      var item = ui.planEditors[i];
      var vals = item.selects.map(function (s) { return s.value; });
      if (vals.some(function (v) { return !v; })) { toast('每一天要选满 3 个'); return; }
      if (new Set(vals).size !== 3) { toast('同一天不能重复选同一个'); return; }
      overrides[item.date] = vals;
    }
    Object.keys(overrides).forEach(function (d) { state.plan.overrides[d] = overrides[d]; });
    saveState();
    closePlanSheet();
    renderStartup();
    renderCheckin();
  }

  // ---------- goal / stage ----------
  function syncStageCompat() {
    var st = activeStage();
    if (!st) return;
    state.goal = st.title + '\n' + st.text;
    state.season = { start: st.start, end: st.end || null };
  }
  function openGoal() {
    var st = stageForDate(currentDate);
    if (!stageEditable(st)) { toast('过去的阶段只读'); return; }
    ui.editingStageId = st.id;
    el.goalInput.value = (st.title + '\n' + st.text).trim();
    el.goalStart.value = st.start;
    el.goalEnd.value = st.end || '';
    el.goalSheet.classList.add('open');
    setTimeout(function () { el.goalInput.focus(); }, 60);
  }
  function closeGoal() { el.goalSheet.classList.remove('open'); ui.editingStageId = null; }
  function saveGoal() {
    var st = (state.stages || []).filter(function (x) { return x.id === ui.editingStageId; })[0];
    if (!st || !stageEditable(st)) { toast('这个阶段不能改'); return; }
    var lines = el.goalInput.value.trim().split('\n');
    var start = el.goalStart.value || st.start;
    var end = el.goalEnd.value || null;
    if (end && end < start) { toast('结束日期不能早于开始日期'); return; }
    st.title = lines[0] || '当前阶段';
    st.text = lines.slice(1).join('\n');
    st.start = start;
    st.end = end;
    syncStageCompat();
    saveState();
    closeGoal();
    render();
  }
  function startNewStage() {
    var active = activeStage();
    var today = fmtDate(new Date());
    if (active && active.end) { toast('当前没有进行中的阶段'); return; }
    if (active && today <= active.start) { toast('今天还没有超过当前阶段开始日'); return; }
    if (!confirm('结束当前阶段，并从今天开始新阶段？')) return;
    if (active) active.end = addDays(today, -1);
    var n = (state.stages || []).length + 1;
    var stage = {
      id: uid(),
      title: '第' + n + '季',
      text: '',
      start: today,
      end: null
    };
    state.stages.push(stage);
    state.stages.sort(function (a, b) { return String(a.start).localeCompare(String(b.start)); });
    currentDate = today;
    syncStageCompat();
    saveState();
    render();
    ui.editingStageId = stage.id;
    el.goalInput.value = stage.title + '\n';
    el.goalStart.value = stage.start;
    el.goalEnd.value = '';
    el.goalSheet.classList.add('open');
  }

  // ---------- main log render ----------
  function render() {
    var st = stageForDate(currentDate);
    el.goalSeason.textContent = st ? st.title : '当前阶段';
    el.goalText.textContent = st ? st.text : '';
    if (el.editGoal) el.editGoal.disabled = !stageEditable(st);
    el.dayLabel.textContent = weekLabel(currentDate);
    renderSeasonRange();
    renderStartup();
    renderTodoCard();
    renderCheckin();
    renderMainStream();
  }

  function renderMainStream() {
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
    day.threads.forEach(function (t) {
      var c = PALETTE[t.color] || PALETTE[0];
      var card = document.createElement('section');
      card.className = 'thread';
      card.style.setProperty('--c', c);
      card.style.setProperty('--cA', rgba(c, 0.05));
      card.style.setProperty('--cB', rgba(c, 0.18));
      t.entries.forEach(function (e, i) {
        card.appendChild(renderEntry(t, e, i));
        (e.supplements || []).forEach(function (s) {
          card.appendChild(renderSupplement(t, s));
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
    var photos = photoStrip(e.photos || []);
    var meta = document.createElement('div'); meta.className = 'meta';
    var time = document.createElement('span'); time.textContent = fullTime(e.at);
    var sup = document.createElement('button');
    sup.className = 'supp-btn';
    sup.type = 'button';
    sup.textContent = '＋补充';
    sup.addEventListener('click', function () { openComposer('addSupplement', { threadId: t.id, entryId: e.id }); });
    meta.appendChild(time);
    meta.appendChild(sup);
    body.appendChild(entryText(e.text || ''));
    body.appendChild(photos);
    body.appendChild(meta);
    row.appendChild(dot);
    row.appendChild(body);
    return row;
  }
  function renderSupplement(t, s) {
    var row = document.createElement('div');
    row.className = 'supplement';
    row.style.setProperty('--c', PALETTE[t.color] || PALETTE[0]);
    var dot = document.createElement('span'); dot.className = 'dot';
    var body = document.createElement('div'); body.className = 'body';
    var photos = photoStrip(s.photos || []);
    var meta = document.createElement('div'); meta.className = 'meta';
    var time = document.createElement('span'); time.textContent = fullTime(s.at);
    meta.appendChild(time);
    body.appendChild(entryText(s.text || ''));
    body.appendChild(photos);
    body.appendChild(meta);
    row.appendChild(dot);
    row.appendChild(body);
    return row;
  }

  // ---------- main composer ----------
  function openComposer(mode, opts) {
    opts = opts || {};
    var now = new Date();
    var baseDate = fmtDate(now);
    var base = baseDate + 'T' + pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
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
    setTimeout(function () { el.sheetText.focus(); syncViewport(); }, 60);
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
    var targetDate = editor.mode === 'addSupplement' ? currentDate : fmtDate(new Date(at));
    var day = ensureDay(targetDate);
    if (editor.mode === 'newThread') {
      var last = day.threads.length ? day.threads[day.threads.length - 1].color : -1;
      day.threads.push({
        id: uid(),
        color: pickColor(day, last),
        entries: [{ id: uid(), text: text, at: at, photos: editor.photos.slice(), supplements: [] }]
      });
    } else if (editor.mode === 'addEntry') {
      var t = findThread(day, editor.threadId);
      if (!t) { toast('这条属于 ' + currentDate + '，不能直接记到 ' + targetDate + '；请用“新的一件事”或切回当天'); return; }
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
    if (targetDate !== currentDate) {
      currentDate = targetDate;
      render();
      toast('已记到 ' + targetDate);
    } else {
      renderMainStream();
    }
  }

  // ---------- checklist markdown ----------
  function extractTags(line) {
    var tags = [];
    var label = String(line).replace(/\[([^\]]+)\]/g, function (m, t) {
      tags.push(String(t).trim());
      return '';
    }).trim();
    return { label: label, tags: tags };
  }
  function priorityFromTags(tags) {
    for (var i = 0; i < tags.length; i++) {
      if (/^T[1-5]$/.test(tags[i])) return tags[i];
      if (tags[i] === '不排') return null;
    }
    return undefined;
  }
  function parseChecklistMarkdown(text) {
    var lines = String(text || '').split(/\r?\n/);
    var out = { version: 1, title: '打卡清单', base: [], crafts: [] };
    var section = null, top = null, sub = null;
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      if (/^#\s+/.test(line)) { out.title = line.replace(/^#\s+/, '').trim(); return; }
      if (/^##\s+/.test(line)) {
        var t = line.replace(/^##\s+/, '').trim();
        section = t.indexOf('底座') >= 0 ? 'base' : (t.indexOf('手艺') >= 0 ? 'craft' : null);
        top = null; sub = null;
        return;
      }
      if (/^###\s+/.test(line)) {
        var h3 = extractTags(line.replace(/^###\s+/, ''));
        if (!section) return;
        if (section === 'base') {
          top = { id: h3.label, label: h3.label, type: 'base', children: [] };
          out.base.push(top);
          sub = null;
        } else {
          var type = 'curriculum';
          if (h3.tags.indexOf('累计天') >= 0 || h3.tags.indexOf('累计') >= 0) type = 'accumulation';
          else if (h3.tags.indexOf('记录') >= 0) type = 'record';
          else if (h3.tags.indexOf('知识点') >= 0) type = 'curriculum';
          else if (h3.label === '写字' || h3.label === '英语') type = 'accumulation';
          else if (h3.label === '其他') type = 'record';
          top = {
            id: h3.label, label: h3.label, type: type,
            priority: priorityFromTags(h3.tags),
            unit: type === 'accumulation' ? 'day' : undefined,
            children: []
          };
          if (type === 'record') top.priority = null;
          out.crafts.push(top);
          sub = null;
        }
        return;
      }
      if (/^####\s+/.test(line)) {
        if (section !== 'craft' || !top) return;
        var h4 = extractTags(line.replace(/^####\s+/, ''));
        sub = {
          id: top.id + '/' + h4.label,
          label: h4.label,
          type: 'group',
          priority: priorityFromTags(h4.tags),
          children: []
        };
        top.children.push(sub);
        return;
      }
      if (/^-\s+/.test(line)) {
        var li = extractTags(line.replace(/^-\s+/, ''));
        if (section === 'base') {
          if (!top) return;
          var isEarly = li.tags.indexOf('早睡') >= 0 || li.label === '早睡';
          var cutoff = '22:10';
          li.tags.forEach(function (t) { var m = t.match(/^早睡\s+(\d{1,2}:\d{2})$/); if (m) cutoff = m[1]; });
          top.children.push({
            id: top.id + '/' + li.label,
            label: li.label,
            type: isEarly ? 'early' : 'counter',
            cutoff: isEarly ? cutoff : undefined,
            archived: li.tags.indexOf('归档') >= 0
          });
        } else if (section === 'craft' && top) {
          var leaf = {
            id: (sub ? sub.id : top.id) + '/' + li.label,
            label: li.label,
            type: 'leaf'
          };
          if (sub) sub.children.push(leaf);
          else top.children.push(leaf);
        }
      }
    });
    if (!out.base.length) out.base = defaultChecklist().base;
    if (!out.crafts.length) out.crafts = defaultChecklist().crafts;
    // default priorities for known labels
    out.crafts.forEach(function (c) {
      if (c.type === 'record') c.priority = null;
      if (c.priority === undefined) c.priority = PRIORITY_BY_LABEL[c.label] || null;
      (c.children || []).forEach(function (g) {
        if (g.type === 'group' && g.priority === undefined) g.priority = PRIORITY_BY_LABEL[g.label] || null;
      });
    });
    return out;
  }

  function buildChecklistMarkdown() {
    var out = ['# ' + (state.checklist.title || '打卡清单'), '', '## 底座'];
    state.checklist.base.forEach(function (g) {
      out.push('### ' + g.label);
      (g.children || []).forEach(function (c) {
        if (c.type === 'early') out.push('- ' + c.label + ' [早睡 ' + (c.cutoff || '22:10') + ']');
        else out.push('- ' + c.label + ' [计数]' + (c.archived ? ' [归档]' : ''));
      });
      out.push('');
    });
    out.push('## 手艺');
    state.checklist.crafts.forEach(function (c) {
      if (c.type === 'accumulation') {
        out.push('### ' + c.label + ' [累计天]' + (c.priority ? ' [' + c.priority + ']' : ''));
        out.push('');
        return;
      }
      if (c.type === 'record') {
        out.push('### ' + c.label + ' [记录] [不排]');
        out.push('');
        return;
      }
      out.push('### ' + c.label + ' [知识点]' + (c.priority ? ' [' + c.priority + ']' : ''));
      var groups = (c.children || []).filter(function (x) { return x.type === 'group'; });
      var leaves = (c.children || []).filter(function (x) { return x.type === 'leaf'; });
      if (groups.length) {
        groups.forEach(function (g) {
          out.push('#### ' + g.label + (g.priority ? ' [' + g.priority + ']' : ''));
          (g.children || []).forEach(function (l) { out.push('- ' + l.label); });
        });
      }
      leaves.forEach(function (l) { out.push('- ' + l.label); });
      out.push('');
    });
    return out.join('\n');
  }

  async function importChecklistFile(file) {
    try {
      var text = await readFileText(file);
      var parsed = parseChecklistMarkdown(text);
      if (!confirm('导入会替换当前清单；勾选记录按路径保留。继续？')) return;
      state.checklist = parsed;
      state.plan = { weekStart: null, days: {}, overrides: {} };
      saveState();
      render();
      toast('清单已导入');
    } catch (e) {
      console.error(e);
      toast('导入清单失败：' + (e.message || e));
    }
  }

  // ---------- import old CSV (main log) ----------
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
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = []; }
      else if (c !== '\r') field += c;
    }
    if (field.length || row.length) { row.push(field); rows.push(row); }
    return rows.filter(function (r) { return r && r.some(function (x) { return String(x).trim() !== ''; }); });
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
    var dateIdx = col('日期'), timeIdx = col('时间'), textIdx = col('文本');
    var thingIdx = col('事'), titleIdx = col('事标题'), levelIdx = col('层级'), parentIdx = col('父条目时间');
    if (dateIdx < 0 || timeIdx < 0 || textIdx < 0) throw new Error('找不到“日期 / 时间 / 文本”列，可能不是旧版 CSV');
    var imported = 0, skipped = 0, threadsCreated = 0;
    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      var date = String(row[dateIdx] || '').trim();
      var at = parseWhen(row[timeIdx]);
      var text = String(row[textIdx] || '');
      if (!at || !text.trim()) { skipped++; continue; }
      if (!date) date = fmtDate(new Date(at));
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { skipped++; continue; }
      var label = thingIdx >= 0 ? String(row[thingIdx] || '').trim() : (titleIdx >= 0 ? String(row[titleIdx] || '').trim() : '未命名');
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
          if (!parent.supplements.some(function (s) { return s.at === at && s.text === text; })) {
            parent.supplements.push({ id: uid(), text: text, at: at, photos: [] });
            imported++;
          } else skipped++;
          continue;
        }
      }
      if (thread.entries.some(function (e) { return e.at === at && e.text === text; })) { skipped++; continue; }
      thread.entries.push({ id: uid(), text: text, at: at, photos: [], supplements: [] });
      imported++;
    }
    if (!imported) throw new Error('没有可导入的新记录');
    saveState();
    renderMainStream();
    return { imported: imported, skipped: skipped };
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

  // ---------- export ----------
  function csvEsc(s) { return '"' + String(s).replace(/"/g, '""') + '"'; }
  function buildCSV(dates) {
    var rows = [['条目日期', '事序号', '事标题', '层级', '父条目时间', '补充日期', '时间', '文本', '图片']];
    dates = dates || Object.keys(state.days).sort();
    dates.forEach(function (date) {
      var day = state.days[date];
      if (!day) return;
      day.threads.forEach(function (t, ti) {
        var title = threadLabel(t);
        t.entries.forEach(function (e) {
          rows.push([date, '事' + (ti + 1), title, '条目', '', '', fullTime(e.at), e.text || '', (e.photos || []).map(photoName).join(';')]);
          (e.supplements || []).forEach(function (s) {
            rows.push([date, '事' + (ti + 1), title, '补充', fullTime(e.at), fmtDate(new Date(s.at)), fullTime(s.at), s.text || '', (s.photos || []).map(photoName).join(';')]);
          });
        });
      });
    });
    return '\ufeff' + rows.map(function (r) { return r.map(csvEsc).join(','); }).join('\r\n');
  }

  function buildCheckinCSV(dates, range) {
    var rows = [['日期', '类别', '条目', '类型', '时间', '文本', '状态']];
    dates = dates || Object.keys(state.checkins).sort();
    dates.forEach(function (date) {
      var ci = state.checkins[date];
      if (!hasCheckinActivity(ci)) return;
      state.checklist.base.forEach(function (g) {
        rows.push([date, '底座', g.label, '勾选', '', '', ci.base[g.id] ? '已勾' : '未勾']);
        (g.children || []).forEach(function (c) {
          if (c.type === 'early') {
            rows.push([date, '底座', g.label + '/' + c.label, '早睡', ci.earlySleep ? fullTime(ci.earlySleep.at) : '', '', ci.earlySleep ? '已勾' : '未勾']);
          } else {
            (ci.counters[c.id] || []).forEach(function (e) {
              rows.push([date, '计数', g.label + '/' + c.label, '计数', fullTime(e.at), '', '1']);
            });
            ((ci.counterNotes && ci.counterNotes[c.id]) || []).forEach(function (n) {
              rows.push([date, '计数', g.label + '/' + c.label, '备注', fullTime(n.at), n.text || '', '']);
            });
          }
        });
      });
      state.checklist.crafts.forEach(function (c) {
        if (c.type === 'accumulation') {
          rows.push([date, '累计', c.label, '累计天', '', '', ci.accumulated[c.id] ? '已勾' : '']);
        } else if (c.type === 'record') {
          (ci.other || []).forEach(function (e) {
            rows.push([date, '其他', c.label, '记录', fullTime(e.at), e.text || '', '1']);
          });
        }
      });
    });
    Object.keys(state.progress).sort().forEach(function (leafId) {
      var pdate = state.progress[leafId];
      if (range && (pdate < range.start || pdate > range.end)) return;
      rows.push([pdate, '知识点', leafId, '通过', pdate, '', '已通过']);
    });
    return '\ufeff' + rows.map(function (r) { return r.map(csvEsc).join(','); }).join('\r\n');
  }

  function buildTodosCSV(todos) {
    var rows = [['日期', '时间', '待办', '完成', '完成时间']];
    (todos || []).slice().sort(todoSort).forEach(function (t) {
      rows.push([t.date || '', t.time || '', t.text || '', t.done ? '已完成' : '未完成', t.doneAt ? fullTime(t.doneAt) : '']);
    });
    return '\ufeff' + rows.map(function (r) { return r.map(csvEsc).join(','); }).join('\r\n');
  }

  function buildJSON(dates, range, full, todos) {
    var days = {};
    var checkins = {};
    (dates || []).forEach(function (d) {
      if (state.days[d]) days[d] = state.days[d];
      if (state.checkins[d] && hasCheckinActivity(state.checkins[d])) checkins[d] = state.checkins[d];
    });
    var snapshot = {
      version: state.version,
      goal: state.goal,
      season: state.season,
      stages: state.stages || [],
      days: days,
      checklist: state.checklist,
      checkins: checkins,
      progress: state.progress,
      plan: state.plan,
      todos: todos || [],
      lastExport: state.lastExport,
      exportMeta: {
        full: !!full,
        start: range ? range.start : null,
        end: range ? range.end : null,
        exportedAt: new Date().toISOString()
      }
    };
    return JSON.stringify({ app: 'NewCure', exportedAt: new Date().toISOString(), state: snapshot }, null, 2);
  }
  function readingPhotos(ids) {
    if (!ids || !ids.length) return '';
    return '<div class="photos">' + ids.map(function (id) {
      return '<img src="' + photoName(id) + '" alt="" loading="lazy">';
    }).join('') + '</div>';
  }
  function checkinSummaryHTML(date) {
    var ci = state.checkins[date];
    if (!hasCheckinActivity(ci)) return '';
    var parts = [];
    state.checklist.base.forEach(function (g) {
      if (ci.base[g.id]) parts.push('底座·' + g.label);
      (g.children || []).forEach(function (c) {
        if (c.type === 'early' && ci.earlySleep) parts.push('早睡 ' + hhmm(ci.earlySleep.at));
        if (c.type === 'counter') {
          var n = (ci.counters[c.id] || []).length;
          if (n) parts.push(g.label + '·' + c.label + ' ' + n + ' 次');
          var notes = (ci.counterNotes && ci.counterNotes[c.id] || []).length;
          if (notes) parts.push(g.label + '·' + c.label + ' 备注 ' + notes + ' 条');
        }
      });
    });
    state.checklist.crafts.forEach(function (c) {
      if (c.type === 'accumulation' && ci.accumulated[c.id]) parts.push(c.label + ' 已勾');
      if (c.type === 'record') {
        var n = (ci.other || []).length;
        if (n) parts.push('其他 ' + n + ' 条');
      }
    });
    if (!parts.length) return '';
    return '<div class="checkin"><b>打卡</b> ' + escapeHtml(parts.join(' · ')) + '</div>';
  }

  function todoSummaryHTML(date, todos) {
    var list = (todos || []).filter(function (t) { return t.date === date; });
    if (!list.length) return '';
    var parts = list.map(function (t) {
      return '<div class="todo-line' + (t.done ? ' done' : '') + '">' +
        (t.done ? '✓ ' : '○ ') + escapeHtml(t.text || '') +
        (t.time ? ' <span class="ttime">' + escapeHtml(t.time) + '</span>' : '') +
        '</div>';
    }).join('');
    return '<div class="todos"><b>待办</b>' + parts + '</div>';
  }

  function buildReadingHTML(dates, todos) {
    dates = dates || Array.from(new Set(Object.keys(state.days).concat(Object.keys(state.checkins)))).sort();
    var css = 'body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;max-width:760px;margin:0 auto;padding:24px 16px;background:#f6f4ef;color:#22211e;line-height:1.7}' +
      'h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;color:#8d877c;margin:30px 0 8px;font-weight:600}' +
      '.goal{background:#fff;border-radius:12px;padding:12px 14px;white-space:pre-wrap;font-size:14px}' +
      '.thread{background:#fff;border-left:4px solid #999;border-radius:12px;margin:12px 0;padding:10px 12px}' +
      '.entry,.supp{padding:7px 0;border-bottom:1px solid #eee}.entry:last-child,.supp:last-child{border-bottom:none}' +
      '.supp{margin-left:18px;border-left:2px dashed #ddd;padding-left:10px}' +
      '.time{font-size:11px;color:#8d877c;margin-bottom:2px}.text{white-space:pre-wrap;font-size:15px}' +
      '.checkin{background:#eef4ef;border-radius:10px;padding:8px 11px;font-size:12px;color:#3d5a4f;margin:8px 0}' +
      '.todos{background:#fbfaf7;border:1px solid #eee;border-radius:10px;padding:8px 11px;font-size:12px;margin:8px 0}' +
      '.todo-line{padding:2px 0}.todo-line.done{color:#9a948a;text-decoration:line-through}.ttime{color:#8d877c;font-size:11px}' +
      '.stage{font-size:11px;color:#3d5a4f;margin:-4px 0 6px}' +
      '.photos img{width:90px;height:90px;object-fit:cover;border-radius:8px;margin:6px 6px 0 0}';
    var out = '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>NewCure 记录</title><style>' + css + '</style></head><body>' +
      '<h1>NewCure 记录</h1>' +
      '<div class="goal">' + escapeHtml(state.goal).replace(/\n/g, '<br>') + '</div>';
    dates.forEach(function (date) {
      var day = state.days[date];
      var summary = checkinSummaryHTML(date);
      var todoHtml = todoSummaryHTML(date, todos);
      if (!day && !summary && !todoHtml) return;
      out += '<h2>' + escapeHtml(date) + '</h2>';
      var st = stageForDate(date);
      if (st) out += '<div class="stage">' + escapeHtml(st.title) + ' · ' + escapeHtml(stageRange(st)) + '</div>';
      if (day) {
        day.threads.forEach(function (t) {
          var c = PALETTE[t.color] || PALETTE[0];
          out += '<section class="thread" style="border-left-color:' + c + '">';
          t.entries.forEach(function (e) {
            out += '<div class="entry"><div class="time">' + escapeHtml(fullTime(e.at)) + '</div>' +
              '<div class="text">' + escapeHtml(e.text || '').replace(/\n/g, '<br>') + '</div>' +
              readingPhotos(e.photos) + '</div>';
            (e.supplements || []).forEach(function (s) {
              out += '<div class="supp"><div class="time">' + escapeHtml(fullTime(s.at)) + '</div>' +
                '<div class="text">' + escapeHtml(s.text || '').replace(/\n/g, '<br>') + '</div>' +
                readingPhotos(s.photos) + '</div>';
            });
          });
          out += '</section>';
        });
      }
      if (summary) out += summary;
      if (todoHtml) out += todoHtml;
    });
    return out + '</body></html>';
  }

  function collectPhotoIds(dates) {
    var set = new Set();
    dates = dates || Object.keys(state.days);
    dates.forEach(function (date) {
      var day = state.days[date];
      if (!day) return;
      day.threads.forEach(function (t) {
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
    var chunks = [], central = [], offset = 0;
    var now = new Date();
    var time = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | ((now.getSeconds() >> 1) & 31);
    var date = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);
    files.forEach(function (f) {
      var name = enc.encode(f.name);
      var data = f.data;
      var crc = crc32(data);
      var lh = new Uint8Array(30 + name.length);
      var lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true); lv.setUint16(10, time, true); lv.setUint16(12, date, true);
      lv.setUint32(14, crc, true); lv.setUint32(18, data.length, true); lv.setUint32(22, data.length, true);
      lv.setUint16(26, name.length, true); lv.setUint16(28, 0, true);
      lh.set(name, 30);
      chunks.push(lh); chunks.push(data);
      var ch = new Uint8Array(46 + name.length);
      var cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true); cv.setUint16(12, time, true);
      cv.setUint16(14, date, true); cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true); cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true); cv.setUint16(34, 0, true); cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
      ch.set(name, 46);
      central.push(ch);
      offset += lh.length + data.length;
    });
    var centralSize = central.reduce(function (a, c) { return a + c.length; }, 0);
    var end = new Uint8Array(22);
    var ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(4, 0, true); ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true); ev.setUint16(20, 0, true);
    return new Blob(chunks.concat(central, [end]), { type: 'application/zip' });
  }

  async function buildZip(dates, range, full) {
    dates = dates || Object.keys(state.days).sort();
    var checkinDates = Object.keys(state.checkins).filter(function (d) {
      return !range || (d >= range.start && d <= range.end);
    }).sort();
    var todoList = (state.todos || []).filter(function (t) {
      return !range || (t.date >= range.start && t.date <= range.end);
    }).sort(todoSort);
    var todoDates = todoList.map(function (t) { return t.date; });
    var allDates = Array.from(new Set(dates.concat(checkinDates, todoDates))).sort();
    var files = [];
    files.push({ name: 'data.csv', data: new TextEncoder().encode(buildCSV(dates)) });
    files.push({ name: 'checkin.csv', data: new TextEncoder().encode(buildCheckinCSV(checkinDates, range)) });
    files.push({ name: 'todos.csv', data: new TextEncoder().encode(buildTodosCSV(todoList)) });
    files.push({ name: 'checklist.md', data: new TextEncoder().encode(buildChecklistMarkdown()) });
    files.push({ name: 'data.json', data: new TextEncoder().encode(buildJSON(allDates, range, full, todoList)) });
    files.push({ name: 'index.html', data: new TextEncoder().encode(buildReadingHTML(allDates, todoList)) });
    var ids = collectPhotoIds(dates);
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
  async function exportZip(full) {
    try {
      var dates, range, filename;
      var today = fmtDate(new Date());
      if (full) {
        dates = Object.keys(state.days).sort();
        range = null;
        filename = 'NewCure_full_' + today + '.zip';
      } else {
        var start = el.exportStart.value || today;
        var end = el.exportEnd.value || today;
        if (start > end) { toast('开始日期不能晚于结束日期'); return; }
        range = { start: start, end: end };
        dates = Object.keys(state.days).filter(function (d) { return d >= start && d <= end; }).sort();
        var checkinDates = Object.keys(state.checkins).filter(function (d) { return d >= start && d <= end; });
        var todoDates = (state.todos || []).filter(function (t) { return t.date >= start && t.date <= end; });
        if (!dates.length && !checkinDates.length && !todoDates.length) { toast('这个范围没有记录'); return; }
        filename = 'NewCure_' + start + '_' + end + '.zip';
      }
      var zip = await buildZip(dates, range, full);
      var file = null;
      try { file = new File([zip], filename, { type: 'application/zip' }); } catch (e) { file = null; }
      var markExport = function () {
        state.lastExport = new Date().toISOString();
        saveState();
        el.exportLast.textContent = '上次导出：' + fullTime(state.lastExport);
      };
      var canShare = false;
      try { canShare = !!(file && navigator.canShare && navigator.canShare({ files: [file] })); } catch (e) { canShare = false; }
      if (canShare && navigator.share && file) {
        try {
          await navigator.share({ files: [file], title: 'NewCure 记录' });
          markExport();
          toast('已打开分享');
          closeExport();
          return;
        } catch (e) {
          if (e && e.name === 'AbortError') return;
        }
      }
      downloadBlob(zip, filename);
      markExport();
      toast('已下载 ZIP');
      closeExport();
    } catch (e) {
      console.error('export failed', e);
      toast('导出失败：' + (e && e.message ? e.message : e));
    }
  }
  function exportChecklistMarkdown() {
    var md = buildChecklistMarkdown();
    downloadBlob(new Blob([md], { type: 'text/markdown;charset=utf-8' }), 'NewCure_checklist.md');
    toast('已下载清单 Markdown');
  }

  // ---------- export sheet ----------
  function openExport() {
    el.exportLast.textContent = state.lastExport ? ('上次导出：' + fullTime(state.lastExport)) : '还没有导出过';
    var today = fmtDate(new Date());
    var start = state.lastExport ? fmtDate(new Date(state.lastExport)) : '';
    if (!start) {
      var keys = Object.keys(state.days).sort();
      start = keys[0] || (state.season && state.season.start) || today;
    }
    if (start > today) start = today;
    el.exportStart.value = start;
    el.exportEnd.value = today;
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

  // ---------- demo ----------
  function demoState() {
    var d = fmtDate(new Date());
    function at(h, m, s) { return new Date(d + 'T' + pad(h) + ':' + pad(m) + ':' + pad(s || 0)).toISOString(); }
    var cl = defaultChecklist();
    cl.crafts[0].children = [
      { id: '专业/数学', label: '数学', type: 'group', children: [
        { id: '专业/数学/泰勒展开', label: '泰勒展开', type: 'leaf' },
        { id: '专业/数学/极限', label: '极限', type: 'leaf' },
        { id: '专业/数学/导数', label: '导数', type: 'leaf' },
        { id: '专业/数学/积分', label: '积分', type: 'leaf' },
        { id: '专业/数学/级数', label: '级数', type: 'leaf' },
        { id: '专业/数学/微分方程', label: '微分方程', type: 'leaf' },
        { id: '专业/数学/中值定理', label: '中值定理', type: 'leaf' },
        { id: '专业/数学/多元微分', label: '多元微分', type: 'leaf' },
        { id: '专业/数学/重积分', label: '重积分', type: 'leaf' },
        { id: '专业/数学/曲线积分', label: '曲线积分', type: 'leaf' },
        { id: '专业/数学/常微分方程', label: '常微分方程', type: 'leaf' },
        { id: '专业/数学/无穷级数', label: '无穷级数', type: 'leaf' }
      ] }
    ];
    var days = {};
    days[d] = { date: d, threads: [
      { id: 't1', color: 0, entries: [
        { id: 'e1', text: '吃早餐。', at: at(8, 15, 3), photos: [], supplements: [] },
        { id: 'e2', text: '吃完了，顺路买了瓶水。', at: at(8, 40, 12), photos: [], supplements: [] }
      ] }
    ] };
    var checkins = {};
    checkins[d] = {
      base: { '健康': true, '精力': true, '身材': false },
      counters: {
        '健康/少久坐': [
          { id: 'c1', at: at(9, 15), text: '起来走了 5 分钟' },
          { id: 'c2', at: at(14, 20), text: '站立办公 10 分钟' }
        ],
        '健康/体态意识': [{ id: 'c3', at: at(11, 5), text: '' }],
        '精力/小憩': [{ id: 'c4', at: at(13, 10), text: '午休 20 分钟' }]
      },
      earlySleep: { at: at(21, 45) },
      accumulated: { '英语': true },
      passedToday: {},
      other: [
        { id: 'o1', at: at(14, 5), text: '查了一下“注意力残留”，顺手记一句。' },
        { id: 'o2', at: addDays(d, -1) + 'T21:10:00', text: '看到“最小启动项”的说法，记一下。' }
      ]
    };
    var progress = {};
    progress['专业/数学/泰勒展开'] = addDays(d, -1);
    progress['专业/数学/极限'] = d;
    progress['专业/数学/导数'] = d;
    progress['专业/数学/积分'] = addDays(d, -1);
    progress['专业/数学/级数'] = addDays(d, -2);
    var plan = { weekStart: weekStart(d), days: {}, overrides: {} };
    plan.days[d] = ['专业', '英语', '逻辑'];
    var todos = [
      { id: 'td1', text: '把建模的笔记整理成一段话', date: d, time: '', done: false, createdAt: at(9, 0) },
      { id: 'td2', text: '买水', date: d, time: '18:00', done: false, createdAt: at(9, 5) },
      { id: 'td3', text: '补一下昨天“正反演”的例子', date: addDays(d, -1), time: '', done: false, createdAt: at(9, 10) },
      { id: 'td4', text: '看一眼相干性', date: d, time: '', done: true, createdAt: at(9, 15), doneAt: at(10, 0) }
    ];
    return normalizeState({
      version: 3,
      goal: DEFAULT_GOAL,
      season: { start: '2026-11-26', end: null },
      days: days,
      checklist: cl,
      checkins: checkins,
      progress: progress,
      plan: plan,
      todos: todos,
      lastExport: null
    });
  }

  // ---------- dom refs ----------
  var el = {
    goalSeason: $('goalSeason'), goalText: $('goalText'), seasonRange: $('seasonRange'), editGoal: $('editGoal'),
    dayLabel: $('dayLabel'), stream: $('stream'), storageWarn: $('storageWarn'),
    startupLine: $('startupLine'), adjustPlan: $('adjustPlan'),
    checkinCount: $('checkinCount'), checkinBody: $('checkinBody'), checkinToggle: $('checkinToggle'),
    pastNote: $('pastNote'), checklistInput: $('checklistInput'),
    sheet: $('sheet'), sheetTitle: $('sheetTitle'), parentQuote: $('parentQuote'),
    sheetText: $('sheetText'), sheetTime: $('sheetTime'), composerPhotos: $('composerPhotos'),
    photoInput: $('photoInput'), sheetSave: $('sheetSave'), sheetCancel: $('sheetCancel'),
    goalSheet: $('goalSheet'), goalInput: $('goalInput'), goalStart: $('goalStart'), goalEnd: $('goalEnd'),
    eventSheet: $('eventSheet'), eventTitle: $('eventTitle'), eventText: $('eventText'),
    eventTime: $('eventTime'), eventSave: $('eventSave'), eventCancel: $('eventCancel'),
    planSheet: $('planSheet'), planOptions: $('planOptions'), planSave: $('planSave'), planCancel: $('planCancel'),
    classifySheet: $('classifySheet'), classifyOptions: $('classifyOptions'), classifySave: $('classifySave'), classifyCancel: $('classifyCancel'),
    knowledgeSheet: $('knowledgeSheet'), knowledgeTitle: $('knowledgeTitle'), knowledgeName: $('knowledgeName'),
    knowledgePriorityWrap: $('knowledgePriorityWrap'), knowledgePriority: $('knowledgePriority'),
    knowledgeSave: $('knowledgeSave'), knowledgeCancel: $('knowledgeCancel'),
    counterSheet: $('counterSheet'), counterTitle: $('counterTitle'), counterName: $('counterName'),
    counterParentLabel: $('counterParentLabel'), counterSave: $('counterSave'), counterCancel: $('counterCancel'),
    earlySheet: $('earlySheet'), earlyCutoff: $('earlyCutoff'), earlySave: $('earlySave'), earlyCancel: $('earlyCancel'),
    todoCard: $('todoCard'), todoSummary: $('todoSummary'), todoPreview: $('todoPreview'), todoOpen: $('todoOpen'),
    todoSheet: $('todoSheet'), todoText: $('todoText'), todoDate: $('todoDate'), todoTime: $('todoTime'),
    todoSave: $('todoSave'), todoCancelEdit: $('todoCancelEdit'), todoList: $('todoList'), todoClose: $('todoClose'),
    exportSheet: $('exportSheet'), exportLast: $('exportLast'), exportStart: $('exportStart'), exportEnd: $('exportEnd'), exportFull: $('exportFull'),
    importInput: $('importInput'),
    installLink: $('installLink'), installSheet: $('installSheet'), installClose: $('installClose'),
    viewer: $('viewer'), viewerImg: $('viewerImg'), installBtn: $('installBtn')
  };

  // ---------- events ----------
  function bindEvents() {
    $('prevDay').addEventListener('click', function () { currentDate = addDays(currentDate, -1); ui.open = {}; render(); });
    $('nextDay').addEventListener('click', function () { currentDate = addDays(currentDate, 1); ui.open = {}; render(); });
    $('todayBtn').addEventListener('click', function () { currentDate = fmtDate(new Date()); ui.open = {}; render(); });
    $('newThread').addEventListener('click', function () { openComposer('newThread'); });
    $('editGoal').addEventListener('click', openGoal);
    $('exportBtn').addEventListener('click', openExport);
    $('adjustPlan').addEventListener('click', openPlanSheet);
    el.checkinToggle.addEventListener('click', function () { ui.checkinOpen = !ui.checkinOpen; renderCheckin(); });
    el.checklistInput.addEventListener('change', function () {
      if (el.checklistInput.files && el.checklistInput.files[0]) importChecklistFile(el.checklistInput.files[0]);
      el.checklistInput.value = '';
    });
    el.sheetSave.addEventListener('click', saveComposer);
    el.sheetCancel.addEventListener('click', function () { closeComposer(true); });
    el.photoInput.addEventListener('change', function () {
      if (el.photoInput.files && el.photoInput.files.length) addPhotoFiles(Array.prototype.slice.call(el.photoInput.files));
      el.photoInput.value = '';
    });
    $('goalSave').addEventListener('click', saveGoal);
    $('goalCancel').addEventListener('click', closeGoal);
    $('startStage').addEventListener('click', startNewStage);
    el.eventSave.addEventListener('click', saveEvent);
    el.eventCancel.addEventListener('click', closeEventComposer);
    el.planSave.addEventListener('click', savePlan);
    el.planCancel.addEventListener('click', closePlanSheet);
    el.classifySave.addEventListener('click', saveClassify);
    el.classifyCancel.addEventListener('click', closeClassify);
    el.knowledgeSave.addEventListener('click', saveKnowledge);
    el.knowledgeCancel.addEventListener('click', closeKnowledge);
    el.counterSave.addEventListener('click', saveCounter);
    el.counterCancel.addEventListener('click', closeCounterSheet);
    el.earlySave.addEventListener('click', saveEarlyConfig);
    el.earlyCancel.addEventListener('click', closeEarlyConfig);
    el.todoOpen.addEventListener('click', openTodoSheet);
    el.todoClose.addEventListener('click', closeTodoSheet);
    el.todoSave.addEventListener('click', saveTodo);
    el.todoCancelEdit.addEventListener('click', cancelTodoEdit);
    el.todoText.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); saveTodo(); }
    });
    ['today', 'week', 'all'].forEach(function (r) {
      var id = 'todoRange' + r.charAt(0).toUpperCase() + r.slice(1);
      var btn = $(id);
      if (btn) btn.addEventListener('click', function () { setTodoRange(r); });
    });
    $('exportClose').addEventListener('click', closeExport);
    $('exportShare').addEventListener('click', function () { exportZip(false); });
    el.exportFull.addEventListener('click', function () { exportZip(true); });
    $('exportChecklist').addEventListener('click', exportChecklistMarkdown);
    el.installLink.addEventListener('click', function () { el.installSheet.classList.add('open'); });
    el.installClose.addEventListener('click', function () { el.installSheet.classList.remove('open'); });
    el.importInput.addEventListener('change', function () {
      if (el.importInput.files && el.importInput.files[0]) importCSVFile(el.importInput.files[0]);
      el.importInput.value = '';
    });
    $('viewerClose').addEventListener('click', closeViewer);
    el.viewer.addEventListener('click', closeViewer);
    el.sheet.addEventListener('click', function (ev) { if (ev.target === el.sheet) closeComposer(true); });
    el.goalSheet.addEventListener('click', function (ev) { if (ev.target === el.goalSheet) closeGoal(); });
    el.eventSheet.addEventListener('click', function (ev) { if (ev.target === el.eventSheet) closeEventComposer(); });
    el.planSheet.addEventListener('click', function (ev) { if (ev.target === el.planSheet) closePlanSheet(); });
    el.classifySheet.addEventListener('click', function (ev) { if (ev.target === el.classifySheet) closeClassify(); });
    el.knowledgeSheet.addEventListener('click', function (ev) { if (ev.target === el.knowledgeSheet) closeKnowledge(); });
    el.counterSheet.addEventListener('click', function (ev) { if (ev.target === el.counterSheet) closeCounterSheet(); });
    el.earlySheet.addEventListener('click', function (ev) { if (ev.target === el.earlySheet) closeEarlyConfig(); });
    el.todoSheet.addEventListener('click', function (ev) { if (ev.target === el.todoSheet) closeTodoSheet(); });
    el.exportSheet.addEventListener('click', function (ev) { if (ev.target === el.exportSheet) closeExport(); });
    el.installSheet.addEventListener('click', function (ev) { if (ev.target === el.installSheet) el.installSheet.classList.remove('open'); });
    window.addEventListener('pagehide', function () {
      if (db && !DEMO) idbPut('kv', state, 'state').catch(function () {});
    });
  }

  // ---------- init ----------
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
    if (DEMO) {
      ui.open = { '健康': true, '专业': true, '专业/数学': true, '其他': true };
      ui.checkinOpen = true;
    }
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
