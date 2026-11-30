/* Focus Air — study materials: client-side PDF, image and notes upload for the tutor.
   Nothing in this file touches a server. Files are read in the browser, kept in memory
   for the session, and only leave the machine inside a Gemini request the student sends. */
(function () {
  'use strict';

  var App = null;
  var MAX_PROMPT_CHARS = 18000;
  var MAX_IMAGE_BYTES = 4 * 1024 * 1024;
  var MAX_IMAGES = 4;
  var MAX_TEXT_CHARS = 120000;

  var state = { docs: [], open: false };
  var els = {};
  var seq = 0;
  var dragDepth = 0;
  var storageWarned = false;

  // ---------------------------------------------------------------- helpers
  function $(id) { return document.getElementById(id); }
  function esc(v) { return App.escapeHtml(v); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  function fmtK(n) {
    if (n >= 1000) return String(Math.round(n / 100) / 10) + 'k';
    return String(n);
  }

  function activeDocs() {
    return state.docs.filter(function (d) { return d.active; });
  }
  function hasActive() { return activeDocs().length > 0; }

  function getDoc(id) {
    for (var i = 0; i < state.docs.length; i++) {
      if (state.docs[i].id === id) return state.docs[i];
    }
    return null;
  }

  function pageRange(doc) {
    var total = doc.pages.length;
    var from = clamp(Math.round(doc.from || 1), 1, total);
    var to = clamp(Math.round(doc.to || total), from, total);
    return { from: from, to: to };
  }

  function docChars(doc) {
    if (doc.kind === 'text') return doc.text.length;
    if (doc.kind !== 'pdf') return 0;
    var r = pageRange(doc);
    var n = 0;
    for (var i = r.from; i <= r.to; i++) n += (doc.pages[i - 1] || '').length;
    return n;
  }

  function docMeta(doc) {
    if (doc.kind === 'pdf') {
      var r = pageRange(doc);
      return r.from + '–' + r.to + ' of ' + doc.pages.length + ' pages · ' + fmtK(docChars(doc)) + ' chars extracted';
    }
    if (doc.kind === 'text') return fmtK(doc.text.length) + ' chars';
    return String(doc.mime || 'image').split('/')[1].toUpperCase() + ' · ' + Math.max(1, Math.round(doc.size / 1024)) + ' KB';
  }

  function kindTag(doc) {
    return doc.kind === 'pdf' ? 'PDF' : doc.kind === 'image' ? 'IMAGE' : 'NOTES';
  }

  function pdfText(doc) {
    var r = pageRange(doc);
    var out = [];
    for (var i = r.from; i <= r.to; i++) {
      out.push('[Page ' + i + ']\n' + (doc.pages[i - 1] || ''));
    }
    return out.join('\n\n');
  }

  // ------------------------------------------------------- indexeddb storage
  function store() { return window.StudyStorage || null; }

  function warnStorage() {
    if (storageWarned) return;
    storageWarned = true;
    App.toast('This browser would not save the file to IndexedDB. It stays in this tab only.', 'warn');
  }

  function subjectTag() {
    return App && App.state && App.state.settings ? App.state.settings.subject : '';
  }

  function toRecord(doc) {
    return {
      id: doc.id,
      name: doc.name,
      type: doc.kind,
      size: doc.size || docChars(doc),
      pageCount: doc.kind === 'pdf' ? doc.pages.length : 0,
      extractedText: doc.kind === 'pdf' ? doc.pages.join('\f') : doc.kind === 'text' ? doc.text : '',
      imageDataUrl: doc.kind === 'image' ? 'data:' + doc.mime + ';base64,' + doc.data : '',
      subjectTag: subjectTag(),
      uploadedAt: doc.addedAt || Date.now(),
      isActive: doc.active !== false
    };
  }

  function fromRecord(rec) {
    if (!rec || !rec.id) return null;
    var kind = rec.type === 'pdf' || rec.type === 'image' ? rec.type : 'text';
    var doc = {
      id: rec.id,
      kind: kind,
      name: rec.name || 'material',
      size: rec.size || 0,
      active: rec.isActive !== false,
      addedAt: rec.uploadedAt || Date.now()
    };
    if (kind === 'pdf') {
      doc.pages = String(rec.extractedText || '').split('\f');
      doc.from = 1;
      doc.to = doc.pages.length;
    } else if (kind === 'image') {
      var url = String(rec.imageDataUrl || '');
      var comma = url.indexOf(',');
      if (comma === -1) return null;
      doc.data = url.slice(comma + 1);
      doc.mime = (/^data:([^;]+);/.exec(url) || [])[1] || 'image/png';
    } else {
      doc.text = String(rec.extractedText || '');
    }
    return doc;
  }

  function persistDoc(doc) {
    var s = store();
    if (!s) return;
    s.saveMaterial(toRecord(doc)).catch(warnStorage);
  }

  function hydrate() {
    var s = store();
    if (!s) return Promise.resolve();
    return s.getAllMaterials().then(function (records) {
      var seen = {};
      state.docs.forEach(function (d) { seen[d.id] = true; });
      (records || []).forEach(function (rec) {
        if (!rec || seen[rec.id]) return;
        var doc = fromRecord(rec);
        if (doc) state.docs.push(doc);
      });
      state.docs.sort(function (a, b) { return (a.addedAt || 0) - (b.addedAt || 0); });
      if (state.docs.length) state.open = false;
      render();
      setNote('Restored ' + state.docs.length + ' file' + (state.docs.length === 1 ? '' : 's') +
        ' from IndexedDB in this browser. Nothing is uploaded to a server.');
    }).catch(function () {
      setNote('Local storage is unavailable here. Files stay in this tab only.');
    });
  }

  function fmtBytes(n) {
    if (!n || n < 0) return '0 KB';
    if (n >= 1048576) return (n / 1048576).toFixed(1) + ' MB';
    if (n >= 1024) return Math.max(1, Math.round(n / 1024)) + ' KB';
    return n + ' B';
  }

  function updateMeter() {
    if (!els.meter) return;
    var count = state.docs.length;
    var local = state.docs.reduce(function (n, d) {
      return n + (d.size || (d.kind === 'text' ? d.text.length : d.kind === 'pdf' ? docChars(d) : 0));
    }, 0);
    function label(bytes) {
      return 'IndexedDB LOCAL · ' + count + ' FILE' + (count === 1 ? '' : 'S') + ' · ' + fmtBytes(bytes);
    }
    els.meter.textContent = label(local);
    var s = store();
    if (s) {
      s.estimate().then(function (est) {
        if (est && est.usage) els.meter.textContent = label(est.usage);
      }).catch(function () { /* keep the local sum */ });
    }
  }

  // --------------------------------------------------------------- file read
  function readAs(file, mode) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () { resolve(fr.result); };
      fr.onerror = function () { reject(fr.error || new Error('Could not read ' + file.name + '.')); };
      if (mode === 'buffer') fr.readAsArrayBuffer(file);
      else if (mode === 'dataurl') fr.readAsDataURL(file);
      else fr.readAsText(file);
    });
  }

  function parsePdf(file) {
    if (!window.pdfjsLib || typeof window.pdfjsLib.getDocument !== 'function') {
      return Promise.reject(new Error('The PDF reader is still loading. Give it a second and try again.'));
    }
    return readAs(file, 'buffer').then(function (buffer) {
      return window.pdfjsLib.getDocument({ data: new Uint8Array(buffer) }).promise;
    }).then(function (pdf) {
      var pages = [];
      var chain = Promise.resolve();
      for (var i = 1; i <= pdf.numPages; i++) {
        (function (n) {
          chain = chain
            .then(function () { return pdf.getPage(n); })
            .then(function (page) { return page.getTextContent(); })
            .then(function (content) {
              var line = (content.items || []).map(function (it) { return it.str || ''; }).join(' ');
              pages.push(line.replace(/[ \t]+/g, ' ').replace(/\s+\n/g, '\n').trim());
            });
        })(i);
      }
      return chain.then(function () {
        return { kind: 'pdf', pages: pages, from: 1, to: pages.length };
      });
    });
  }

  function parseImage(file) {
    var mime = String(file.type || '').toLowerCase();
    if (['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].indexOf(mime) === -1) {
      mime = 'image/' + (/\.png$/i.test(file.name) ? 'png' : /\.webp$/i.test(file.name) ? 'webp' : 'jpeg');
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return Promise.reject(new Error(file.name + ' is over 4 MB. Crop or compress the page photo first.'));
    }
    return readAs(file, 'dataurl').then(function (url) {
      var comma = url.indexOf(',');
      var declared = /^data:([^;]+);/.exec(url);
      return {
        kind: 'image',
        mime: (declared && declared[1] ? declared[1] : mime).toLowerCase(),
        data: url.slice(comma + 1),
        size: file.size
      };
    });
  }

  function parseText(file) {
    return readAs(file, 'text').then(function (text) {
      return { kind: 'text', text: String(text || '').slice(0, MAX_TEXT_CHARS) };
    });
  }

  function kindOf(file) {
    var ext = String(file.name || '').split('.').pop().toLowerCase();
    var type = String(file.type || '').toLowerCase();
    if (type === 'application/pdf' || ext === 'pdf') return 'pdf';
    if (['png', 'jpg', 'jpeg', 'webp'].indexOf(ext) !== -1 || /^image\//.test(type)) return 'image';
    if (ext === 'txt' || ext === 'md' || /^text\//.test(type)) return 'text';
    return '';
  }

  // ------------------------------------------------------------------ add/remove
  function addFiles(files) {
    var list = Array.prototype.slice.call(files || []).filter(Boolean);
    if (!list.length) return Promise.resolve([]);

    var added = [];
    var jobs = list.map(function (file) {
      var kind = kindOf(file);
      if (!kind) {
        App.toast(file.name + ' is not a PDF, image, TXT or MD file.', 'warn');
        return Promise.resolve();
      }
      if (els.note) els.note.textContent = 'Reading ' + file.name + '…';

      var job = kind === 'pdf' ? parsePdf(file) : kind === 'image' ? parseImage(file) : parseText(file);
      return job.then(function (parsed) {
        if (parsed.kind === 'pdf' && !parsed.pages.length) {
          var empty = new Error(file.name + ' has no selectable text.');
          empty.code = 'no-text';
          throw empty;
        }
        if (parsed.kind === 'text' && !parsed.text.trim()) {
          throw new Error(file.name + ' is empty.');
        }
        parsed.id = 'mat-' + Date.now().toString(36) + '-' + (++seq);
        parsed.name = file.name || ('material-' + seq);
        parsed.size = file.size || 0;
        parsed.active = true;
        parsed.addedAt = Date.now();
        if (parsed.kind === 'pdf') {
          parsed.totalChars = parsed.pages.reduce(function (n, p) { return n + p.length; }, 0);
          parsed.to = parsed.pages.length;
        }
        state.docs.push(parsed);
        added.push(parsed);
        persistDoc(parsed);
      }).catch(function (err) {
        if (err && err.code === 'no-text') {
          App.toast(file.name + ' has no selectable text. It looks like a scan — upload page photos instead.', 'warn');
        } else {
          App.toast((err && err.message) || ('Could not read ' + file.name + '.'), 'warn');
        }
      });
    });

    return Promise.all(jobs).then(function () {
      if (!added.length) {
        setNote(state.docs.length ? 'Nothing new was added.' : 'Nothing was added.');
        render();
        return added;
      }
      state.open = true;
      render();
      setNote(added.length + ' file' + (added.length > 1 ? 's' : '') + ' read in this browser. Nothing is uploaded to a server.');
      App.toast(added.length + ' file' + (added.length > 1 ? 's' : '') + ' attached. The tutor will teach from ' + (added.length > 1 ? 'them' : 'it') + '.', 'info');
      return added;
    });
  }

  function removeDoc(id) {
    var doc = getDoc(id);
    if (!doc) return;
    state.docs = state.docs.filter(function (d) { return d.id !== id; });
    if (!state.docs.length) state.open = false;
    render();
    var s = store();
    if (s) s.deleteMaterial(id).catch(warnStorage);
    App.toast(doc.name + ' deleted.', 'info');
  }

  function clearAll() {
    if (!state.docs.length) return;
    state.docs = [];
    state.open = false;
    render();
    var s = store();
    if (s) s.clearMaterials().catch(warnStorage);
    App.toast('All study material deleted from this browser.', 'info');
  }

  function toggleDoc(id) {
    var doc = getDoc(id);
    if (!doc) return;
    doc.active = !doc.active;
    render();
    var s = store();
    if (s) s.toggleMaterialActive(doc.id, doc.active).catch(warnStorage);
  }

  // ------------------------------------------------------------------ payload
  function images() {
    return activeDocs().filter(function (d) { return d.kind === 'image'; })
      .slice(0, MAX_IMAGES)
      .map(function (d) { return { mime: d.mime, data: d.data, name: d.name }; });
  }

  function contextBlock() {
    var docs = activeDocs();
    if (!docs.length) return '';

    var budget = MAX_PROMPT_CHARS;
    var lines = ['UPLOADED STUDY MATERIAL. Teach from this material first; where it disagrees with a generic textbook, follow the student\'s document. Cite it by file name and quote only short phrases.'];
    var imageDocs = [];

    docs.forEach(function (doc) {
      if (doc.kind === 'image') { imageDocs.push(doc); return; }
      var text = doc.kind === 'pdf' ? pdfText(doc) : doc.text;
      if (!text) return;
      if (budget <= 0) {
        lines.push('[' + doc.name + ' omitted: the request is already at its material limit.]');
        return;
      }
      var slice = text.slice(0, budget);
      budget -= slice.length;
      var label = doc.kind === 'pdf'
        ? ' (' + pageRange(doc).from + '–' + pageRange(doc).to + ' of ' + doc.pages.length + ' pages)'
        : '';
      lines.push('--- ' + doc.name + label + ' ---\n' + slice);
      if (slice.length < text.length) {
        lines.push('[Truncated at ' + slice.length + ' characters to keep the request inside the context window.]');
      }
    });

    if (imageDocs.length) {
      lines.push('--- IMAGES ATTACHED IN THIS TURN ---\n' + imageDocs.slice(0, MAX_IMAGES).map(function (d) {
        return d.name + ' — read the printed page, diagram or handwriting in this image.';
      }).join('\n'));
    }
    return lines.join('\n\n');
  }

  // --------------------------------------------------------------------- view
  function setNote(text) {
    if (els.note) els.note.textContent = text;
  }

  function pillHTML(doc) {
    var shown = doc.kind === 'pdf' ? pageRange(doc).to - pageRange(doc).from + 1 : 0;
    var meta = doc.kind === 'pdf'
      ? shown + (shown === 1 ? ' page' : ' pages')
      : doc.kind === 'image' ? 'image' : 'notes';
    return '<span class="source-pill' + (doc.active ? '' : ' is-off') + '" data-doc="' + doc.id + '">' +
      '<span class="sp-dot" aria-hidden="true"></span>' +
      '<button class="sp-open" data-open="' + doc.id + '" title="' + esc(doc.name + ' · ' + docMeta(doc)) + '">' +
        '<span class="sp-name">' + esc(doc.name) + '</span>' +
        '<span class="sp-meta mono">· ' + esc(meta) + '</span>' +
      '</button>' +
      '<button class="sp-x" data-remove="' + doc.id + '" aria-label="Remove ' + esc(doc.name) + '"><i data-lucide="x"></i></button>' +
    '</span>';
  }

  function rowHTML(doc) {
    var r = doc.kind === 'pdf' ? pageRange(doc) : null;
    return '<div class="md-row" data-doc="' + doc.id + '">' +
      '<div class="md-row-top">' +
        '<span class="md-kind">' + kindTag(doc) + '</span>' +
        '<span class="md-row-name">' + esc(doc.name) + '</span>' +
      '</div>' +
      '<div class="md-controls">' +
        (doc.kind === 'pdf' && doc.pages.length > 1
          ? '<span class="md-range">PAGES <input type="number" inputmode="numeric" min="1" max="' + doc.pages.length +
              '" value="' + r.from + '" data-from="' + doc.id + '" aria-label="First page of ' + esc(doc.name) + '">–' +
              '<input type="number" inputmode="numeric" min="1" max="' + doc.pages.length +
              '" value="' + r.to + '" data-to="' + doc.id + '" aria-label="Last page of ' + esc(doc.name) + '"></span>'
          : '') +
        '<button class="md-toggle' + (doc.active ? ' is-on' : '') + '" data-toggle="' + doc.id + '">' +
          (doc.active ? 'IN SESSION' : 'PAUSED') + '</button>' +
        '<button class="icon-btn" data-remove="' + doc.id + '" aria-label="Remove ' + esc(doc.name) + '"><i data-lucide="trash-2"></i></button>' +
      '</div>' +
      '<div class="md-meta">' + esc(docMeta(doc)) + '</div>' +
    '</div>';
  }

  function render() {
    var any = state.docs.length > 0;
    if (els.sourceBar) {
      els.sourceBar.innerHTML = state.docs.map(pillHTML).join('');
      els.sourceBar.hidden = !any;
    }
    if (els.actions) els.actions.hidden = !hasActive();
    if (els.drawer) els.drawer.hidden = !(any && state.open);
    if (els.list) els.list.innerHTML = state.docs.map(rowHTML).join('');
    if (els.clear) els.clear.disabled = !any;
    if (els.count) els.count.textContent = any ? state.docs.length + ' FILE' + (state.docs.length > 1 ? 'S' : '') : 'STUDY MATERIALS';
    updateMeter();
    if (App && typeof App.icons === 'function') App.icons();
  }

  // ------------------------------------------------------------------ actions
  var ACTIONS = {
    step: 'Teach this document step-by-step. Start at its first section and put each definition, formula and worked example on the whiteboard as its own block. Stop after each block and check I followed.',
    formulas: 'Extract the key formulas and exam traps from this document. One block per formula with the exact trap beside it, then a compact comparison table of what earns marks and what loses them.',
    quiz: 'Quiz me from these notes. One question at a time, strictly from the uploaded material, hardest trap first. Do not reveal the answer until I attempt it.'
  };

  function runAction(kind) {
    if (!ACTIONS[kind]) return;
    if (!hasActive()) {
      App.toast('Attach a file first.', 'warn');
      return;
    }
    if (!window.Tutor || typeof window.Tutor.runTurn !== 'function') return;
    if (!App.getApiKey() || App.state.settings.demo) {
      App.toast('The offline preview cannot read your file. Save a Gemini API key to teach from it.', 'warn');
      return;
    }
    window.Tutor.runTurn(ACTIONS[kind], { kind: 'doc-' + kind, docAction: kind, document: true });
  }

  // -------------------------------------------------------------------- events
  function openPicker() {
    if (els.file) els.file.click();
  }

  function openDrawer(open) {
    state.open = open === undefined ? !state.open : !!open;
    render();
  }

  function bind() {
    if (els.btn) els.btn.addEventListener('click', openPicker);
    if (els.add) els.add.addEventListener('click', openPicker);
    if (els.close) els.close.addEventListener('click', function () { openDrawer(false); });
    if (els.clear) els.clear.addEventListener('click', clearAll);
    if (els.file) {
      els.file.addEventListener('change', function () {
        var files = els.file.files;
        addFiles(files).then(function () { els.file.value = ''; });
      });
    }

    if (els.sourceBar) {
      els.sourceBar.addEventListener('click', function (e) {
        var remove = e.target.closest('[data-remove]');
        if (remove) { removeDoc(remove.getAttribute('data-remove')); return; }
        var open = e.target.closest('[data-open]');
        if (open) openDrawer(true);
      });
    }

    if (els.list) {
      els.list.addEventListener('click', function (e) {
        var toggle = e.target.closest('[data-toggle]');
        if (toggle) { toggleDoc(toggle.getAttribute('data-toggle')); return; }
        var remove = e.target.closest('[data-remove]');
        if (remove) removeDoc(remove.getAttribute('data-remove'));
      });
      els.list.addEventListener('change', function (e) {
        var fromId = e.target.getAttribute('data-from');
        var toId = e.target.getAttribute('data-to');
        var id = fromId || toId;
        if (!id) return;
        var doc = getDoc(id);
        if (!doc) return;
        var value = clamp(parseInt(e.target.value, 10) || 1, 1, doc.pages.length);
        if (fromId) {
          doc.from = value;
          if (doc.to < value) doc.to = value;
        } else {
          doc.to = value;
          if (doc.from > value) doc.from = value;
        }
        render();
      });
    }

    if (els.actions) {
      els.actions.addEventListener('click', function (e) {
        var chip = e.target.closest('[data-doc-action]');
        if (chip) runAction(chip.getAttribute('data-doc-action'));
      });
    }

    if (els.stage) {
      ['dragenter', 'dragover'].forEach(function (type) {
        els.stage.addEventListener(type, function (e) {
          if (!e.dataTransfer || !e.dataTransfer.types) return;
          if (e.dataTransfer.types.indexOf('Files') === -1) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (type === 'dragenter') dragDepth++;
          if (els.drop) els.drop.hidden = false;
        });
      });
      els.stage.addEventListener('dragleave', function () {
        dragDepth = Math.max(0, dragDepth - 1);
        if (!dragDepth && els.drop) els.drop.hidden = true;
      });
      els.stage.addEventListener('drop', function (e) {
        if (!e.dataTransfer || !e.dataTransfer.files || !e.dataTransfer.files.length) return;
        e.preventDefault();
        dragDepth = 0;
        if (els.drop) els.drop.hidden = true;
        addFiles(e.dataTransfer.files);
      });
    }
  }

  // ---------------------------------------------------------------------- init
  function init() {
    App = window.App;
    if (!App) return;

    els = {
      btn: $('materialBtn'),
      file: $('materialFile'),
      sourceBar: $('sourceBar'),
      actions: $('docActions'),
      drawer: $('materialsDrawer'),
      list: $('materialsList'),
      add: $('materialsAdd'),
      clear: $('materialsClear'),
      close: $('materialsClose'),
      note: $('materialsNote'),
      count: $('materialsCount'),
      meter: $('materialsMeter'),
      stage: $('boardStage'),
      drop: $('boardDrop')
    };

    if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
      window.pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    }

    bind();
    render();
    hydrate();
  }

  window.Materials = {
    init: init,
    hasActive: hasActive,
    images: images,
    contextBlock: contextBlock,
    addFiles: addFiles,
    remove: removeDoc,
    clear: clearAll,
    openDrawer: openDrawer,
    runAction: runAction,
    render: render,
    list: function () { return state.docs.slice(); },
    state: state
  };
})();
