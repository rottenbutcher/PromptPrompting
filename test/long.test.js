// 긴 프롬프트(여러 요청·조건·상황 설명이 섞인 500자 안팎 입력)가 잘 정리되는지 검사
import test from 'node:test';
import assert from 'node:assert/strict';
import { refine, PROFILES } from '../src/engine/index.js';
import { LONG_CASES } from './cases-long.js';

const PLAIN = { quoteKey: false };
const get = (id) => LONG_CASES.find((c) => c.id === id);
const run = (id, model = 'claude') => refine(get(id).text, model, PLAIN);
const has = (arr, re) => arr.some((x) => re.test(x));

test('긴 입력: 8개 모델 모두 — 숫자가 하나도 빠지지 않고, 깨진 어미·굵은 글씨가 없다', () => {
  for (const c of LONG_CASES) {
    const nums = [...new Set(c.text.match(/\d+(?:\.\d+)?/g) || [])];
    for (const p of PROFILES) {
      const out = refine(c.text, p.id).text;
      for (const n of nums) assert.ok(out.includes(n), `${c.id}/${p.id}: 숫자 ${n} 빠짐`);
      assert.ok(!/\*\*/.test(out), `${c.id}/${p.id}: 굵은 글씨`);
      assert.ok(!/하입니다|해입니다|야입니다|한데입니다|이걸을|입니다입니다|주세요 주세요/.test(out), `${c.id}/${p.id}: 깨진 어미`);
      assert.ok(out.length > c.text.length * 0.8, `${c.id}/${p.id}: 내용이 크게 줄어듦`);
    }
  }
});

test('구두점 없이 길게 이어 쓴 말: 문장 단위로 나눠 배경·할 일·조건으로 정리', () => {
  const a = run('ramble-app').analysis;
  assert.equal(a.data.length, 0);
  for (const re of [/구글 폼으로 출석을 받고 있(습니다|는데 이게 너무 불편합니다)/, /이게 너무 불편합니다/, /웹은 거의 처음입니다/, /플라스크는 한번 써봤습니다/, /6주 정도 남았습니다/]) assert.ok(has(a.context, re), `배경: ${re}`);
  for (const re of [/기술 스택으로 하면 좋을지 추천해 주세요/, /DB 구조도 어떻게 잡아야 할지 알려 주세요/, /대리출석을 막을 수 있을 것 같은데,? 이걸 어떻게 구현하는지도 알려 주세요/, /주차별로 뭘 해야 하는지 계획도 작성해 주세요/]) assert.ok(has(a.tasks, re), `할 일: ${re}`);
  for (const re of [/코드 예시도 꼭 넣어 주세요/, /임원진이 출석 현황을 엑셀로 뽑을 수 있게 해 주세요/, /서버 비용은 최대한 안 들었으면 좋겠습니다/]) assert.ok(has(a.constraints, re), `조건: ${re}`);
  assert.ok(a.tasks.every((t) => t.length < 90), '할 일 하나에 여러 문장이 뭉쳐 있으면 안 됨');
  assert.equal(a.questions.length, 0);
});

test('여러 문단: 내가 쓴 상황 설명은 "자료"가 아니라 배경', () => {
  const r = run('multi-para-report');
  const a = r.analysis;
  assert.equal(a.data.length, 0, '사용자가 직접 말한 문단을 붙여 넣은 자료로 보면 안 됨');
  assert.ok(has(a.context, /B2B SaaS 스타트업입니다/) && has(a.context, /CAC는 85만원에서 112만원으로 올랐습니다/));
  assert.ok(has(a.tasks, /경영진이 이해하기 쉬운 보고서 초안을 작성해 주세요/) && has(a.tasks, /예상 질문 5개와 답변도 준비해 주세요/));
  for (const re of [/해석이 들어가야 합니다/, /제안도 있어야 합니다/, /근거 없는 주장은 빼 주세요/, /표는 꼭 하나 이상 들어가야 합니다/, /말투는 보고서체로 해 주세요/]) assert.ok(has(a.constraints, re), `조건: ${re}`);
  const miss = a.missing.map((m) => m.key);
  assert.ok(!miss.includes('audience') && !miss.includes('tone') && !miss.includes('length'), `이미 말한 정보를 다시 묻지 않음: ${miss}`);
});

test('붙여 넣은 글: 여러 문단이어도 자료 하나로 묶고, 요청은 모두 할 일로', () => {
  const a = run('paste-article').analysis;
  assert.equal(a.data.length, 1);
  assert.ok(/조건 없이 일정 금액/.test(a.data[0].content) && /핀란드의 2017년 실험/.test(a.data[0].content) && /가사 노동/.test(a.data[0].content));
  assert.equal(a.tasks.length, 2);
  assert.ok(has(a.tasks, /핵심 주장 3개를 뽑아서 각각 반론을 하나씩 달아 주세요/) && has(a.tasks, /300자로 요약해 주세요/));
  assert.ok(has(a.constraints, /고등학생이 읽을 거라 쉬운 말로/));
});

test('공학 사양 설명: 사양은 배경, 요청만 할 일 — "날짜/개발환경" 같은 말을 요청으로 착각하지 않음', () => {
  const r = run('eng-spec');
  const a = r.analysis;
  for (const re of [/STM32F103으로 온습도 로거를 만들고 있습니다/, /주소는 0x44입니다/, /개발환경은 STM32CubeIDE 1\.14입니다/, /3000mAh.*20uA.*15mA.*2초 정도 흐릅니다/]) assert.ok(has(a.context, re), `배경: ${re}`);
  assert.equal(a.tasks.length, 4);
  assert.ok(has(a.tasks, /파일이 깨질 수 있는데,? 이걸 방지하는 방법도 알려 주세요/));
  assert.deepEqual(a.questions, ['f_sync를 매번 불러야 하나요?']);
  assert.ok(has(a.constraints, /LL은 쓰지 마세요/) && has(a.constraints, /클럭 재설정하는 부분 꼭 포함해 주세요/));
  assert.ok(!a.spec.format.includes('CSV'), '"CSV로 저장"은 출력 형식이 아님');
  assert.ok(!a.missing.some((m) => m.key === 'codeLang'), 'STM32·HAL이면 언어를 다시 묻지 않음');
});

test('창작 의뢰: 줄거리는 배경, 금지·문체는 조건, "도와줘"는 할 일로', () => {
  const a = run('literary-brief').analysis;
  assert.equal(a.tasks[0], '단편소설을 하나 쓰는 것을 도와주세요.');
  assert.ok(has(a.tasks, /제목도 세 개 정도 제안해 주세요/));
  assert.ok(has(a.context, /유인물을 찍어 달라고 부탁합니다/), '이야기 속 부탁은 요청이 아님');
  assert.ok(has(a.context, /이야기입니다/) && has(a.context, /딸의 이름을 말합니다/));
  for (const re of [/6월 항쟁 같은 단어는 직접 쓰지 마세요/, /감각 묘사를 많이 넣어 주세요/, /열어둔 결말로 하고 싶습니다/, /김훈 느낌이 나면 좋겠습니다/]) assert.ok(has(a.constraints, re), `조건: ${re}`);
  assert.equal(a.missing.length, 0);
});

test('일상 장문(존댓말): 사정은 배경, 바람은 조건', () => {
  const a = run('daily-long').analysis;
  assert.ok(has(a.context, /가족여행을 계획하고 있습니다/) && has(a.context, /갑각류 알레르기가 있습니다/) && has(a.context, /날짜는 10월 둘째 주 금토일 2박 3일입니다/));
  assert.ok(has(a.tasks, /일정을 시간대별로 작성해 주세요/) && has(a.tasks, /준비물 체크리스트도 부탁드립니다/));
  for (const re of [/예산: 숙소 빼고 전체 150만원 정도/, /룸이 있는 식당이면 좋겠습니다/, /비 올 때 대체 일정도 하루에 하나씩 넣어 주세요/]) assert.ok(has(a.constraints, re), `조건: ${re}`);
});

test('영어 장문: "act as"는 역할로, 지시는 조건으로, 내 사정은 배경으로', () => {
  const r = run('en-long', 'gpt');
  const a = r.analysis;
  assert.equal(a.userRole, 'You are an interviewer.');
  assert.ok(has(a.tasks, /^Give me a realistic design question/) && has(a.tasks, /score out of 10/));
  for (const re of [/Keep each of your turns under 150 words/, /Focus especially on consistency and idempotency/, /point it out when my answers get too long/, /No code needed/]) assert.ok(has(a.constraints, re), `조건: ${re}`);
  assert.ok(has(a.context, /6 years of experience/) && has(a.context, /2000 requests per second/));
});

test('긴 입력에서 생긴 규칙이 짧은 입력을 망치지 않음', () => {
  const t = (s) => refine(s, 'claude', PLAIN).analysis;
  assert.deepEqual(t('여행 날짜 정해줘').tasks, ['여행 날짜 정해 주세요.']);
  assert.equal(t('진짜 맛있는 김치찌개 레시피 알려줘').tasks.length, 1);
  assert.ok(has(t('자소서 쓰고 있어').tasks.concat(t('자소서 쓰고 있어').context), /자소서/));
  assert.ok(has(t('초등학생도 이해할 수 있게 광합성 설명해줘').tasks, /광합성/));
  assert.equal(t('이 글 좀 요약해줘 3줄로').tasks.length, 1);
});

test('처음 보는 긴 글에서 찾아 고친 것들(운동 상담·자기소개서·영어 메일 양식)', () => {
  const t = (s) => refine(s, 'claude', PLAIN).analysis;
  const fit = t('내가 요즘 헬스를 시작했는데 3개월 됐어 키는 175고 몸무게는 82키로야 지금은 주 4회 가고 있고 한번 갈때 1시간 반 정도 해 근데 식단을 어떻게 해야될지 모르겠어 요리는 잘 못하니까 간단한 걸로 부탁해 한달 식비는 40만원 넘으면 안돼 일주일치 식단표를 표로 만들어줘 그리고 운동 루틴도 지금 4분할로 하고 있는데 이게 맞는지도 봐줘 크레아틴도 먹어야 되나');
  assert.ok(has(fit.context, /1시간 반 정도 합니다/), '"해" → "합니다"');
  assert.ok(has(fit.constraints, /40만원 넘으면 안 됩니다/), '"넘으면 안돼" 뒤에서 문장을 나누고 조건으로');
  assert.ok(has(fit.tasks, /일주일치 식단표를 표로 만들어 주세요/));
  assert.ok(has(fit.tasks, /맞는지도 봐 주세요/), '"봐줘"는 할 일');
  assert.ok(has(fit.questions, /크레아틴/));

  const essay = t('안녕하세요. 저는 지방 국립대 기계공학과 4학년 학생입니다. 이번에 현대모비스 하반기 신입 공채 연구개발 직무에 지원하려고 합니다. 자기소개서 2번 문항 초안 작성을 도와주세요.\n\n두괄식으로 써 주시고 STAR 구조를 따르되 소제목은 넣지 말아 주세요. 숫자는 꼭 살려 주세요. 글자 수는 공백 포함 780자에서 800자 사이로 맞춰 주세요.');
  assert.ok(!has([...essay.context, ...essay.constraints, ...essay.tasks], /^안녕하세요/), '인사말은 뺌');
  assert.ok(has(essay.tasks, /자기소개서 2번 문항.*초안 작성을 도와주세요/), '할 일이 대상을 잃지 않음');
  assert.ok(has(essay.formats, /두괄식/), '"두괄식으로"는 형식');
  assert.ok(!essay.missing.some((m) => m.key === 'audience'), '자기소개서는 읽는 사람을 되묻지 않음');

  const mail = t('we run a small online bakery, about 300 orders a month. I want you to draft a set of 5 email templates. our brand voice is warm and a little playful. each template should be under 120 words. use placeholders like {{name}} and {{order_id}}. the shipping delay one matters most because 40 orders went out late, so make that one especially sincere. put everything in markdown with a heading per template.');
  assert.ok(has(mail.constraints, /^Use placeholders/i), '영어 명령문은 조건');
  assert.ok(has(mail.constraints, /so make that one especially sincere/), '"…, so make …"는 조건');
  assert.ok(has(mail.formats, /markdown/i));
  assert.ok(!mail.missing.some((m) => m.key === 'tone'), 'brand voice를 적었으면 말투를 되묻지 않음');
});

test('영어 번역 시험에서 찾아 고친 것들(사이고·좋아하셔·이내로·같은 문체로)', () => {
  const q = (s) => refine(s, 'claude', {}).text;
  const gift = q('부모님 환갑 선물 추천해줘 예산은 30만원에서 50만원 사이고 두 분 다 여행 좋아하셔 12월 20일까지 받아야 돼');
  assert.match(gift, /예산: "30만원에서 50만원 사이"/);
  assert.match(gift, /두 분 다 여행 좋아하십니다\./);
  assert.match(gift, /12월 20일까지 받아야 합니다\./); // "20일까지"의 '일까'를 질문으로 착각하지 않음
  const story = q('비 오는 날 헤어진 연인을 우연히 마주치는 장면을 단편 소설로 써줘 1인칭 시점이고 1500자 이내로 결말은 열린 결말로 해줘 김영하 작가 같은 건조한 문체로');
  assert.match(story, /- "1500자 이내로"/);
  assert.match(story, /- "김영하 작가 같은 건조한 문체로"/);
});
