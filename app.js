/* Focus Air — shell, flight timer, live map, logbook, settings. */
(function () {
  'use strict';

  // ------------------------------------------------------------------ keys
  var LS = {
    theme: 'focusair.theme',
    settings: 'focusair.settings',
    log: 'focusair.logbook',
    session: 'focusair.session',
    apiKey: 'gemini_api_key'
  };

  var DEFAULT_SETTINGS = {
    subject: 'Physics · Rotational Motion',
    durationMin: 25,
    routeId: null,
    layover: 'off',
    strict: false,
    demo: false,
    activeRoom: 'jee',
    boardRange: 'today'
  };

  var MODES = { topic: 'Topic', homework: 'Homework', exam: 'Exam Prep' };

  // --------------------------------------------------------------- helpers
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var val = JSON.parse(raw);
      return val === null || val === undefined ? fallback : val;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full */ }
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function fmtClock(ms) {
    var total = Math.max(0, Math.ceil(ms / 1000));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    return h > 0 ? h + ':' + pad2(m) + ':' + pad2(s) : pad2(m) + ':' + pad2(s);
  }

  function fmtHM(minutes) {
    if (minutes < 60) return minutes + ' min';
    var h = Math.floor(minutes / 60);
    var m = minutes % 60;
    return m ? h + 'h ' + pad2(m) + 'm' : h + 'h 00m';
  }

  function fmtHours(minutes) {
    return (Math.round((minutes / 60) * 10) / 10).toFixed(1);
  }

  function fmtKm(km) {
    return Math.round(km).toLocaleString('en-US') + ' km';
  }

  function dayKey(ts) {
    var d = new Date(ts);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function fmtDate(ts) {
    return new Date(ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
  }

  function fmtDateShort(ts) {
    return new Date(ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit' }).toUpperCase();
  }

  function fmtTimeShort(ts) {
    var d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  function icons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons({ attrs: { 'stroke-width': 1.5 } });
    }
  }

  function findRoute(id) {
    if (!id || !window.ROUTES) return null;
    for (var i = 0; i < ROUTES.length; i++) if (ROUTES[i].id === id) return ROUTES[i];
    return null;
  }

  function hashStr(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function flightNumber(routeId) {
    return 'FA ' + (1000 + (hashStr(routeId) % 8000));
  }

  function pickAutoRoute(minutes) {
    var pool = ROUTES.filter(function (r) { return r.minutes === minutes; });
    if (!pool.length) pool = ROUTES;
    var day = Math.floor(Date.now() / 86400000);
    return pool[(day + minutes) % pool.length];
  }

  function barcodeHTML(seed) {
    var h = hashStr(seed) || 7;
    var html = '';
    for (var i = 0; i < 54; i++) {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      var w = (h % 3) + 1;
      html += '<span style="width:' + w + 'px"></span>';
    }
    return '<div class="barcode" aria-hidden="true">' + html + '</div>';
  }

  // ----------------------------------------------------------------- state
  var state = {
    view: 'deck',
    settings: Object.assign({}, DEFAULT_SETTINGS, readJSON(LS.settings, {})),
    log: readJSON(LS.log, []),
    session: readJSON(LS.session, null),
    map: { ctx: null, w: 0, h: 0, colors: null },
    hiddenAt: null,
    turbTimer: null,
    turbTick: null,
    lastSave: 0
  };

  if (!Array.isArray(state.log)) state.log = [];
  if (state.session && (state.session.status !== 'active' || !Array.isArray(state.session.legs) || !state.session.legs.length)) {
    state.session = null;
  }

  function saveSettings() { writeJSON(LS.settings, state.settings); }
  function saveLog() { writeJSON(LS.log, state.log); }
  function saveSession() { writeJSON(LS.session, state.session); }

  function emit(name, detail) {
    document.dispatchEvent(new CustomEvent('focus:' + name, { detail: detail || {} }));
  }

  // -------------------------------------------------------------- toast/ui
  function toast(message, tone) {
    var stack = $('#toastStack');
    if (!stack) return;
    var el = document.createElement('div');
    el.className = 'toast';
    var icon = tone === 'warn' ? 'wind' : tone === 'info' ? 'radio' : 'check';
    el.innerHTML = '<i data-lucide="' + icon + '"></i><span>' + escapeHtml(message) + '</span>';
    stack.appendChild(el);
    icons();
    setTimeout(function () {
      el.classList.add('is-leaving');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 220);
    }, 3200);
  }

  function navigate(view) {
    state.view = view;
    $$('.view').forEach(function (v) { v.classList.toggle('is-active', v.id === 'view-' + view); });
    $$('.rail-btn').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-nav') === view); });
    var canvas = $('#canvas');
    if (canvas) canvas.scrollTop = 0;
    if (view === 'deck' && state.session) requestAnimationFrame(resizeMap);
    icons();
  }

  // -------------------------------------------------------------- boarding
  function passHTML(route, minutes, subject) {
    var from = AIRPORTS[route.from];
    var to = AIRPORTS[route.to];
    var fno = flightNumber(route.id);
    var subj = escapeHtml(subject || 'GENERAL STUDY');
    return '' +
      '<article class="pass">' +
        '<div class="pass-head">' +
          '<span class="pass-badge"><i data-lucide="plane"></i><strong>FOCUS AIR</strong></span>' +
          '<span>Boarding pass</span>' +
          '<span class="mono">' + fno + '</span>' +
        '</div>' +
        '<div class="pass-body">' +
          '<div class="pass-route">' +
            '<span class="pass-iata">' + from.iata + '</span>' +
            '<div class="pass-route-mid"><i data-lucide="plane"></i><div class="pass-rule"></div></div>' +
            '<span class="pass-iata">' + to.iata + '</span>' +
          '</div>' +
          '<div class="pass-cities"><span>' + escapeHtml(from.city) + '</span><span>' + escapeHtml(to.city) + '</span></div>' +
          '<div class="pass-grid">' +
            '<div class="pass-field"><span>Passenger</span><strong>STUDENT</strong></div>' +
            '<div class="pass-field"><span>Flight no</span><strong>' + fno + '</strong></div>' +
            '<div class="pass-field is-subject"><span>Subject gate</span><strong class="small" title="' + subj + '">' + subj + '</strong></div>' +
            '<div class="pass-field"><span>Seat</span><strong>12A</strong></div>' +
            '<div class="pass-field"><span>Block time</span><strong>' + fmtHM(minutes) + '</strong></div>' +
            '<div class="pass-field"><span>Distance</span><strong>' + fmtKm(route.distanceKm) + '</strong></div>' +
            '<div class="pass-field"><span>Date</span><strong>' + fmtDateShort(Date.now()) + '</strong></div>' +
          '</div>' +
        '</div>' +
        '<div class="perf" aria-hidden="true"></div>' +
        '<div class="pass-stub">' + barcodeHTML(route.id + minutes) +
          '<div class="stub-note">Arrive 5 min early<br>No show · no miles</div>' +
        '</div>' +
      '</article>';
  }

  function renderPass() {
    var host = $('#passHost');
    if (!host) return;
    var route = currentRoute();
    host.innerHTML = passHTML(route, state.settings.durationMin, state.settings.subject);
    icons();
  }

  function currentRoute() {
    var custom = findRoute(state.settings.routeId);
    if (custom && custom.minutes === state.settings.durationMin) return custom;
    return pickAutoRoute(state.settings.durationMin);
  }

  // ------------------------------------------------------------ plan render
  function renderDurationChips() {
    var host = $('#durationChips');
    if (!host) return;
    host.innerHTML = ROUTE_PRESETS.map(function (p) {
      return '<button class="chip' + (p.minutes === state.settings.durationMin ? ' is-active' : '') +
        '" data-duration="' + p.minutes + '" title="' + p.label + '">' + p.minutes + ' min</button>';
    }).join('');
  }

  function renderPlan() {
    var s = state.settings;
    renderDurationChips();
    var subjInput = $('#subjectInput');
    if (subjInput && document.activeElement !== subjInput) subjInput.value = s.subject;
    var strict = $('#strictToggle');
    if (strict) strict.checked = !!s.strict;

    $$('#layoverSeg button').forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-layover') === s.layover);
    });
    var pToggle = $('#pomodoroToggle');
    if (pToggle) pToggle.setAttribute('aria-pressed', s.layover === 'off' ? 'false' : 'true');

    var route = currentRoute();
    var custom = !!(s.routeId && route.minutes === s.durationMin);
    var label = $('#routePickerLabel');
    if (label) label.textContent = custom ? route.from + ' → ' + route.to : 'Auto-assign route';
    var tag = $('#routeTag');
    if (tag) tag.textContent = custom ? 'SELECTED ROUTE' : 'AUTO ROUTE';

    var hint = $('#planHint');
    if (hint) {
      var plan = buildLegs(s.durationMin, s.layover);
      var flightLegs = plan.filter(function (l) { return l.type === 'flight'; }).length;
      var breaks = plan.length - flightLegs;
      hint.textContent = route.from + ' → ' + route.to + ' · ' + fmtHM(s.durationMin) + ' · ' +
        fmtKm(route.distanceKm) + (breaks ? ' · ' + flightLegs + ' flights, ' + breaks + ' layovers' : ' · direct');
    }

    var subjectChip = $('#subjectChipText');
    if (subjectChip) subjectChip.textContent = s.subject;
    var tutorSubject = $('#tutorSubject');
    if (tutorSubject) tutorSubject.textContent = s.subject;

    renderPass();
    icons();
  }

  function setSubject(value) {
    var next = String(value || '').trim() || 'General Study';
    state.settings.subject = next.slice(0, 48);
    saveSettings();
    renderPlan();
    emit('subject', { subject: state.settings.subject });
  }

  // ---------------------------------------------------------- session model
  function buildLegs(totalMinutes, layover) {
    if (layover === 'off') return [{ type: 'flight', minutes: totalMinutes }];
    var breakMin = layover === 'long' ? 15 : 5;
    var legs = [];
    var left = totalMinutes;
    while (left > 0) {
      var block = Math.min(25, left);
      legs.push({ type: 'flight', minutes: block });
      left -= block;
      if (left > 0) legs.push({ type: 'layover', minutes: breakMin });
    }
    return legs;
  }

  function createSession(route, minutes, settings) {
    var now = Date.now();
    var legs = buildLegs(minutes, settings.layover).map(function (l) {
      return { type: l.type, minutes: l.minutes, spentMs: 0, startedAt: null, done: false };
    });
    legs[0].startedAt = now;
    var session = {
      id: 'fa_' + now,
      routeId: route.id,
      from: route.from,
      to: route.to,
      distanceKm: route.distanceKm,
      minutes: minutes,
      subject: settings.subject,
      layover: settings.layover,
      strict: !!settings.strict,
      legs: legs,
      legIndex: 0,
      paused: false,
      diverted: false,
      status: 'active',
      startedAt: now,
      createdAt: now
    };
    state.session = session;
    saveSession();
    return session;
  }

  function activeLeg() {
    var s = state.session;
    return s ? s.legs[s.legIndex] : null;
  }

  function legElapsed(leg, paused) {
    if (!leg) return 0;
    var base = leg.spentMs || 0;
    if (!paused && leg.startedAt) base += Date.now() - leg.startedAt;
    return Math.min(base, leg.minutes * 60000);
  }

  function legRemaining(leg, paused) {
    if (!leg) return 0;
    return Math.max(0, leg.minutes * 60000 - legElapsed(leg, paused));
  }

  function sessionRemaining() {
    var s = state.session;
    if (!s) return 0;
    var total = 0;
    s.legs.forEach(function (leg, i) {
      if (i < s.legIndex) return;
      if (i === s.legIndex) total += legRemaining(leg, s.paused);
      else total += leg.minutes * 60000;
    });
    return total;
  }

  function flightTotals() {
    var s = state.session;
    var totalMs = 0, flownMs = 0;
    if (!s) return { totalMs: 0, flownMs: 0, progress: 0 };
    s.legs.forEach(function (leg, i) {
      if (leg.type !== 'flight') return;
      totalMs += leg.minutes * 60000;
      if (i < s.legIndex) flownMs += leg.minutes * 60000;
      else if (i === s.legIndex) flownMs += legElapsed(leg, s.paused);
    });
    return { totalMs: totalMs, flownMs: flownMs, progress: totalMs ? Math.min(1, flownMs / totalMs) : 0 };
  }

  // ------------------------------------------------------------------ tick
  function finishLeg() {
    var s = state.session;
    if (!s) return;
    var leg = s.legs[s.legIndex];
    if (!leg) return;
    leg.spentMs = leg.minutes * 60000;
    leg.startedAt = null;
    leg.done = true;

    if (s.legIndex >= s.legs.length - 1) {
      completeSession();
      return;
    }
    s.legIndex += 1;
    s.legs[s.legIndex].startedAt = Date.now();
    s.paused = false;
    saveSession();
    var next = s.legs[s.legIndex];
    if (next.type === 'layover') toast('Layover started — ' + next.minutes + ' min. Stand up, look away.', 'info');
    else toast('Layover over. Departing again.', 'info');
    renderFlight();
    emit('session', { session: s });
  }

  function tick() {
    var s = state.session;
    if (!s || s.status !== 'active') return;
    var leg = activeLeg();
    if (!leg) return;

    if (!s.paused && leg.startedAt) {
      var elapsed = leg.spentMs + (Date.now() - leg.startedAt);
      if (elapsed >= leg.minutes * 60000) {
        finishLeg();
        return;
      }
    }
    renderLive();
    if (Date.now() - state.lastSave > 4000) {
      state.lastSave = Date.now();
      saveSession();
    }
  }

  function togglePause() {
    var s = state.session;
    if (!s || s.status !== 'active') return;
    var leg = activeLeg();
    if (!leg) return;
    if (s.paused) {
      s.paused = false;
      leg.startedAt = Date.now();
      toast('Flight resumed. Leg ' + (s.legIndex + 1) + ' of ' + s.legs.length + '.', 'info');
    } else {
      leg.spentMs = legElapsed(leg, false);
      leg.startedAt = null;
      s.paused = true;
      toast('Holding pattern. Timer paused.', 'warn');
    }
    saveSession();
    renderFlight();
    emit('session', { session: s });
  }

  function markDiverted(reason) {
    var s = state.session;
    if (!s || s.diverted) return;
    s.diverted = true;
    s.divertedAt = Date.now();
    saveSession();
    renderLive();
    emit('session', { session: s });
    toast(reason || 'Diverted: focus broken. The leg is marked in your logbook.', 'warn');
  }

  function completeSession() {
    var s = state.session;
    if (!s) return;
    s.status = 'complete';
    var entry = {
      id: s.id,
      at: Date.now(),
      routeId: s.routeId,
      from: s.from,
      to: s.to,
      minutes: s.minutes,
      distanceKm: s.distanceKm,
      subject: s.subject,
      diverted: !!s.diverted,
      strict: !!s.strict
    };
    state.log.unshift(entry);
    state.log = state.log.slice(0, 200);
    saveLog();
    state.session = null;
    try { localStorage.removeItem(LS.session); } catch (e) { /* ignore */ }
    renderFlight();
    renderCompletion(entry);
    renderStats();
    emit('log', { entry: entry });
    emit('session', { session: null });
    hideTurbulence();
    toast(entry.diverted ? 'Flight closed as diverted — logged with a mark.' : 'Flight complete. Stamped in the logbook.', entry.diverted ? 'warn' : 'info');
  }

  function abortSession() {
    var s = state.session;
    if (!s) return;
    state.session = null;
    try { localStorage.removeItem(LS.session); } catch (e) { /* ignore */ }
    renderFlight();
    renderStats();
    emit('session', { session: null });
    hideTurbulence();
    toast('Flight aborted. No stamp recorded.', 'warn');
  }

  // -------------------------------------------------------------- rendering
  function renderFlight() {
    var s = state.session;
    var active = !!(s && s.status === 'active');
    var grid = $('#deckGrid');
    var card = $('#flightCard');
    var title = document.querySelector('#view-deck .view-head h1');
    var lead = document.querySelector('#view-deck .view-head .lead');
    if (grid) grid.hidden = active;
    if (card) card.hidden = !active;
    if (title) title.textContent = active ? 'In the cockpit' : 'Book a study flight';
    if (lead) {
      lead.textContent = active
        ? 'The flight is live. Pause only if you must — the logbook remembers every diversion.'
        : 'A real route with a real block time. The clock only runs while you stay in the cockpit.';
    }
    var hud = $('#hud');
    if (hud) hud.hidden = !active;
    if (!active) {
      $('#pauseBtn').innerHTML = '<i data-lucide="pause"></i><span>Pause</span>';
      var side = $('#sideFlight');
      if (side) side.innerHTML = '<p class="mono muted">No flight in progress.</p>';
      icons();
      return;
    }
    var fno = flightNumber(s.routeId);
    $('#flightNoLabel').textContent = fno;
    $('#mapOrigin').textContent = s.from;
    $('#mapDest').textContent = s.to;
    $('#mapRouteLine').textContent = s.from + ' ——— ' + s.to;
    $('#mapCaption').textContent = 'Great-circle track · ' + fmtKm(s.distanceKm) + ' · Natural Earth';
    $('#hudRoute').textContent = s.from + ' → ' + s.to;
    var leg = activeLeg();
    var pauseBtn = $('#pauseBtn');
    pauseBtn.innerHTML = s.paused
      ? '<i data-lucide="play"></i><span>Resume</span>'
      : '<i data-lucide="pause"></i><span>Pause</span>';
    var hudPause = $('#hudPause');
    hudPause.innerHTML = s.paused ? '<i data-lucide="play"></i>' : '<i data-lucide="pause"></i>';
    hudPause.title = s.paused ? 'Resume flight' : 'Pause flight';
    $('#legNote').textContent = s.paused ? 'Timer paused · ' + s.subject : s.subject;
    if (leg) {
      $('#phaseLabel').textContent = s.paused ? 'Holding' : leg.type === 'layover' ? 'Layover' : 'In flight';
      $('#hudPhase').textContent = (s.paused ? 'PAUSED' : leg.type === 'layover' ? 'LAYOVER' : 'IN FLIGHT') +
        ' · ' + (s.legIndex + 1) + '/' + s.legs.length;
    }
    icons();
    resizeMap();
    renderLive();
  }

  function renderLive() {
    var s = state.session;
    if (!s) return;
    var leg = activeLeg();
    if (!leg) return;
    var remaining = legRemaining(leg, s.paused);
    var totalLeft = sessionRemaining();
    var hudRemaining = leg.type === 'layover' ? remaining : totalLeft;
    var totals = flightTotals();
    var p = totals.progress;

    $('#hudTime').textContent = fmtClock(hudRemaining);
    $('#hudBar').style.width = (p * 100).toFixed(1) + '%';

    var alt;
    if (p < 0.08) alt = Math.round((36000 * p) / 0.08 / 100) * 100;
    else if (p > 0.93) alt = Math.round((36000 * (1 - p)) / 0.07 / 100) * 100;
    else alt = 36000;
    alt = Math.max(0, Math.min(36000, alt));
    $('#telAlt').textContent = alt.toLocaleString('en-US') + ' ft';

    var cruiseKts = s.distanceKm / (s.minutes / 60) / 1.852;
    var gs = Math.max(210, Math.min(560, Math.round(cruiseKts)));
    if (p < 0.05) gs = Math.round(gs * 0.55);
    else if (p > 0.95) gs = Math.round(gs * 0.6);
    $('#telGs').textContent = gs + ' kts';

    var remKm = s.distanceKm * (1 - p);
    $('#telRemaining').textContent = Math.round(remKm).toLocaleString('en-US') + ' km';
    $('#telEta').textContent = fmtTimeShort(Date.now() + totalLeft);
    $('#telFlown').textContent = Math.round(s.distanceKm * p).toLocaleString('en-US') + ' km';
    $('#telLeg').textContent = (s.legIndex + 1) + '/' + s.legs.length +
      (leg.type === 'layover' ? ' break' : ' flt');

    var side = $('#sideFlight');
    if (side) {
      side.innerHTML = '' +
        '<div class="sf-route">' + s.from + ' → ' + s.to + '</div>' +
        '<div class="sf-bar"><span style="width:' + (p * 100).toFixed(1) + '%"></span></div>' +
        '<div class="sf-row"><span>' + escapeHtml(s.subject) + '</span><b>' + fmtClock(hudRemaining) + '</b></div>' +
        '<div class="sf-row"><span>' + (s.paused ? 'Holding' : leg.type === 'layover' ? 'Layover' : 'In flight') + '</span><b>' + Math.round(p * 100) + '%</b></div>' +
        (s.diverted ? '<div class="sf-row"><span>Status</span><b>DIVERTED</b></div>' : '');
    }
    drawMap(p, 0);
  }

  // ------------------------------------------------------------- map canvas
  var LAND = (window.WORLD_LAND && window.WORLD_LAND.length) ? window.WORLD_LAND : [];

  function gcPoints(a, b, n) {
    function toV(lat, lng) {
      var phi = (lat * Math.PI) / 180;
      var lam = (lng * Math.PI) / 180;
      return [Math.cos(phi) * Math.cos(lam), Math.cos(phi) * Math.sin(lam), Math.sin(phi)];
    }
    var A = toV(a.lat, a.lng);
    var B = toV(b.lat, b.lng);
    var dot = Math.min(1, Math.max(-1, A[0] * B[0] + A[1] * B[1] + A[2] * B[2]));
    var omega = Math.acos(dot) || 1e-6;
    var sinO = Math.sin(omega);
    var pts = [];
    for (var i = 0; i <= n; i++) {
      var t = i / n;
      var k1, k2;
      if (sinO < 1e-6) { k1 = 1 - t; k2 = t; }
      else { k1 = Math.sin((1 - t) * omega) / sinO; k2 = Math.sin(t * omega) / sinO; }
      var x = A[0] * k1 + B[0] * k2;
      var y = A[1] * k1 + B[1] * k2;
      var z = A[2] * k1 + B[2] * k2;
      pts.push([
        (Math.atan2(z, Math.sqrt(x * x + y * y)) * 180) / Math.PI,
        (Math.atan2(y, x) * 180) / Math.PI
      ]);
    }
    return pts;
  }

  function mapTheme() {
    var cs = getComputedStyle(document.documentElement);
    function v(name, fb) { return (cs.getPropertyValue(name) || '').trim() || fb; }
    return {
      line: v('--line', '#e4e4e7'),
      strong: v('--line-strong', '#d4d4d8'),
      muted: v('--muted', '#6b7280'),
      ink: v('--ink', '#111827'),
      surface: v('--surface', '#ffffff'),
      land: v('--surface-2', '#f7f7f8'),
      active: v('--active', '#059669')
    };
  }

  function resizeMap() {
    var wrap = $('#mapWrap');
    var canvas = $('#flightMap');
    if (!wrap || !canvas) return;
    var rect = wrap.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    state.map.w = rect.width;
    state.map.h = rect.height;
    var ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    state.map.ctx = ctx;
    state.map.colors = null;
    if (state.session) drawMap(flightTotals().progress, 0);
  }

  function niceStep(span) {
    var steps = [1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120];
    for (var i = 0; i < steps.length; i++) if (span / steps[i] <= 7) return steps[i];
    return 120;
  }

  function drawMap(progress) {
    var ctx = state.map.ctx;
    var w = state.map.w;
    var h = state.map.h;
    var el = document.getElementById('flightMap');
    if (!ctx || !w || !h || !state.session || !el || !el.offsetParent) return;
    var s = state.session;
    var a = AIRPORTS[s.from];
    var b = AIRPORTS[s.to];
    if (!a || !b) return;

    if (!state.map.colors) state.map.colors = mapTheme();
    var C = state.map.colors;

    ctx.clearRect(0, 0, w, h);

    var latC = (a.lat + b.lat) / 2;
    var lngC = (a.lng + b.lng) / 2;
    var spanLng = Math.max(9, Math.abs(b.lng - a.lng) * 1.9 + 8);
    var spanLat = Math.max(6, Math.abs(b.lat - a.lat) * 2.1 + 6);
    var aspect = w / h;
    if (spanLng / spanLat < aspect) spanLng = spanLat * aspect;
    else spanLat = spanLng / aspect;
    latC = Math.max(-58 + spanLat / 2, Math.min(72 - spanLat / 2, latC));

    var scale = Math.min(w / spanLng, h / spanLat);
    function proj(lat, lng) {
      return [w / 2 + (lng - lngC) * scale, h / 2 - (lat - latC) * scale];
    }

    // graticule
    var step = niceStep(spanLng);
    ctx.lineWidth = 1;
    ctx.strokeStyle = C.line;
    ctx.fillStyle = C.muted;
    ctx.font = '8.5px "JetBrains Mono", ui-monospace, monospace';
    ctx.textBaseline = 'top';

    var lngStart = Math.floor((lngC - spanLng / 2) / step) * step;
    for (var lng = lngStart; lng <= lngC + spanLng / 2; lng += step) {
      var x = proj(latC, lng)[0];
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
      var lab = Math.abs(lng) % 360;
      var txt = (lng < 0 ? 'W' : 'E');
      var deg = Math.abs(lng);
      if (deg > 180) deg = 360 - deg;
      ctx.fillText(deg + txt, x + 3, h - 13);
    }
    var latStart = Math.floor((latC - spanLat / 2) / step) * step;
    for (var lat = latStart; lat <= latC + spanLat / 2; lat += step) {
      if (lat < -85 || lat > 85) continue;
      var y = proj(lat, lngC)[1];
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
      ctx.fillStyle = C.muted;
      ctx.fillText(Math.abs(lat) + (lat < 0 ? 'S' : 'N'), 5, y + 2);
    }

    // land
    ctx.strokeStyle = C.strong;
    ctx.lineWidth = 1;
    LAND.forEach(function (poly) {
      ctx.beginPath();
      poly.forEach(function (pt, i) {
        var p = proj(pt[1], pt[0]);
        if (i === 0) ctx.moveTo(p[0], p[1]);
        else ctx.lineTo(p[0], p[1]);
      });
      ctx.closePath();
      ctx.globalAlpha = 0.7;
      ctx.fillStyle = C.line;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.stroke();
    });

    // route
    var pts = gcPoints(a, b, 160);
    var path = pts.map(function (pt) { return proj(pt[0], pt[1]); });
    ctx.save();
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = C.strong;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    path.forEach(function (p, i) { if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]); });
    ctx.stroke();
    ctx.restore();

    var upto = Math.max(1, Math.round(progress * (path.length - 1)));
    ctx.strokeStyle = C.active;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (var i = 0; i <= upto; i++) {
      if (i === 0) ctx.moveTo(path[i][0], path[i][1]);
      else ctx.lineTo(path[i][0], path[i][1]);
    }
    ctx.stroke();

    // airports
    [a, b].forEach(function (ap, idx) {
      var p = proj(ap.lat, ap.lng);
      ctx.beginPath();
      ctx.arc(p[0], p[1], 3.2, 0, Math.PI * 2);
      ctx.fillStyle = C.surface;
      ctx.fill();
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 1.3;
      ctx.stroke();
      ctx.fillStyle = C.ink;
      ctx.font = '500 10px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = idx === 0 ? 'left' : 'right';
      var dx = idx === 0 ? 8 : -8;
      ctx.fillText(ap.iata, p[0] + dx, p[1] - 15);
      ctx.fillStyle = C.muted;
      ctx.font = '8px "JetBrains Mono", ui-monospace, monospace';
      ctx.fillText(ap.city.toUpperCase(), p[0] + dx, p[1] - 4);
      ctx.textAlign = 'left';
    });

    // aircraft
    var idx0 = Math.max(0, upto - 1);
    var p0 = path[idx0];
    var p1 = path[Math.min(path.length - 1, upto)];
    var px = path[upto][0];
    var py = path[upto][1];
    var bearing = Math.atan2(p1[0] - p0[0], -(p1[1] - p0[1]));
    if (!isFinite(bearing)) bearing = 0;

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(bearing);
    ctx.beginPath();
    ctx.moveTo(0, -7.5);
    ctx.lineTo(2.1, -1.4);
    ctx.lineTo(7.4, 2.4);
    ctx.lineTo(7.4, 4);
    ctx.lineTo(2.1, 3);
    ctx.lineTo(1.7, 6.2);
    ctx.lineTo(3.2, 7.8);
    ctx.lineTo(3.2, 9);
    ctx.lineTo(0, 8.4);
    ctx.lineTo(-3.2, 9);
    ctx.lineTo(-3.2, 7.8);
    ctx.lineTo(-1.7, 6.2);
    ctx.lineTo(-2.1, 3);
    ctx.lineTo(-7.4, 4);
    ctx.lineTo(-7.4, 2.4);
    ctx.lineTo(-2.1, -1.4);
    ctx.closePath();
    ctx.fillStyle = C.active;
    ctx.fill();
    ctx.strokeStyle = C.surface;
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.restore();
  }

  // -------------------------------------------------------------- hud/clock
  function updateClock() {
    var el = $('#deckClock');
    if (el) {
      var d = new Date();
      el.textContent = 'LOCAL ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
    }
  }

  // --------------------------------------------------------------- logbook
  function logStats() {
    var today = dayKey(Date.now());
    var todayMin = 0, weekMin = 0, totalMin = 0, km = 0;
    var now = Date.now();
    var days = {};
    state.log.forEach(function (e) {
      var k = dayKey(e.at);
      days[k] = true;
      totalMin += e.minutes;
      km += e.distanceKm;
      if (k === today) todayMin += e.minutes;
      if (now - e.at < 7 * 86400000) weekMin += e.minutes;
    });
    var streak = 0;
    var cursor = new Date();
    if (!days[dayKey(cursor.getTime())]) cursor.setDate(cursor.getDate() - 1);
    while (days[dayKey(cursor.getTime())]) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
      if (streak > 400) break;
    }
    return {
      todayMin: todayMin,
      weekMin: weekMin,
      totalMin: totalMin,
      km: km,
      flights: state.log.length,
      streak: streak
    };
  }

  function renderStats() {
    var st = logStats();
    var grid = $('#statGrid');
    if (grid) {
      grid.innerHTML = '' +
        statHTML('Today', fmtHours(st.todayMin) + 'h', st.todayMin ? 'logged' : 'no flights yet') +
        statHTML('This week', fmtHours(st.weekMin) + 'h', 'rolling 7 days') +
        statHTML('Streak', st.streak + 'd', st.streak ? 'keep it alive' : 'start one') +
        statHTML('Flights', st.flights, st.flights ? fmtKm(st.km) : 'no stamps');
    }
    var logStatsHost = $('#logStats');
    if (logStatsHost) {
      logStatsHost.innerHTML = '' +
        statHTML('Flights stamped', st.flights, 'all time') +
        statHTML('Flight hours', fmtHours(st.totalMin) + 'h', 'blocks completed') +
        statHTML('Distance flown', Math.round(st.km).toLocaleString('en-US'), 'kilometres') +
        statHTML('Current streak', st.streak + 'd', st.streak ? 'consecutive days' : 'no run yet');
    }
    var meta = $('#logMeta');
    if (meta) meta.textContent = st.flights + ' flight' + (st.flights === 1 ? '' : 's');
    renderLogTable();
  }

  function statHTML(label, value, note) {
    return '<div class="stat"><span>' + label + '</span><strong>' + value + '</strong><small>' + note + '</small></div>';
  }

  function renderLogTable() {
    var host = $('#logTable');
    if (!host) return;
    if (!state.log.length) {
      host.innerHTML = '<p class="log-empty">No flights stamped yet. Book a route on the flight deck and stay in the cockpit.</p>';
      return;
    }
    var rows = state.log.slice(0, 60).map(function (e) {
      return '<tr>' +
        '<td class="mono">' + fmtDate(e.at) + '</td>' +
        '<td><div class="log-route">' + e.from + ' → ' + e.to + '</div><div class="log-sub">' + flightNumber(e.routeId) + ' · ' + fmtHM(e.minutes) + '</div></td>' +
        '<td>' + escapeHtml(e.subject) + (e.diverted ? ' <span class="tag-diverted">DIVERTED</span>' : '') + '</td>' +
        '<td class="mono">' + fmtKm(e.distanceKm) + '</td>' +
        '<td class="mono">' + fmtTimeShort(e.at) + '</td>' +
        '</tr>';
    }).join('');
    host.innerHTML = '<table class="log-table"><thead><tr><th>Date</th><th>Route</th><th>Subject</th><th>Distance</th><th>Logged</th></tr></thead><tbody>' + rows + '</tbody></table>';
  }

  function renderCompletion(entry) {
    var host = $('#completionHost');
    if (!host) return;
    host.innerHTML = '' +
      '<div class="card complete-card">' +
        '<div class="complete-inner">' +
          '<div class="stamp' + (entry.diverted ? ' is-diverted' : '') + '">' +
            (entry.diverted ? 'Diverted' : 'Cleared') + '<br>' + fmtDate(entry.at) + '<br>' + flightNumber(entry.routeId) +
          '</div>' +
          '<div class="complete-copy">' +
            '<h3>' + entry.from + ' → ' + entry.to + ' ' + (entry.diverted ? 'closed with a diversion' : 'landed') + '</h3>' +
            '<p>' + escapeHtml(entry.subject) + ' · ' + fmtHM(entry.minutes) + ' of block time · ' + fmtKm(entry.distanceKm) +
            (entry.diverted ? '. Strict cockpit focus was broken on this leg.' : '.') + '</p>' +
          '</div>' +
        '</div>' +
        '<div class="complete-grid">' +
          '<div class="pass-field"><span>Block time</span><strong>' + fmtHM(entry.minutes) + '</strong></div>' +
          '<div class="pass-field"><span>Distance</span><strong>' + fmtKm(entry.distanceKm) + '</strong></div>' +
          '<div class="pass-field"><span>Route</span><strong>' + entry.from + ' → ' + entry.to + '</strong></div>' +
          '<div class="pass-field"><span>Logged at</span><strong>' + fmtTimeShort(entry.at) + '</strong></div>' +
        '</div>' +
      '</div>';
    icons();
    host.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ------------------------------------------------------------ turbulence
  function showTurbulence() {
    var overlay = $('#turbulence');
    if (!overlay) return;
    overlay.hidden = false;
    var bar = $('#turbBar');
    var count = $('#turbCount');
    var left = 10;
    if (bar) { bar.style.width = '100%'; }
    if (count) count.textContent = left;
    clearInterval(state.turbTick);
    state.turbTick = setInterval(function () {
      left -= 1;
      if (count) count.textContent = Math.max(0, left);
      if (bar) bar.style.width = Math.max(0, (left / 10) * 100) + '%';
      if (left <= 0) {
        clearInterval(state.turbTick);
        hideTurbulence();
        markDiverted();
      }
    }, 1000);
    icons();
  }

  function hideTurbulence() {
    var overlay = $('#turbulence');
    if (overlay) overlay.hidden = true;
    clearInterval(state.turbTick);
  }

  function watchVisibility() {
    document.addEventListener('visibilitychange', function () {
      var s = state.session;
      if (!s || s.status !== 'active' || !s.strict) return;
      if (document.visibilityState === 'hidden') {
        state.hiddenAt = Date.now();
        clearTimeout(state.turbTimer);
        state.turbTimer = setTimeout(function () {
          if (document.visibilityState === 'hidden') markDiverted();
        }, 10000);
      } else {
        clearTimeout(state.turbTimer);
        var away = state.hiddenAt ? Date.now() - state.hiddenAt : 0;
        state.hiddenAt = null;
        if (away >= 1000) showTurbulence();
      }
    });
  }

  // ------------------------------------------------------------------ modal
  function openModal(html) {
    var root = $('#modalRoot');
    var backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = '<div class="modal">' + html + '</div>';
    root.appendChild(backdrop);
    icons();
    function close() {
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    backdrop.addEventListener('mousedown', function (e) { if (e.target === backdrop) close(); });
    $$('[data-close]', backdrop).forEach(function (b) { b.addEventListener('click', close); });
    return { root: backdrop, close: close };
  }

  function openRoutePicker() {
    var modal = openModal('' +
      '<div class="modal-head">' +
        '<div><h2>Choose a route</h2><p>Block times match the study preset, so the clock and the flight length always agree.</p></div>' +
        '<button class="icon-btn" data-close aria-label="Close"><i data-lucide="x"></i></button>' +
      '</div>' +
      '<div class="modal-body">' +
        '<input class="input picker-search" id="routeSearch" placeholder="Search by IATA or city" aria-label="Search routes" />' +
        '<div id="routeList"></div>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<span class="mono muted">' + ROUTES.length + ' routes on file</span>' +
        '<button class="btn" id="routeAuto">Use auto-assign</button>' +
      '</div>');

    function renderList(query) {
      var q = String(query || '').trim().toUpperCase();
      var list = $('#routeList', modal.root);
      var groups = {};
      ROUTES.forEach(function (r) {
        if (q) {
          var hay = (r.from + ' ' + r.to + ' ' + AIRPORTS[r.from].city + ' ' + AIRPORTS[r.to].city).toUpperCase();
          if (hay.indexOf(q) === -1) return;
        }
        (groups[r.minutes] = groups[r.minutes] || []).push(r);
      });
      var keys = Object.keys(groups).sort(function (x, y) { return x - y; });
      if (!keys.length) {
        list.innerHTML = '<p class="picker-empty">No route matches that search.</p>';
        return;
      }
      list.innerHTML = keys.map(function (min) {
        var preset = ROUTE_PRESETS.filter(function (p) { return p.minutes === Number(min); })[0];
        return '<div class="picker-group-title">' + min + ' min · ' + (preset ? preset.label : 'custom block') + '</div>' +
          groups[min].map(function (r) {
            return '<button class="picker-row" data-route="' + r.id + '" data-min="' + r.minutes + '">' +
              '<span class="pr-iata">' + r.from + ' → ' + r.to + '</span>' +
              '<span class="pr-cities">' + escapeHtml(AIRPORTS[r.from].city) + ' to ' + escapeHtml(AIRPORTS[r.to].city) + '</span>' +
              '<span class="pr-dist">' + fmtKm(r.distanceKm) + '</span>' +
              '<span class="pr-min">' + r.minutes + 'm</span>' +
            '</button>';
          }).join('');
      }).join('');

      $$('.picker-row', list).forEach(function (btn) {
        btn.addEventListener('click', function () {
          state.settings.routeId = btn.getAttribute('data-route');
          state.settings.durationMin = Number(btn.getAttribute('data-min'));
          saveSettings();
          renderPlan();
          modal.close();
          toast('Route locked: ' + btn.querySelector('.pr-iata').textContent + '.', 'info');
        });
      });
    }

    renderList('');
    var search = $('#routeSearch', modal.root);
    if (search) {
      search.addEventListener('input', function () { renderList(search.value); });
      setTimeout(function () { search.focus(); }, 30);
    }
    var auto = $('#routeAuto', modal.root);
    if (auto) {
      auto.addEventListener('click', function () {
        state.settings.routeId = null;
        saveSettings();
        renderPlan();
        modal.close();
        toast('Auto-assign on. A fresh route each departure.', 'info');
      });
    }
  }

  function apiModalHTML(prefix) {
    return '' +
      '<div class="modal-head">' +
        '<div><h2>Bring your own Gemini key</h2><p>Free tier from Google AI Studio. The key lives in this browser only and is never sent anywhere except Google\'s API.</p></div>' +
        '<button class="icon-btn" data-close aria-label="Close"><i data-lucide="x"></i></button>' +
      '</div>' +
      '<div class="modal-body">' +
        '<ol class="key-steps">' +
          '<li>Open <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer">aistudio.google.com/apikey</a> and create a key.</li>' +
          '<li>Paste it here. It is stored as <code class="mono">gemini_api_key</code> in localStorage.</li>' +
          '<li>Primary model is <code class="mono">gemini-3.8-flash</code>; rate limits fall back to <code class="mono">gemini-3.5-flash-lite</code>.</li>' +
        '</ol>' +
        '<div class="key-row">' +
          '<input class="input mono" id="' + prefix + 'Input" type="password" autocomplete="off" spellcheck="false" placeholder="AIza..." aria-label="Gemini API key" />' +
          '<button class="btn" id="' + prefix + 'Test"><i data-lucide="plug-zap"></i><span>Test connection</span></button>' +
        '</div>' +
        '<p class="hint mono" id="' + prefix + 'Status" style="min-height:16px">No key tested yet.</p>' +
      '</div>' +
      '<div class="modal-foot">' +
        '<span class="mono muted">Free tier · no app paywall</span>' +
        '<div class="head-tools"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" id="' + prefix + 'Save">Save key</button></div>' +
      '</div>';
  }

  function wireApiFields(scope, prefix, onDone) {
    var input = $('#' + prefix + 'Input', scope);
    var status = $('#' + prefix + 'Status', scope);
    var key = getApiKey();
    if (input && key) input.value = key;
    var testBtn = $('#' + prefix + 'Test', scope);
    if (testBtn) {
      testBtn.addEventListener('click', function () {
        var value = (input && input.value || '').trim();
        if (!value) {
          if (status) status.textContent = 'Paste a key first.';
          return;
        }
        testBtn.disabled = true;
        if (status) status.textContent = 'Testing gemini-3.8-flash…';
        var done = function (res) {
          testBtn.disabled = false;
          if (status) status.textContent = res.message;
          if (res.ok) {
            setApiKey(value);
            state.settings.demo = false;
            saveSettings();
            toast('Connected · ' + res.model, 'info');
            if (onDone) onDone();
            emit('api', { key: value });
          }
        };
        if (window.Tutor && window.Tutor.testConnection) {
          window.Tutor.testConnection(value).then(done).catch(function (err) {
            done({ ok: false, message: 'Connection failed: ' + err.message });
          });
        } else {
          done({ ok: false, message: 'Tutor module not ready yet.' });
        }
      });
    }
    var saveBtn = $('#' + prefix + 'Save', scope);
    if (saveBtn) {
      saveBtn.addEventListener('click', function () {
        var value = (input && input.value || '').trim();
        if (!value) {
          if (status) status.textContent = 'Paste a key first, or use the offline preview.';
          return;
        }
        setApiKey(value);
        state.settings.demo = false;
        saveSettings();
        if (status) status.textContent = 'Key saved in this browser.';
        toast('Key saved. Tutor is live.', 'info');
        if (onDone) onDone();
        emit('api', { key: value });
      });
    }
  }

  function openApiModal() {
    var modal = openModal(apiModalHTML('modalKey'));
    wireApiFields(modal.root, 'modalKey', modal.close);
  }

  function getApiKey() {
    try { return localStorage.getItem(LS.apiKey) || ''; } catch (e) { return ''; }
  }

  function setApiKey(key) {
    try {
      if (key) localStorage.setItem(LS.apiKey, key);
      else localStorage.removeItem(LS.apiKey);
    } catch (e) { /* ignore */ }
  }

  function openSubjectModal() {
    var presets = [
      'Physics · Rotational Motion',
      'Math · Complex Numbers',
      'CS · Python',
      'Chemistry · Thermodynamics',
      'Biology · Genetics',
      'Math · Calculus',
      'Physics · Electromagnetism',
      'CS · Data Structures'
    ];
    var modal = openModal('' +
      '<div class="modal-head"><div><h2>Session subject</h2><p>Every flight minute is stamped under this tag in the logbook.</p></div>' +
      '<button class="icon-btn" data-close aria-label="Close"><i data-lucide="x"></i></button></div>' +
      '<div class="modal-body">' +
        '<label class="label" for="subjectModalInput">Subject tag</label>' +
        '<input class="input" id="subjectModalInput" maxlength="48" value="' + escapeHtml(state.settings.subject) + '" />' +
        '<div class="chips" style="margin-top:12px">' + presets.map(function (p) {
          return '<button class="chip" data-subject="' + escapeHtml(p) + '">' + escapeHtml(p) + '</button>';
        }).join('') + '</div>' +
      '</div>' +
      '<div class="modal-foot"><span class="mono muted">Logs under one tag</span>' +
      '<button class="btn primary" id="subjectSave">Save subject</button></div>');

    $$('[data-subject]', modal.root).forEach(function (b) {
      b.addEventListener('click', function () {
        var input = $('#subjectModalInput', modal.root);
        if (input) input.value = b.getAttribute('data-subject');
      });
    });
    $('#subjectSave', modal.root).addEventListener('click', function () {
      var input = $('#subjectModalInput', modal.root);
      setSubject(input ? input.value : '');
      modal.close();
    });
  }

  function openAbortModal() {
    var modal = openModal('' +
      '<div class="modal-head"><div><h2>Abort this flight?</h2><p>The active leg is discarded and nothing is stamped in the logbook.</p></div>' +
      '<button class="icon-btn" data-close aria-label="Close"><i data-lucide="x"></i></button></div>' +
      '<div class="modal-foot"><span class="mono muted">Focus rule 01 · finish what you start</span>' +
      '<div class="head-tools"><button class="btn ghost" data-close>Keep flying</button><button class="btn danger" id="abortConfirm">Abort flight</button></div></div>');
    $('#abortConfirm', modal.root).addEventListener('click', function () {
      modal.close();
      abortSession();
    });
  }

  // ------------------------------------------------------------------ theme
  function applyTheme(theme) {
    var next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem(LS.theme, next); } catch (e) { /* ignore */ }
    $$('.theme-btn').forEach(function (b) { b.classList.toggle('is-active', b.getAttribute('data-theme-set') === next); });
    state.map.colors = null;
    if (state.session) drawMap(flightTotals().progress);
  }

  // ------------------------------------------------------------------ start
  function startFlight() {
    if (state.session && state.session.status === 'active') {
      navigate('deck');
      return;
    }
    var subjInput = $('#subjectInput');
    if (subjInput) setSubject(subjInput.value);
    var route = currentRoute();
    var session = createSession(route, state.settings.durationMin, state.settings);
    var host = $('#completionHost');
    if (host) host.innerHTML = '';
    renderFlight();
    renderStats();
    emit('session', { session: session });
    navigate('deck');
    toast('Departed ' + route.from + ' → ' + route.to + '. Block time ' + fmtHM(session.minutes) + '.', 'info');
    setTimeout(resizeMap, 60);
  }

  // ------------------------------------------------------------------- init
  function init() {
    applyTheme((function () {
      try { return localStorage.getItem(LS.theme) || 'light'; } catch (e) { return 'light'; }
    })());

    renderPlan();
    renderFlight();
    renderStats();
    updateClock();
    icons();

    // nav
    $$('[data-nav]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        navigate(btn.getAttribute('data-nav'));
      });
    });
    var railToggle = $('#railToggle');
    if (railToggle) {
      railToggle.addEventListener('click', function () {
        var app = $('.app');
        app.classList.toggle('rail-collapsed');
        railToggle.title = app.classList.contains('rail-collapsed') ? 'Expand navigation' : 'Collapse navigation';
        setTimeout(function () { if (state.session) resizeMap(); }, 220);
      });
    }
    var teleToggle = $('#telemetryToggle');
    if (teleToggle) {
      teleToggle.addEventListener('click', function () {
        var app = $('.app');
        if (window.innerWidth <= 1220) {
          app.classList.toggle('tele-open');
        } else {
          app.classList.toggle('tele-off');
        }
        setTimeout(function () { if (state.session) resizeMap(); }, 220);
      });
    }

    // theme
    $$('.theme-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        applyTheme(b.getAttribute('data-theme-set'));
        if (window.Rooms && window.Rooms.refresh) window.Rooms.refresh();
      });
    });

    // duration chips
    var chips = $('#durationChips');
    if (chips) {
      chips.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-duration]');
        if (!btn) return;
        state.settings.durationMin = Number(btn.getAttribute('data-duration'));
        state.settings.routeId = null;
        saveSettings();
        renderPlan();
      });
    }

    // route picker
    var routeBtn = $('#routePickerBtn');
    if (routeBtn) routeBtn.addEventListener('click', openRoutePicker);

    // subject
    var subjectInput = $('#subjectInput');
    if (subjectInput) {
      subjectInput.addEventListener('change', function () { setSubject(subjectInput.value); });
      subjectInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); subjectInput.blur(); }
      });
    }
    var subjectChip = $('#subjectChip');
    if (subjectChip) subjectChip.addEventListener('click', openSubjectModal);

    // layovers
    var layoverSeg = $('#layoverSeg');
    if (layoverSeg) {
      layoverSeg.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-layover]');
        if (!btn) return;
        state.settings.layover = btn.getAttribute('data-layover');
        saveSettings();
        renderPlan();
      });
    }
    var pomoToggle = $('#pomodoroToggle');
    if (pomoToggle) {
      pomoToggle.addEventListener('click', function () {
        state.settings.layover = state.settings.layover === 'off' ? 'short' : 'off';
        saveSettings();
        renderPlan();
        toast(state.settings.layover === 'off' ? 'Pomodoro layovers off.' : 'Pomodoro cycle on: 25 min legs, 5 min layovers.', 'info');
      });
    }

    // strict mode
    var strict = $('#strictToggle');
    if (strict) {
      strict.addEventListener('change', function () {
        state.settings.strict = strict.checked;
        saveSettings();
        if (state.session) {
          state.session.strict = strict.checked;
          saveSession();
        }
        toast(strict.checked ? 'Strict cockpit focus armed for the next flight.' : 'Strict focus off.', 'info');
      });
    }

    // start / pause / abort
    var startBtn = $('#startFlightBtn');
    if (startBtn) startBtn.addEventListener('click', startFlight);
    var pauseBtn = $('#pauseBtn');
    if (pauseBtn) pauseBtn.addEventListener('click', togglePause);
    var hudPause = $('#hudPause');
    if (hudPause) hudPause.addEventListener('click', togglePause);
    var hudStop = $('#hudStop');
    if (hudStop) hudStop.addEventListener('click', openAbortModal);
    var hudOpen = $('#hudOpen');
    if (hudOpen) hudOpen.addEventListener('click', function () { navigate('deck'); });
    var landBtn = $('#landBtn');
    if (landBtn) landBtn.addEventListener('click', openAbortModal);

    var apiBtn = $('#apiBtn');
    if (apiBtn) apiBtn.addEventListener('click', openApiModal);

    var turbReturn = $('#turbReturn');
    if (turbReturn) turbReturn.addEventListener('click', function () {
      clearInterval(state.turbTick);
      hideTurbulence();
      toast('Back in the cockpit. Timer keeps running.', 'info');
    });

    watchVisibility();

    if ('ResizeObserver' in window) {
      var wrap = $('#mapWrap');
      if (wrap) new ResizeObserver(function () { resizeMap(); }).observe(wrap);
    } else {
      window.addEventListener('resize', function () { resizeMap(); });
    }

    setInterval(function () {
      updateClock();
      if (state.session && state.session.status === 'active') tick();
    }, 250);

    // keep derived surfaces fresh when other modules change data
    document.addEventListener('focus:log', function () { renderStats(); });
    document.addEventListener('focus:subject', function () { renderPlan(); renderStats(); });
  }

  window.App = {
    init: init,
    state: state,
    navigate: navigate,
    toast: toast,
    icons: icons,
    escapeHtml: escapeHtml,
    fmtClock: fmtClock,
    fmtHM: fmtHM,
    fmtHours: fmtHours,
    fmtKm: fmtKm,
    fmtDate: fmtDate,
    fmtTimeShort: fmtTimeShort,
    dayKey: dayKey,
    saveSettings: saveSettings,
    getApiKey: getApiKey,
    setApiKey: setApiKey,
    logStats: logStats,
    renderStats: renderStats,
    setSubject: setSubject,
    renderPlan: renderPlan,
    flightNumber: flightNumber,
    MODES: MODES
  };
})();
