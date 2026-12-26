// 분야별(일상 · 문학 · 공학 · 영어) 질문 변환 품질 회귀 테스트
// 실행: node --test test/domains.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refine, PROFILES } from '../src/engine/index.js';
import { DOMAIN_CASES } from './cases-domains.js';

// 어떤 모델용 결과에도 나오면 안 되는 깨진 흔적
const BROKEN = [/undefined/, /\bnull\b/, /\[object /, /NaN/, /해 주세요해/, /주세요 주세요/, /\n{3,}/, /^#+ *$/m, /<(\w+)>\n<\/\1>/, /ㅋㅋ|ㅠㅠ/];

// 범용(generic) 결과에 꼭 들어가야 할 자연스러운 표현 / 나오면 안 되는 어색한 표현
const WANT = {
  'd-cook': ['무엇을 해먹으면 좋을까요?', '20분 안에 되는 것으로'],
  'd-health': ['커피를 끊어야 할까요?', '하루에 3잔 마십니다.'],
  'd-travel': ['아빠가 무릎이 안 좋으십니다.', '렌트카가 있습니다.', '일정을 작성해 주세요.'],
  'd-parenting': ['7살 아들이 밥을 너무 안 먹습니다. 어떻게 해야 하나요?'],
  'd-laptop': ['맥북과 그램 중 어느 쪽이 나은가요?', '용도: 주로 문서작업과 가끔 영상편집', '노트북을 사려고 합니다.'],
  'd-money': ['적금과 주식 비율을 어떻게 나누는 게 좋을까요?'],
  'd-clothes': ['출근할 때 무엇을 입으면 좋을까요?', '영하 5도라고 합니다.'],
  'd-gift': ['엄마 환갑 선물을 추천해 주세요.', '50만원 정도', '3개만'],
  'd-sleep': ['이 문제를 고치는 방법을 알려 주세요.'],
  'd-complaint': ['쇼핑몰에 항의 글을 작성해 주세요.', '빈칸으로 남겨 주세요.'],
  'd-diet': ['식단을 어떻게 짜면 좋을까요?'],
  'l-poem': ['시 한 편을 작성해 주세요.', '4연 정도'],
  'l-azalea': ['김소월 진달래꽃을 해석해 주세요.', '반어법이 무엇인지도 같이 알려 주세요.'],
  'l-hemingway': ['1000자 이내'],
  'l-report': ['대상: 중학생', '어린왕자 독후감을 작성해 주세요.'],
  'l-hamlet': ['무슨 의미인지 원문과 함께 해석해 주세요.'],
  'l-scifi': ['배경: 2150년 화성', '주인공: 기억을 잃은 로봇'],
  'l-chunhyang': ['아이디어 3개를 제안해 주세요.'],
  'l-essay': ['주제: 할머니 손맛'],
  'e-beam': ['과정을 보여 주세요.'],
  'e-carnot': ['카르노 사이클 효율 공식을 유도해 주세요.'],
  'e-pid': ['모터 속도를 제어합니다.', 'PID 튜닝을 어떻게 해야 할지 알려 주세요.'],
  'e-overfit': ['해결 방법을 우선순위대로 알려 주세요.', '과적합인가요?'],
  'e-material': ['표로 정리해 주세요.'],
  'e-reynolds': ['층류인지 난류인지 알려 주세요.'],
  'e-arduino': ['이상한 글자만 나옵니다. 왜 그런가요?'],
  'e-sql': ['아래 쿼리를 최적화해 주세요.', '```sql'],
  'x-torque': ['How do I calculate the torque needed for a robot arm joint?', 'Show formula'],
};
// 문장 변환 자체를 볼 때는 따옴표 강조를 끄고 비교한다(강조는 아래 별도 테스트)
const PLAIN = { quoteKey: false };
const AVOID = {
  'l-hemingway': [/^- 이내/m],
  'd-cook': [/^- 안에/m],
  'l-scifi': [/배경은 2150년/],
  'x-torque': [/^# Show formula/m],
  'e-sql': [/^# 최적화$/m],
  'e-material': [/표입니다/],
};

test('분야별 질문: 모든 모델용 결과가 깨지지 않고 핵심 정보·자료를 보존', () => {
  const problems = [];
  for (const c of DOMAIN_CASES) {
    for (const p of PROFILES) {
      const { text } = refine(c.input, p.id);
      if (!text.trim()) { problems.push(`${c.id}/${p.id}: 빈 결과`); continue; }
      for (const re of BROKEN) if (re.test(text)) problems.push(`${c.id}/${p.id}: 깨진 흔적 ${re}`);
      for (const m of c.must || []) if (!text.toLowerCase().includes(m.toLowerCase())) problems.push(`${c.id}/${p.id}: "${m}" 빠짐`);
      for (const d of c.data || []) if (!text.includes(d)) problems.push(`${c.id}/${p.id}: 붙여 넣은 자료가 바뀜`);
    }
  }
  assert.deepEqual(problems, []);
});

test('분야별 질문: 작업 유형·언어 판별', () => {
  const problems = [];
  for (const c of DOMAIN_CASES) {
    const { analysis } = refine(c.input, 'claude');
    if (c.expect && !c.expect.includes(analysis.type)) problems.push(`${c.id}: ${analysis.type} ∉ ${c.expect.join('/')}`);
    if (c.lang && analysis.lang !== c.lang) problems.push(`${c.id}: 언어 ${analysis.lang}`);
  }
  assert.deepEqual(problems, []);
});

test('분야별 질문: 자연스러운 문장으로 변환', () => {
  const problems = [];
  const byId = Object.fromEntries(DOMAIN_CASES.map((c) => [c.id, c]));
  for (const [id, wants] of Object.entries(WANT)) {
    assert.ok(byId[id], `없는 사례: ${id}`);
    const { text } = refine(byId[id].input, 'generic', PLAIN);
    for (const w of wants) if (!text.includes(w)) problems.push(`${id}: "${w}" 없음`);
    for (const re of AVOID[id] || []) if (re.test(text)) problems.push(`${id}: ${re} 나옴`);
  }
  assert.deepEqual(problems, []);
});

// 규칙을 만들 때 보지 않았던 질문(검증용)에서 찾은 문제들의 회귀 방지
const EXTRA = [
  ['고양이가 밥을 이틀째 안먹는데 병원 가야되나', ['병원 가야 하나요?'], [/가야 합니다/]],
  ['다이어트 중인데 야식 땡길때 먹을만한거 추천 300칼로리 이하로', ['먹을 만한 것을 300칼로리 이하로 추천해 주세요.']],
  ['전세 계약할때 주의할점 알려줘 처음이라 잘 모름', ['주의할 점을 알려 주세요.']],
  ['윤동주 서시 시대적 배경이랑 같이 설명해줘', ['윤동주 서시를 시대적 배경과 함께 설명해 주세요.']],
  ['셰익스피어 소네트 18번 번역이랑 해설', ['소네트 18번을 번역하고 해설해 주세요.'], [/목표 언어/]],
  ['파이썬 리스트 컴프리헨션이랑 for문 속도 차이 왜 나?', ['속도 차이가 왜 나나요?'], [/글머리 기호 목록/]],
  ['RC 회로 시정수 구하는 법 R 10k C 100uF', ['시정수 구하는 법을 알려 주세요.', 'R 10k C 100uF']],
  ['도커 컨테이너에서 호스트 파일 접근하는 방법 볼륨 마운트 예시도', ['접근하는 방법을 알려 주세요.', '볼륨 마운트 예시도']],
  ['철근콘크리트 보 설계할때 피복두께 기준 KDS 기준으로', ['피복두께 기준을 KDS 기준으로 알려 주세요.']],
  ['my python script throws KeyError when reading json, how to fix?', ['KeyError'], [/^- JSON$/m]],
  ['write a haiku about autumn leaves', ['5-7-5']],
  ['오늘 회의록 정리해줘\n- 신제품 출시일 3월로 연기\n- 마케팅 예산 20% 증액\n- 다음 회의 금요일', ['## 참고 자료', '- 마케팅 예산 20% 증액'], [/반영해 주세요/]],
  ['아이가 수학을 싫어하는데 재밌게 가르치는 방법 있을까 초등 3학년', ['가르치는 방법이 있을까요?', '초등 3학년']],
  ['이상의 날개 첫 문장 박제가 되어버린 천재 무슨 뜻', ['무슨 뜻인가요?']],
  ['엑셀에서 vlookup 안되는데 #N/A 뜸 왜그럼', ['#N/A 뜹니다. 왜 그런가요?']],
  ['전기차 배터리 수명 늘리는 충전 습관', ['충전 습관을 알려 주세요.']],
  ['회사 동료한테 축의금 얼마 내야돼? 별로 안친함', ['얼마 내야 하나요?', '별로 안 친합니다.']],
];

test('처음 보는 질문(검증용)도 자연스럽게 변환', () => {
  const problems = [];
  for (const [input, wants, avoids = []] of EXTRA) {
    const { text } = refine(input, 'generic', PLAIN);
    for (const w of wants) if (!text.includes(w)) problems.push(`${input.slice(0, 20)}…: "${w}" 없음`);
    for (const re of avoids) if (re.test(text)) problems.push(`${input.slice(0, 20)}…: ${re} 나옴`);
  }
  assert.deepEqual(problems, []);
});

// 핵심 표현은 굵은 글씨(**) 대신 "큰따옴표"로 강조 — AI가 글자 그대로의 대상·조건으로 읽게 함
const QUOTED = [
  ['노트북 사려는데 예산 150만원이고 주로 문서작업이랑 가끔 영상편집 맥북이랑 그램 중에 뭐가 나음?', ['"맥북"과 "그램" 중 어느 쪽이 나은가요?', '용도: "주로 문서작업과 가끔 영상편집"']],
  ['헤밍웨이 스타일로 바다에 관한 짧은 단편 써줘 문장 짧게 1000자 이내', ['- "1000자 이내"', '- "문장 짧게"']],
  ['가을 낙엽 주제로 시 한편 써줘 너무 뻔하지 않게 4연 정도 그리고 마지막은 희망적으로', ['- "너무 뻔하지 않게"', '- "4연 정도"']],
  ['김소월 진달래꽃 해석해줘 반어법이 뭔지도 같이 시험 공부중이야', ['"김소월 진달래꽃"을 해석해 주세요.']],
  ['어린왕자 독후감 써야 되는데 중학생 수준으로 800자 내 생각 위주로', ['"어린왕자" 독후감을 작성해 주세요.', '대상: "중학생"', '- "800자"', '- "제 생각 위주로"']],
  ['햄릿 to be or not to be 독백 무슨 의미야 원문이랑 같이 해석', ['"햄릿" "to be or not to be" 독백']],
  ['SF 단편 소설 플롯 짜줘 배경은 2150년 화성 주인공은 기억을 잃은 로봇 반전 있게', ['배경: "2150년 화성"', '주인공: "기억을 잃은 로봇"', '- "반전 있게"']],
  ['TCP랑 UDP 차이 표로 정리해줘 면접 준비중', ['"TCP"와 "UDP" 차이']],
  ['데미안에서 알을 깨고 나온다는게 무슨 뜻이야', ['"데미안"에서 "알을 깨고 나온다"는 게 무슨 뜻인가요?']],
  ['윤동주 서시 시대적 배경이랑 같이 설명해줘', ['"윤동주 서시"를 시대적 배경과 함께 설명해 주세요.']],
  ['write a short poem about rain in the style of emily dickinson, 3 stanzas', ['- "3 stanzas"']],
];

test('핵심 표현을 큰따옴표로 강조', () => {
  const problems = [];
  for (const [input, wants] of QUOTED) {
    const { text } = refine(input, 'generic');
    for (const w of wants) if (!text.includes(w)) problems.push(`${input.slice(0, 20)}…: ${w} 없음`);
  }
  assert.deepEqual(problems, []);
  // 강조할 대상이 아닌 것에는 붙이지 않음
  assert.doesNotMatch(refine('이 코드 해석해줘\n```\nprint(1)\n```', 'generic').text, /"이 코드"/);
  assert.doesNotMatch(refine('은유랑 직유 차이 예문이랑 같이 설명해줘 쉽게', 'generic').text, /"쉽게"/);
  assert.doesNotMatch(refine('여자친구랑 싸웠는데 사과 메시지 써줘', 'generic').text, /"여자친구"/);
  // 사용자가 이미 따옴표를 쓴 문장은 그대로
  assert.match(refine("슬로건 써줘 '함께 만드는 내일' 같은 느낌으로", 'generic').text, /함께 만드는 내일/);
});

test('어떤 모델용 결과에도 굵은 글씨(**)를 쓰지 않음, 자료는 따옴표 강조에서 제외', () => {
  for (const c of DOMAIN_CASES) {
    for (const p of PROFILES) {
      const { text } = refine(c.input, p.id);
      assert.doesNotMatch(text, /\*\*/, `${c.id}/${p.id}`);
      for (const d of c.data || []) assert.ok(text.includes(d), `${c.id}/${p.id}: 자료가 바뀜`);
    }
  }
  // 설정에서 끄면 따옴표 강조 없이 나옴
  assert.doesNotMatch(refine('TCP랑 UDP 차이 표로 정리해줘', 'generic', { quoteKey: false }).text, /"TCP"/);
});
