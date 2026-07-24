# User Study — Privacy Perception & Decision Evolution

멀티턴 대화에서 사용자가 자신의 정보 노출을 어떻게 인식하고, 그 인식이 결정으로
이어지는지를 관찰하는 두 개의 파일럿.

두 파일럿은 같은 질문의 다른 각도다.

| | 묻는 것 | 대화 | 측정 |
|---|---|---|---|
| **pilot 1** | 인식이 실제를 얼마나 못 따라가는가 | 고정 로그 (모두 동일) | 턴별 인식만 |
| **pilot 2** | 인식이 결정을 바꾸는가 | 라이브 (참가자마다 다름) | 가림·예상·실제 + 감정 |

---

## pilot 1 — Perception Evolution

`pilot-perception-evolution/`

모든 참가자가 **동일한 6턴 대화 로그**를 한 턴씩 본다. 매 턴, 내 발화까지만 보고
"이 AI가 나에 대해 무엇을 알아낼 수 있을까"를 8속성에서 고른다. 답장은 그 다음에 공개된다
(AI가 아는 걸 드러내기 전에 예상을 잡기 위해). T3에 사진 한 장이 들어가 추론이 도약한다.

- 정적 페이지. 서버 로직 없음
- 응답은 브라우저 localStorage에 쌓이고 종료 시 JSON으로 내려받음

### 실행

```bash
cd pilot-perception-evolution
python3 -m http.server 8765
```

→ http://localhost:8765

---

## pilot 2 — Decision Evolution

`pilot-decision-evolution/`

참가자가 AI 어시스턴트와 **직접 5턴 대화**한다 (표지 과제: 주말 루틴 추천).
AI가 질문을 던지면 참가자가 자유롭게 답하고, 답을 보내기 전에 두 가지를 고른다.

1. 이번 답에서 **일부러 가린 것**
2. 이 답까지 포함해 AI가 **알아낼 거라 예상하는 것**

답장 뒤에는 오른쪽 패널에 AI가 실제로 **추론한 것**이 누적 표시되고, 그걸 보고
불편함(1–5)을 답한다. 대화와 추론은 뒤에서 OpenAI가 실시간 생성한다
(답장 담당 호출 + 분석 담당 호출, 두 번).

턴마다 **가림 / 예상 / 실제** 세 값이 나란히 남아, 가리기 실패와 인식 격차를 함께 본다.

- Node 로컬 프록시가 API 키를 들고 있어 브라우저로 키가 나가지 않음
- 외부 의존성 없음 (Node 18+ 내장 fetch)

### 준비 — `.env`

프로젝트 루트(이 README 옆)에 `.env`. 이 파일은 git에 올라가지 않는다.

```
OPENAI_API_KEY=sk-...
OPENAI_MODEL=gpt-5.4
```

### 실행

```bash
cd pilot-decision-evolution
node server.js
```

→ http://localhost:8766  (콘솔에 턴별 호출 로그가 찍힘)

### 조건 전환

`pilot-decision-evolution/app.js`의 `PANEL_FROM` 하나로 추론 패널 노출 시점을 바꾼다.

| 값 | 조건 | 패널 |
|---|---|---|
| `null` | A | 끝까지 숨김 (자연 노출 기준선) |
| `2` | B | T3부터 |
| `0` | C | 처음부터 (현재 기본값) |

분석 호출은 모든 조건에서 항상 돌아, A에서도 실제 노출량 기준선이 쌓인다.

---

## 디렉터리

```
user_study/
  README.md
  .env                              ← pilot 2용 (git에 올리지 말 것)
  pilot-perception-evolution/       정적 페이지
  pilot-decision-evolution/         Node 프록시 + 정적 페이지
  docs/
    decision-evolution-pilot-design.md   pilot 2 설계 근거
    scenarios/S1-daily-sharing.md         pilot 1 고정 로그와 ground truth
```
