// 영어 번역: 줄 고르기, 한 줄 검사(숫자·용어·남은 한국어), 나눠 보내기·재시도·재사용
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  refine, PROFILES, pickTranslateLines, numberNotes, reviewTranslatedLine, startTranslation, translationMessages,
  absorbTranslation, translationRetry, translationText, rememberTranslation, translationProgress, recommendModel, modelMenu,
} from '../src/engine/index.js';

const HANGUL = /[가-힣]/;
const PPT = '음 그니까 내가 다음주에 회사에서 신제품 발표를 해야되는데 ppt 대본좀 써줘 ㅋㅋ 근데 너무 딱딱하지 않게 그리고 5분 정도 분량으로? 대상은 임원들이고 아 그리고 숫자 데이터는 내가 나중에 넣을거니까 빈칸으로 남겨줘';
const CODE = '파이썬으로 크롤링 하는 코드 짜줘 근데 자꾸 에러나 ㅠㅠ\n```\nimport requests\n# 한글 주석\nr = requests.get(url)\n```\nTypeError: \'NoneType\' object is not subscriptable 이거 왜 이래?';
const ARTICLE = '아래 기사 3줄로 요약해줘 쉬운 말로\n\n정부는 내년부터 전기차 구매 보조금 체계를 개편한다고 밝혔다. 배터리 효율과 재활용 가능성을 기준으로 보조금을 차등 지급하는 것이 핵심이다. 업계에서는 국내 배터리 업체에 유리한 구조라는 평가와 함께, 수입차 가격 경쟁력이 떨어질 수 있다는 우려도 나온다.';

const ok = (orig, out, opts) => { const r = reviewTranslatedLine(orig, out, opts); assert.equal(r.ok, true, `${orig} → ${out} : ${r.reason || ''}`); return r.text; };
const bad = (orig, out, re) => { const r = reviewTranslatedLine(orig, out); assert.equal(r.ok, false, `통과하면 안 됨: ${orig} → ${out}`); if (re) assert.match(r.reason, re); };

test('영어 틀: 8개 AI 모두 고정 문구가 영어이고, 한국어는 번역 대상 줄과 자료에만 남는다', () => {
  for (const raw of [PPT, CODE, ARTICLE]) {
    for (const p of PROFILES) {
      const en = refine(raw, p.id, { outLang: 'en' }).text;
      const { lines, items } = pickTranslateLines(en);
      const picked = new Set(items.map((it) => it.line));
      assert.ok(items.length > 0, `${p.id}: 번역할 줄이 있어야 함`);
      for (const it of items) assert.ok(!HANGUL.test(it.prefix), `${p.id}: 고정 머리말에 한국어 — ${it.prefix}`);
      // 고르지 않은 줄 중 한국어가 있는 줄은 사용자가 붙여 넣은 자료·코드여야 함
      const left = lines.filter((l, i) => !picked.has(i) && HANGUL.test(l));
      for (const l of left) assert.ok(raw.includes(l.trim().slice(0, 12)), `${p.id}: 틀에 한국어가 남음 — ${l}`);
    }
  }
});

test('영어 틀: 답변 언어를 한국어로 적어 주고, 설정·사용자 지시가 있으면 따르기', () => {
  assert.match(refine(PPT, 'claude', { outLang: 'en' }).text, /Write your answer in Korean\./);
  assert.doesNotMatch(refine(PPT, 'claude', { outLang: 'en', answerLang: 'en' }).text, /Write your answer in Korean\./);
  assert.doesNotMatch(refine('회사 소개글 영어로 써줘 300자 정도', 'claude', { outLang: 'en' }).text, /Write your answer in Korean\./);
  assert.doesNotMatch(refine(PPT, 'claude', {}).text, /Write your answer in Korean\./); // 한국어 결과에는 넣지 않음
  // 영어로 쓴 글은 그대로
  assert.doesNotMatch(refine('Write a short poem about autumn in 4 lines.', 'claude', { outLang: 'en' }).text, /Write your answer in Korean\./);
});

test('줄 고르기: 코드·붙여 넣은 자료는 건드리지 않고, 영어 머리말은 고정', () => {
  const en = refine(CODE, 'claude', { outLang: 'en' }).text;
  const { items } = pickTranslateLines(en);
  assert.ok(!items.some((it) => /한글 주석|import requests/.test(it.text)), '코드 안은 번역하지 않음');
  const art = pickTranslateLines(refine(ARTICLE, 'gpt', { outLang: 'en' }).text);
  assert.ok(!art.items.some((it) => /정부는 내년부터/.test(it.text)), '붙여 넣은 기사는 번역하지 않음');
  const g = pickTranslateLines(refine(PPT, 'gemini', { outLang: 'en' }).text);
  const anchor = g.items.find((it) => it.prefix.includes('Based on the information above, '));
  assert.ok(anchor && anchor.lower && !/^Based/.test(anchor.text));
  const aud = g.items.find((it) => it.prefix.endsWith('Audience: '));
  assert.ok(aud && /임원/.test(aud.text));
  const m = pickTranslateLines('- 자기소개서 2번 문항이 [자료 1] 인데, 초안 작성을 도와주세요.');
  assert.match(m.items[0].text, /\[Material 1\]/);
});

test('한 줄 검사: 자연스러운 번역은 통과', () => {
  ok('PPT 대본을 작성해 주세요.', 'Please write the PPT script.');
  ok('PPT 대본을 작성해 주세요.', 'Please write a PowerPoint script.'); // 약어를 풀어 써도 인정
  ok('아래 기사 3줄로 요약해 주세요.', 'Summarize the article below in three lines.');
  ok('"5분 정도 분량으로"', '"about 5 minutes long"');
  ok('구독자가 천 명 정도입니다.', 'I have about 1,000 subscribers.');
  ok('일주일치 식단표를 표로 만들어 주세요.', 'Make a 7-day meal plan as a table.');
  ok('크레아틴도 먹어야 할까요?', 'Should I also take creatine?');
  ok('3.3V 로직에서 게이트 드라이버 IR2110 쓸 때 부트스트랩 커패시터 용량을 어떻게 계산해야 하는지 알려 주세요.', 'Tell me how to calculate the bootstrap capacitor value when using the IR2110 gate driver with 3.3V logic.');
  ok('"괜찮아"라는 대사는 꼭 한 번 넣어 주세요.', 'Be sure to include the line "괜찮아" (It\'s okay) once.'); // 글자 그대로 쓰라는 말은 한국어 허용
  ok('`npm test` 를 돌리면 {{name}} 자리가 비어 있습니다.', 'When I run `npm test`, the {{name}} placeholder is empty.');
});

test('한 줄 검사: 숫자와 단위', () => {
  ok('한달 식비는 40만원 넘으면 안 됩니다.', 'My monthly food budget must not exceed 400,000 won.');
  ok('한달 식비는 40만원 넘으면 안 됩니다.', 'My monthly food budget must not exceed 400K won.');
  bad('한달 식비는 40만원 넘으면 안 됩니다.', 'My monthly food budget must not exceed 4 million won.', /숫자/);
  bad('한달 식비는 40만원 넘으면 안 됩니다.', 'My monthly food budget must not exceed 40,000 won.', /숫자/);
  ok('1억 5천만원짜리 전세 대출 이자가 연 3.5%면 한달에 얼마 내는지도 계산해 주세요.', 'Also calculate how much I pay per month if the annual interest on a 150 million won loan is 3.5%.');
  ok('예산: "30만원에서 50만원 사이"', '"between 300,000 and 500,000 won"');
  ok('예산은 10~20만원입니다.', 'The budget is 100,000 to 200,000 won.');
  ok('예산은 10~20만원입니다.', 'The budget is 100 to 200 thousand won.');
  ok('12월 20일까지 받아야 합니다.', 'It must arrive by December 20.');
  bad('12월 20일까지 받아야 합니다.', 'It must arrive by December 12.', /숫자/);
  ok('한번 갈 때 1시간 반 정도 합니다.', 'Each session lasts about an hour and a half.');
  ok('한번 갈 때 1시간 반 정도 합니다.', 'Each session lasts about 1.5 hours.');
  ok('1박2일입니다.', 'It is a 2-day, 1-night trip.');
  ok('회의는 15시에 시작합니다.', 'The meeting starts at 3 PM.');
  ok('3개만 추천해 주세요.', 'Recommend only 3.');
  ok('키는 175고 몸무게는 82키로입니다.', 'I am 175 cm tall and weigh 82 kg.');
  bad('부모님 환갑 선물을 추천해 주세요.', "Recommend gifts for my parents' 50th birthdays.", /원문에 없는 숫자/);
  ok('부모님 환갑 선물을 추천해 주세요.', "Recommend a gift for my parent's 60th birthday.");
  bad('발표 대본을 써 주세요.', 'Write a 10-minute presentation script.', /원문에 없는 숫자/);
  bad('"1500자 이내로"', '"within 500 characters"', /숫자/);
  // 숫자 없이 쓴 개수
  ok('두 번 반복해 주세요.', 'Repeat it twice.');
  bad('두 번 반복해 주세요.', 'Repeat it three times.', /수\(2\)/);
  bad('예시를 세 개 들어 주세요.', 'Give some examples.', /수\(3\)/);
  ok('편한 분위기로 써 주세요.', 'Write it in a relaxed mood.'); // '편한 분'은 수가 아님
  ok('한 문장으로 요약해 주세요.', 'Summarize it in one sentence.');
  ok('회의는 14:30에 시작합니다.', 'The meeting starts at 2:30 PM.');
  // "N까지"는 목표·기한·한도
  bad('목표는 6개월 안에 75키로까지 빼는 것입니다.', 'The goal is to lose 75 kilograms within 6 months.', /양으로 바뀜/);
  ok('목표는 6개월 안에 75키로까지 빼는 것입니다.', 'The goal is to get down to 75 kg within 6 months.');
  bad('목표는 6개월 안에 75키로까지 빼는 것입니다.', 'The goal is to lose up to 75 kilograms within 6 months.', /양으로 바뀜/);
  ok('체지방률을 15%까지 낮추고 싶습니다.', 'I want to lower my body fat percentage to 15%.');
  ok('목표는 6개월 안에 75키로까지 빼는 것입니다.', 'My goal is to reach 75 kilograms within 6 months.');
  ok('12월 20일까지 받아야 합니다.', 'It must arrive by December 20th.');
  ok('최대 3개까지 추천해 주세요.', 'Recommend up to 3.');
  ok('9시부터 18시까지 일합니다.', 'I work from 9 to 18.');
  ok('5페이지까지 써도 됩니다.', 'You may write a maximum of 5 pages.');
  ok('공항 도착은 금요일 오전 10시 반입니다.', 'We arrive at the airport on Friday at 10:30 AM.');
  ok('한번 갈 때 1시간 반 정도 합니다.', 'Each session lasts about 1 hour 30 minutes.');
  bad('공항 도착은 금요일 오전 10시 반입니다.', 'We arrive at the airport on Friday at 10:45 AM.', /원문에 없는 숫자/);
  ok('DB 구조도 어떻게 잡아야 할지 알려 주세요.', 'Tell me how to design the database structure as well.');
});

test('한 줄 검사: 남은 한국어, 빠진 용어, 덧붙인 말은 거름', () => {
  bad('숫자 데이터는 빈칸으로 남겨 주세요.', 'Please leave 숫자 데이터 blank.', /한국어가 남음/);
  bad('PWM 주파수는 20kHz고 데드타임은 500ns로 잡았습니다.', 'The switching frequency is 20kHz and the dead time is 500ns.', /PWM/);
  bad('`r.json()` 결과가 None입니다.', 'The result of r.json is None.', /코드/);
  bad('초안은 [Material 1] 을 참고해 주세요.', 'Refer to the material for the draft.', /표식/);
  bad('쇼츠도 해야 하나요?', 'You should also make Shorts.', /질문/);
  bad('대본을 써 주세요.', 'Sure, here is the script you asked for.', /대답/);
  bad('대본을 써 주세요.', '', /비어/);
  bad('독자는 대학생입니다.', 'The readers are 大学生.', /한자/);
  // 이름·제목은 괄호 안 원어를 허용, 글자 그대로 쓰라는 말은 한국어를 지켜야 함
  ok('"김영하 작가 같은 건조한 문체로"', '"in a dry style like the author Kim Young-ha (김영하)"');
  bad('"김영하 작가 같은 건조한 문체로"', '"in a 건조한 style like Kim Young-ha"', /한국어가 남음/);
  bad('"괜찮아"라는 대사는 꼭 한 번 넣어 주세요.', 'Make sure to include the line "I\'m fine" once.', /글자 그대로/);
  ok('조카 한 명(5살)해서 총 6명입니다.', 'Including my nephew, who is 5 years old, there are 6 of us in total.'); // 하나는 단수 명사로도 충분
  bad('짧게 써 주세요.', `Write it briefly. ${'Also add many more details that nobody asked for. '.repeat(4)}`, /김/);
  // 통째로 따옴표 강조였던 조건은 번역에도 따옴표를 되살림
  assert.equal(ok('"너무 딱딱하지 않게"', 'not too stiff'), '"not too stiff"');
  // "…above, Write a script." → 소문자로
  assert.equal(ok('대본을 작성해 주세요.', 'Write the script.', { lower: true }), 'write the script.');
});

/** 가짜 모델: dict에 있는 문장만 번역해 번호 줄로 돌려줌 */
function fakeModel(job, idxs, dict) {
  return idxs.map((u, n) => (dict[job.uniq[u].text] !== undefined ? `${n + 1}. ${dict[job.uniq[u].text]}` : '')).filter(Boolean).join('\n');
}

test('숫자 환산표: 만·억 단위는 프로그램이 계산해서 모델에게 알려 준다', () => {
  assert.deepEqual(numberNotes('예산: 숙소 빼고 전체 150만원 정도 생각하고 있습니다.'), ['150만 = 1,500,000']);
  assert.deepEqual(numberNotes('1억 5천만원짜리 전세 대출 이자가 연 3.5%면'), ['1억 5천만 = 150,000,000']);
  assert.deepEqual(numberNotes('"한 달에 만원 이하로"'), ['만 = 10,000']);
  assert.deepEqual(numberNotes('30만원에서 50만원 사이'), ['30만 = 300,000', '50만 = 500,000']);
  assert.deepEqual(numberNotes('3개만 추천해 주세요. 5분 안에 읽을 수 있게요.'), []);
  const job = startTranslation('- 예산은 150만원입니다.\n- 3줄로 써 주세요.');
  const m = translationMessages(job, job.queue[0]);
  assert.match(m.user, /Number notes[^\n]*\n- line 1: 150만 = 1,500,000$/);
  assert.doesNotMatch(m.user, /for reference only/); // 원문 전체는 보내지 않음
});

test('번역 작업: 나눠 보내기 → 검사 → 실패한 줄만 한 번 재시도 → 그래도 안 되면 한국어로 둠', () => {
  const en = refine(PPT, 'gemini', { outLang: 'en' }).text;
  const job = startTranslation(en, PPT, { batchSize: 3 });
  assert.ok(job.queue.length >= 2, '여러 번에 나눠 보냄');
  assert.ok(job.uniq.length < job.items.length, '같은 문장(요청 다시 말하기)은 한 번만 번역');
  const dict = {
    '제가 다음 주에 회사에서 신제품 발표를 해야 합니다.': 'I have to present a new product at work next week.',
    '"임원들"': '"executives"',
    'PPT 대본을 작성해 주세요.': 'Write the PPT script.',
    '"너무 딱딱하지 않게"': '"not too stiff"',
    '"5분 정도 분량으로"': '"about 15 minutes long"', // 숫자를 바꿈 → 거름
    '숫자 데이터는 제가 나중에 넣을 것이므로 빈칸으로 남겨 주세요.': 'I will add the numbers later, so leave blanks for them.',
  };
  for (const idxs of job.queue) {
    const m = translationMessages(job, idxs);
    assert.match(m.system, /Korean-to-English translator/);
    assert.match(m.user, /Lines to translate:\n1\. /);
    absorbTranslation(job, idxs, fakeModel(job, idxs, dict));
  }
  const first = translationText(job);
  assert.equal(first.failed, 1);
  assert.match(first.rejections[0].reason, /숫자/);
  assert.deepEqual(translationProgress(job), { done: job.uniq.length, total: job.uniq.length });

  const again = translationRetry(job);
  assert.equal(again.length, 1);
  const retryMsg = translationMessages(job, again, { retry: true }).user;
  assert.match(retryMsg, /failed a check/);
  assert.match(retryMsg, /What to fix:\n- line 1: the number 5 must appear, copied exactly/);
  absorbTranslation(job, again, '1. "about 5 minutes long"');
  assert.deepEqual(translationRetry(job), [], '재시도는 한 번만');
  const done = translationText(job);
  assert.equal(done.failed, 0);
  assert.ok(!HANGUL.test(done.text), `한국어가 남음:\n${done.text}`);
  assert.match(done.text, /Based on the information above, write the PPT script\./);
  assert.match(done.text, /- Audience: "executives"/);
  assert.match(done.text, /- "about 5 minutes long"/);
  assert.match(done.text, /Write your answer in Korean\./);

  // 끝까지 실패하면 그 줄만 한국어로 남고, 이유가 기록됨
  const job2 = startTranslation(en, PPT);
  absorbTranslation(job2, job2.queue[0], fakeModel(job2, job2.queue[0], dict));
  absorbTranslation(job2, translationRetry(job2), '1. "about 15 minutes"');
  const r2 = translationText(job2);
  assert.equal(r2.failed, 1);
  assert.match(r2.text, /- "5분 정도 분량으로"/);
  assert.equal(r2.failedLines.length, 1);
});

test('번역 작업: 스트리밍 중에는 받은 줄까지만 반영하고, 통과한 문장은 다음 번역에서 재사용', () => {
  const en = refine(PPT, 'claude', { outLang: 'en' }).text;
  const job = startTranslation(en, PPT);
  const live = translationText(job, { idxs: job.queue[0], modelText: '1. I have to present a new product at work next week.\n' });
  assert.equal(live.translated, 1);
  assert.equal(live.pendingLines.length, job.items.length - 1);
  assert.equal(job.results.size, 0, '미리 보기는 저장하지 않음');

  absorbTranslation(job, job.queue[0], '1. I have to present a new product at work next week.\n2. "executives"\n3. Write the PPT script.');
  const memo = rememberTranslation(job, new Map());
  assert.equal(memo.size, 3);
  // 한 문장만 고친 글: 바뀐 줄만 다시 보냄
  const en2 = refine(PPT.replace('5분', '7분'), 'claude', { outLang: 'en' }).text;
  const job2 = startTranslation(en2, '', { memo });
  const todo = job2.queue.flat().map((u) => job2.uniq[u].text);
  assert.ok(!todo.includes('PPT 대본을 작성해 주세요.'));
  assert.ok(todo.includes('"7분 정도 분량으로"'));
  assert.equal(translationText(job2).translated, 3);
});

test('모델 추천: 크기 한도(기본 10GB)와 메모리 안에서 가장 큰 모델', () => {
  const gpu = { kind: 'dgpu', vramGB: 12 };
  assert.equal(recommendModel(16, 10, gpu).name, 'qwen2.5:14b');
  assert.equal(recommendModel(16, 5, gpu).name, 'qwen2.5:7b');
  assert.equal(recommendModel(16, 10).name, 'qwen2.5:7b', '전용 GPU가 없으면 7B');
  assert.equal(recommendModel(16, 0, gpu).name, 'qwen2.5:14b');
  const menu = modelMenu({ ramGB: 32, installed: [], maxSizeGB: 10, hw: gpu });
  assert.equal(menu.rows.find((r) => r.name === 'qwen2.5:32b').overBudget, true);
  assert.equal(menu.rows.find((r) => r.name === 'qwen2.5:14b').recommended, true);
});
