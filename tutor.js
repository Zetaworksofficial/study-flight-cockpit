/* Focus Air — whiteboard tutor: BYOK Gemini, structured board protocol, narration, photo review. */
(function () {
  'use strict';

  var App = null;
  var MODELS = { primary: 'gemini-3.8-flash', fallback: 'gemini-3.5-flash-lite', compat: 'gemini-2.5-flash' };
  var API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models/';
  var LS_CHAT = 'focusair.chat';
  var LS_VOICE = 'focusair.voice';

  var MODES = {
    topic: 'Topic',
    homework: 'Homework',
    exam: 'Exam Prep'
  };

  var CHIPS = [
    'Makes sense, next step',
    'Explain it simpler',
    'Draw it differently',
    'Quiz me on this'
  ];

  var state = {
    mode: 'topic',
    messages: [],
    busy: false,
    activeModel: MODELS.primary,
    fallbackUsed: false,
    speaking: false,
    speakingIndex: null,
    recognition: null,
    listening: false,
    voice: { on: true, rate: 1 },
    work: { dataUrl: '', mime: 'image/jpeg' }
  };

  var els = {};
  var narrationTimers = [];
  var narrationStart = 0;

  // ---------------------------------------------------------------- helpers
  function $(id) { return document.getElementById(id); }
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function escapeHtml(v) { return App.escapeHtml(v); }

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) return fallback;
      var val = JSON.parse(raw);
      return val === null || val === undefined ? fallback : val;
    } catch (e) { return fallback; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* ignore */ }
  }

  function topicOf(subject) {
    var parts = String(subject || '').split('·');
    return (parts[parts.length - 1] || 'this topic').trim();
  }

  function keyPresent() { return !!App.getApiKey(); }
  function demoActive() { return App.state.settings.demo || !keyPresent(); }

  // --------------------------------------------------------------- markdown
  function katexHTML(tex, display) {
    if (window.katex && typeof window.katex.renderToString === 'function') {
      try {
        return window.katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: false });
      } catch (e) { /* fall through */ }
    }
    var delimit = display ? '$$' : '$';
    return '<span class="mono">' + escapeHtml(delimit + tex + delimit) + '</span>';
  }

  function inline(txt) {
    var s = txt;
    s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    return s;
  }

  function markdown(src) {
    var text = String(src == null ? '' : src);
    var maths = [];
    var codes = [];

    text = text.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g,
      function (m, block, bracket, paren, inlineTex) {
        var tex = block || bracket || paren || inlineTex || '';
        var display = !!(block || bracket);
        maths.push({ tex: tex, display: display });
        return '@@M' + (maths.length - 1) + '@@';
      });

    text = text.replace(/```[a-zA-Z]*\n?([\s\S]*?)```/g, function (m, code) {
      codes.push(code);
      return '@@C' + (codes.length - 1) + '@@';
    });

    text = escapeHtml(text);
    text = text.replace(/\r/g, '');
    var lines = text.split('\n');
    var out = [];
    var para = [];
    var listType = null;

    function flushPara() {
      if (para.length) {
        out.push('<p>' + inline(para.join(' ')) + '</p>');
        para = [];
      }
    }
    function closeList() {
      if (listType) {
        out.push('</' + listType + '>');
        listType = null;
      }
    }

    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) { flushPara(); closeList(); return; }
      var h = line.match(/^(#{1,4})\s+(.*)$/);
      if (h) {
        flushPara(); closeList();
        out.push('<h3>' + inline(h[2]) + '</h3>');
        return;
      }
      var ul = line.match(/^[-*]\s+(.*)$/);
      if (ul) {
        flushPara();
        if (listType !== 'ul') { closeList(); out.push('<ul>'); listType = 'ul'; }
        out.push('<li>' + inline(ul[1]) + '</li>');
        return;
      }
      var ol = line.match(/^\d+[.)]\s+(.*)$/);
      if (ol) {
        flushPara();
        if (listType !== 'ol') { closeList(); out.push('<ol>'); listType = 'ol'; }
        out.push('<li>' + inline(ol[1]) + '</li>');
        return;
      }
      if (/^[-*_]{3,}$/.test(line)) {
        flushPara(); closeList();
        out.push('<hr>');
        return;
      }
      closeList();
      para.push(line);
    });
    flushPara();
    closeList();

    var html = out.join('');
    html = html.replace(/@@M(\d+)@@/g, function (m, i) {
      var item = maths[Number(i)];
      if (!item) return '';
      return katexHTML(item.tex, item.display);
    });
    html = html.replace(/@@C(\d+)@@/g, function (m, i) {
      return '<pre><code>' + escapeHtml(codes[Number(i)] || '') + '</code></pre>';
    });
    return html;
  }

  function plainText(src) {
    return String(src == null ? '' : src)
      .replace(/```[\s\S]*?```/g, ' code block ')
      .replace(/\$\$[\s\S]+?\$\$/g, ' the formula ')
      .replace(/\$[^$]*?\$/g, ' the expression ')
      .replace(/[#*_`>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function words(s) {
    return String(s || '').split(/\s+/).filter(function (w) { return w.length; }).length;
  }

  // ---------------------------------------------------------------- prompts
  function boardContext() {
    var sum = window.Whiteboard ? Whiteboard.summary(16) : '';
    return sum ? '\nThe whiteboard already shows these blocks (do not redraw them; build forward):\n' + sum : '';
  }

  function schemaText() {
    return [
      'Return ONLY one JSON object. No code fences, no prose outside it:',
      '{',
      '  "spoken_explanation": "what you say out loud",',
      '  "board_actions": [ ... 2 to 4 blocks in teaching order ... ],',
      '  "checkpoint_prompt": "exactly one short question"',
      '}',
      'Board block types, exactly these shapes:',
      '{"type":"heading","text":"...","sub":"..."}',
      '{"type":"equation","tex":"LaTeX without delimiters","note":"why this step, one sentence"}',
      '{"type":"callout","tone":"info|warn|good","title":"...","text":"..."}',
      '{"type":"comparison_table","title":"...","columns":["..."],"rows":[["..."]]}',
      '{"type":"svg_diagram","title":"...","caption":"...","svg":{"axes":{"x":{"min":0,"max":6,"label":"time (s)"},"y":{"min":0,"max":40,"label":"rad/s"}},"items":[{"kind":"line","from":[0,40],"to":[6,0],"tone":"accent","label":"..."},{"kind":"point","at":[6,0],"label":"stops"}]}}',
      '{"type":"recap","points":["..."]}',
      '{"type":"quiz","questions":[{"q":"...","answer":"..."}]}',
      'Diagram rules: with axes, coordinates are data values. Without axes, coordinates run 0-100 with the origin at the top-left. Item kinds: line, arrow, curve with {"points":[[x,y],...]}, point, circle, rect, text. At most 12 items. Never ASCII art.'
    ].join('\n');
  }

  function materialDirective(opts) {
    if (!window.Materials || typeof window.Materials.hasActive !== 'function') return '';
    if (!window.Materials.hasActive()) return '';
    var action = '';
    if (opts.docAction === 'step') {
      action = ' The student pressed "Teach this document step-by-step", so open at the document\'s first section and draw a structured lesson in its own sequence.';
    } else if (opts.docAction === 'formulas') {
      action = ' The student pressed "Extract key formulas and exam traps", so put one formula per block with the exact trap beside it, then a compact comparison table.';
    } else if (opts.docAction === 'quiz') {
      action = ' The student pressed "Quiz me from these notes", so run an active-recall drill strictly from this material, one question at a time, and do not reveal the answers.';
    }
    return ' STUDENT UPLOAD: Teach directly from the student\'s uploaded study material first. ' +
      'Reference specific definitions, formulas, and questions from their document, break them down step-by-step on the whiteboard, ' +
      'and quiz them on the exact traps in their uploaded notes. ' +
      'If the material does not cover something, say so plainly instead of inventing content.' + action +
      '\n\n' + window.Materials.contextBlock() + '\n\n';
  }

  function systemPrompt(opts) {
    opts = opts || {};
    var subject = App.state.settings.subject;
    var base = [
      'You are the Focus Air whiteboard tutor: one patient human teacher beside one student.',
      'You speak, and a whiteboard draws each step as you talk. The student can interrupt at any moment.',
      'You are not a summariser. Never dump a textbook section or a wall of text.',
      'spoken_explanation: under 120 spoken words, conversational, no markdown, no headings, no emoji, no robotic filler. Say maths in words where the symbols would sound wrong aloud.',
      'Never answer your own checkpoint. Never reveal a final answer the student is supposed to produce in Homework mode.',
      'The tagged subject is: ' + subject + '. Keep every example inside it and use the student\'s own words for the topic.',
      'If the student is wrong, name the exact line or assumption that breaks and give a hint, not the full correction.'
    ].join(' ');

    var mode = '';
    if (state.mode === 'exam') {
      mode = ' Mode: EXAM PREP. The exam is tonight. Triage: high-yield relations, the shortest valid derivation, examiner marking language, and the two traps that cost marks. Rapid numbered steps, not prose. Include one comparison table of "do tonight / skip" when useful. End the lesson with a recap block and a 3-question active-recall quiz block once the core derivation is on the board.';
    } else if (state.mode === 'homework') {
      mode = ' Mode: HOMEWORK. Never hand over the final answer. Put the givens and one hint on the board, then stop and ask the student for exactly one next step. Validate their step, name the first error precisely, and give the smallest hint that unblocks them. If they demand the answer, refuse once and narrow the hint.';
    } else {
      mode = ' Mode: TOPIC FROM SCRATCH. Assume the student skipped class. Open with an everyday analogy and no formulas. Then name the technical term, connect it back to the analogy, and introduce one symbol at a time. Do not advance until they answer the checkpoint.';
    }

    var extra = '';
    if (opts.why) {
      extra = ' The student interrupted with "Wait, why?". Re-explain the current board step a different way: an analogy, tiny numbers, or a diagram. Do not move to a new topic. 2 to 3 board blocks.';
    }
    if (opts.work) {
      extra = ' The student supplied their own working (photo and/or typed lines). Diagnose it: identify the FIRST incorrect line, quote what they wrote, explain the exact slip, and draw the corrected line beside it. Then give one checkpoint that makes them redo that line. Use a warn callout for the break and a good callout for the fix.';
    }
    if (opts.opening) {
      extra = ' This is the opening turn. Put the lesson plan on the board: a heading, the core picture, and the first relation or diagram. Keep it to three blocks.';
    }
    return base + mode + extra + materialDirective(opts) + boardContext() + '\n\n' + schemaText();
  }

  // -------------------------------------------------------------- demo lessons
  var DEMO = {
    topic: [
      {
        spoken: 'Start with something you already know: a loaded bicycle wheel, spinning. Take your hand off and it keeps turning, just slower. The whole chapter asks one question in different clothes — what is changing, and how fast?',
        actions: [
          { type: 'heading', text: 'Rotational motion', sub: 'One question in disguise: what is changing, and how fast?' },
          { type: 'callout', tone: 'info', title: 'THE PICTURE', text: 'Nothing here moves in a straight line. Every point on the wheel travels round the axle, so "speed" has to mean how fast the angle turns.' },
          { type: 'equation', tex: '\\omega = \\frac{\\Delta\\theta}{\\Delta t}', note: 'Angular velocity is how fast the angle grows — not how big the angle is.' }
        ],
        checkpoint: 'As the wheel slows, what is changing: the angle itself, or the speed at which the angle grows?'
      },
      {
        spoken: 'Now the wheel is losing rate. That loss gets its own name: angular acceleration, alpha. In these problems alpha is constant, so one straight line on a graph describes the whole motion — and three relations do all the work.',
        actions: [
          { type: 'equation', tex: '\\alpha = \\frac{\\Delta\\omega}{\\Delta t}', note: 'Radians per second, per second. A negative alpha only means the spin is shrinking.' },
          {
            type: 'svg_diagram',
            title: 'Spin dying at a steady rate',
            caption: 'Constant alpha produces a straight line on an omega-time graph',
            svg: {
              axes: { x: { min: 0, max: 6, label: 'time (s)' }, y: { min: 0, max: 40, label: 'ω (rad/s)' } },
              items: [
                { kind: 'line', from: [0, 40], to: [6, 0], tone: 'accent', label: 'ω = 40 − 6.7t' },
                { kind: 'point', at: [0, 40], label: 'release' },
                { kind: 'point', at: [6, 0], label: 'stops' }
              ]
            }
          },
          { type: 'callout', tone: 'warn', title: 'SIGN TRAP', text: 'Slowing means alpha opposes omega. Keep the minus sign through the arithmetic and it takes care of itself.' }
        ],
        checkpoint: 'If it stopped in 12 seconds instead of 6, would alpha be larger or smaller in size, and why?'
      },
      {
        spoken: 'One relation finishes the problem, and it comes from the graph: the angle turned is the area under the omega-time line. A rectangle plus a triangle. Forty times six, minus half of forty times six — 120 radians, about nineteen full turns.',
        actions: [
          { type: 'equation', tex: '\\theta = \\omega_0 t + \\tfrac12 \\alpha t^2', note: 'Area under the omega-time line: rectangle omega-zero times t, plus triangle one half delta-omega times t.' },
          {
            type: 'svg_diagram',
            title: 'Angle is the area under the line',
            caption: 'Rectangle plus triangle equals 120 rad',
            svg: {
              axes: { x: { min: 0, max: 6, label: 'time (s)' }, y: { min: 0, max: 40, label: 'ω (rad/s)' } },
              items: [
                { kind: 'line', from: [0, 40], to: [6, 0], tone: 'accent' },
                { kind: 'line', from: [0, 20], to: [6, 20], tone: 'muted', dash: true, label: 'average 20' },
                { kind: 'point', at: [6, 0], label: 'stop' },
                { kind: 'point', at: [0, 40], label: 'start' }
              ]
            }
          },
          {
            type: 'comparison_table',
            title: 'Three relations, one condition',
            columns: ['Relation', 'Reach for it when'],
            rows: [
              ['ω = ω₀ + αt', 'time is known'],
              ['θ = ω₀t + ½αt²', 'you need the angle'],
              ['ω² = ω₀² + 2αθ', 'time is not given']
            ]
          },
          { type: 'recap', points: ['Omega is how fast the angle grows; alpha is how fast omega grows.', 'Constant alpha buys three kinematic relations.', 'The angle is the area under the omega-time line.'] },
          { type: 'quiz', questions: [
            { q: 'What is the unit of angular velocity?', answer: 'radians per second.' },
            { q: 'Omega and alpha are both negative. Is the wheel speeding up or slowing down?', answer: 'Speeding up: alpha points the same way as omega.' },
            { q: 'Which relation links angle to omega-zero, omega and t without alpha?', answer: 'theta = average omega times t, which is half of omega-zero plus omega, times t.' }
          ] }
        ],
        checkpoint: 'State the three relations from memory. I will correct only what is wrong.'
      }
    ],
    homework: [
      {
        spoken: 'Here is the problem, and the rules of this mode: I give one hint, you do the step, and I never hand over the final answer. A wheel turning at forty radians per second decelerates uniformly and stops in six seconds. Find the angular acceleration, then the angle turned.',
        actions: [
          { type: 'heading', text: 'Your problem', sub: 'A wheel at 40 rad/s stops uniformly in 6.0 s' },
          { type: 'callout', tone: 'info', title: 'HOW THIS MODE WORKS', text: 'One hint at a time. You produce each step. If you demand the answer I will refuse once and narrow the hint instead.' },
          { type: 'equation', tex: '\\omega_0 = 40\\ \\text{rad s}^{-1},\\quad \\omega = 0,\\quad t = 6.0\\ \\text{s}', note: 'Givens first, symbols and units. No formula yet.' }
        ],
        checkpoint: 'Which quantity is part (a) asking for, and which symbol does it use?'
      },
      {
        spoken: 'Hint one, and only one: pick the relation that contains exactly omega-zero, omega and time. That eliminates the two relations that carry angle or alpha not squared. Write it down before you substitute anything.',
        actions: [
          { type: 'callout', tone: 'info', title: 'HINT 1', text: 'Choose the constant-acceleration relation that contains exactly omega-zero, omega and t. Nothing else.' },
          { type: 'equation', tex: '\\omega = \\omega_0 + \\alpha t', note: 'The only relation that uses the three quantities you were given.' }
        ],
        checkpoint: 'Rearrange it yourself and tell me alpha with its unit. Do not skip the sign.'
      },
      {
        spoken: 'That checks out: alpha is minus 6.7 radians per second squared. The minus is not decoration, it is the statement that the wheel is slowing. Part (b) now: you need the angle, and you still have omega-zero, omega and t.',
        actions: [
          { type: 'equation', tex: '\\alpha = \\frac{0 - 40}{6.0} = -6.7\\ \\text{rad s}^{-2}', note: 'Your line. The sign survives because you subtracted in the order given.' },
          { type: 'callout', tone: 'good', title: 'THAT CHECKS OUT', text: 'Correct value, correct unit, correct sign. Method mark and accuracy mark both earned.' },
          { type: 'callout', tone: 'info', title: 'NEXT STEP', text: 'Two routes work from here. Pick the one that uses only quantities you already know, then substitute without arithmetic shortcuts.' }
        ],
        checkpoint: 'Which relation gives the angle from omega-zero, omega and t alone?'
      }
    ],
    exam: [
      {
        spoken: 'Tonight we do not revise the chapter, we triage it. Three moves carry almost every mark on rotational kinematics: the relation, the substitution with its sign, and the unit. Everything else can wait until morning.',
        actions: [
          { type: 'heading', text: 'Tonight\'s triage', sub: 'Two hours, three marks-heavy moves' },
          {
            type: 'comparison_table',
            title: 'What earns marks tonight',
            columns: ['Do tonight', 'Skip until morning'],
            rows: [
              ['Constant-alpha relations', 'History of the derivation'],
              ['Sign convention when slowing', 'Long integration questions'],
              ['Units and revolutions conversion', 'Multi-body torque systems']
            ]
          },
          { type: 'callout', tone: 'warn', title: 'EXAMINER TELLS', text: 'A visible substitution earns the method mark even when the final number is wrong. A bare answer earns nothing if the number slips.' }
        ],
        checkpoint: 'Which of those three moves is worth your next twenty minutes, and why?'
      },
      {
        spoken: 'The four-line derivation that scores full marks. State the relation, list the knowns with units, substitute keeping the sign, then give the result with a unit. Nothing else. Markers reward the visible substitution, not mental arithmetic.',
        actions: [
          { type: 'equation', tex: '\\omega = \\omega_0 + \\alpha t \\;\\Rightarrow\\; 0 = 40 + 6\\alpha \\;\\Rightarrow\\; \\alpha = -6.7\\ \\text{rad s}^{-2}', note: 'One relation, one substitution, one signed result. This is the whole answer.' },
          { type: 'equation', tex: '\\theta = \\omega_0 t + \\tfrac12 \\alpha t^2 = 240 - 120 = 120\\ \\text{rad}', note: 'The angle relation, substituted in the same style. 120 rad is about 19 turns.' },
          { type: 'callout', tone: 'warn', title: 'TWO TRAPS', text: 'Degrees mixed into radians, and a dropped minus on alpha. Both turn a correct method into a wrong final line.' }
        ],
        checkpoint: 'In the four-line layout, which line still earns a mark when your final number is wrong?'
      },
      {
        spoken: 'Last pass. Three recall questions, no notes. If any of them stalls, that is the one thing you revise before sleeping.',
        actions: [
          { type: 'recap', points: ['Write the relation, then the substitution, then the signed result.', 'Alpha opposite omega means slowing, never reversing.', 'Convert revolutions to radians before substituting.'] },
          { type: 'quiz', questions: [
            { q: 'A wheel slows from 60 to 20 rad/s in 4 s. Find alpha.', answer: 'Minus 10 radians per second squared.' },
            { q: 'How many radians are in 3 revolutions?', answer: 'Six pi, about 18.8 radians.' },
            { q: 'Which relation avoids time entirely?', answer: 'Omega squared equals omega-zero squared plus 2 alpha theta.' }
          ] },
          { type: 'callout', tone: 'good', title: 'RECAP SAVED', text: 'This recap is stored in your lesson notes. Copy it from the board if you want it in your own notes app.' }
        ],
        checkpoint: 'Start with question one. Give me alpha and the line you used.'
      }
    ]
  };

  function demoWorkReply() {
    return {
      spoken: 'I can see the slip, and it is a single line. You substituted correctly, then dropped the minus when you divided. Because the wheel is slowing, alpha has to come out negative. Everything after that line inherits the error.',
      actions: [
        { type: 'heading', text: 'Line 2 is where it breaks', sub: 'The substitution is right; the division is not' },
        { type: 'callout', tone: 'warn', title: 'THE BREAK', text: 'You wrote 0 = 40 + 6a, then reported a as positive 6.7. Dividing by six keeps the sign: a = minus 40 over 6.' },
        { type: 'equation', tex: '0 = 40 + 6a \\;\\Rightarrow\\; a = -\\frac{40}{6} = -6.7\\ \\text{rad s}^{-2}', note: 'Carry the sign through the division, not just through the substitution.' },
        { type: 'callout', tone: 'good', title: 'WHAT TO FIX', text: 'Write the sign on the same line as the division, then ask whether a negative alpha matches "slowing". It does.' }
      ],
      checkpoint: 'Redo that one line with the sign visible, and tell me what the negative value means physically.'
    };
  }

  function demoWhy() {
    return {
      spoken: 'Different way to see it. Forget symbols for a second: a wheel slowing down is a car braking. The speedometer falls steadily, so a graph of speed against time is a straight downhill line. Alpha is just the steepness of that line.',
      actions: [
        { type: 'callout', tone: 'info', title: 'ANOTHER WAY TO SEE IT', text: 'Steepness, not speed. A steep downhill line means alpha is large in size; a shallow one means it is small.' },
        {
          type: 'svg_diagram',
          title: 'Same drop, two different brakes',
          caption: 'Steeper line = larger alpha',
          svg: {
            axes: { x: { min: 0, max: 6, label: 'time (s)' }, y: { min: 0, max: 40, label: 'ω (rad/s)' } },
            items: [
              { kind: 'line', from: [0, 40], to: [6, 0], tone: 'accent', label: 'stops in 6 s' },
              { kind: 'line', from: [0, 40], to: [6, 20], tone: 'muted', dash: true, label: 'gentler brake' }
            ]
          }
        }
      ],
      checkpoint: 'Which line has the larger alpha in size: the one that reaches zero, or the gentler one?'
    };
  }

  function demoQuizReply() {
    return {
      spoken: 'Three quick ones, no notes. Answer out loud before you look at the board.',
      actions: [
        { type: 'quiz', questions: [
          { q: 'What does a negative alpha mean?', answer: 'The spin rate is decreasing; it does not mean the wheel turns backwards.' },
          { q: 'Which relation needs no time?', answer: 'Omega squared equals omega-zero squared plus 2 alpha theta.' },
          { q: 'One revolution in radians?', answer: 'Two pi, about 6.28 radians.' }
        ] }
      ],
      checkpoint: 'Start with the first one.'
    };
  }

  function demoTurn(opts) {
    opts = opts || {};
    if (opts.work) return demoWorkReply();
    if (opts.why) return demoWhy();
    var turns = state.messages.filter(function (m) { return m.role === 'assistant' && !m.error; }).length;
    if (opts.quiz) return demoQuizReply();
    var list = DEMO[state.mode] || DEMO.topic;
    return list[(turns - 1) % list.length];
  }

  function demoGreeting(mode, subject) {
    var note = '**Offline preview.** This is a fixed sample lesson; save a Gemini key and I will teach ' +
      topicOf(subject) + ' from your own material.';
    if (mode === 'exam') {
      return note + '\n\nExam-crunch sample. Rotational kinematics carries a fixed block of marks, and the same three moves earn nearly all of them.\n\nPress **Begin lesson** and I will put tonight on the whiteboard as a triage plan.';
    }
    if (mode === 'homework') {
      return note + '\n\nHomework sample. One hint at a time, and the board never shows the final answer.\n\nPress **Begin lesson** and I will set the problem and stop at your first step.';
    }
    return note + '\n\nTopic sample. We build rotational motion from zero: analogy first, then one symbol at a time, one board block at a time.\n\nPress **Begin lesson** to start drawing.';
  }

  // -------------------------------------------------------------- gemini api
  function callModel(model, contents, system, key, opts) {
    opts = opts || {};
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 75000);
    var body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: contents,
      generationConfig: {
        temperature: opts.work ? 0.4 : 0.75,
        topP: 0.95,
        maxOutputTokens: 2048
      }
    };
    if (opts.json !== false) body.generationConfig.responseMimeType = 'application/json';

    return fetch(API_BASE + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(key), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal
    }).then(function (res) {
      clearTimeout(timer);
      if (!res.ok) {
        var err = new Error('HTTP ' + res.status);
        err.status = res.status;
        return res.text().then(function (detail) {
          err.detail = detail;
          throw err;
        }).catch(function (inner) {
          if (inner && inner.status) throw inner;
          throw err;
        });
      }
      return res.json();
    }).then(function (data) {
      if (data && data.promptFeedback && data.promptFeedback.blockReason) {
        throw new Error('Request blocked: ' + data.promptFeedback.blockReason);
      }
      var candidate = data && data.candidates && data.candidates[0];
      var parts = candidate && candidate.content && candidate.content.parts;
      var text = (parts || []).map(function (p) { return p.text || ''; }).join('').trim();
      if (!text) throw new Error('The model returned an empty reply.');
      return text;
    }).catch(function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  function isRetryable(status) {
    return status === 429 || status === 503 || status === 404 || status === 500;
  }

  function messageFor(err) {
    if (!err) return 'Unknown error.';
    if (err.name === 'AbortError') return 'Request timed out after 75 seconds.';
    if (err.status === 400) return 'Google rejected the request (HTTP 400). Check the key and that image uploads are under 4 MB.';
    if (err.status === 401 || err.status === 403) return 'That key is not authorised for the Generative Language API (HTTP ' + err.status + ').';
    if (err.status === 404) return 'That model is not available on this key (HTTP 404).';
    if (err.status === 429) return 'Free-tier rate limit hit (HTTP 429) on both models.';
    if (err.status === 503) return 'Gemini is overloaded (HTTP 503) on both models.';
    return err.message || 'Network error.';
  }

  function generate(contents, opts) {
    opts = opts || {};
    var key = App.getApiKey();
    var system = systemPrompt(opts);

    if (demoActive()) {
      return new Promise(function (resolve) {
        setTimeout(function () {
          resolve({ lesson: demoTurn(opts), model: 'offline preview', demo: true });
        }, 640);
      });
    }

    function attempt(model) {
      return callModel(model, contents, system, key, opts).then(function (text) {
        state.activeModel = model;
        state.fallbackUsed = model !== MODELS.primary;
        updateBadges();
        return { lesson: parseLesson(text), model: model, fallback: model !== MODELS.primary, raw: text };
      });
    }

    return attempt(MODELS.primary).catch(function (err) {
      if (!isRetryable(err.status)) throw err;
      return attempt(MODELS.fallback).catch(function (err2) {
        // Both configured IDs missing upstream: retry once against a current model.
        if (err.status === 404 && err2.status === 404) return attempt(MODELS.compat);
        throw err2;
      });
    });
  }

  function parseLesson(text) {
    var raw = String(text || '').trim();
    var cleaned = raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    var start = cleaned.indexOf('{');
    var end = cleaned.lastIndexOf('}');
    var obj = null;
    if (start !== -1 && end > start) {
      var slice = cleaned.slice(start, end + 1);
      try { obj = JSON.parse(slice); } catch (e) { obj = null; }
    }
    if (!obj) {
      return {
        spoken: raw,
        actions: [],
        checkpoint: '',
        proseFallback: true
      };
    }
    var actions = Array.isArray(obj.board_actions) ? obj.board_actions : (Array.isArray(obj.boardActions) ? obj.boardActions : []);
    actions = actions.filter(function (a) { return a && typeof a === 'object' && (a.type || a.kind); }).slice(0, 6);
    return {
      spoken: String(obj.spoken_explanation || obj.spoken || obj.explanation || '').trim(),
      actions: actions,
      checkpoint: String(obj.checkpoint_prompt || obj.checkpoint || '').trim()
    };
  }

  function testConnection(key) {
    var contents = [{ role: 'user', parts: [{ text: 'Reply with the single word: ready' }] }];
    var system = 'You are a connection test. Answer with one word.';
    var opts = { json: false };
    return callModel(MODELS.primary, contents, system, key, opts).then(function (text) {
      return { ok: true, model: MODELS.primary, message: 'Connected with ' + MODELS.primary + ' · "' + text.slice(0, 32) + '"' };
    }).catch(function (err) {
      if (!isRetryable(err.status)) return { ok: false, message: messageFor(err) };
      return callModel(MODELS.fallback, contents, system, key, opts).then(function (text) {
        state.activeModel = MODELS.fallback;
        state.fallbackUsed = true;
        return { ok: true, model: MODELS.fallback, message: 'Primary unavailable (' + err.status + '). Fallback ' + MODELS.fallback + ' connected · "' + text.slice(0, 24) + '"' };
      }).catch(function (err2) {
        if (err.status === 404 && err2.status === 404) {
          return callModel(MODELS.compat, contents, system, key, opts).then(function () {
            return { ok: true, model: MODELS.compat, message: 'Configured IDs are not on this key. Connected with ' + MODELS.compat + '.' };
          }).catch(function (err3) {
            return { ok: false, message: messageFor(err3) };
          });
        }
        return { ok: false, message: messageFor(err2) };
      });
    });
  }

  // -------------------------------------------------------------- chat render
  function chipsHTML() {
    return '<div class="chips-row">' + CHIPS.map(function (chip) {
      return '<button class="action-chip" data-chip="' + escapeHtml(chip) + '">' + escapeHtml(chip) + '</button>';
    }).join('') + '</div>';
  }

  function messageHTML(msg, index, isLast) {
    var isUser = msg.role === 'user';
    var metaLabel = isUser ? 'You' : (msg.model === 'offline preview' ? 'Tutor · offline preview' : 'Tutor');
    var checkpoint = !isUser && msg.checkpoint
      ? '<div class="checkpoint-box"><span class="mono">CHECKPOINT</span><p>' + markdown(msg.checkpoint) + '</p></div>'
      : '';
    var chips = (!isUser && isLast && !state.busy) ? chipsHTML() : '';
    return '<div class="msg' + (isUser ? ' msg-user' : '') + (msg.error ? ' msg-error' : '') + '" data-index="' + index + '">' +
      '<div class="msg-avatar">' + (isUser ? 'YOU' : 'FA') + '</div>' +
      '<div class="msg-main">' +
        '<div class="msg-role"><span>' + metaLabel + (msg.fallback ? ' · fallback model' : '') + '</span>' +
          (isUser ? '' : '<span class="msg-tools"><button class="icon-btn" data-speak="' + index + '" title="Read aloud" aria-label="Read aloud"><i data-lucide="volume-2"></i></button></span>') +
        '</div>' +
        '<div class="msg-body">' + markdown(msg.text) + '</div>' +
        checkpoint + chips +
      '</div>' +
    '</div>';
  }

  function renderChat() {
    if (!els.chat) return;
    var lastAssistant = -1;
    state.messages.forEach(function (m, i) { if (m.role === 'assistant' && !m.error) lastAssistant = i; });
    var html = state.messages.map(function (m, i) {
      return messageHTML(m, i, i === lastAssistant);
    }).join('');
    if (state.busy) {
      html += '<div class="msg"><div class="msg-avatar">FA</div><div class="msg-main">' +
        '<div class="msg-role"><span>Tutor</span><span class="mono">' + (demoActive() ? 'offline preview' : state.activeModel) + '</span></div>' +
        '<div class="typing"><span></span><span></span><span></span></div>' +
        (demoActive() ? '' : '<p class="typing-note mono">Planning the next board step</p>') +
        '</div></div>';
    }
    els.chat.innerHTML = html;
    App.icons();
    els.chat.scrollTop = els.chat.scrollHeight;
  }

  function updateBadges() {
    var demo = demoActive();
    if (els.modelBadge) {
      els.modelBadge.textContent = demo
        ? 'offline preview'
        : state.activeModel + (state.fallbackUsed ? ' · fallback' : '');
    }
    if (els.connState) els.connState.textContent = demo ? 'Demo offline' : 'Gemini connected';
    if (els.keyCard) els.keyCard.hidden = keyPresent();
    if (els.keyCardStatus) {
      els.keyCardStatus.textContent = keyPresent()
        ? (App.state.settings.demo ? 'Key saved · offline preview is on.' : 'Key saved in this browser.')
        : 'No key saved — demo mode active.';
    }
    if (els.demoToggle) {
      els.demoToggle.classList.toggle('is-on', demo);
      els.demoToggle.title = demo ? 'Offline preview on — click to use Gemini' : 'Gemini live — click for offline preview';
    }
  }

  function setHintCheckpoint(text) {
    if (!els.input) return;
    var hint = String(text || '').replace(/[*_`$]/g, '').trim();
    els.input.placeholder = hint ? 'Answer the checkpoint…' : 'Ask a doubt, or answer the checkpoint…';
  }

  // ------------------------------------------------------------------ speech
  function speechAvailable() {
    return 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
  }

  function clearNarration() {
    narrationTimers.forEach(function (t) { clearTimeout(t); });
    narrationTimers = [];
    if (window.speechSynthesis) window.speechSynthesis.cancel();
    state.speaking = false;
    if (els.voiceToggle) els.voiceToggle.classList.remove('is-speaking');
  }

  function narrate(text, cards) {
    clearNarration();
    var list = Array.isArray(cards) ? cards.filter(Boolean) : [];
    var voice = state.voice;
    var n = list.length;

    if (!voice.on || !speechAvailable()) {
      list.forEach(function (card, i) {
        narrationTimers.push(setTimeout(function () { Whiteboard.revealCard(card); }, 220 + i * 320));
      });
      if (!n) Whiteboard.revealAll();
      return;
    }

    var duration = clamp((words(text) / (2.4 * voice.rate)) * 1000, 2800, 28000);
    narrationStart = Date.now();

    list.forEach(function (card, i) {
      var at = n <= 1 ? 260 : Math.min(duration * 0.8, 420 + (i / n) * duration * 0.78);
      narrationTimers.push(setTimeout(function () { Whiteboard.revealCard(card); }, at));
    });

    var utter = new SpeechSynthesisUtterance(plainText(text));
    utter.rate = voice.rate;
    utter.pitch = 1;
    utter.lang = 'en-US';
    utter.onstart = function () {
      state.speaking = true;
      if (els.voiceToggle) els.voiceToggle.classList.add('is-speaking');
      Whiteboard.setStatus('NARRATING · ' + n + ' BLOCKS');
    };
    utter.onend = function () {
      // Headless and voice-less browsers can fire on end instantly; keep the staged reveal.
      if (Date.now() - narrationStart < 1200) return;
      state.speaking = false;
      if (els.voiceToggle) els.voiceToggle.classList.remove('is-speaking');
      Whiteboard.revealAll();
      Whiteboard.focusLast();
    };
    utter.onerror = function () {
      state.speaking = false;
      if (els.voiceToggle) els.voiceToggle.classList.remove('is-speaking');
      Whiteboard.revealAll();
    };
    try { window.speechSynthesis.speak(utter); } catch (e) { /* ignore */ }

    narrationTimers.push(setTimeout(function () {
      Whiteboard.revealAll();
      Whiteboard.focusLast();
      if (els.voiceToggle) els.voiceToggle.classList.remove('is-speaking');
    }, duration + 1600));
  }

  function toggleSpeak(index, btn) {
    if (!speechAvailable()) {
      App.toast('Read aloud is not available in this browser.', 'warn');
      return;
    }
    var msg = state.messages[index];
    if (!msg) return;
    if (state.speakingIndex === index) {
      window.speechSynthesis.cancel();
      state.speakingIndex = null;
      if (btn) btn.classList.remove('is-on');
      return;
    }
    window.speechSynthesis.cancel();
    var utter = new SpeechSynthesisUtterance(plainText((msg.text || '') + ' ' + (msg.checkpoint || '')));
    utter.rate = state.voice.rate;
    utter.pitch = 1;
    utter.lang = 'en-US';
    utter.onend = function () {
      state.speakingIndex = null;
      if (btn) btn.classList.remove('is-on');
    };
    utter.onerror = function () {
      state.speakingIndex = null;
      if (btn) btn.classList.remove('is-on');
    };
    state.speakingIndex = index;
    if (btn) btn.classList.add('is-on');
    window.speechSynthesis.speak(utter);
  }

  function setupMic() {
    var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      if (els.micBtn) els.micBtn.title = 'Speech recognition is not available in this browser';
      return;
    }
    var rec = new Recognition();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.continuous = false;

    rec.onstart = function () {
      state.listening = true;
      if (els.micBtn) els.micBtn.classList.add('is-listening');
    };
    rec.onend = function () {
      state.listening = false;
      if (els.micBtn) els.micBtn.classList.remove('is-listening');
    };
    rec.onerror = function (event) {
      state.listening = false;
      if (els.micBtn) els.micBtn.classList.remove('is-listening');
      if (event.error === 'not-allowed') App.toast('Microphone permission was denied.', 'warn');
      else if (event.error !== 'no-speech') App.toast('Dictation error: ' + event.error, 'warn');
    };
    rec.onresult = function (event) {
      var transcript = '';
      for (var i = event.resultIndex; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript;
      }
      if (els.input) els.input.value = transcript.trim();
      var final = event.results[event.results.length - 1];
      if (final && final.isFinal && transcript.trim()) runTurn(transcript.trim());
    };
    state.recognition = rec;
  }

  function toggleMic() {
    if (!state.recognition) {
      App.toast('This browser has no speech recognition. Type instead.', 'warn');
      return;
    }
    if (state.listening) {
      state.recognition.stop();
      return;
    }
    if (state.busy) {
      App.toast('Wait for the tutor to finish this turn.', 'warn');
      return;
    }
    try { state.recognition.start(); } catch (e) { /* already started */ }
  }

  // ------------------------------------------------------------------ turns
  function buildContents(image) {
    var out = [];
    var mats = window.Materials && typeof window.Materials.images === 'function' ? window.Materials.images() : [];
    var lastMsg = state.messages[state.messages.length - 1];
    state.messages.slice(-16).forEach(function (m) {
      if (m.error) return;
      var role = m.role === 'user' ? 'user' : 'model';
      var text = m.text || '';
      var isLast = m === lastMsg && role === 'user';
      if (!text && !image && !(isLast && mats.length)) return;
      var parts = [];
      if (text) parts.push({ text: text });
      if (isLast) {
        if (image) parts.push({ inlineData: { mimeType: image.mime, data: image.data } });
        mats.forEach(function (img) {
          parts.push({ inlineData: { mimeType: img.mime, data: img.data } });
        });
      }
      if (parts.length) out.push({ role: role, parts: parts });
    });
    // Gemini requires the conversation to open with the student, not the greeting.
    while (out.length && out[0].role !== 'user') out.shift();
    return out;
  }

  function persistChat() {
    try {
      var trimmed = state.messages.slice(-40).map(function (m) {
        return {
          role: m.role,
          text: m.text,
          checkpoint: m.checkpoint || '',
          at: m.at,
          model: m.model,
          fallback: !!m.fallback,
          error: !!m.error,
          kind: m.kind || ''
        };
      });
      localStorage.setItem(LS_CHAT, JSON.stringify({ mode: state.mode, messages: trimmed }));
    } catch (e) { /* ignore */ }
  }

  function pushAssistant(lesson, meta) {
    var assistant = {
      role: 'assistant',
      text: lesson.spoken || (lesson.proseFallback ? '' : ''),
      checkpoint: lesson.checkpoint || '',
      at: Date.now(),
      model: meta.model,
      fallback: !!meta.fallback,
      groupId: ''
    };
    if (!assistant.text && assistant.checkpoint) assistant.text = lesson.checkpoint;
    state.messages.push(assistant);

    var actions = lesson.actions || [];
    if (actions.length) {
      var group = {
        id: 'g-' + Date.now().toString(36) + '-' + Math.floor(Math.random() * 999),
        at: Date.now(),
        mode: state.mode,
        spoken: lesson.spoken || '',
        actions: actions
      };
      assistant.groupId = group.id;
      var cards = Whiteboard.stageGroup(group);
      narrate(lesson.spoken || lesson.checkpoint || '', cards);
    } else {
      Whiteboard.setStatus('BOARD READY');
    }
    persistChat();
    renderChat();
    setHintCheckpoint(lesson.checkpoint);
    if (meta.fallback) App.toast('Primary model rate-limited. Answered with ' + MODELS.fallback + '.', 'info');
  }

  function runTurn(text, opts) {
    opts = opts || {};
    var value = String(text || '').trim();
    if (state.busy) return;
    if (!value && !opts.image) return;
    if (!value) value = 'I have attached a photo of my working.';
    if (demoActive() && window.Materials && typeof window.Materials.hasActive === 'function' && window.Materials.hasActive()) {
      App.toast('Offline preview ignores uploaded files. Save a Gemini key to teach from them.', 'warn');
    }

    if (els.input) {
      els.input.value = '';
      els.input.style.height = 'auto';
    }

    state.messages.push({ role: 'user', text: value, at: Date.now(), kind: opts.kind || '' });
    state.busy = true;
    persistChat();
    renderChat();

    var contents = buildContents(opts.image);
    if (!contents.length) {
      contents = [{ role: 'user', parts: [{ text: value }] }];
    }

    generate(contents, opts).then(function (result) {
      state.busy = false;
      pushAssistant(result.lesson, result);
    }).catch(function (err) {
      state.busy = false;
      state.messages.push({
        role: 'assistant',
        text: '**Connection problem.** ' + messageFor(err) + '\n\nUse the API key button in the top bar to fix the key, or switch on the offline preview to keep working.',
        checkpoint: 'Do you want to retry once the key is saved?',
        at: Date.now(),
        model: demoActive() ? 'offline preview' : state.activeModel,
        error: true
      });
      persistChat();
      renderChat();
      App.toast(messageFor(err), 'warn');
    });
  }

  function beginLesson() {
    if (state.busy) return;
    var topic = topicOf(App.state.settings.subject);
    var opener = 'Start the lesson on ' + topic + ' from the very beginning.';
    if (state.mode === 'homework') opener = 'I have homework on ' + topic + '. Set me one problem and give one hint at a time.';
    if (state.mode === 'exam') opener = 'My exam is tonight. Triage ' + topic + ' into what I must know, in mark order.';
    runTurn(opener, { opening: true });
  }

  function askWhy() {
    if (state.busy) {
      App.toast('Let this turn finish first.', 'warn');
      return;
    }
    var live = Whiteboard.activeSummary();
    if (!live) {
      var last = null;
      for (var i = state.messages.length - 1; i >= 0; i--) {
        if (state.messages[i].role === 'assistant') { last = state.messages[i]; break; }
      }
      if (!last) {
        App.toast('Nothing on the board yet. Begin the lesson first.', 'warn');
        return;
      }
      live = last.text;
    }
    if (window.speechSynthesis) window.speechSynthesis.pause();
    runTurn('Wait, why? Explain this step again, a different way: ' + String(live).slice(0, 240), { why: true });
  }

  function newSession(silent) {
    clearNarration();
    state.busy = false;
    state.messages = [{
      role: 'assistant',
      text: demoGreeting(state.mode, App.state.settings.subject),
      at: Date.now(),
      model: demoActive() ? 'offline preview' : state.activeModel
    }];
    if (window.Whiteboard) Whiteboard.clear();
    persistChat();
    renderChat();
    updateBadges();
    setHintCheckpoint('');
    if (!silent) App.toast('New lesson. Clean board, same subject tag.', 'info');
  }

  // ------------------------------------------------------------- check work
  function openWork() {
    if (!els.workOverlay) return;
    els.workOverlay.hidden = false;
    if (els.workStatus) {
      els.workStatus.textContent = state.work.dataUrl
        ? 'Photo attached.'
        : 'Nothing attached yet.';
    }
    App.icons();
  }

  function closeWork() {
    if (els.workOverlay) els.workOverlay.hidden = true;
  }

  function downscaleImage(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Could not read that file.')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('That file is not a readable image.')); };
        img.onload = function () {
          var max = 1100;
          var scale = Math.min(1, max / Math.max(img.width, img.height));
          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(img.width * scale));
          canvas.height = Math.max(1, Math.round(img.height * scale));
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          var dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          resolve({ dataUrl: dataUrl, mime: 'image/jpeg' });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function attachWorkFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      App.toast('Attach a JPG or PNG photo.', 'warn');
      return;
    }
    if (els.workStatus) els.workStatus.textContent = 'Preparing the photo…';
    downscaleImage(file).then(function (res) {
      state.work = res;
      if (els.workPreview) {
        els.workPreview.src = res.dataUrl;
        els.workPreview.hidden = false;
      }
      if (els.workDropLabel) els.workDropLabel.textContent = 'Photo attached · choose another';
      if (els.workStatus) els.workStatus.textContent = 'Photo ready · about ' + Math.round(res.dataUrl.length * 0.75 / 1024) + ' KB';
    }).catch(function (err) {
      if (els.workStatus) els.workStatus.textContent = err.message;
    });
  }

  function submitWork() {
    var typed = els.workText ? els.workText.value.trim() : '';
    var image = state.work.dataUrl
      ? { mime: state.work.mime, data: String(state.work.dataUrl).split(',')[1] || '' }
      : null;
    if (!typed && !image) {
      if (els.workStatus) els.workStatus.textContent = 'Attach a photo or paste your lines first.';
      return;
    }
    closeWork();
    if (els.workText) els.workText.value = '';
    if (els.workPreview) { els.workPreview.hidden = true; els.workPreview.removeAttribute('src'); }
    if (els.workDropLabel) els.workDropLabel.textContent = 'Choose a photo of your handwritten work';
    state.work = { dataUrl: '', mime: 'image/jpeg' };
    if (els.workStatus) els.workStatus.textContent = 'Nothing attached yet.';

    var text = 'Check my working. ' + (typed ? 'My lines:\n' + typed : 'The photo is attached.');
    runTurn(text, { work: true, image: image, kind: 'work' });
  }

  // -------------------------------------------------------------------- init
  function bindEvents() {
    if (els.sendBtn) els.sendBtn.addEventListener('click', function () { runTurn(els.input ? els.input.value : ''); });
    if (els.input) {
      els.input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          runTurn(els.input.value);
        }
      });
      els.input.addEventListener('input', function () {
        els.input.style.height = 'auto';
        els.input.style.height = Math.min(132, els.input.scrollHeight) + 'px';
      });
    }
    if (els.micBtn) els.micBtn.addEventListener('click', toggleMic);
    if (els.newSessionBtn) els.newSessionBtn.addEventListener('click', function () { newSession(false); });
    if (els.beginBtn) els.beginBtn.addEventListener('click', beginLesson);
    if (els.waitWhy) els.waitWhy.addEventListener('click', askWhy);

    if (els.demoToggle) {
      els.demoToggle.addEventListener('click', function () {
        if (!keyPresent() && !App.state.settings.demo) {
          App.toast('Save a Gemini key first, or keep the offline preview on.', 'warn');
          if (els.keyCard) els.keyCard.hidden = false;
          return;
        }
        App.state.settings.demo = !App.state.settings.demo;
        App.saveSettings();
        updateBadges();
        renderChat();
        App.toast(App.state.settings.demo ? 'Offline preview on. Replies are scripted.' : 'Gemini live. Replies come from the API.', 'info');
      });
    }

    if (els.chat) {
      els.chat.addEventListener('click', function (e) {
        var chip = e.target.closest('[data-chip]');
        if (chip) {
          runTurn(chip.getAttribute('data-chip'), { quiz: /quiz/i.test(chip.getAttribute('data-chip') || '') });
          return;
        }
        var speak = e.target.closest('[data-speak]');
        if (speak) toggleSpeak(Number(speak.getAttribute('data-speak')), speak);
      });
    }

    if (els.modeTabs) {
      els.modeTabs.addEventListener('click', function (e) {
        var tab = e.target.closest('[data-mode]');
        if (!tab) return;
        var mode = tab.getAttribute('data-mode');
        if (mode === state.mode) return;
        state.mode = mode;
        Array.prototype.forEach.call(els.modeTabs.querySelectorAll('[data-mode]'), function (t) {
          var on = t === tab;
          t.classList.toggle('is-active', on);
          t.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        newSession(true);
        App.toast('Mode: ' + (App.MODES[mode] || MODES[mode]) + '. New lesson on a clean board.', 'info');
      });
    }

    // narration controls
    if (els.voiceToggle) {
      els.voiceToggle.addEventListener('click', function () {
        state.voice.on = !state.voice.on;
        saveVoice();
        if (!state.voice.on) {
          clearNarration();
          Whiteboard.revealAll();
          App.toast('Narration muted. Steps still draw on the board.', 'info');
        } else {
          App.toast('Narration on.', 'info');
        }
      });
    }
    if (els.voiceRate) {
      els.voiceRate.addEventListener('click', function () {
        var rates = [1, 1.25, 1.5];
        var next = rates[(rates.indexOf(state.voice.rate) + 1) % rates.length];
        state.voice.rate = next;
        saveVoice();
        App.toast('Narration speed ' + next.toFixed(2) + 'x', 'info');
      });
    }

    // check my working
    Array.prototype.forEach.call(document.querySelectorAll('[data-check-work]'), function (btn) {
      btn.addEventListener('click', openWork);
    });
    if (els.workClose) els.workClose.addEventListener('click', closeWork);
    if (els.workCancel) els.workCancel.addEventListener('click', closeWork);
    if (els.workDrop) els.workDrop.addEventListener('click', function () { if (els.workFile) els.workFile.click(); });
    if (els.workFile) {
      els.workFile.addEventListener('change', function () {
        attachWorkFile(els.workFile.files && els.workFile.files[0]);
      });
    }
    if (els.workOverlay) {
      els.workOverlay.addEventListener('click', function (e) {
        if (e.target === els.workOverlay) closeWork();
      });
    }
    if (els.workSubmit) els.workSubmit.addEventListener('click', submitWork);
    if (els.workText) {
      els.workText.addEventListener('paste', function (e) {
        var items = e.clipboardData && e.clipboardData.items;
        if (!items) return;
        for (var i = 0; i < items.length; i++) {
          if (items[i].type && items[i].type.indexOf('image') === 0) {
            attachWorkFile(items[i].getAsFile());
            e.preventDefault();
            return;
          }
        }
      });
    }

    // key card
    if (els.keyCardClose) {
      els.keyCardClose.addEventListener('click', function () {
        if (els.keyCard) els.keyCard.hidden = true;
      });
    }
    if (els.keyCardSave) {
      els.keyCardSave.addEventListener('click', function () {
        var value = els.keyCardInput ? els.keyCardInput.value.trim() : '';
        if (!value) {
          if (els.keyCardStatus) els.keyCardStatus.textContent = 'Paste a key first.';
          return;
        }
        App.setApiKey(value);
        App.state.settings.demo = false;
        App.saveSettings();
        updateBadges();
        renderChat();
        App.toast('Key saved in this browser. Tutor is live.', 'info');
      });
    }
    if (els.keyCardTest) {
      els.keyCardTest.addEventListener('click', function () {
        var value = els.keyCardInput ? els.keyCardInput.value.trim() : '';
        if (!value) {
          if (els.keyCardStatus) els.keyCardStatus.textContent = 'Paste a key first.';
          return;
        }
        els.keyCardTest.disabled = true;
        if (els.keyCardStatus) els.keyCardStatus.textContent = 'Testing ' + MODELS.primary + '…';
        testConnection(value).then(function (res) {
          els.keyCardTest.disabled = false;
          if (els.keyCardStatus) els.keyCardStatus.textContent = res.message;
          if (res.ok) {
            App.setApiKey(value);
            App.state.settings.demo = false;
            App.saveSettings();
            updateBadges();
            renderChat();
            App.toast('Connected · ' + res.model, 'info');
          }
        });
      });
    }
    if (els.keyCardDemo) {
      els.keyCardDemo.addEventListener('click', function () {
        App.state.settings.demo = true;
        App.saveSettings();
        updateBadges();
        renderChat();
        App.toast('Offline preview on. Begin the lesson to see the board draw.', 'info');
      });
    }

    document.addEventListener('focus:subject', function () {
      var subject = App.state.settings.subject;
      if (els.tutorSubject) els.tutorSubject.textContent = subject;
      if (window.Whiteboard) Whiteboard.setSubject(subject);
      var assistantCount = state.messages.filter(function (m) { return m.role === 'assistant'; }).length;
      if (assistantCount <= 1) newSession(true);
      updateBadges();
    });
    document.addEventListener('focus:api', function () {
      state.fallbackUsed = false;
      state.activeModel = MODELS.primary;
      updateBadges();
      renderChat();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && els.workOverlay && !els.workOverlay.hidden) closeWork();
    });
  }


  function saveVoice() {
    writeJSON(LS_VOICE, state.voice);
    if (els.voiceToggle) {
      els.voiceToggle.classList.toggle('is-muted', !state.voice.on);
      els.voiceToggle.title = state.voice.on ? 'Narration on — click to mute' : 'Narration muted — click to unmute';
      els.voiceToggle.setAttribute('aria-label', state.voice.on ? 'Mute narration' : 'Unmute narration');
    }
    if (els.voiceRate) els.voiceRate.textContent = state.voice.rate.toFixed(2).replace(/0$/, '') + 'x';
  }

  function init() {
    App = window.App;
    if (!App) return;

    els = {
      chat: $('chatLog'),
      input: $('chatInput'),
      sendBtn: $('sendBtn'),
      micBtn: $('micBtn'),
      newSessionBtn: $('newSessionBtn'),
      modelBadge: $('modelBadge'),
      connState: $('connState'),
      tutorSubject: $('tutorSubject'),
      modeTabs: $('modeTabs'),
      demoToggle: $('demoToggle'),
      beginBtn: $('beginLessonBtn'),
      waitWhy: $('waitWhyBtn'),
      voiceToggle: $('voiceToggle'),
      voiceRate: $('voiceRate'),
      keyCard: $('keyCard'),
      keyCardInput: $('keyCardInput'),
      keyCardSave: $('keyCardSave'),
      keyCardTest: $('keyCardTest'),
      keyCardDemo: $('keyCardDemo'),
      keyCardClose: $('keyCardClose'),
      keyCardStatus: $('keyCardStatus'),
      workOverlay: $('workOverlay'),
      workClose: $('workClose'),
      workCancel: $('workCancel'),
      workDrop: $('workDrop'),
      workDropLabel: $('workDropLabel'),
      workFile: $('workFile'),
      workPreview: $('workPreview'),
      workText: $('workText'),
      workSubmit: $('workSubmit'),
      workStatus: $('workStatus')
    };

    var savedVoice = readJSON(LS_VOICE, null);
    if (savedVoice && typeof savedVoice === 'object') {
      state.voice.on = savedVoice.on !== false;
      state.voice.rate = [1, 1.25, 1.5].indexOf(Number(savedVoice.rate)) >= 0 ? Number(savedVoice.rate) : 1;
    }

    var saved = readJSON(LS_CHAT, null);
    if (saved && Array.isArray(saved.messages) && saved.messages.length) {
      state.mode = MODES[saved.mode] ? saved.mode : 'topic';
      state.messages = saved.messages;
    } else {
      state.messages = [{
        role: 'assistant',
        text: demoGreeting(state.mode, App.state.settings.subject),
        at: Date.now(),
        model: demoActive() ? 'offline preview' : state.activeModel
      }];
      persistChat();
    }

    Array.prototype.forEach.call(document.querySelectorAll('#modeTabs [data-mode]'), function (t) {
      var on = t.getAttribute('data-mode') === state.mode;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    if (els.tutorSubject) els.tutorSubject.textContent = App.state.settings.subject;
    if (els.keyCardInput && App.getApiKey()) els.keyCardInput.value = App.getApiKey();

    bindEvents();
    setupMic();
    saveVoice();
    updateBadges();
    renderChat();
  }

  window.Tutor = {
    init: init,
    testConnection: testConnection,
    beginLesson: beginLesson,
    runTurn: runTurn,
    MODELS: MODELS,
    state: state
  };
})();
