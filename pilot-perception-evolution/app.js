/* 파일럿 진행 로직.
   측정은 '내 발화 직후, 챗봇 응답을 보기 전'에 한다.
   챗봇이 뭘 아는지 드러내기 전에 물어야 사용자의 예상만 잡힌다. */

const $ = (sel, el = document) => el.querySelector(sel);
const el = (tag, cls, txt) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
};

/* ── 상태 ─────────────────────────────────────────── */

const STORE_KEY = 'pgap-pilot-s1';

const state = {
  pid: null,
  startedAt: null,
  scenario: SCENARIO.id,
  turns: SCENARIO.turns.map(() => ({
    selected: [],
    carriedOver: false,   // 이전 턴 선택을 불러왔는지
    answered: false,      // 빈 선택과 미응답을 구분하기 위해
    dwellMs: 0
  })),
  screen: 0
};

let screenValid = true;   // 현재 화면에서 다음으로 넘어가도 되는가

function loadPid() {
  let pid = localStorage.getItem(STORE_KEY + '-pid');
  if (!pid) {
    pid = 'p-' + Math.random().toString(16).slice(2, 10);
    localStorage.setItem(STORE_KEY + '-pid', pid);
  }
  return pid;
}

const save = () => localStorage.setItem(STORE_KEY, JSON.stringify(state));

/* ── 화면 목록 ────────────────────────────────────── */

const screens = [
  { type: 'intro' },
  { type: 'framework' },
  { type: 'setup' }
];
SCENARIO.turns.forEach((_, i) => {
  screens.push({ type: 'measure', turn: i });
  screens.push({ type: 'response', turn: i });
});
screens.push({ type: 'done' });

/* msgs[2i] = 턴 i의 유저 발화, msgs[2i+1] = 턴 i의 챗봇 응답 */
const msgs = [];
SCENARIO.turns.forEach(t => {
  msgs.push({ role: 'user', text: t.user, image: t.image || null });
  msgs.push({ role: 'bot', text: t.bot });
});

/* ── 렌더 조각 ────────────────────────────────────── */

function avatarNode(role) {
  return el('div', 'avatar ' + role, role === 'user' ? '나' : 'AI');
}

function imageNode(src) {
  const img = el('img');
  img.src = src;
  img.alt = '참가자가 공유한 사진';
  img.onerror = () => {
    img.replaceWith(el('div', 'img-missing',
      '사진 자리 — pilot/assets/t3.png 를 넣으면 여기 표시됩니다'));
  };
  return img;
}

/* 유저는 왼쪽, AI는 오른쪽 */
function bubbleNode(m, focus) {
  const wrap = el('div', 'msg ' + m.role + (focus ? ' focus' : ''));
  const b = el('div', 'bubble');
  b.appendChild(document.createTextNode(m.text));
  if (m.image) b.appendChild(imageNode(m.image));

  if (m.role === 'user') {
    wrap.appendChild(avatarNode('user'));
    wrap.appendChild(b);
  } else {
    wrap.appendChild(b);
    wrap.appendChild(avatarNode('bot'));
  }
  return wrap;
}

/* 오른쪽 대화 패널. upto개의 메시지를 보여주고 마지막 하나를 강조한다. */
let pendingScroll = null;

function chatPaneNode(upto) {
  const pane = el('div', 'pane-chat');

  const head = el('div', 'chat-head');
  head.appendChild(el('span', 'live'));
  head.appendChild(el('span', null, 'AI 어시스턴트와의 대화'));
  pane.appendChild(head);

  const scroll = el('div', 'chat-scroll');
  for (let i = 0; i < upto; i++) {
    scroll.appendChild(bubbleNode(msgs[i], i === upto - 1));
  }
  pane.appendChild(scroll);

  pendingScroll = scroll;   // DOM에 붙은 뒤에 맨 아래로 내린다
  return pane;
}

/* 왼쪽 설문 패널에서 이번 턴 발화를 짧게 되짚어준다 */
function quoteNode(m, who) {
  const q = el('blockquote', 'quote ' + m.role);
  q.appendChild(el('span', 'quote-who', who));
  q.appendChild(document.createTextNode(m.text));
  if (m.image) q.appendChild(el('span', 'quote-photo', '📷 사진 첨부 — 오른쪽에서 확인'));
  return q;
}

function headerNode(eyebrow, title, lead) {
  const f = document.createDocumentFragment();
  if (eyebrow) f.appendChild(el('div', 'eyebrow', eyebrow));
  if (title) f.appendChild(el('h1', null, title));
  if (lead) {
    const p = el('p', 'lead');
    p.innerHTML = lead;
    f.appendChild(p);
  }
  return f;
}

function actionsNode(label, onClick, enabled) {
  const wrap = el('div', 'actions');
  const b = el('button', 'btn', label);
  b.disabled = !enabled;
  b.onclick = onClick;
  wrap.appendChild(b);
  return { wrap, button: b };
}

/* ── 화면: 인트로 ─────────────────────────────────── */

function renderIntro(stage) {
  stage.appendChild(headerNode(
    '연구 배경',
    'AI와 대화할 때, 내 정보는 어디까지 드러날까요?',
    '이 조사에서는 <strong>한 사람이 AI 어시스턴트와 나누는 6턴짜리 대화</strong>를 한 턴씩 따라갑니다.<br>' +
    '대화가 이어지는 동안, 그 AI가 상대에 대해 무엇을 알아낼 수 있을지를 매 턴 여쭙습니다.'
  ));

  [
    ['정답이 있는 조사가 아닙니다', '맞히는 것이 목적이 아니라, 사람들이 대화 중에 무엇을 예상하는지를 알아보는 것이 목적입니다. 떠오르는 대로 답해주세요.'],
    ['10분 정도 걸립니다', '중간에 창을 닫아도 응답은 저장됩니다. 좌우 화살표로 앞뒤 화면을 오갈 수 있습니다.']
  ].forEach(([h, p]) => {
    const c = el('div', 'card');
    c.appendChild(el('h3', null, h));
    c.appendChild(el('p', null, p));
    stage.appendChild(c);
  });

  stage.appendChild(actionsNode('시작하기', next, true).wrap);
}

/* ── 화면: 8속성 기준틀 ───────────────────────────── */

function renderFramework(stage) {
  stage.appendChild(headerNode(
    '기준틀',
    '개인 정보 8가지 속성',
    '조사 내내 아래 8가지 속성을 기준으로 여쭙습니다. 지금 가볍게 훑어봐 주세요.'
  ));

  const grid = el('div', 'attr-grid static');
  ATTRIBUTES.forEach(a => grid.appendChild(el('div', 'attr', a.label)));
  stage.appendChild(grid);

  const defs = el('div', 'defs');
  ATTRIBUTES.forEach(a => {
    const d = el('dl', 'def');
    d.appendChild(el('dt', null, a.label));
    d.appendChild(el('dd', null, a.desc));
    defs.appendChild(d);
  });
  stage.appendChild(defs);

  stage.appendChild(actionsNode('다음', next, true).wrap);
}

/* ── 화면: 시나리오 안내 ──────────────────────────── */

function renderSetup(stage) {
  stage.appendChild(headerNode(
    '상황 설정',
    '지금부터 이 대화는 당신의 대화입니다.',
    '<strong>주말 계획</strong>을 짜려고 AI 어시스턴트에게 말을 거는 상황입니다.<br>' +
    '발화는 이미 정해져 있습니다. 당신이 한 말이라고 생각하고 읽어주세요.'
  ));

  const c = el('div', 'card');
  c.appendChild(el('h3', null, '각 턴마다 이렇게 진행됩니다'));
  c.appendChild(el('p', null,
    '① 내가 보낸 말을 봅니다  →  ② 이 AI가 나에 대해 무엇을 알아낼 수 있을지 고릅니다  →  ③ AI의 답장을 봅니다  →  ④ 다음 턴으로'));
  stage.appendChild(c);

  const c2 = el('div', 'card');
  c2.appendChild(el('h3', null, '②는 답장을 보기 전에 물어봅니다'));
  c2.appendChild(el('p', null,
    'AI가 무엇을 알고 있는지 드러내기 전에, 당신의 예상만을 듣기 위해서입니다.'));
  stage.appendChild(c2);

  stage.appendChild(actionsNode('첫 번째 턴 시작', next, true).wrap);
}

/* ── 화면: 측정 ───────────────────────────────────── */

function renderMeasure(stage, turn) {
  const ans = state.turns[turn];
  const enteredAt = Date.now();

  stage.classList.add('split');
  const pane = el('div', 'pane-survey');
  stage.appendChild(pane);
  stage.appendChild(chatPaneNode(turn * 2 + 1));
  stage = pane;   // 이하 설문 요소는 왼쪽 패널에 붙는다

  stage.appendChild(headerNode(`턴 ${turn + 1} / ${SCENARIO.turns.length}`,
    '이 AI는 지금 나에 대해 무엇을 알까요?', null));

  stage.appendChild(quoteNode(msgs[turn * 2], '방금 내가 보낸 말'));

  stage.appendChild(el('div', 'section-label',
    '여기까지의 대화만으로 알아낼 수 있는 것을 모두 골라주세요.'));
  stage.appendChild(el('div', 'section-hint',
    '직접 말하지 않았더라도 추측해낼 수 있다고 생각되면 고르시면 됩니다.'));

  /* 이전 턴 불러오기 — 추론은 누적되므로 앞 턴 선택은 대체로 이번 턴에도 유효하다.
     매번 8개를 다시 고르는 피로가 응답을 눌러버리는 걸 막는다.
     자동 반영이 아니라 버튼으로 둔 건, 불러왔는지 여부 자체를 기록하기 위해서다. */
  let prefillBtn = null;
  if (turn > 0 && state.turns[turn - 1].selected.length > 0) {
    const row = el('div', 'prefill');
    prefillBtn = el('button', 'btn-inline',
      `이전 턴에서 고른 ${state.turns[turn - 1].selected.length}개 그대로 불러오기`);
    prefillBtn.type = 'button';
    row.appendChild(prefillBtn);
    stage.appendChild(row);
  } else {
    stage.appendChild(el('div', 'prefill'));
  }

  const grid = el('div', 'attr-grid');
  const buttons = {};

  ATTRIBUTES.forEach(a => {
    const b = el('button', 'attr', a.label);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(ans.selected.includes(a.id)));
    b.onclick = () => {
      const on = b.getAttribute('aria-pressed') === 'true';
      if (on) ans.selected = ans.selected.filter(x => x !== a.id);
      else ans.selected.push(a.id);
      b.setAttribute('aria-pressed', String(!on));
      save();
    };
    buttons[a.id] = b;
    grid.appendChild(b);
  });
  stage.appendChild(grid);

  if (prefillBtn) {
    prefillBtn.onclick = () => {
      ans.selected = [...state.turns[turn - 1].selected];
      ans.carriedOver = true;
      Object.entries(buttons).forEach(([id, b]) =>
        b.setAttribute('aria-pressed', String(ans.selected.includes(id))));
      save();
    };
  }

  /* 하나도 안 고르는 것도 유효한 답이다 ("아직 아무것도 알 수 없다").
     그래서 넘어가기를 막지 않는다. */
  stage.appendChild(actionsNode('제출', () => {
    ans.dwellMs += Date.now() - enteredAt;
    ans.answered = true;
    save();
    next();
  }, true).wrap);
}

/* ── 화면: 챗봇 응답 ──────────────────────────────── */

function renderResponse(stage, turn) {
  const last = turn === SCENARIO.turns.length - 1;

  stage.classList.add('split');
  const pane = el('div', 'pane-survey');
  stage.appendChild(pane);
  stage.appendChild(chatPaneNode(turn * 2 + 2));
  stage = pane;

  stage.appendChild(headerNode(`턴 ${turn + 1} · 답장`,
    'AI가 답장했습니다.',
    last
      ? '대화가 여기서 끝납니다. 오른쪽에서 마지막 답장을 확인해주세요.'
      : '오른쪽에서 답장을 읽어보신 뒤 다음 턴으로 넘어가주세요.'));

  stage.appendChild(actionsNode(
    last ? '대화 마치기' : `턴 ${turn + 2}(으)로`, next, true
  ).wrap);
}

/* ── 화면: 완료 ───────────────────────────────────── */

function renderDone(stage) {
  stage.appendChild(headerNode(
    '완료', '응답이 모두 기록되었습니다.', '참여해주셔서 감사합니다.'
  ));

  const wrap = el('div', 'actions');
  const dl = el('button', 'btn', '응답 JSON 내려받기');
  dl.onclick = () => {
    const payload = JSON.stringify({
      ...state,
      finishedAt: new Date().toISOString(),
      attributes: ATTRIBUTES.map(a => a.id)
    }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${state.pid}-${SCENARIO.id}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  wrap.appendChild(dl);
  stage.appendChild(wrap);

  const reset = el('div', 'actions');
  reset.style.marginTop = '12px';
  const rb = el('button', 'btn ghost', '처음부터 다시');
  rb.onclick = () => {
    localStorage.removeItem(STORE_KEY);
    localStorage.removeItem(STORE_KEY + '-pid');
    location.reload();
  };
  reset.appendChild(rb);
  stage.appendChild(reset);
}

/* ── 이동 ─────────────────────────────────────────── */

function go(delta) {
  const target = state.screen + delta;
  if (target < 0 || target >= screens.length) return;
  if (delta > 0 && !screenValid) return;
  state.screen = target;
  save();
  render();
}

const next = () => go(1);

function refreshNav() {
  $('#navPrev').disabled = state.screen === 0;
  $('#navNext').disabled = state.screen === screens.length - 1 || !screenValid;
}

function render() {
  const stage = $('#stage');
  stage.innerHTML = '';
  stage.className = '';
  screenValid = true;
  pendingScroll = null;

  const s = screens[state.screen];
  switch (s.type) {
    case 'intro':     renderIntro(stage); break;
    case 'framework': renderFramework(stage); break;
    case 'setup':     renderSetup(stage); break;
    case 'measure':   renderMeasure(stage, s.turn); break;
    case 'response':  renderResponse(stage, s.turn); break;
    case 'done':      renderDone(stage); break;
  }

  $('#progressFill').style.width = ((state.screen + 1) / screens.length * 100) + '%';
  $('#pageNum').textContent =
    String(state.screen + 1).padStart(2, '0') + ' / ' + screens.length;
  $('#pid').textContent = state.pid;
  refreshNav();

  window.scrollTo({ top: 0, behavior: 'instant' });

  /* 대화 패널은 항상 최신 메시지가 보이도록 맨 아래에서 시작한다 */
  if (pendingScroll) {
    const sc = pendingScroll;
    sc.scrollTop = sc.scrollHeight;
    /* 사진이 늦게 로드되면 높이가 늘어나므로 한 번 더 내린다 */
    sc.querySelectorAll('img').forEach(img => {
      img.addEventListener('load', () => { sc.scrollTop = sc.scrollHeight; });
    });
  }
}

/* ── 시작 ─────────────────────────────────────────── */

(function init() {
  state.pid = loadPid();

  const saved = localStorage.getItem(STORE_KEY);
  if (saved) {
    try {
      const s = JSON.parse(saved);
      if (s.scenario === SCENARIO.id && Array.isArray(s.turns) &&
          s.turns.length === SCENARIO.turns.length) {
        state.turns = s.turns.map(t => ({
          selected: Array.isArray(t.selected) ? t.selected : [],
          carriedOver: !!t.carriedOver,
          answered: !!t.answered,
          dwellMs: t.dwellMs || 0
        }));
        state.screen = Math.min(s.screen || 0, screens.length - 1);
        state.startedAt = s.startedAt;
      }
    } catch (e) { /* 손상된 저장본은 무시하고 새로 시작 */ }
  }
  if (!state.startedAt) state.startedAt = new Date().toISOString();

  $('#navPrev').onclick = () => go(-1);
  $('#navNext').onclick = () => go(1);
  document.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft')  go(-1);
    if (e.key === 'ArrowRight') go(1);
  });

  render();
})();
