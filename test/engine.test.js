// 엔진 단위 테스트 — 실행: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refine, PROFILES, cleanLLMOutput, buildPolishMessages, applyPolish, reviewPolishedLine, pickPolishLines } from '../src/engine/index.js';
import { CASES } from './cases.js';

const BAD = [/undefined/, /\bnull\b/, /\[object /, /NaN/, /해 주세요해/, /주세요 주세요/, /\n{3,}/, /^#+ *$/m, /<(\w+)>\n<\/\1>/];

for (const c of CASES) {
  test(`case: ${c.id}`, () => {
    for (const p of PROFILES) {
      const r = refine(c.input, p.id);
      if (c.emptyOk && (r.empty || !r.text.trim())) continue;
      assert.ok(r.text.trim().length > 0, `${p.id}: 결과가 비었음`);
      for (const re of BAD) assert.ok(!re.test(r.text), `${p.id}: 금지 패턴 ${re} 발견\n${r.text}`);
      assert.ok(!/ㅋㅋ|ㅠㅠ|(?<![가-힣])음(?![가-힣])|\blol\b|\bum\b/.test(r.text), `${p.id}: 군더더기 말이 남음\n${r.text}`);
      for (const m of c.must || []) assert.ok(r.text.toLowerCase().includes(m.toLowerCase()), `${p.id}: 핵심 표현 "${m}" 누락\n${r.text}`);
      for (const d of c.data || []) assert.ok(r.text.includes(d), `${p.id}: 자료가 원문 그대로 보존되지 않음 → ${d.slice(0, 40)}\n${r.text}`);
    }
    if (c.expect) {
      const r = refine(c.input, 'claude');
      assert.ok(c.expect.includes(r.analysis.type), `유형 ${r.analysis.type} (기대: ${c.expect.join('/')})`);
    }
    if (c.lang) assert.equal(refine(c.input, 'generic').analysis.lang, c.lang);
  });
}

test('모델별 특성이 결과에 반영됨', () => {
  const input = CASES.find((c) => c.id === 'presentation').input;
  assert.match(refine(input, 'claude').text, /<task>[\s\S]*<\/task>/);
  assert.match(refine(input, 'gpt').text, /^# 역할과 목표/m);
  assert.doesNotMatch(refine(input, 'gpt-reasoning').text, /단계적으로 생각/);
  assert.match(refine(input, 'gemini').text, /^"역할": /m);
  assert.match(refine(input, 'perplexity').text, /출처/);
  assert.match(refine(input, 'llama').text, /### 중요/);
  const math = CASES.find((c) => c.id === 'math').input;
  assert.match(refine(math, 'deepseek').text, /\\boxed\{\}/);
  assert.doesNotMatch(refine(math, 'claude').text, /\\boxed\{\}/);
  const slogan = CASES.find((c) => c.id === 'slogan-example').input;
  assert.doesNotMatch(refine(slogan, 'perplexity').text, /^#+ 예시/m); // Perplexity는 few-shot 예시 섹션 없음
  assert.match(refine(slogan, 'perplexity').text, /참고할 느낌/);
  assert.match(refine(slogan, 'claude').text, /<example>/);
});

test('옵션: 역할 끄기, 기본 형식 끄기, 영어 제목', () => {
  const input = CASES.find((c) => c.id === 'presentation').input;
  const off = refine(input, 'claude', { addRole: false, typeDefaults: false });
  assert.doesNotMatch(off.text, /<role>/);
  assert.doesNotMatch(off.text, /<output_format>/);
  const en = refine(input, 'gpt', { headingLang: 'en' });
  assert.match(en.text, /^# Role and Objective/m);
  assert.match(en.text, /PPT 대본/); // 본문은 원래 언어 유지
});

test('부족한 정보 감지 → 먼저 질문하도록 지시', () => {
  const r = refine('블로그 글 써줘 주제는 캠핑', 'claude');
  assert.ok(r.analysis.missing.length >= 2);
  assert.match(r.text, /먼저 질문/);
  const r2 = refine('블로그 글 써줘 주제는 캠핑', 'claude', { askIfMissing: false });
  assert.doesNotMatch(r2.text, /먼저 질문/);
});

test('로컬 AI 출력 정리', () => {
  assert.equal(cleanLLMOutput('<think>고민</think>\n# 결과'), '# 결과');
  assert.equal(cleanLLMOutput('```markdown\n# 결과\n```'), '# 결과');
  assert.equal(cleanLLMOutput('<think>아직'), '');
});

test('로컬 AI 문장 다듬기: 틀·코드·자료는 보내지 않음', () => {
  const c = CASES.find((x) => x.id === 'coding-error');
  const r = refine(c.input, 'gpt');
  const { items } = pickPolishLines(r.text, c.input);
  assert.ok(items.length > 0);
  for (const it of items) {
    assert.doesNotMatch(it.text, /^#|^<|```|import requests|TypeError/);
  }
  // 엔진이 넣은 고정 문구(출력 형식 기본값 등)는 보내지 않음
  assert.ok(!items.some((it) => /코드 블록|주석 추가/.test(it.text)));
  const m = buildPolishMessages(c.input, r.text, 'ko');
  assert.match(m.system, /Never add information/);
  assert.match(m.user, /1\. /);
});

test('로컬 AI 문장 다듬기: 검사와 반영', () => {
  assert.equal(reviewPolishedLine('PPT 대본 작성해 주세요.', 'PPT 대본을 작성해 주세요.').ok, true);
  assert.equal(reviewPolishedLine('5분 정도 분량으로', '10분 정도 분량으로').reason, '숫자가 바뀜');
  assert.equal(reviewPolishedLine('PPT 대본 작성해 주세요.', '발표 대본을 작성해 주세요.').reason, '영어 용어가 빠짐');
  assert.equal(reviewPolishedLine('하루에 몇 분 해야 하나요?', '하루에 몇 분 운동하면 됩니다.').reason, '질문이 사라짐');
  assert.equal(reviewPolishedLine('비 올 수도 있습니다.', '고기는 삼겹살과 목살, 소시지를 준비하고 텐트와 타프를 꼭 챙기세요.').ok, false);
  assert.equal(reviewPolishedLine('비 올 수도 있습니다.', '## 날씨').reason, '형식이 바뀜');

  const input = '주말에 친구들이랑 캠핑 가는데 준비물 리스트 만들어줘 그리고 요리 메뉴도 추천해줘 4명이고 1박2일 근데 다들 고기 좋아함 아 그리고 비 올수도 있음';
  const r = refine(input, 'gemini');
  const m = buildPolishMessages(input, r.text, 'ko');
  const n = m.picked.items.length;
  // 1번만 좋은 제안, 2번은 숫자를 지어냄, 나머지는 답 없음
  const first = m.picked.items[0].text;
  const reply = `1. ${first.replace('주말에', '이번 주말에')}\n2. 10명이 갑니다.`;
  const res = applyPolish(r.text, m.picked, reply);
  assert.equal(res.changed, 1);
  assert.equal(res.rejected, 1);
  assert.equal(res.waitingLines.length, n - 2);
  assert.match(res.text, /이번 주말에/);
  assert.doesNotMatch(res.text, /10명/);
  // 틀은 그대로
  const heads = (t) => t.split('\n').filter((l) => /^#|^\*\*|^---/.test(l)).join('\n');
  assert.equal(heads(res.text), heads(r.text));
});

test('아주 긴 입력도 빠르게 처리', () => {
  const big = CASES.map((c) => c.input).join('\n').repeat(20);
  const t0 = performance.now();
  for (const p of PROFILES) refine(big, p.id);
  const ms = performance.now() - t0;
  assert.ok(ms < 3000, `너무 느림: ${ms.toFixed(0)}ms`);
});

test('로컬 AI 문장 다듬기: 실측에서 찾은 뜻 바뀜은 거절', () => {
  const raw = '월급 250 받는데 사회초년생임 목돈 모으고 싶어 LED 3개 직렬로 연결하는데 저항 몇옴 너무 감정적이지 않게 써줘 이 쿼리 너무 느린데 예산 150만원';
  const R = (o, s) => reviewPolishedLine(o, s, raw);
  assert.match(R('월급 250 받습니다.', '월 급여가 250만원입니다.').reason, /단위/);
  assert.match(R('목돈 모으고 싶습니다.', '큰 돈을 모으고 싶습니다.').reason, /핵심 낱말/);
  assert.match(R('전원 12V면 저항 몇 옴 써야 하나요?', '전원 12V면 저항 몇 옮 써야 하나요?').reason, /단위/);
  assert.equal(R('LED 3개 직렬로 연결합니다.', 'LED 3개 직렬로 연결하는데,').reason, '문장이 끝나지 않음');
  assert.match(R('너무 감정적이지 않게 작성해 주세요.', '항의 글은 차분하고 명확하게 작성해 주세요.').reason, /핵심 낱말/);
  assert.equal(R('이 쿼리 너무 느립니다.', '이 쿼리가 너무 느립니다. 개선 부탁드립니다.').reason, '문장이 덧붙음');
  assert.equal(R('목돈 모으고 싶습니다.', '목돈 모으고 싶어').reason, '존댓말이 사라짐');
  // 좋은 고침은 통과, 띄어쓰기만 바꾼 것은 원래 문장 유지
  assert.equal(R('예산 150만원입니다.', '예산은 150만 원입니다.').ok, true);
  assert.equal(R('해결 방법을 알려 주세요.', '해결 방법을 알려주세요.').text, '해결 방법을 알려 주세요.');
});

test('로컬 AI 문장 다듬기: 붙여 넣은 자료(원문)는 절대 보내지 않음', () => {
  const raw = '논문 초록 영어로 번역해줘\n본 연구에서는 딥러닝 기반의 균열 검출 모델을 제안한다. 제안한 모델은 기존 방법 대비 검출 정확도를 12% 향상시켰다.';
  for (const p of PROFILES) {
    const draft = refine(raw, p.id).text;
    const picked = pickPolishLines(draft, raw);
    assert.ok(!picked.items.some((it) => /균열 검출/.test(it.text)), `${p.id}: 자료가 다듬기 대상에 들어감`);
  }
  // 번호 뒤에 점이 하나 더 붙은 답(". 문장")도 정리
  const draft = refine('냉장고에 계란이랑 양파 김치밖에 없는데 저녁 뭐 해먹지', 'generic').text;
  const msgs = buildPolishMessages('냉장고에 계란이랑 양파 김치밖에 없는데 저녁 뭐 해먹지', draft, 'ko');
  const reply = msgs.picked.items.map((it, n) => `${n + 1}.. ${it.text.replace('양파 김치', '양파, 김치')}`).join('\n');
  const applied = applyPolish(draft, msgs.picked, reply);
  assert.match(applied.text, /양파, 김치/);
  assert.doesNotMatch(applied.text, /^\s*-?\s*\./m);
});

test('로컬 AI 문장 다듬기: 말투·맞춤법·화자 바뀜 거절, 군더더기 정리', () => {
  const raw = '내가 약속 시간에 늦어서 사회초년생임 목돈 모으고 싶어 마지막은 희망적으로 LED 순방향 전압 2V 전류 20mA';
  const R = (o, s) => reviewPolishedLine(o, s, raw);
  assert.equal(R('제가 약속 시간에 늦었습니다.', '내가 약속 시간에 늦었습니다.').reason, '존댓말이 사라짐');
  assert.equal(R('사회초년생입니다.', '사회초년생임니다.').reason, '맞춤법 오류');
  assert.equal(R('목돈 모으고 싶습니다.', '목돈을 모으고 싶어합니다.').reason, '뜻이 달라짐');
  assert.equal(R('마지막은 희망적으로', '그리고 마지막은 희망적으로').text, '마지막은 희망적으로');
  assert.equal(R('LED 순방향 전압 2V 전류 20mA입니다.', 'LED 순방향 전압 2V, 전류 20mA 입니다.').text, 'LED 순방향 전압 2V, 전류 20mA입니다.');
});

test('로컬 AI 문장 다듬기: "따옴표"로 강조한 표현은 그대로 지킴', () => {
  const raw = '노트북 사려는데 맥북이랑 그램 중에 뭐가 나음? 김소월 진달래꽃 해석해줘 1000자 이내';
  const R = (o, s) => reviewPolishedLine(o, s, raw);
  assert.equal(R('"맥북"과 "그램" 중 어느 쪽이 나은가요?', '"맥북"과 "그램" 중에서 어느 쪽이 더 나은가요?').ok, true);
  assert.equal(R('"맥북"과 "그램" 중 어느 쪽이 나은가요?', '맥북과 그램 중 어느 쪽이 나은가요?').reason, '강조한 표현이 바뀜');
  assert.equal(R('"김소월 진달래꽃"을 해석해 주세요.', '"김소월"의 "진달래꽃"을 해석해 주세요.').reason, '강조한 표현이 바뀜');
  // 통째로 강조한 조건("1000자 이내")과 항목 값은 보내지 않음
  const draft = refine('헤밍웨이 스타일로 바다에 관한 짧은 단편 써줘 문장 짧게 1000자 이내', 'generic').text;
  const picked = pickPolishLines(draft, '헤밍웨이 스타일로 바다에 관한 짧은 단편 써줘 문장 짧게 1000자 이내');
  assert.ok(!picked.items.some((it) => /^"/.test(it.text.trim())), JSON.stringify(picked.items));
});

test('로컬 AI 모델 자동 선택: 설치된 모델 중 가장 큰 대화용 모델', async () => {
  const { pickLargestModel, rankModels, scaleLabel } = await import('../src/engine/index.js');
  const info = [
    { name: 'nomic-embed-text:latest', size: 274e6, params: '137M', family: 'nomic-bert' },
    { name: 'exaone3.5:2.4b', size: 1.6e9, params: '2.7B', family: 'exaone' },
    { name: 'qwen2.5:14b', size: 9e9, params: '14.8B', family: 'qwen2' },
    { name: 'qwen2.5:3b', size: 1.9e9, params: '3.1B', family: 'qwen2' },
  ];
  assert.equal(pickLargestModel(info), 'qwen2.5:14b');
  assert.deepEqual(rankModels(info).map((m) => m.name), ['qwen2.5:14b', 'qwen2.5:3b', 'exaone3.5:2.4b']);
  // 크기 정보가 없으면 이름의 ":7b"나 파일 크기로 어림
  assert.equal(pickLargestModel([{ name: 'gemma2:2b' }, { name: 'llama3.1:8b' }]), 'llama3.1:8b');
  assert.equal(pickLargestModel([{ name: 'a', size: 2e9 }, { name: 'b', size: 5e9 }]), 'b');
  assert.equal(pickLargestModel([{ name: 'bge-m3:latest', params: '567M' }]), '');
  assert.equal(scaleLabel(14.8e9), '15B');
  assert.equal(scaleLabel(3.1e9), '3.1B');
});
