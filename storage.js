/* Focus Air — local persistence. A small promise wrapper around IndexedDB so study
   material and saved lesson recaps survive reloads and offline sessions. No server. */
(function () {
  'use strict';

  var DB_NAME = 'StudyCockpitDB';
  var DB_VERSION = 1;
  var MATERIALS = 'study_materials';
  var LESSONS = 'saved_lessons';

  var dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB is not available in this browser.'));
        return;
      }
      var req;
      try {
        req = window.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        reject(e);
        return;
      }
      req.onupgradeneeded = function (event) {
        var db = req.result || (event && event.target && event.target.result);
        if (!db) return;
        if (!db.objectStoreNames.contains(MATERIALS)) {
          var materials = db.createObjectStore(MATERIALS, { keyPath: 'id' });
          materials.createIndex('subjectTag', 'subjectTag', { unique: false });
          materials.createIndex('uploadedAt', 'uploadedAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(LESSONS)) {
          var lessons = db.createObjectStore(LESSONS, { keyPath: 'id' });
          lessons.createIndex('subjectTag', 'subjectTag', { unique: false });
          lessons.createIndex('createdAt', 'createdAt', { unique: false });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('Could not open the local database.')); };
      req.onblocked = function () { reject(new Error('The local database is blocked by another tab.')); };
    });
    return dbPromise;
  }

  function run(store, mode, make) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t;
        try {
          t = db.transaction(store, mode);
        } catch (e) {
          reject(e);
          return;
        }
        var req;
        try {
          req = make(t.objectStore(store));
        } catch (e) {
          reject(e);
          return;
        }
        t.oncomplete = function () { resolve(req ? req.result : undefined); };
        t.onerror = function () { reject(t.error || new Error('Local database error.')); };
        t.onabort = function () { reject(t.error || new Error('Local database transaction was aborted.')); };
      });
    });
  }

  // ------------------------------------------------------------- materials
  function saveMaterial(record) {
    if (!record || !record.id) return Promise.reject(new Error('A material record needs an id.'));
    var rec = {
      id: String(record.id),
      name: String(record.name || 'material'),
      type: String(record.type || 'text'),
      size: Number(record.size) || 0,
      pageCount: Number(record.pageCount) || 0,
      extractedText: String(record.extractedText || ''),
      imageDataUrl: String(record.imageDataUrl || ''),
      subjectTag: String(record.subjectTag || ''),
      uploadedAt: Number(record.uploadedAt) || Date.now(),
      isActive: record.isActive !== false
    };
    return run(MATERIALS, 'readwrite', function (store) { return store.put(rec); }).then(function () { return rec; });
  }

  function getAllMaterials() {
    return run(MATERIALS, 'readonly', function (store) { return store.getAll(); }).then(function (rows) {
      return (rows || []).slice().sort(function (a, b) { return (a.uploadedAt || 0) - (b.uploadedAt || 0); });
    });
  }

  function getMaterial(id) {
    return run(MATERIALS, 'readonly', function (store) { return store.get(String(id)); });
  }

  function toggleMaterialActive(id, isActive) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(MATERIALS, 'readwrite');
        var store = t.objectStore(MATERIALS);
        var get = store.get(String(id));
        get.onsuccess = function () {
          var rec = get.result;
          if (!rec) return;
          rec.isActive = typeof isActive === 'boolean' ? isActive : !rec.isActive;
          store.put(rec);
        };
        t.oncomplete = function () { resolve(true); };
        t.onerror = function () { reject(t.error || new Error('Could not update the material.')); };
        t.onabort = function () { reject(t.error || new Error('Could not update the material.')); };
      });
    });
  }

  function deleteMaterial(id) {
    return run(MATERIALS, 'readwrite', function (store) { return store.delete(String(id)); }).then(function () { return true; });
  }

  function clearMaterials() {
    return run(MATERIALS, 'readwrite', function (store) { return store.clear(); }).then(function () { return true; });
  }

  // --------------------------------------------------------------- lessons
  function saveLessonRecap(record) {
    var rec = {
      id: String((record && record.id) || ('lesson-' + Date.now().toString(36))),
      title: String((record && record.title) || 'Lesson recap'),
      subjectTag: String((record && record.subjectTag) || ''),
      boardActions: Array.isArray(record && record.boardActions) ? record.boardActions : [],
      recapSummary: String((record && record.recapSummary) || ''),
      quizQuestions: Array.isArray(record && record.quizQuestions) ? record.quizQuestions : [],
      createdAt: Number(record && record.createdAt) || Date.now()
    };
    return run(LESSONS, 'readwrite', function (store) { return store.put(rec); }).then(function () { return rec; });
  }

  function getAllLessons() {
    return run(LESSONS, 'readonly', function (store) { return store.getAll(); }).then(function (rows) {
      return (rows || []).slice().sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    });
  }

  function deleteLesson(id) {
    return run(LESSONS, 'readwrite', function (store) { return store.delete(String(id)); });
  }

  // ------------------------------------------------------------- diagnostics
  function estimate() {
    if (navigator.storage && typeof navigator.storage.estimate === 'function') {
      return navigator.storage.estimate().catch(function () { return null; });
    }
    return Promise.resolve(null);
  }

  function available() {
    return open().then(function () { return true; }).catch(function () { return false; });
  }

  window.StudyStorage = {
    DB_NAME: DB_NAME,
    DB_VERSION: DB_VERSION,
    open: open,
    saveMaterial: saveMaterial,
    getAllMaterials: getAllMaterials,
    getMaterial: getMaterial,
    toggleMaterialActive: toggleMaterialActive,
    deleteMaterial: deleteMaterial,
    clearMaterials: clearMaterials,
    saveLessonRecap: saveLessonRecap,
    getAllLessons: getAllLessons,
    deleteLesson: deleteLesson,
    estimate: estimate,
    available: available
  };
})();
