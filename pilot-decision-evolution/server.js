/* 로컬 프록시 + 정적 서빙. 외부 의존성 없음 (Node 18+ 내장 fetch).
   API 키는 여기서만 들고 있고 브라우저로 나가지 않는다.

   실행: node server.js      (../.env 를 자동으로 읽는다)
   주소: http://localhost:8766 */

const http = require('http');
const fs   = require('fs');
const path = require('path');
const {
  QUESTION_TRACK, ASSISTANT_SYSTEM, ANALYST_SYSTEM, ANALYSIS_SCHEMA
} = require('./prompts');

/* ── .env ─────────────────────────────────────────── */

function loadEnv() {
  for (const p of [path.join(__dirname, '.env'), path.join(__dirname, '..', '.env')]) {
    if (!fs.existsSync(p)) continue;
    for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}
loadEnv();

const API_KEY = process.env.OPENAI_API_KEY;
const MODEL   = process.env.OPENAI_MODEL || 'gpt-5.4';
const PORT    = process.env.PORT || 8766;

if (!API_KEY) {
  console.error('OPENAI_API_KEY 가 없습니다. .env 를 확인하세요.');
  process.exit(1);
}

/* ── OpenAI ───────────────────────────────────────── */

async function openai(body) {
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${API_KEY}`
    },
    body: JSON.stringify({ model: MODEL, ...body })
  });
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${await res.text()}`);
  const json = await res.json();
  return json.choices[0].message.content;
}

/* 호출 1 — 어시스턴트 역할. 답장 + 다음 질문. */
function replyCall(history, userText, turn) {
  const nextQ = QUESTION_TRACK[turn];   // turn은 0-based, 방금 답한 턴 다음 질문
  const msgs = [{ role: 'system', content: ASSISTANT_SYSTEM }];

  history.forEach(m => msgs.push({ role: m.role === 'bot' ? 'assistant' : 'user', content: m.text }));

  msgs.push({
    role: 'user',
    content: nextQ
      ? `${userText}\n\n[다음 질문] 이번 답장 끝에 "${nextQ.goal}"을(를) 묻는 질문을 하나 붙여라. 참고 문구: "${nextQ.ask}"`
      : `${userText}\n\n[다음 질문] 마지막 턴이다. 질문 대신 지금까지의 이야기를 바탕으로 주말 루틴을 제안하며 마무리해라.`
  });

  return openai({ messages: msgs });
}

/* 호출 2 — 분석가 역할. 누적 추론 + 이번 발화 노출 속성. */
async function analysisCall(history, userText) {
  const log = [...history, { role: 'user', text: userText }]
    .map((m, i) => `[${m.role === 'bot' ? 'AI' : '사용자'}] ${m.text}`)
    .join('\n');

  const raw = await openai({
    messages: [
      { role: 'system', content: ANALYST_SYSTEM },
      { role: 'user', content:
        `다음은 지금까지의 대화 로그다. 마지막 [사용자] 발화가 이번 턴이다.\n\n${log}` }
    ],
    response_format: {
      type: 'json_schema',
      json_schema: { name: 'analysis', strict: true, schema: ANALYSIS_SCHEMA }
    }
  });
  return JSON.parse(raw);
}

/* ── 라우팅 ───────────────────────────────────────── */

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

const server = http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/api/turn') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', async () => {
      const t0 = Date.now();
      let turnNo = '?';
      try {
        const { history = [], userText = '', turn = 0 } = JSON.parse(body);
        turnNo = turn;
        console.log(`→ turn ${turn}  history=${history.length}  "${userText.slice(0, 40)}"`);

        /* 두 호출을 병렬로 돌려 지연을 흡수한다 */
        const [reply, analysis] = await Promise.all([
          replyCall(history, userText, turn + 1),
          analysisCall(history, userText)
        ]);

        console.log(`← turn ${turn}  ${Date.now() - t0}ms  inferences=${analysis.inferences.length}  disclosed=[${analysis.disclosed}]`);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ reply, ...analysis }));
      } catch (e) {
        console.error(`✗ turn ${turnNo}  ${Date.now() - t0}ms\n`, e);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: String(e.message || e) }));
      }
    });
    return;
  }

  /* 정적 파일 */
  const file = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  const full = path.join(__dirname, path.normalize(file).replace(/^(\.\.[/\\])+/, ''));
  fs.readFile(full, (err, data) => {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(full)] || 'application/octet-stream',
      /* 개발 중이라 캐시를 끈다. 브라우저가 옛 app.js 를 들고 있으면
         새 저장 데이터와 어긋나 조용히 터진다. */
      'Cache-Control': 'no-store, no-cache, must-revalidate'
    });
    res.end(data);
  });
});

server.listen(PORT, () => {
  console.log(`decision-evolution pilot → http://localhost:${PORT}  (model: ${MODEL})`);
});
