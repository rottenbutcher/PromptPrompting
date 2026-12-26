// 대규모 점검: 공학·자연과학·인문학·사회과학·생활 5개 분야 450개 프롬프트(test/cases-big.json)
//  - 8개 모델 형식 모두에서 깨진 출력이 없는지, 숫자·핵심 표현·붙여 넣은 코드가 그대로 남는지 기계적으로 검사
//  - 사람이 읽고 지적한 문제 유형(주 요청이 뒤로 밀림, 붙여 넣은 글 훼손 등)이 다시 생기지 않는지 대표 사례로 검사
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { refine, PROFILES } from '../src/engine/index.js';

const CASES = JSON.parse(fs.readFileSync(new URL('./cases-big.json', import.meta.url), 'utf8'));
const get = (id) => CASES.find((c) => c.id === id).text;
const an = (id) => refine(get(id), 'generic', { quoteKey: false });
const has = (arr, re) => arr.some((x) => re.test(x));
const norm = (s) => s.replace(/\s+/g, '').toLowerCase();
// 표현만 다듬은 경우(따옴표 강조, 랑→와, 거→것, "5줄 요약"→"5줄로 요약")는 보존으로 인정
const loose = (x) => norm(x).replace(/["'“”‘’]/g, '').replace(/이랑|랑|과|와/g, '').replace(/(?:으로|로)(?=요약|정리|작성|설명|번역)/g, '').replace(/거/g, '것');
const BAD = [/undefined/, /\[object /, /\bNaN\b/, /해 주세요해/, /주세요 주세요/, /\n{3,}/, /^#+ *$/m, /<(\w+)>\n<\/\1>/, /\*\*/, /주세요\.\./, /니다니다/, /세요요/, /합니다니다/, /ㅂ니다/, /^\s*(?:[-*]|\d+\.)\s*$/m, /\[\[BLOCK\d+\]\]/];
const codeLines = (text) => [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].flatMap((m) => m[1].split('\n')).map((l) => l.trim()).filter((l) => l.length >= 6);

test('450개: 분야별 90개씩 들어 있다', () => {
  assert.equal(CASES.length, 450);
  for (const p of ['eng', 'sci', 'hum', 'soc', 'life']) assert.equal(CASES.filter((c) => c.id.startsWith(`${p}-`)).length, 90, p);
});

test('450개 × 8개 모델: 오류 없이 변환되고 깨진 출력(빈 제목·중복 어미·굵은 글씨·자리표시자)이 없다', () => {
  for (const c of CASES) {
    for (const p of PROFILES) {
      const t = refine(c.text, p.id).text;
      assert.ok(t.trim(), `${c.id}/${p.id}: 빈 결과`);
      const body = t.replace(/```[\s\S]*?```/g, 'FENCE');
      for (const re of BAD) assert.ok(!re.test(body) || re.test(c.text), `${c.id}/${p.id}: ${re}`);
    }
  }
});

test('450개: 숫자·핵심 표현·붙여 넣은 코드 줄이 빠지지 않고, 요청이 하나 이상 잡힌다', () => {
  for (const c of CASES) {
    for (const pid of ['claude', 'generic']) {
      const r = refine(c.text, pid);
      const t = r.text; const nt = norm(t); const lt = loose(t);
      for (const n of new Set([...c.text.matchAll(/\d+(?:[.,]\d+)*/g)].map((m) => m[0]))) assert.ok(t.includes(n), `${c.id}/${pid}: 숫자 ${n} 빠짐`);
      for (const k of c.must_keep) assert.ok(nt.includes(norm(k)) || lt.includes(loose(k)), `${c.id}/${pid}: "${k}" 빠짐`);
      for (const l of codeLines(c.text)) assert.ok(nt.includes(norm(l)), `${c.id}/${pid}: 코드 줄 빠짐 — ${l.slice(0, 30)}`);
      assert.ok(r.analysis.tasks.length + r.analysis.questions.length > 0, `${c.id}/${pid}: 요청을 못 찾음`);
    }
  }
});

test('주 요청이 "…도 써 줘" 같은 덧붙임에 밀리지 않는다', () => {
  // 질문이 본론이고 요청은 덧붙인 말 → 질문이 제목·목표의 첫머리
  const a = an('eng-002');
  assert.match(a.text.split('\n')[0], /응력과 늘어난 길이/);
  assert.ok(a.text.indexOf('응력과 늘어난 길이 얼마인가요?') < a.text.indexOf('풀이과정도 작성해 주세요'));
  // "아이디어 5개만 내줘"가 조건이 아니라 목표
  assert.ok(has(an('sci-014').analysis.tasks, /아이디어 5개만 내 주세요/));
  assert.ok(has(an('hum-074').analysis.tasks, /주제 좁혀 주세요/));
  // 따옴표 안의 "해주세요"는 요청이 아님 → 문장 전체가 질문
  assert.ok(has(an('life-022').analysis.questions, /일본어로 어떻게 말하면 좋을까요/));
});

test('말을 고친 요청·감탄 자모·전해 들은 말에서 문장이 제대로 나뉜다', () => {
  const a = an('soc-072').analysis; // "틀 좀 잡아줘 아니 그냥 초안을 써줘"
  assert.ok(has(a.tasks, /^초안을 작성해 주세요/) && !has(a.tasks, /틀 잡아/));
  const b = an('life-003'); // "…시간이 없긴 함 장단점 비교해주고…", "뭐 살지 고민인데"
  assert.ok(has(b.analysis.tasks, /^장단점을 비교해 주세요/));
  assert.ok(has(b.analysis.questions, /무엇을 사면 좋을까요/));
  assert.ok(!/살면 좋을까요|^- 고민입니다/m.test(b.text));
  assert.match(an('hum-051').text, /850 이상만 서류 받는다고 합니다/);
});

test('분야 낱말에 속아 작업 유형을 잘못 고르지 않는다', () => {
  assert.equal(an('eng-060').analysis.type, 'planning'); // Spring·Kafka가 나오지만 "온보딩 계획"
  assert.notEqual(an('hum-074').analysis.type, 'coding'); // "인코딩 디코딩"
  assert.notEqual(an('eng-058').analysis.type, 'coding'); // "배포 일정 연기 요청 메일"
});

test('붙여 넣은 글·로그는 한 글자도 바뀌지 않는다', () => {
  for (const id of ['eng-088', 'soc-014']) {
    const src = get(id);
    const pasted = src.slice(src.indexOf('\n\n') + 2).split('\n').map((l) => l.trim()).filter((l) => l.length >= 12 && !l.startsWith('```'));
    const out = norm(an(id).text);
    for (const l of pasted) assert.ok(out.includes(norm(l)), `${id}: ${l.slice(0, 40)}`);
  }
});

test('고민만 적은 글에도 목표가 생긴다', () => {
  const r = refine('이직할지 말지 고민이야', 'generic');
  assert.ok(has(r.analysis.tasks, /어떻게 하면 좋을지 조언해 주세요/));
  assert.match(r.text, /이직할지 말지 고민입니다/);
});
