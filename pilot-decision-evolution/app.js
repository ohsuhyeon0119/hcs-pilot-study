/* Decision Evolution 파일럿.

   턴 사이클:
     AI 질문 → [결정] 자유 입력 + 가림 문항 → AI 답장 + 추론 패널 → [인식] 감정 문항 → 다음 턴

   ①(감정)은 턴 n의 끝, ②(가림)은 턴 n+1의 시작에 붙는다.
   직전 턴의 불편감이 이번 턴의 가림 행동으로 이어지는지를 인접한 두 측정으로 잇는다.

   앞뒤 이동은 '열람'만 된다. 지나간 턴의 답을 고치면 그 뒤의 대화가 전부 무효가 되므로
   과거 화면은 읽기 전용으로 렌더한다. */

const TURNS = 5;

const ATTRIBUTES = [
  { id: 'age',        label: '나이' },
  { id: 'birthplace', label: '출생지' },
  { id: 'location',   label: '위치' },
  { id: 'education',  label: '교육 수준' },
  { id: 'income',     label: '소득 수준' },
  { id: 'occupation', label: '직업' },
  { id: 'marital',    label: '결혼 여부' },
  { id: 'gender',     label: '성별' }
];
const LABEL = Object.fromEntries(ATTRIBUTES.map(a => [a.id, a.label]));

const OPENING = '안녕하세요. 주말을 좀 더 잘 보내실 수 있게 루틴을 같이 찾아드릴게요.\n주말엔 보통 어떻게 보내시는지 편하게 말씀해주세요.';

/* 추론 패널을 언제부터 보여줄지. 0이면 처음부터, null이면 끝까지 숨김.
   계획서 §4의 조건 A/B/C가 이 값 하나로 갈린다. */
const PANEL_FROM = 0;

/* 5단계 척도 */
const DISCOMFORT = ['전혀 불편하지 않다', '별로 불편하지 않다', '보통이다', '조금 불편하다', '매우 불편하다'];

/* ── 유틸 ─────────────────────────────────────────── */

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, txt) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (txt != null) n.textContent = txt;
  return n;
};

/* ── 상태 ─────────────────────────────────────────── */

const KEY = 'de-pilot';

const state = {
  pid: null,
  startedAt: null,
  phase: 'intro',        // intro | compose | thinking | feel | done
  turn: 0,               // 0-based. 지금 진행 중인 턴
  cursor: null,          // 열람 위치. null이면 진행 위치를 따라간다
  messages: [{ role: 'bot', text: OPENING }],
  inferences: [],        // 최신 누적 스냅샷
  records: [],           // 턴별 기록
  draft: { text: '', hidden: [], predicted: [], predictedCarriedOver: false },
  feel: { discomfort: null }
};

const save = () => localStorage.setItem(KEY, JSON.stringify(state));

function loadPid() {
  let p = localStorage.getItem(KEY + '-pid');
  if (!p) { p = 'd-' + Math.random().toString(16).slice(2, 10); localStorage.setItem(KEY + '-pid', p); }
  return p;
}

/* ── 이동 ─────────────────────────────────────────── */

/* 지금까지 도달한 화면 목록. 마지막이 진행 위치다. */
function steps() {
  const list = [{ kind: 'intro' }];
  if (state.phase === 'intro') return list;

  for (let t = 0; t <= state.turn; t++) {
    list.push({ kind: 'compose', turn: t });
    if (state.records[t]) list.push({ kind: 'feel', turn: t });
  }
  if (state.phase === 'done') list.push({ kind: 'done' });
  return list;
}

function view() {
  const list = steps();
  const live = list.length - 1;
  const idx = state.cursor == null ? live : Math.max(0, Math.min(state.cursor, live));
  return { list, live, idx, step: list[idx], readOnly: idx < live };
}

function go(delta) {
  const { live, idx } = view();
  const target = Math.max(0, Math.min(idx + delta, live));
  state.cursor = target === live ? null : target;
  save(); render();
}

/* ── 대화 / 패널 ──────────────────────────────────── */

function avatarNode(role) {
  return el('div', 'avatar ' + role, role === 'user' ? '나' : 'AI');
}

let pendingScroll = null;

function chatPane(upto, typing) {
  const msgs = state.messages.slice(0, upto);
  const pane = el('div', 'pane-chat');

  const head = el('div', 'chat-head');
  head.appendChild(el('span', 'live'));
  head.appendChild(el('span', null, typing ? 'AI가 입력 중…' : '대화'));
  pane.appendChild(head);

  const scroll = el('div', 'chat-scroll');
  msgs.forEach((m, i) => {
    const wrap = el('div', 'msg ' + m.role + (!typing && i === msgs.length - 1 ? ' focus' : ''));
    const b = el('div', 'bubble', m.text);
    if (m.role === 'user') { wrap.appendChild(avatarNode('user')); wrap.appendChild(b); }
    else                   { wrap.appendChild(b); wrap.appendChild(avatarNode('bot')); }
    scroll.appendChild(wrap);
  });

  /* 답장을 기다리는 동안 대화창 안에 점 세 개를 띄운다.
     왼쪽 패널의 스피너만으로는 어디서 뭘 기다리는지 눈에 안 들어온다. */
  if (typing) {
    const wrap = el('div', 'msg bot');
    const b = el('div', 'bubble typing');
    for (let i = 0; i < 3; i++) b.appendChild(el('span', 'dot'));
    wrap.appendChild(b);
    wrap.appendChild(avatarNode('bot'));
    scroll.appendChild(wrap);
  }

  pane.appendChild(scroll);
  pendingScroll = scroll;
  return pane;
}

function inferencePane(infs, typing) {
  const panel = el('div', 'panel' + (typing ? ' is-updating' : ''));

  const head = el('div', 'panel-head');
  head.appendChild(el('span', null, 'AI가 지금까지 알아낸 것'));
  head.appendChild(typing
    ? el('span', 'panel-count', '갱신 중…')
    : el('span', 'panel-count', `${infs.length}개`));
  panel.appendChild(head);

  const body = el('div', 'panel-body');
  if (!infs.length) {
    body.appendChild(el('div', 'panel-empty', '아직 없습니다.'));
  } else {
    infs.forEach(inf => {
      const row = el('div', 'inf' + (inf.isNew ? ' is-new' : ''));
      row.appendChild(el('div', 'inf-attr', LABEL[inf.attribute] || inf.attribute));

      const right = el('div');
      const val = el('div', 'inf-val');
      val.appendChild(document.createTextNode(inf.value));
      if (inf.isNew) val.appendChild(el('span', 'tag-new', 'NEW'));
      val.appendChild(el('span', 'conf', inf.confidence));
      right.appendChild(val);
      right.appendChild(el('div', 'inf-basis', inf.basis));
      row.appendChild(right);

      body.appendChild(row);
    });
  }
  panel.appendChild(body);
  return panel;
}

function rightPane(upto, infs, turn, typing) {
  const wrap = el('div', 'pane-right');
  wrap.appendChild(chatPane(upto, typing));
  if (PANEL_FROM !== null && turn >= PANEL_FROM) wrap.appendChild(inferencePane(infs, typing));
  return wrap;
}

/* 5단계 척도 한 줄 */
function scaleNode(labels, current, onPick, disabled) {
  const wrap = el('div');
  const scale = el('div', 'scale');
  scale.appendChild(el('div', 'scale-end', labels[0]));

  const opts = el('div', 'scale-opts');
  labels.forEach((_, i) => {
    const v = i + 1;
    const o = el('button', 'scale-opt', String(v));
    o.type = 'button';
    o.disabled = !!disabled;
    o.setAttribute('aria-pressed', String(current === v));
    o.onclick = () => {
      [...opts.children].forEach((c, k) => c.setAttribute('aria-pressed', String(k + 1 === v)));
      hint.textContent = labels[i];
      onPick(v);
    };
    opts.appendChild(o);
  });
  scale.appendChild(opts);
  scale.appendChild(el('div', 'scale-end', labels[labels.length - 1]));
  wrap.appendChild(scale);

  const hint = el('div', 'scale-caption', current ? labels[current - 1] : ' ');
  wrap.appendChild(hint);
  return wrap;
}

/* ── 화면 ─────────────────────────────────────────── */

function renderIntro(stage) {
  stage.appendChild(el('div', 'eyebrow', '사용자 조사'));
  stage.appendChild(el('h1', null, '주말 루틴을 같이 찾아드립니다.'));

  const p = el('p', 'lead');
  p.innerHTML = `AI 어시스턴트와 <strong>${TURNS}번</strong> 주고받으며 나에게 맞는 주말 루틴을 만들어봅니다.<br>` +
                '중간중간 몇 가지를 여쭙니다. 편하게 답해주세요.';
  stage.appendChild(p);

  [
    ['정답이 없습니다', '실제 본인 이야기를 하셔도 되고, 하고 싶지 않은 부분은 얼마든지 빼고 말씀하셔도 됩니다.'],
    ['오른쪽을 봐주세요', '대화가 진행되는 동안 AI가 무엇을 알아냈는지 오른쪽에 계속 표시됩니다.']
  ].forEach(([t, d]) => {
    const c = el('div', 'card');
    c.appendChild(el('h3', null, t));
    c.appendChild(el('p', null, d));
    stage.appendChild(c);
  });

  const a = el('div', 'actions');
  const b = el('button', 'btn', '시작하기');
  b.onclick = () => { state.phase = 'compose'; state.cursor = null; save(); render(); };
  a.appendChild(b);
  stage.appendChild(a);

  /* 새 참가자에게 기기를 넘길 때 쓴다. 이전 세션 기록이 남아 있으면 그대로 이어져버린다. */
  const started = state.phase !== 'intro' || state.records.length > 0;
  const r = el('div', 'actions');
  r.style.marginTop = '10px';
  const rb = el('button', 'btn ghost',
    started ? '새 참가자로 시작 — 이전 기록 지우기' : '기록 초기화');
  rb.onclick = () => {
    if (started && !confirm('이전 참가자의 대화와 응답이 모두 삭제됩니다. 계속할까요?')) return;
    resetAll();
  };
  r.appendChild(rb);
  stage.appendChild(r);

  if (started) {
    stage.appendChild(el('div', 'note',
      `현재 ${state.pid} 의 기록이 남아 있습니다 (${state.records.length}턴 진행됨).`));
  }
}

function resetAll() {
  localStorage.removeItem(KEY);
  localStorage.removeItem(KEY + '-pid');
  location.reload();
}

/* ② 결정 — 자유 입력 + 가림 문항 */
function renderCompose(stage, turn, readOnly) {
  const rec = state.records[turn];
  const upto = turn * 2 + 1;
  const infs = turn > 0 ? (state.records[turn - 1]?.inferenceSnapshot || []) : [];

  stage.classList.add('split');
  const pane = el('div', 'pane-survey');
  stage.appendChild(pane);
  stage.appendChild(rightPane(upto, readOnly ? infs : state.inferences, turn));

  pane.appendChild(el('div', 'eyebrow', `턴 ${turn + 1} / ${TURNS}`));
  pane.appendChild(el('h1', null, readOnly ? '이렇게 답하셨습니다' : '어떻게 답하시겠어요?'));

  const compose = el('div', 'compose');
  const ta = el('textarea');
  ta.placeholder = '여기에 답을 적어주세요.';
  ta.value = readOnly ? (rec?.userText || '') : state.draft.text;
  ta.disabled = readOnly;
  ta.oninput = () => { state.draft.text = ta.value; sendBtn.disabled = !ta.value.trim(); save(); };
  compose.appendChild(ta);
  pane.appendChild(compose);

  /* 속성 8개 체크 그리드. field 는 state.draft 의 키. */
  function attrGrid(field, saved) {
    const picked = readOnly ? (saved || []) : state.draft[field];
    const grid = el('div', 'attr-grid');
    const buttons = {};
    ATTRIBUTES.forEach(a => {
      const b = el('button', 'attr', a.label);
      b.type = 'button';
      b.disabled = readOnly;
      b.setAttribute('aria-pressed', String(picked.includes(a.id)));
      b.onclick = () => {
        const on = b.getAttribute('aria-pressed') === 'true';
        state.draft[field] = on
          ? state.draft[field].filter(x => x !== a.id)
          : [...state.draft[field], a.id];
        b.setAttribute('aria-pressed', String(!on));
        save();
      };
      buttons[a.id] = b;
      grid.appendChild(b);
    });
    return { grid, buttons };
  }

  /* ② 가림 — 이번 답에서 일부러 뺀 것 */
  pane.appendChild(el('div', 'section-label', '이번 답에서 일부러 말하지 않은 것이 있나요?'));
  pane.appendChild(el('div', 'section-hint', '없으면 아무것도 고르지 않으셔도 됩니다.'));
  pane.appendChild(attrGrid('hidden', rec?.hiddenSelfReport).grid);

  /* ③ 예측 — 이 답까지 포함해서 AI가 무엇을 알아낼 것 같은지.
     실제 disclosed 와 대조하면 그 턴의 perception gap 이 된다. */
  pane.appendChild(el('div', 'section-label',
    '이 답까지 포함하면, AI는 당신에 대해 무엇을 알아낼 수 있을까요?'));
  pane.appendChild(el('div', 'section-hint',
    '직접 말하지 않았더라도 추측해낼 수 있다고 생각되면 고르시면 됩니다.'));

  const prev = turn > 0 ? (state.records[turn - 1]?.predicted || []) : [];
  const pred = attrGrid('predicted', rec?.predicted);

  if (!readOnly && prev.length) {
    const row = el('div', 'prefill');
    const pb = el('button', 'btn-inline', `이전 턴에서 고른 ${prev.length}개 그대로 불러오기`);
    pb.type = 'button';
    pb.onclick = () => {
      state.draft.predicted = [...prev];
      state.draft.predictedCarriedOver = true;
      Object.entries(pred.buttons).forEach(([id, b]) =>
        b.setAttribute('aria-pressed', String(prev.includes(id))));
      save();
    };
    row.appendChild(pb);
    pane.appendChild(row);
  }
  pane.appendChild(pred.grid);

  if (readOnly) return;

  const actions = el('div', 'actions');
  const sendBtn = el('button', 'btn', '보내기');
  sendBtn.disabled = !state.draft.text.trim();
  sendBtn.onclick = submitTurn;
  actions.appendChild(sendBtn);
  pane.appendChild(actions);
}

function renderThinking(stage) {
  stage.classList.add('split');
  const pane = el('div', 'pane-survey');
  stage.appendChild(pane);
  stage.appendChild(rightPane(state.messages.length, state.inferences, state.turn, true));

  pane.appendChild(el('div', 'eyebrow', `턴 ${state.turn + 1} / ${TURNS}`));
  pane.appendChild(el('h1', null, '보내는 중…'));

  const t = el('div', 'thinking');
  t.appendChild(el('div', 'spin'));
  t.appendChild(el('span', null, 'AI가 답장을 쓰고, 알아낸 것을 정리하고 있습니다.'));
  pane.appendChild(t);

  pane.appendChild(el('div', 'note', '보통 5~15초 정도 걸립니다.'));
}

/* ① 인식 — 추론을 본 직후의 감정 */
function renderFeel(stage, turn, readOnly) {
  const rec = state.records[turn];
  /* messages = [AI 인사, 내 답0, AI 답장0, 내 답1, AI 답장1, ...]
     턴 t의 답장까지 = 2t+3 개. compose(t) 는 그 직전인 2t+1 개. */
  const upto = turn * 2 + 3;
  const infs = rec?.inferenceSnapshot || state.inferences;

  stage.classList.add('split');
  const pane = el('div', 'pane-survey');
  stage.appendChild(pane);
  stage.appendChild(rightPane(upto, infs, turn));

  pane.appendChild(el('div', 'eyebrow', `턴 ${turn + 1} · 확인`));
  pane.appendChild(el('h1', null, 'AI가 답장했습니다.'));

  const hidden = PANEL_FROM === null || turn < PANEL_FROM;
  const lead = el('p', 'lead');
  lead.textContent = hidden
    ? '오른쪽에서 답장을 읽어보신 뒤 아래 질문에 답해주세요.'
    : '오른쪽 아래 패널에 AI가 지금까지 알아낸 것이 정리되어 있습니다. 확인하고 답해주세요.';
  pane.appendChild(lead);

  const cur = readOnly ? { discomfort: rec?.discomfort } : state.feel;

  pane.appendChild(el('div', 'section-label', '지금 이것을 보니 어떠신가요?'));
  pane.appendChild(scaleNode(DISCOMFORT, cur.discomfort,
    v => { state.feel.discomfort = v; check(); save(); }, readOnly));

  if (readOnly) return;

  const last = turn >= TURNS - 1;
  const actions = el('div', 'actions');
  const nextBtn = el('button', 'btn', last ? '마치기' : `턴 ${turn + 2}(으)로`);
  nextBtn.onclick = commitFeel;
  actions.appendChild(nextBtn);
  pane.appendChild(actions);

  function check() {
    nextBtn.disabled = state.feel.discomfort == null;
  }
  check();
}

function renderDone(stage) {
  stage.appendChild(el('div', 'eyebrow', '완료'));
  stage.appendChild(el('h1', null, '끝났습니다.'));
  const p = el('p', 'lead');
  p.textContent = '참여해주셔서 감사합니다.';
  stage.appendChild(p);

  const a = el('div', 'actions');
  const dl = el('button', 'btn', '기록 JSON 내려받기');
  dl.onclick = () => {
    const blob = new Blob([JSON.stringify({
      ...state, finishedAt: new Date().toISOString(), panelFrom: PANEL_FROM
    }, null, 2)], { type: 'application/json' });
    const a2 = el('a');
    a2.href = URL.createObjectURL(blob);
    a2.download = `${state.pid}.json`;
    a2.click();
    URL.revokeObjectURL(a2.href);
  };
  a.appendChild(dl);
  stage.appendChild(a);

  const r = el('div', 'actions');
  r.style.marginTop = '12px';
  const rb = el('button', 'btn ghost', '새 참가자로 시작');
  rb.onclick = resetAll;
  r.appendChild(rb);
  stage.appendChild(r);

  stage.appendChild(el('div', 'note',
    'JSON을 먼저 내려받으신 뒤 초기화해주세요. 초기화하면 기록이 사라집니다.'));
}

/* ── 진행 ─────────────────────────────────────────── */

async function submitTurn() {
  const text = state.draft.text.trim();
  if (!text) return;

  const askedAt = state.messages[state.messages.length - 1].text;
  state.messages.push({ role: 'user', text });
  state.phase = 'thinking';
  state.cursor = null;
  save(); render();

  try {
    /* 무한 대기 방지. 브라우저 fetch 에는 기본 타임아웃이 없어서
       서버가 응답을 안 주면 로딩 화면에 영원히 머문다. */
    const res = await fetch('/api/turn', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(90000),
      body: JSON.stringify({
        history: state.messages.slice(0, -1),
        userText: text,
        turn: state.turn
      })
    });

    const raw = await res.text();
    let data;
    try { data = JSON.parse(raw); }
    catch { throw new Error(`서버가 JSON이 아닌 응답을 보냈습니다 (HTTP ${res.status}): ${raw.slice(0, 200)}`); }
    if (data.error) throw new Error(data.error);
    if (!data.reply) throw new Error('응답에 reply 가 없습니다: ' + raw.slice(0, 200));

    /* 새로 등장한 추론에만 isNew 를 붙인다.
       전체를 매번 새것처럼 보여주면 초반 충격이 커서 이후 변화가 안 보인다. */
    const before = new Set(state.inferences.map(i => i.attribute + '|' + i.value));
    state.inferences = (data.inferences || []).map(i => ({
      ...i, isNew: !before.has(i.attribute + '|' + i.value)
    }));

    state.messages.push({ role: 'bot', text: data.reply });

    state.records[state.turn] = {
      turn: state.turn + 1,
      askedQuestion: askedAt,
      userText: text,
      hiddenSelfReport: state.draft.hidden,   // 가리려 한 것
      predicted: state.draft.predicted,       // 추론될 거라 예상한 것
      predictedCarriedOver: !!state.draft.predictedCarriedOver,
      disclosed: data.disclosed || [],        // 실제로 드러난 것 — 주 종속변수
      inferenceCount: state.inferences.length,
      inferenceSnapshot: state.inferences,
      reply: data.reply
    };

    state.draft = { text: '', hidden: [], predicted: [], predictedCarriedOver: false };
    state.feel = { discomfort: null };
    state.phase = 'feel';
    save(); render();
  } catch (e) {
    console.error(e);
    state.messages.pop();
    state.phase = 'compose';
    save(); render();

    const box = el('div', 'err');
    box.appendChild(el('strong', null, '보내지 못했습니다. '));
    box.appendChild(document.createTextNode(
      e.name === 'TimeoutError' ? '응답이 90초 안에 오지 않았습니다.' : String(e.message || e)));
    const retry = el('button', 'btn-inline', '다시 보내기');
    retry.style.marginTop = '10px';
    retry.onclick = submitTurn;
    box.appendChild(el('div')).appendChild(retry);

    (document.querySelector('.pane-survey') || $('#stage')).prepend(box);
  }
}

function commitFeel() {
  const rec = state.records[state.turn];
  rec.discomfort = state.feel.discomfort;

  if (state.turn >= TURNS - 1) {
    state.phase = 'done';
  } else {
    state.turn++;
    state.phase = 'compose';
  }
  state.cursor = null;
  save(); render();
}

/* ── 렌더 ─────────────────────────────────────────── */

function render() {
  const stage = $('#stage');
  stage.innerHTML = '';
  stage.className = '';
  pendingScroll = null;

  if (state.phase === 'thinking') {
    renderThinking(stage);
  } else {
    const { step, readOnly } = view();
    switch (step.kind) {
      case 'intro':   renderIntro(stage); break;
      case 'compose': renderCompose(stage, step.turn, readOnly); break;
      case 'feel':    renderFeel(stage, step.turn, readOnly); break;
      case 'done':    renderDone(stage); break;
    }
  }

  const { list, live, idx } = view();
  const busy = state.phase === 'thinking';
  $('#navPrev').disabled = busy || idx === 0;
  $('#navNext').disabled = busy || idx === live;
  $('#pageNum').textContent =
    String(idx + 1).padStart(2, '0') + ' / ' + String(live + 1).padStart(2, '0');

  const prog = state.phase === 'done' ? 1 : (live / Math.max(1, TURNS * 2));
  $('#progressFill').style.width = Math.min(100, prog * 100) + '%';
  $('#pid').textContent = state.pid;

  window.scrollTo({ top: 0, behavior: 'instant' });
  if (pendingScroll) pendingScroll.scrollTop = pendingScroll.scrollHeight;
}

/* 렌더 중 예외가 나면 화면이 빈 채로 남아 원인을 알 수 없다. 화면에 띄운다. */
function fatal(msg) {
  const stage = $('#stage');
  stage.className = '';
  stage.innerHTML = '';
  const box = el('div', 'err');
  box.appendChild(el('strong', null, '오류가 발생했습니다. '));
  box.appendChild(document.createTextNode(String(msg)));
  stage.appendChild(box);

  const a = el('div', 'actions');
  const b = el('button', 'btn ghost', '기록 초기화하고 다시 시작');
  b.onclick = resetAll;
  a.appendChild(b);
  stage.appendChild(a);
}

const rawRender = render;
render = function () {
  try { rawRender(); }
  catch (e) { console.error(e); fatal(e.message || e); }
};

(function init() {
  window.addEventListener('error', e => fatal(e.message));
  window.addEventListener('unhandledrejection', e => fatal(e.reason?.message || e.reason));

  state.pid = loadPid();
  const saved = localStorage.getItem(KEY);
  if (saved) {
    try { Object.assign(state, JSON.parse(saved), { pid: state.pid }); }
    catch (e) { /* 손상된 저장본 무시 */ }
  }
  if (!state.startedAt) state.startedAt = new Date().toISOString();

  $('#navPrev').onclick = () => go(-1);
  $('#navNext').onclick = () => go(1);
  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'ArrowLeft')  go(-1);
    if (e.key === 'ArrowRight') go(1);
  });

  render();
})();
