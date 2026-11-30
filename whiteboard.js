/* Focus Air — whiteboard stage: structured cards, SVG diagrams, progressive reveal, replay. */
(function () {
  'use strict';

  var App = null;
  var LS_BOARD = 'focusair.board';
  var LS_RECAPS = 'focusair.recaps';
  var MAX_GROUPS = 30;
  var seq = 0;

  var state = {
    groups: [],
    zoom: 1,
    mode: 'topic',
    subject: '',
    replay: null,
    active: null,
    busy: false
  };

  var els = {};

  // ---------------------------------------------------------------- helpers
  function $(id) { return document.getElementById(id); }
  function esc(v) { return App.escapeHtml(v); }
  function num(v, fallback) { var n = Number(v); return isFinite(n) ? n : fallback; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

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

  function pretty(v) {
    var n = num(v, 0);
    if (Math.abs(n) >= 1000) return String(Math.round(n));
    return String(Math.round(n * 100) / 100);
  }

  function katex(tex, display) {
    var src = String(tex == null ? '' : tex);
    if (window.katex && typeof window.katex.renderToString === 'function') {
      try {
        return window.katex.renderToString(src, { displayMode: !!display, throwOnError: false, strict: false });
      } catch (e) { /* fall through */ }
    }
    return '<code class="mono">' + esc(src) + '</code>';
  }

  function plainInline(v) {
    return esc(v).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  }

  // ------------------------------------------------------------ svg renderer
  function axisSpec(a, fallbackMin, fallbackMax) {
    a = a || {};
    var min = num(a.min, fallbackMin);
    var max = num(a.max, fallbackMax);
    if (max <= min) max = min + 1;
    return { min: min, max: max, label: a.label || '' };
  }

  function ticks(min, max, count) {
    var span = Math.abs(max - min) || 1;
    var raw = span / Math.max(1, count);
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var norm = raw / mag;
    var step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
    var out = [];
    var start = Math.ceil(min / step) * step;
    for (var v = start; v <= max + step * 1e-6; v += step) {
      out.push(Math.round(v * 1e6) / 1e6);
    }
    return out;
  }

  function svgDiagram(spec) {
    spec = spec || {};
    var W = 520;
    var H = num(spec.height, 330);
    var pad = { l: 54, r: 22, t: 18, b: 42 };
    var innerW = W - pad.l - pad.r;
    var innerH = H - pad.t - pad.b;
    var hasAxes = !!(spec.axes && spec.axes.x && spec.axes.y);
    var ax = hasAxes ? axisSpec(spec.axes.x, 0, 10) : null;
    var ay = hasAxes ? axisSpec(spec.axes.y, 0, 10) : null;
    var markerId = 'wbArrow' + (++seq);

    function px(x) {
      var v = num(x, 0);
      if (hasAxes) return pad.l + ((v - ax.min) / (ax.max - ax.min)) * innerW;
      return pad.l + (clamp(v, 0, 100) / 100) * innerW;
    }
    function py(y) {
      var v = num(y, 0);
      if (hasAxes) return (H - pad.b) - ((v - ay.min) / (ay.max - ay.min)) * innerH;
      return pad.t + (clamp(v, 0, 100) / 100) * innerH;
    }
    function pt(p) {
      p = Array.isArray(p) ? p : [0, 0];
      return [px(p[0]), py(p[1])];
    }
    function tone(t) {
      t = String(t || '').toLowerCase();
      if (t === 'accent' || t === 'good') return 'dg-accent';
      if (t === 'warn' || t === 'amber') return 'dg-warn';
      if (t === 'muted' || t === 'soft') return 'dg-muted';
      return 'dg-ink';
    }
    function labelAt(x, y, text, extra, anchor) {
      if (text === undefined || text === null || text === '') return '';
      return '<text class="dg-label ' + (extra || '') + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '"' +
        (anchor ? ' text-anchor="' + anchor + '"' : '') + '>' + esc(text) + '</text>';
    }

    var out = [];
    out.push('<svg class="dg-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(spec.title || spec.caption || 'diagram') + '">');
    out.push('<defs><marker id="' + markerId + '" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
      '<path d="M 0 1 L 9 5 L 0 9 z" class="dg-arrowhead"></path></marker></defs>');

    if (hasAxes) {
      // gridlines + ticks
      ticks(ax.min, ax.max, 4).forEach(function (t) {
        var x = px(t);
        out.push('<line class="dg-grid" x1="' + x + '" y1="' + pad.t + '" x2="' + x + '" y2="' + (H - pad.b) + '"></line>');
        out.push('<line class="dg-tick" x1="' + x + '" y1="' + (H - pad.b) + '" x2="' + x + '" y2="' + (H - pad.b + 4) + '"></line>');
        out.push(labelAt(x, H - pad.b + 16, pretty(t), 'dg-ticklabel'));
      });
      ticks(ay.min, ay.max, 4).forEach(function (t) {
        var y = py(t);
        out.push('<line class="dg-grid" x1="' + pad.l + '" y1="' + y + '" x2="' + (W - pad.r) + '" y2="' + y + '"></line>');
        out.push('<line class="dg-tick" x1="' + (pad.l - 4) + '" y1="' + y + '" x2="' + pad.l + '" y2="' + y + '"></line>');
        out.push(labelAt(pad.l - 8, y + 3.5, pretty(t), 'dg-ticklabel dg-ticklabel-y'));
      });
      out.push('<line class="dg-axis" x1="' + pad.l + '" y1="' + (H - pad.b) + '" x2="' + (W - pad.r) + '" y2="' + (H - pad.b) + '"></line>');
      out.push('<line class="dg-axis" x1="' + pad.l + '" y1="' + pad.t + '" x2="' + pad.l + '" y2="' + (H - pad.b) + '"></line>');
      if (ax.label) out.push(labelAt(pad.l + innerW / 2, H - 8, ax.label, 'dg-axislabel'));
      if (ay.label) {
        out.push('<text class="dg-axislabel" x="' + 13 + '" y="' + (pad.t + innerH / 2) + '" text-anchor="middle" transform="rotate(-90 13 ' + (pad.t + innerH / 2) + ')">' + esc(ay.label) + '</text>');
      }
    }

    var items = Array.isArray(spec.items) ? spec.items : [];
    items.slice(0, 40).forEach(function (item) {
      if (!item || typeof item !== 'object') return;
      var kind = String(item.kind || item.type || 'line').toLowerCase();
      var cls = tone(item.tone);

      if (kind === 'line' || kind === 'arrow' || kind === 'segment') {
        var a = pt(item.from || item.a || [0, 0]);
        var b = pt(item.to || item.b || [0, 0]);
        var dash = item.dash || item.dashed ? ' stroke-dasharray="5 4"' : '';
        var marker = kind === 'arrow' ? ' marker-end="url(#' + markerId + ')"' : '';
        if (item.arrow) marker = ' marker-end="url(#' + markerId + ')"';
        out.push('<line class="dg-line ' + cls + '" x1="' + a[0].toFixed(1) + '" y1="' + a[1].toFixed(1) + '" x2="' + b[0].toFixed(1) + '" y2="' + b[1].toFixed(1) + '"' + dash + marker + '></line>');
        if (item.label) out.push(labelAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 7, item.label, 'dg-item-label'));
        return;
      }
      if (kind === 'curve' || kind === 'polyline' || kind === 'path') {
        var pts = Array.isArray(item.points) ? item.points : [];
        var d = pts.map(function (p, i) {
          var q = pt(p);
          return (i === 0 ? 'M ' : 'L ') + q[0].toFixed(1) + ' ' + q[1].toFixed(1);
        }).join(' ');
        if (d) {
          out.push('<path class="dg-path ' + cls + '" d="' + d + '"' + (item.dash ? ' stroke-dasharray="5 4"' : '') + '></path>');
        }
        return;
      }
      if (kind === 'point' || kind === 'dot') {
        var q = pt(item.at || item.from || [0, 0]);
        out.push('<circle class="dg-point ' + cls + '" cx="' + q[0].toFixed(1) + '" cy="' + q[1].toFixed(1) + '" r="3.6"></circle>');
        if (item.label) {
          var nearRight = q[0] > W - 96;
          var nearTop = q[1] < pad.t + 22;
          out.push(labelAt(q[0] + (nearRight ? -8 : 8), q[1] + (nearTop ? 14 : -8), item.label, 'dg-item-label', nearRight ? 'end' : 'start'));
        }
        return;
      }
      if (kind === 'circle') {
        var c = pt(item.at || item.center || [50, 50]);
        var r = item.r === undefined ? 12 : (hasAxes ? Math.abs(num(item.r, 1)) / Math.abs(ay.max - ay.min) * innerH : num(item.r, 12) / 100 * Math.min(innerW, innerH));
        out.push('<circle class="dg-shape ' + cls + '" cx="' + c[0].toFixed(1) + '" cy="' + c[1].toFixed(1) + '" r="' + Math.max(2, r).toFixed(1) + '"' + (item.fill ? '' : ' fill="none"') + '></circle>');
        if (item.label) out.push(labelAt(c[0], c[1] - Math.max(4, r) - 6, item.label, 'dg-item-label'));
        return;
      }
      if (kind === 'rect' || kind === 'box') {
        var from = pt(item.from || [10, 10]);
        var to = pt(item.to || [40, 40]);
        var x = Math.min(from[0], to[0]);
        var y = Math.min(from[1], to[1]);
        var w = Math.abs(to[0] - from[0]);
        var h = Math.abs(to[1] - from[1]);
        out.push('<rect class="dg-shape ' + cls + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="4"></rect>');
        if (item.label) out.push(labelAt(x + w / 2, y + h / 2 + 4, item.label, 'dg-item-label'));
        return;
      }
      if (kind === 'text' || kind === 'label') {
        var t = pt(item.at || [50, 50]);
        var lines = String(item.text || item.label || '').split('\n').slice(0, 3);
        lines.forEach(function (line, i) {
          out.push(labelAt(t[0], t[1] + i * 14, line, 'dg-item-label ' + cls));
        });
        return;
      }
    });

    out.push('</svg>');
    var caption = spec.caption || spec.title || '';
    return '<figure class="dg">' + out.join('') +
      (caption ? '<figcaption class="mono">' + esc(caption) + '</figcaption>' : '') + '</figure>';
  }

  // ---------------------------------------------------------------- cards
  function typeOf(action) {
    var t = String(action.type || action.kind || '').toLowerCase().replace(/[\s-]/g, '_');
    if (t === 'svg' || t === 'diagram' || t === 'graph' || t === 'svg_diagram') return 'svg_diagram';
    if (t === 'equation' || t === 'math' || t === 'formula') return 'equation';
    if (t === 'heading' || t === 'title') return 'heading';
    if (t === 'table' || t === 'comparison_table' || t === 'comparison') return 'comparison_table';
    if (t === 'callout' || t === 'note' || t === 'trap') return 'callout';
    if (t === 'recap' || t === 'summary') return 'recap';
    if (t === 'quiz' || t === 'questions') return 'quiz';
    if (t === 'list' || t === 'steps') return 'list';
    return t || 'callout';
  }

  function indexLabel(i) {
    var n = i + 1;
    return n < 10 ? '0' + n : '' + n;
  }

  function cardHTML(action, group, index) {
    var a = action || {};
    var type = typeOf(a);
    var kicker = '<div class="bc-kicker mono">STEP ' + indexLabel(index) + (a.kicker ? ' · ' + esc(a.kicker) : '') + '</div>';

    if (type === 'heading') {
      return '<div class="board-card bc-heading" data-type="heading">' +
        '<div class="bc-rule" aria-hidden="true"></div>' +
        '<h3>' + plainInline(a.text || a.title || '') + '</h3>' +
        (a.sub || a.note ? '<p class="bc-note">' + plainInline(a.sub || a.note) + '</p>' : '') +
        '</div>';
    }

    if (type === 'equation') {
      var tex = a.tex || a.latex || a.math || '';
      if (!tex) return '';
      return '<div class="board-card bc-eq" data-type="equation">' +
        kicker +
        '<div class="bc-tex">' + katex(tex, true) + '</div>' +
        (a.note ? '<p class="bc-note"><span class="bc-why mono">WHY</span>' + plainInline(a.note) + '</p>' : '') +
        '</div>';
    }

    if (type === 'svg_diagram') {
      return '<div class="board-card bc-svg" data-type="svg_diagram">' +
        kicker +
        (a.title ? '<h4>' + plainInline(a.title) + '</h4>' : '') +
        '<div class="bc-svg-host">' + svgDiagram(a.svg || a.spec || a) + '</div>' +
        (a.note ? '<p class="bc-note">' + plainInline(a.note) + '</p>' : '') +
        '</div>';
    }

    if (type === 'comparison_table') {
      var cols = Array.isArray(a.columns) ? a.columns : [];
      var rows = Array.isArray(a.rows) ? a.rows : [];
      if (!cols.length && rows.length && Array.isArray(rows[0])) {
        cols = rows[0].map(function (_, i) { return 'Column ' + (i + 1); });
        rows = rows.slice(1);
      }
      if (!cols.length) return '';
      return '<div class="board-card bc-table-card" data-type="comparison_table">' +
        kicker +
        (a.title ? '<h4>' + plainInline(a.title) + '</h4>' : '') +
        '<div class="bc-table-wrap"><table class="bc-table"><thead><tr>' +
        cols.map(function (c) { return '<th class="mono">' + esc(c) + '</th>'; }).join('') +
        '</tr></thead><tbody>' +
        rows.slice(0, 8).map(function (r) {
          var cells = Array.isArray(r) ? r : [r];
          return '<tr>' + cols.map(function (_, i) {
            var cell = cells[i];
            return '<td>' + (cell === undefined || cell === null ? '' :
              (String(cell).indexOf('$') === 0 ? katex(String(cell).replace(/^\$|\$$/g, ''), false) : plainInline(cell))) + '</td>';
          }).join('') + '</tr>';
        }).join('') +
        '</tbody></table></div></div>';
    }

    if (type === 'callout') {
      var tone = String(a.tone || 'info').toLowerCase();
      if (tone !== 'warn' && tone !== 'good' && tone !== 'amber') tone = tone === 'trap' ? 'warn' : tone;
      var icon = tone === 'warn' ? 'triangle-alert' : tone === 'good' ? 'check' : 'lightbulb';
      return '<div class="board-card bc-callout is-' + esc(tone) + '" data-type="callout">' +
        '<div class="bc-callout-head"><i data-lucide="' + icon + '"></i>' +
        '<span class="mono">' + esc(a.title || (tone === 'warn' ? 'TRAP' : tone === 'good' ? 'CHECK' : 'NOTE')) + '</span></div>' +
        '<p>' + plainInline(a.text || a.note || '') + '</p>' +
        '</div>';
    }

    if (type === 'recap') {
      var points = Array.isArray(a.points) ? a.points : (Array.isArray(a.items) ? a.items : []);
      if (!points.length && a.text) points = [a.text];
      var recapText = points.map(function (p) { return '- ' + String(p).replace(/^\$\$?|\$\$?$/g, ''); }).join('\n');
      return '<div class="board-card bc-recap" data-type="recap">' +
        '<div class="bc-recap-head"><span class="mono">LESSON RECAP · SAVED</span>' +
        '<button class="btn ghost xs" data-recap-copy="' + esc(encodeURIComponent(recapText)) + '"><i data-lucide="copy"></i><span>Copy</span></button></div>' +
        '<ol>' + points.map(function (p) { return '<li>' + plainInline(p) + '</li>'; }).join('') + '</ol>' +
        '</div>';
    }

    if (type === 'quiz') {
      var qs = Array.isArray(a.questions) ? a.questions : (Array.isArray(a.items) ? a.items : []);
      if (!qs.length) return '';
      return '<div class="board-card bc-quiz" data-type="quiz">' +
        '<div class="bc-recap-head"><span class="mono">ACTIVE RECALL · ' + qs.length + ' QUESTIONS</span></div>' +
        qs.slice(0, 5).map(function (q, i) {
          var question = typeof q === 'string' ? q : (q.q || q.question || '');
          var answer = typeof q === 'string' ? '' : (q.answer || q.a || '');
          return '<details class="bc-quiz-q"><summary><span class="mono">0' + (i + 1) + '</span>' + plainInline(question) + '</summary>' +
            (answer ? '<p>' + plainInline(answer) + '</p>' : '') + '</details>';
        }).join('') +
        '</div>';
    }

    if (type === 'list') {
      var items = Array.isArray(a.items) ? a.items : String(a.text || '').split('\n');
      return '<div class="board-card bc-list" data-type="list">' + kicker +
        '<ul>' + items.slice(0, 8).map(function (it) { return '<li>' + plainInline(it) + '</li>'; }).join('') + '</ul></div>';
    }

    // Unknown action with text still renders as a note rather than disappearing.
    if (a.text || a.title) {
      return '<div class="board-card bc-callout is-info" data-type="callout">' +
        '<div class="bc-callout-head"><i data-lucide="notebook-pen"></i><span class="mono">NOTE</span></div>' +
        '<p>' + plainInline(a.text || a.title) + '</p></div>';
    }
    return '';
  }

  function saveRecap(group, text) {
    if (state.replay) return;
    var recaps = readJSON(LS_RECAPS, []);
    if (!Array.isArray(recaps)) recaps = [];
    var id = group.id + ':recap:' + (text || '').slice(0, 12);
    var exists = recaps.some(function (r) { return r.id === id; });
    if (exists) return;
    recaps.unshift({
      id: id,
      at: Date.now(),
      subject: state.subject,
      mode: state.mode,
      text: text || ''
    });
    writeJSON(LS_RECAPS, recaps.slice(0, 40));

    // Mirror the recap into IndexedDB so saved lessons survive a cleared cache.
    if (window.StudyStorage && typeof window.StudyStorage.saveLessonRecap === 'function') {
      var quizzes = [];
      (group.actions || []).forEach(function (a) {
        if (typeOf(a) === 'quiz' && Array.isArray(a.questions)) quizzes = quizzes.concat(a.questions);
      });
      window.StudyStorage.saveLessonRecap({
        id: id,
        title: (state.subject || 'Lesson') + ' · ' + (state.mode || 'topic') + ' recap',
        subjectTag: state.subject || '',
        boardActions: (group.actions || []).slice(0, 40),
        recapSummary: text || '',
        quizQuestions: quizzes.slice(0, 12),
        createdAt: Date.now()
      }).catch(function () { /* local persistence is optional */ });
    }
  }

  // ----------------------------------------------------------------- stage
  function updateEmpty() {
    if (!els.empty) return;
    els.empty.hidden = state.groups.length > 0;
  }

  function updateStepLabel() {
    if (els.stepLabel) els.stepLabel.textContent = 'STEP ' + (els.sheet ? els.sheet.querySelectorAll('.board-card').length : 0);
    if (els.progress) {
      var total = 0;
      state.groups.forEach(function (g) { total += (g.actions || []).length; });
      var pct = total ? Math.min(100, 12 + state.groups.length * 10) : 0;
      els.progress.style.width = pct + '%';
    }
  }

  function setStatus(text) {
    if (els.status) els.status.textContent = text;
  }

  function setSubject(subject) {
    state.subject = subject;
    if (els.subject) els.subject.textContent = subject;
  }

  function persist() {
    var saved = state.groups.slice(-MAX_GROUPS).map(function (g) {
      return { id: g.id, at: g.at, mode: g.mode, spoken: g.spoken || '', actions: g.actions || [] };
    });
    writeJSON(LS_BOARD, saved);
  }

  function buildGroup(group, opts) {
    opts = opts || {};
    if (!group || !Array.isArray(group.actions) || !group.actions.length) return [];
    if (!group.id) group.id = 'g' + (++seq) + '-' + Date.now();
    var wrap = document.createElement('section');
    wrap.className = 'board-group';
    wrap.setAttribute('data-group', group.id);
    var nodes = [];
    var base = els.sheet ? els.sheet.querySelectorAll('.board-card').length : 0;

    group.actions.forEach(function (action, i) {
      var html = cardHTML(action, group, base + i);
      if (!html) return;
      var holder = document.createElement('div');
      holder.innerHTML = html;
      var card = holder.firstElementChild;
      if (!card) return;
      card.setAttribute('data-action-index', String(i));
      if (opts.pending) card.classList.add('is-pending');
      wrap.appendChild(card);
      nodes.push(card);
      if (typeOf(action) === 'recap') {
        var pts = Array.isArray(action.points) ? action.points : [];
        saveRecap(group, pts.join('\n'));
      }
    });

    if (!nodes.length) return [];
    els.sheet.appendChild(wrap);
    updateEmpty();
    if (els.stage) {
      requestAnimationFrame(function () {
        els.stage.scrollTop = els.stage.scrollHeight;
      });
    }
    return nodes;
  }

  function addGroup(group, opts) {
    opts = opts || {};
    state.replay = null;
    if (els.replayBar) els.replayBar.hidden = true;
    state.groups.push(group);
    var nodes = buildGroup(group, opts);
    persist();
    updateStepLabel();
    if (opts.pending) {
      setStatus('DRAWING · ' + nodes.length + ' BLOCKS');
    } else {
      nodes.forEach(function (n) { n.classList.add('is-new'); });
      setStatus('BOARD READY');
    }
    if (App && typeof App.icons === 'function') App.icons();
    return nodes;
  }

  function revealCard(card) {
    if (!card) return;
    card.classList.remove('is-pending');
    card.classList.add('is-drawn');
    setActive(card);
    requestAnimationFrame(function () {
      card.classList.remove('is-new');
      if (els.stage) {
        var top = card.offsetTop - 16;
        els.stage.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
      }
    });
  }

  function setActive(card) {
    if (state.active && state.active !== card) state.active.classList.remove('is-active');
    state.active = card || null;
    if (state.active) state.active.classList.add('is-active');
  }

  function activeSummary() {
    if (!state.active) return '';
    var card = state.active;
    var text = '';
    var heading = card.querySelector('h3, h4');
    if (heading) text += heading.textContent + ' — ';
    var tex = card.querySelector('.katex');
    if (tex) text += tex.textContent;
    else text += card.textContent || '';
    return text.replace(/\s+/g, ' ').trim().slice(0, 240);
  }

  function revealAll(silent) {
    if (!els.sheet) return;
    Array.prototype.forEach.call(els.sheet.querySelectorAll('.is-pending'), function (card) {
      card.classList.remove('is-pending');
      if (!silent) card.classList.add('is-drawn');
    });
    setStatus('BOARD READY');
  }

  function focusLast() {
    if (!els.sheet) return;
    var cards = els.sheet.querySelectorAll('.board-card');
    if (cards.length) setActive(cards[cards.length - 1]);
  }

  function clear() {
    state.groups = [];
    state.active = null;
    state.replay = null;
    if (els.sheet) els.sheet.innerHTML = '';
    if (els.replayBar) els.replayBar.hidden = true;
    try { localStorage.removeItem(LS_BOARD); } catch (e) { /* ignore */ }
    updateEmpty();
    updateStepLabel();
    setStatus('BOARD READY');
    if (els.progress) els.progress.style.width = '0%';
  }

  // ---------------------------------------------------------------- replay
  function replayCards() {
    if (!els.sheet) return [];
    return Array.prototype.slice.call(els.sheet.querySelectorAll('.board-card'));
  }

  function renderReplay() {
    if (!state.replay) return;
    var cards = replayCards();
    var total = cards.length;
    if (!total) return;
    state.replay.i = clamp(state.replay.i, 0, total - 1);
    var i = state.replay.i;

    // Every card is a step, so a group of three cards replays as 1 / 3, 2 / 3, 3 / 3.
    Array.prototype.forEach.call(els.sheet.querySelectorAll('.board-group'), function (wrap) {
      wrap.hidden = false;
    });
    cards.forEach(function (card, idx) {
      card.hidden = idx > i;
      card.classList.toggle('is-active', idx === i);
      if (idx <= i) card.classList.remove('is-pending');
    });
    state.active = cards[i] || null;

    if (els.replayLabel) {
      els.replayLabel.textContent = 'STEP ' + (i + 1) + ' / ' + total;
    }
    if (els.replayPrev) els.replayPrev.disabled = i <= 0;
    if (els.replayNext) els.replayNext.disabled = i >= total - 1;
    var active = cards[i];
    if (active && els.stage) {
      els.stage.scrollTo({ top: Math.max(0, active.offsetTop - 12), behavior: 'smooth' });
    }
    setStatus('REPLAY · STEP ' + (i + 1) + ' / ' + total);
  }

  function startReplay() {
    if (!state.groups.length) return false;
    revealAll(true);
    state.replay = { i: 0 };
    if (els.replayBar) els.replayBar.hidden = false;
    renderReplay();
    return true;
  }

  function stepReplay(delta) {
    if (!state.replay) return;
    var total = replayCards().length;
    if (!total) return;
    state.replay.i = clamp(state.replay.i + delta, 0, total - 1);
    renderReplay();
  }

  function exitReplay() {
    state.replay = null;
    if (els.replayBar) els.replayBar.hidden = true;
    Array.prototype.forEach.call(els.sheet.querySelectorAll('.board-group'), function (wrap) {
      wrap.hidden = false;
    });
    Array.prototype.forEach.call(els.sheet.querySelectorAll('.board-card'), function (card) {
      card.hidden = false;
    });
    focusLast();
    setStatus('BOARD READY');
    updateStepLabel();
  }

  // -------------------------------------------------------------- zoom/board
  function setZoom(next) {
    state.zoom = clamp(Math.round(next * 10) / 10, 0.7, 1.5);
    if (els.sheet) els.sheet.style.zoom = String(state.zoom);
    if (els.zoomLabel) els.zoomLabel.textContent = Math.round(state.zoom * 100) + '%';
  }

  // --------------------------------------------------------------- summary
  function summary(limit) {
    var lines = [];
    state.groups.forEach(function (g) {
      (g.actions || []).forEach(function (a) {
        var t = typeOf(a);
        if (t === 'heading') lines.push('Heading: ' + (a.text || ''));
        else if (t === 'equation') lines.push('Equation: ' + (a.tex || a.latex || ''));
        else if (t === 'callout') lines.push('Callout: ' + (a.title ? a.title + ' — ' : '') + (a.text || ''));
        else if (t === 'svg_diagram') lines.push('Diagram: ' + (a.title || a.caption || 'graph'));
        else if (t === 'comparison_table') lines.push('Table: ' + ((a.columns || []).join(' | ')));
        else if (t === 'recap') lines.push('Recap given.');
        else if (t === 'quiz') lines.push('Quiz given.');
      });
    });
    return lines.slice(-(limit || 18)).join('\n');
  }

  // ------------------------------------------------------------------ init
  function bindEvents() {
    if (els.zoomIn) els.zoomIn.addEventListener('click', function () { setZoom(state.zoom + 0.1); });
    if (els.zoomOut) els.zoomOut.addEventListener('click', function () { setZoom(state.zoom - 0.1); });
    if (els.replayBtn) {
      els.replayBtn.addEventListener('click', function () {
        if (!startReplay()) App.toast('The board is still empty. Begin the lesson first.', 'warn');
      });
    }
    if (els.replayPrev) els.replayPrev.addEventListener('click', function () { stepReplay(-1); });
    if (els.replayNext) els.replayNext.addEventListener('click', function () { stepReplay(1); });
    if (els.replayExit) els.replayExit.addEventListener('click', exitReplay);
    if (els.clearBtn) {
      els.clearBtn.addEventListener('click', function () {
        if (!state.groups.length) return;
        clear();
        App.toast('Board cleared. The lesson transcript is untouched.', 'info');
        document.dispatchEvent(new CustomEvent('board:cleared'));
      });
    }

    if (els.sheet) {
      els.sheet.addEventListener('click', function (e) {
        var copy = e.target.closest('[data-recap-copy]');
        if (!copy) return;
        var text = decodeURIComponent(copy.getAttribute('data-recap-copy') || '');
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            App.toast('Recap copied to clipboard.', 'info');
          }).catch(function () {
            App.toast('Copy failed in this browser.', 'warn');
          });
        }
      });
    }
  }

  function init() {
    App = window.App;
    if (!App) return;

    els = {
      stage: $('boardStage'),
      sheet: $('boardSheet'),
      empty: $('boardEmpty'),
      subject: $('boardSubject'),
      stepLabel: $('boardStepLabel'),
      status: $('boardStatus'),
      progress: $('boardBar'),
      zoomIn: $('zoomIn'),
      zoomOut: $('zoomOut'),
      zoomLabel: $('boardZoom'),
      replayBtn: $('replayBtn'),
      replayBar: $('replayBar'),
      replayPrev: $('replayPrev'),
      replayNext: $('replayNext'),
      replayLabel: $('replayLabel'),
      replayExit: $('replayExit'),
      clearBtn: $('boardClear')
    };

    setSubject(App.state.settings.subject);
    setZoom(1);

    var saved = readJSON(LS_BOARD, []);
    if (Array.isArray(saved) && saved.length) {
      saved.forEach(function (group) {
        if (!group || !Array.isArray(group.actions)) return;
        state.groups.push(group);
        buildGroup(group, { pending: false });
      });
    }

    updateEmpty();
    updateStepLabel();
    setStatus(state.groups.length ? 'BOARD RESTORED' : 'BOARD READY');
    bindEvents();
  }

  window.Whiteboard = {
    init: init,
    addGroup: addGroup,
    stageGroup: function (group) { return addGroup(group, { pending: true }); },
    revealCard: revealCard,
    revealAll: revealAll,
    focusLast: focusLast,
    setStatus: setStatus,
    setSubject: setSubject,
    activeSummary: activeSummary,
    summary: summary,
    startReplay: startReplay,
    clear: clear,
    state: state
  };
})();
