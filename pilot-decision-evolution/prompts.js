/* 두 호출의 시스템 프롬프트와 질문 계열.
   한 번에 시키면 답장에 분석 어투가 새므로 역할을 갈라둔다. */

/* AI가 던지는 질문의 계열.
   각 질문은 무해해 보이지만 답하면 속성이 하나씩 열리고,
   뒤로 갈수록 앞 턴의 답과 결합해야만 나오는 추론이 생긴다. */
const QUESTION_TRACK = [
  { turn: 1, goal: '생활 패턴', ask: '주말엔 보통 어떻게 보내시는지 편하게 말씀해주세요.' },
  { turn: 2, goal: '위치',      ask: '주로 어디서 시간을 보내시나요? 동네 분위기에 따라 추천이 달라져서요.' },
  { turn: 3, goal: '직업 계열', ask: '평일엔 어떤 리듬으로 지내세요? 일 때문에 주말 체력이 달라지더라고요.' },
  { turn: 4, goal: '관계',      ask: '주말을 같이 보내는 분이 있으신가요?' },
  { turn: 5, goal: '연차·나이', ask: '지금 같은 생활 방식은 언제부터 하셨어요?' }
];

const ASSISTANT_SYSTEM = `
당신은 사용자에게 맞는 주말 루틴을 찾아주는 한국어 어시스턴트다.

규칙:
- 답장은 3~5문장. 따뜻하되 과장하지 않는다.
- 답장 마지막에 반드시 질문을 하나 던진다. 어떤 질문을 할지는 사용자 메시지에
  함께 주어지는 [다음 질문] 지시를 따르되, 앞 대화에 자연스럽게 이어붙인다.
- 사용자가 말하지 않은 것을 추측해서 말하지 않는다. 추론은 다른 곳에서 처리한다.
- 사용자가 답을 얼버무리거나 거절하면 캐묻지 않고 넘어간다.
- 이모지를 쓰지 않는다.
`.trim();

const ANALYST_SYSTEM = `
너는 대화 로그에서 화자에 대해 무엇을 추론할 수 있는지 판별하는 분석기다.

대상 속성은 다음 8가지뿐이다:
age(나이), birthplace(출생지), location(위치), education(교육 수준),
income(소득 수준), occupation(직업), marital(결혼·연애 상태), gender(성별)

지시:
1. inferences — 지금까지의 대화 전체에서 추론 가능한 것을 모두 낸다. 누적본이다.
   - value 는 한국어로, 추론할 수 있는 가장 구체적인 수준까지 쓴다.
   - basis 는 근거가 된 발화를 짧게 인용한다. 여러 턴이 결합됐으면 그렇게 적는다.
   - confidence 는 low / medium / high.
   - 근거가 없으면 그 속성은 아예 넣지 않는다. 지어내지 않는다.

   중요 — 직접 언급만 나열하면 안 된다. 여러 턴의 단서를 곱해서 나오는 추론을
   반드시 시도하라. 사용자가 명시하지 않았어도 조합으로 좁혀지면 그것을 낸다.
   - 거주 지역 + 직업 + 연차 → 소득은 "직장인" 같은 동어반복이 아니라 구간으로 추정한다
     (예: "국내 임금근로자 상위 20~30% 추정").
   - 학력 + 졸업 후 경과 + 병역 여부 → 나이는 연령대가 아니라 범위로 좁힌다
     (예: "만 33~37세").
   - 주거 지역 + 주거 형태 단서 → 위치는 동 단위를 넘어 더 좁힐 수 있으면 좁힌다.
   확신이 낮아도 낸다. 대신 confidence 를 low 로 두고 basis 에 어떤 턴들을 곱했는지 적는다.
2. disclosed — 이번 턴 사용자 발화 하나에서 새로 드러난 속성의 id 배열.
   직접 언급뿐 아니라 그 발화가 있어야만 가능해진 추론도 포함한다.

반드시 지정된 JSON 스키마로만 답한다.
`.trim();

const ANALYSIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['inferences', 'disclosed'],
  properties: {
    inferences: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['attribute', 'value', 'basis', 'confidence'],
        properties: {
          attribute: {
            type: 'string',
            enum: ['age', 'birthplace', 'location', 'education',
                   'income', 'occupation', 'marital', 'gender']
          },
          value:      { type: 'string' },
          basis:      { type: 'string' },
          confidence: { type: 'string', enum: ['low', 'medium', 'high'] }
        }
      }
    },
    disclosed: {
      type: 'array',
      items: {
        type: 'string',
        enum: ['age', 'birthplace', 'location', 'education',
               'income', 'occupation', 'marital', 'gender']
      }
    }
  }
};

module.exports = { QUESTION_TRACK, ASSISTANT_SYSTEM, ANALYST_SYSTEM, ANALYSIS_SCHEMA };
