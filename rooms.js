/* Focus Air — focus rooms, peer simulation, marathon leaderboards. */
(function () {
  'use strict';

  var App = null;

  var ROOMS = [
    {
      id: 'grade', name: 'Grade 11/12 Finals', tag: 'BOARD EXAMS',
      peers: [
        { name: 'Aarav M.', subject: 'Physics · Rotation', status: 'flight', base: 2760, week: 38.4, streak: 41 },
        { name: 'Diya S.', subject: 'Chemistry · Thermo', status: 'tutor', base: 1180, week: 34.2, streak: 23 },
        { name: 'Rohan K.', subject: 'Math · Integrals', status: 'flight', base: 3240, week: 40.8, streak: 57 },
        { name: 'Ishita P.', subject: 'Biology · Genetics', status: 'break', base: 840, week: 31.6, streak: 18 },
        { name: 'Kabir N.', subject: 'Physics · Optics', status: 'flight', base: 1980, week: 36.9, streak: 34 },
        { name: 'Meera V.', subject: 'English · Prose', status: 'flight', base: 720, week: 28.4, streak: 12 },
        { name: 'Arjun T.', subject: 'Math · Probability', status: 'tutor', base: 2340, week: 39.2, streak: 46 },
        { name: 'Sana R.', subject: 'Chemistry · Organic', status: 'flight', base: 1520, week: 33.5, streak: 27 }
      ]
    },
    {
      id: 'jee', name: 'JEE & NEET Crunch', tag: 'ENTRANCE',
      peers: [
        { name: 'Aditya B.', subject: 'Physics · Rotation', status: 'flight', base: 4380, week: 42.6, streak: 88 },
        { name: 'Nikhil J.', subject: 'Math · Complex Numbers', status: 'flight', base: 2820, week: 40.1, streak: 62 },
        { name: 'Priya D.', subject: 'Biology · Human Physiology', status: 'tutor', base: 1560, week: 37.4, streak: 45 },
        { name: 'Tanvi G.', subject: 'Chemistry · Bonding', status: 'flight', base: 2100, week: 39.8, streak: 71 },
        { name: 'Vikram L.', subject: 'Physics · Electromagnetism', status: 'break', base: 900, week: 35.2, streak: 29 },
        { name: 'Ananya C.', subject: 'Math · Coordinate Geometry', status: 'flight', base: 3420, week: 41.9, streak: 80 },
        { name: 'Rahul H.', subject: 'Physics · Modern Physics', status: 'flight', base: 1740, week: 36.4, streak: 38 },
        { name: 'Sneha K.', subject: 'Biology · Ecology', status: 'tutor', base: 1260, week: 34.8, streak: 31 }
      ]
    },
    {
      id: 'cram', name: 'Late Night Cram', tag: '01:00 LOCAL',
      peers: [
        { name: 'Farhan A.', subject: 'CS · Operating Systems', status: 'flight', base: 5100, week: 38.9, streak: 52 },
        { name: 'Leela N.', subject: 'Math · Linear Algebra', status: 'flight', base: 2460, week: 35.5, streak: 24 },
        { name: 'Yash P.', subject: 'Physics · Waves', status: 'break', base: 1320, week: 32.8, streak: 19 },
        { name: 'Tara S.', subject: 'Chemistry · Kinetics', status: 'flight', base: 2940, week: 37.1, streak: 40 },
        { name: 'Manav R.', subject: 'CS · DBMS', status: 'tutor', base: 1740, week: 33.9, streak: 22 },
        { name: 'Riya B.', subject: 'Biology · Cell Biology', status: 'flight', base: 2160, week: 36.2, streak: 33 },
        { name: 'Omar Z.', subject: 'Math · Differential Equations', status: 'flight', base: 3660, week: 39.6, streak: 58 }
      ]
    },
    {
      id: 'cs', name: 'CS & Coding', tag: 'DEV MODE',
      peers: [
        { name: 'Neel S.', subject: 'CS · Python', status: 'flight', base: 3960, week: 41.2, streak: 66 },
        { name: 'Anika D.', subject: 'CS · Data Structures', status: 'flight', base: 2580, week: 38.6, streak: 44 },
        { name: 'Harsh V.', subject: 'CS · System Design', status: 'tutor', base: 1440, week: 35.9, streak: 30 },
        { name: 'Pooja M.', subject: 'CS · Algorithms', status: 'flight', base: 3180, week: 40.4, streak: 51 },
        { name: 'Karan F.', subject: 'CS · JavaScript', status: 'break', base: 780, week: 31.4, streak: 17 },
        { name: 'Zoya I.', subject: 'CS · Machine Learning', status: 'flight', base: 2280, week: 37.8, streak: 36 },
        { name: 'Dev T.', subject: 'CS · SQL', status: 'flight', base: 1620, week: 34.1, streak: 21 }
      ]
    }
  ];

  var BOARD_USERS = [
    { name: 'Aditya B.', subject: 'Physics', today: 486, week: 42.6, streak: 88 },
    { name: 'Aarav M.', subject: 'Math', today: 452, week: 41.9, streak: 64 },
    { name: 'Ananya C.', subject: 'Chemistry', today: 431, week: 41.1, streak: 80 },
    { name: 'Neel S.', subject: 'CS', today: 402, week: 40.7, streak: 66 },
    { name: 'Tanvi G.', subject: 'Biology', today: 388, week: 39.8, streak: 71 },
    { name: 'Rohan K.', subject: 'Physics', today: 364, week: 40.8, streak: 57 },
    { name: 'Arjun T.', subject: 'Math', today: 342, week: 39.2, streak: 46 },
    { name: 'Omar Z.', subject: 'CS', today: 318, week: 39.6, streak: 58 },
    { name: 'Pooja M.', subject: 'CS', today: 296, week: 38.4, streak: 51 },
    { name: 'Diya S.', subject: 'Chemistry', today: 274, week: 36.2, streak: 23 },
    { name: 'Kabir N.', subject: 'Physics', today: 251, week: 36.9, streak: 34 },
    { name: 'Riya B.', subject: 'Biology', today: 208, week: 35.4, streak: 33 },
    { name: 'Yash P.', subject: 'Physics', today: 176, week: 33.8, streak: 19 },
    { name: 'Meera V.', subject: 'English', today: 132, week: 28.6, streak: 12 }
  ];

  var STATUS_LABEL = { flight: 'In flight', break: 'Layover break', tutor: 'Tutor session' };
  var STATUS_CLASS = { flight: 'is-flight', break: 'is-break', tutor: 'is-tutor' };
  var nudged = {};

  var initTs = Date.now();
  var tickHandle = null;
  var statusHandle = null;
  var state = { roomId: 'jee', range: 'today' };

  function esc(v) { return App ? App.escapeHtml(v) : String(v); }

  function activeRoom() {
    for (var i = 0; i < ROOMS.length; i++) if (ROOMS[i].id === state.roomId) return ROOMS[i];
    return ROOMS[0];
  }

  function peerSeconds(peer) {
    if (peer.status === 'break') return peer.base;
    return peer.base + Math.floor((Date.now() - initTs) / 1000);
  }

  function initials(name) {
    return name.split(' ').map(function (p) { return p.charAt(0); }).join('').slice(0, 2).toUpperCase();
  }

  function fmtTimer(sec) {
    return App ? App.fmtClock(sec * 1000) : String(sec);
  }

  function fmtMinutes(min) {
    if (min < 60) return min + 'm';
    var h = Math.floor(min / 60);
    var m = min % 60;
    return h + 'h ' + (m < 10 ? '0' + m : m) + 'm';
  }

  function peerHTML(peer, compact) {
    if (compact) {
      return '<div class="side-peer">' +
        '<div><div class="side-peer-name">' + esc(peer.name) + '</div>' +
        '<div class="side-peer-meta">' + esc(peer.subject) + '</div></div>' +
        '<div class="side-peer-time" data-peer-timer="' + esc(peer.name) + '">' + fmtTimer(peerSeconds(peer)) +
        '<small>' + STATUS_LABEL[peer.status] + '</small></div>' +
      '</div>';
    }
    return '<article class="peer">' +
      '<div class="peer-avatar">' + initials(peer.name) + '</div>' +
      '<div class="peer-main">' +
        '<div class="peer-name">' + esc(peer.name) + '</div>' +
        '<div class="peer-sub">' + esc(peer.subject) + '</div>' +
        '<span class="status-pill ' + STATUS_CLASS[peer.status] + '">' + STATUS_LABEL[peer.status] + '</span>' +
      '</div>' +
      '<div class="peer-timer" data-peer-timer="' + esc(peer.name) + '">' + fmtTimer(peerSeconds(peer)) + '</div>' +
    '</article>';
  }

  function renderRooms() {
    var tabs = document.getElementById('roomTabs');
    if (tabs) {
      tabs.innerHTML = ROOMS.map(function (r) {
        var studying = r.peers.filter(function (p) { return p.status !== 'break'; }).length;
        return '<button class="room-tab' + (r.id === state.roomId ? ' is-active' : '') + '" data-room="' + r.id + '" role="tab" aria-selected="' + (r.id === state.roomId) + '">' +
          '<strong>' + esc(r.name) + '</strong>' +
          '<small>' + esc(r.tag) + ' · ' + studying + ' active</small>' +
        '</button>';
      }).join('');
    }

    var room = activeRoom();
    var title = document.getElementById('roomTitle');
    if (title) title.textContent = room.name;
    var count = document.getElementById('roomCount');
    if (count) count.textContent = room.peers.filter(function (p) { return p.status !== 'break'; }).length + ' studying';
    var meta = document.getElementById('roomMeta');
    if (meta) meta.textContent = ROOMS.length + ' rooms live';

    var grid = document.getElementById('peerGrid');
    if (grid) grid.innerHTML = room.peers.map(function (p) { return peerHTML(p, false); }).join('');

    var side = document.getElementById('sidePeers');
    if (side) side.innerHTML = room.peers.slice(0, 4).map(function (p) { return peerHTML(p, true); }).join('');

    if (App) App.icons();
  }

  function renderBoard() {
    var stats = App ? App.logStats() : { todayMin: 0, weekMin: 0, streak: 0 };
    var me = {
      name: 'You', subject: App ? App.state.settings.subject : 'Your focus',
      today: stats.todayMin, week: Math.round((stats.weekMin / 60) * 10) / 10,
      streak: stats.streak, isMe: true
    };
    var rows = BOARD_USERS.map(function (u) { return Object.assign({}, u); });
    rows.push(me);
    var key = state.range === 'week' ? 'week' : 'today';
    rows.sort(function (a, b) { return b[key] - a[key]; });

    var head = '<div class="board-row board-head">' +
      '<span>#</span><span>Student</span><span class="board-num">Today</span>' +
      '<span class="board-num">Weekly</span><span class="board-streak">Streak</span><span></span>' +
    '</div>';

    var body = rows.map(function (u, i) {
      var action = u.isMe
        ? '<span class="board-rank">—</span>'
        : '<button class="nudge-btn" data-nudge="' + esc(u.name) + '"' + (nudged[u.name] ? ' disabled' : '') + '>' +
          (nudged[u.name] ? 'Sent' : 'Nudge') + '</button>';
      return '<div class="board-row' + (u.isMe ? ' is-me' : '') + '">' +
        '<span class="board-rank">' + (i + 1 < 10 ? '0' : '') + (i + 1) + '</span>' +
        '<span class="board-name">' + esc(u.name) + ' <span>· ' + esc(u.subject) + '</span></span>' +
        '<span class="board-num">' + fmtMinutes(u.today) + '</span>' +
        '<span class="board-num">' + u.week.toFixed(1) + 'h</span>' +
        '<span class="board-streak">' + u.streak + 'd</span>' +
        '<span class="board-act">' + action + '</span>' +
      '</div>';
    }).join('');

    var table = document.getElementById('boardTable');
    if (table) table.innerHTML = head + body;

    var foot = document.getElementById('boardFoot');
    if (foot) {
      foot.textContent = state.range === 'week'
        ? 'Ranked by the last 7 days of focused hours · you are logged from your own flights'
        : 'Ranked by focused minutes today · updated live';
    }

    var sideBoard = document.getElementById('sideBoard');
    if (sideBoard) {
      sideBoard.innerHTML = rows.slice(0, 5).map(function (u, i) {
        return '<div class="side-board-row' + (u.isMe ? ' is-me' : '') + '">' +
          '<span class="rank">' + (i + 1 < 10 ? '0' : '') + (i + 1) + '</span>' +
          '<span class="nm">' + esc(u.name) + '</span>' +
          '<span class="val">' + (state.range === 'week' ? u.week.toFixed(1) + 'h' : fmtMinutes(u.today)) + '</span>' +
        '</div>';
      }).join('');
    }
    var sideRange = document.getElementById('sideBoardRange');
    if (sideRange) sideRange.textContent = state.range === 'week' ? 'WEEKLY' : 'TODAY';
  }

  function updateTimers() {
    var room = activeRoom();
    var nodes = document.querySelectorAll('[data-peer-timer]');
    for (var i = 0; i < nodes.length; i++) {
      var name = nodes[i].getAttribute('data-peer-timer');
      for (var j = 0; j < room.peers.length; j++) {
        if (room.peers[j].name === name) {
          var sec = peerSeconds(room.peers[j]);
          var small = nodes[i].querySelector('small');
          nodes[i].textContent = fmtTimer(sec);
          if (small) nodes[i].appendChild(small);
          break;
        }
      }
    }
  }

  function bind() {
    var tabs = document.getElementById('roomTabs');
    if (tabs) {
      tabs.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-room]');
        if (!btn) return;
        state.roomId = btn.getAttribute('data-room');
        if (App) {
          App.state.settings.activeRoom = state.roomId;
          App.saveSettings();
        }
        renderRooms();
        renderBoard();
      });
    }

    var seg = document.getElementById('boardSeg');
    if (seg) {
      seg.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-board]');
        if (!btn) return;
        state.range = btn.getAttribute('data-board');
        Array.prototype.forEach.call(seg.querySelectorAll('button'), function (b) {
          b.classList.toggle('is-active', b === btn);
        });
        if (App) {
          App.state.settings.boardRange = state.range;
          App.saveSettings();
        }
        renderBoard();
      });
    }

    document.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-nudge]');
      if (!btn) return;
      var name = btn.getAttribute('data-nudge');
      if (nudged[name]) return;
      nudged[name] = true;
      btn.disabled = true;
      btn.textContent = 'Sent';
      var user = null;
      for (var i = 0; i < BOARD_USERS.length; i++) if (BOARD_USERS[i].name === name) user = BOARD_USERS[i];
      var behind = user ? Math.max(0, 300 - user.today) : 0;
      var clean = name.replace(/\.$/, '');
      if (App) {
        App.toast(behind > 0
          ? 'Nudge sent to ' + clean + '. They are ' + behind + ' min behind a 5h day.'
          : 'Nudge sent to ' + clean + '. They are already past a 5h day.', 'info');
      }
    });

    document.addEventListener('focus:log', function () { renderBoard(); });
    document.addEventListener('focus:subject', function () { renderBoard(); });
    document.addEventListener('focus:session', function () { renderBoard(); });
  }

  function flipStatuses() {
    var room = activeRoom();
    if (!room.peers.length) return;
    var idx = Math.floor(Math.random() * room.peers.length);
    var peer = room.peers[idx];
    if (peer.status === 'break') peer.status = 'flight';
    else if (peer.status === 'flight') peer.status = Math.random() < 0.35 ? 'break' : 'tutor';
    else peer.status = 'flight';
    renderRooms();
  }

  function refresh() {
    renderRooms();
    renderBoard();
  }

  function init() {
    App = window.App;
    if (!App) return;
    state.roomId = App.state.settings.activeRoom || 'jee';
    if (!ROOMS.some(function (r) { return r.id === state.roomId; })) state.roomId = ROOMS[0].id;
    state.range = App.state.settings.boardRange === 'week' ? 'week' : 'today';

    var seg = document.getElementById('boardSeg');
    if (seg) {
      Array.prototype.forEach.call(seg.querySelectorAll('button'), function (b) {
        b.classList.toggle('is-active', b.getAttribute('data-board') === state.range);
      });
    }

    bind();
    refresh();
    updateTimers();

    tickHandle = setInterval(function () {
      updateTimers();
      renderBoard();
    }, 30000);
    setInterval(updateTimers, 1000);
    statusHandle = setInterval(flipStatuses, 24000);
  }

  window.Rooms = {
    init: init,
    refresh: refresh,
    renderBoard: renderBoard
  };
})();
