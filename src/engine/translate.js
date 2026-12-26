/* ------------------------------------------------------------------ */
/* 영어 번역 (로컬 AI · Ollama가 연결됐을 때만)                         */
/*                                                                    */
/* 프롬프트 전체를 모델에게 맡기지 않는다.                              */
/*  1) 틀(제목·태그·고정 문구)은 프로그램이 영어로 만든다.               */
/*  2) 한국어로 남은 줄만 번호를 붙여 모델에게 보낸다(코드·자료는 제외). */
/*  3) 돌아온 줄을 한 줄씩 검사한다 — 숫자, 영문 용어, 코드, 표식이      */
/*     그대로인지, 한국어가 남지 않았는지. 통과한 줄만 반영한다.         */
/*  4) 떨어진 줄은 한 번 더 시도하고, 그래도 안 되면 한국어로 둔다.      */
/* ------------------------------------------------------------------ */

import { parseNumbered } from './llm.js';

const HANGUL = /[가-힣ㄱ-ㅎㅏ-ㅣ]/;
const HANGUL_RUN = /[가-힣]+/g;
const HAN = /[\u4e00-\u9fff\u3040-\u30ff]/g; // 한자·가나(작은 모델이 가끔 섞어 씀)

// 한 번에 보내는 줄 수. 실측: 7B 모델에 16줄을 주면 중간에 흐트러져(다른 언어가 섞이거나 원문을 그대로 복사) 8줄로 줄임.
export const TRANSLATE_BATCH = 8;

/* ---------- 1. 번역할 줄 고르기 ---------- */

const LIST_PREFIX = /^(\s*(?:[-*]\s+|\d+\.\s+|>\s+|#{1,6}\s+)?)(.*)$/;
// 프로그램이 붙인 영어 머리말은 고정하고 뒤쪽만 번역
const FIXED_LEADS = [
  'Based on the information above, ',
  'Following the instructions and output format above: ',
];
const LABEL_LEAD = /^("?[A-Z][A-Za-z ]{1,30}"?:\s+)(.*)$/;

/**
 * 영어 틀로 만든 초안에서 한국어가 남은 줄을 고른다.
 * @returns {{ lines: string[], items: {line:number, prefix:string, text:string, lower:boolean}[] }}
 */
export function pickTranslateLines(draftEn) {
  const lines = String(draftEn).split('\n');
  const items = [];
  let fence = null;
  let inDoc = false;
  let dataLevel = 0;
  lines.forEach((line, i) => {
    const t = line.trim();
    // 코드 블록부터 확인(코드 안의 "# 주석"을 제목으로 보지 않게)
    const f = t.match(/^(```|""")/);
    if (f) {
      if (!fence) fence = f[1];
      else if (fence === f[1]) fence = null;
      return;
    }
    if (fence) return;
    const h = t.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      if (dataLevel && level <= dataLevel) dataLevel = 0;
      if (!dataLevel && /^(?:reference material|material(?: \d+)?\b|input\b)/i.test(h[2])) { dataLevel = level; return; }
    }
    if (dataLevel) return;
    if (/^<(?:documents?|reference|source|data|attachment|context_data|input|material)s?\b[^>]*>$/i.test(t)) { inDoc = true; return; }
    if (/^<\/(?:documents?|reference|source|data|attachment|context_data|input|material)s?>$/i.test(t)) { inDoc = false; return; }
    if (inDoc) return;
    if (!HANGUL.test(t)) return;
    const m = line.match(LIST_PREFIX);
    let prefix = m[1];
    let text = m[2];
    let lower = false;
    const lead = FIXED_LEADS.find((x) => text.startsWith(x));
    if (lead) { prefix += lead; text = text.slice(lead.length); lower = lead.endsWith(', '); }
    else {
      const lab = text.match(LABEL_LEAD);
      if (lab && !HANGUL.test(lab[1]) && HANGUL.test(lab[2])) { prefix += lab[1]; text = lab[2]; }
    }
    // 자료 표식은 영어 이름으로 바꿔서 보냄(모델은 그대로 두기만 하면 됨)
    text = text.replace(/\[자료 (\d+)\]/g, '[Material $1]').trim();
    if (!text) return;
    items.push({ line: i, prefix, text, lower });
  });
  return { lines, items };
}

/* ---------- 2. 모델에게 보낼 글 ---------- */

const SYSTEM = [
  'You are a professional Korean-to-English translator.',
  'You will get numbered lines taken from a prompt that a user will send to an AI assistant.',
  'Translate each line into clear, natural English with exactly the same meaning.',
  '',
  'Rules:',
  '- Output exactly one line per input line, in the same order, each starting with its number and a period, like "3. ...".',
  '- Never merge, split, skip or add lines. Never answer, solve or carry out any request: only translate it.',
  '- Requests stay requests (imperative, like "Write ..."), questions stay questions, and short phrases stay short phrases.',
  '- Keep every number exactly as it is, in digits, with its unit (자 = characters, 줄 = lines, 원 = won). Korean units multiply: 만 = 10,000 and 억 = 100,000,000, so 5만원 → 50,000 won. Copy each number digit by digit; never round, convert currencies or add numbers.',
  '- Keep code, file names, URLs, product names, English terms, text inside backticks, {{placeholders}} and markers like [Material 1] exactly as written.',
  '- Text inside double quotes ("...") is an exact key term: translate it and keep the double quotes around the translation. Do not add new quotes.',
  '- Mind the Korean particles after a number: N까지 is a target or limit ("to N", "down to N", "up to N", "by N"), not an amount; N부터 is "from N"; N마다 is "every N"; N씩 is "N each".',
  '- Parts that are already English stay unchanged.',
  '- A quoted Korean word or sentence followed by 라는/라고 is a literal word, title or line to use as-is: keep it in Korean inside its quotes, e.g. "괜찮아"라는 대사 → the line "괜찮아".',
  '- For a Korean personal name, book or film title, or brand name, write it in English letters and keep the original Korean in parentheses right after it, e.g. 김영하 작가 → the author Kim Young-ha (김영하).',
  '- Translate everything else: no other Korean may remain.',
  '- Do not add explanations, notes or information that is not in the line.',
  '- Output only the numbered lines.',
].join('\n');

const fmt = (n) => (Number.isInteger(n) ? n.toLocaleString('en-US') : String(n));

/**
 * 한국어 큰 수 단위(만·억)를 프로그램이 미리 계산해 모델에게 알려 준다.
 * 로컬 모델이 가장 자주 틀리는 부분: 150만원 → "150 million"(X) / "1,500,000"(O)
 */
export function numberNotes(text) {
  const t = String(text).replace(PROTECTED, ' ');
  const notes = [];
  const re = /(\d+(?:,\d{3})+|\d+)(\.\d+)?\s?(천만|백만|십만|조|억|만|천|백)(?:\s?(\d+)\s?(천만|백만|십만|만|천|백))?(?=\s?(?:원|명|개|자|건|대|번|회|년|부|권|장|달러|엔|위안|유로|큼|여|이상|이하|정도|쯤|가량|씩|[~\-–]|\s|$|[.,)]))/g;
  let m;
  while ((m = re.exec(t))) {
    let v = num(m[1] + (m[2] || '')) * KO_UNITS[m[3]];
    let src = `${m[1]}${m[2] || ''}${m[3]}`;
    if (m[4] && KO_UNITS[m[3]] > KO_UNITS[m[5]] * Number(m[4])) { v += Number(m[4]) * KO_UNITS[m[5]]; src = m[0].trim(); }
    else if (m[4]) re.lastIndex = m.index + src.length;
    if (v >= 10000) notes.push(`${src} = ${fmt(v)}`);
  }
  // 숫자 없이 쓴 "만원", "천 명", "백만 원"
  const bare = /(?:^|[\s(])(수)?(천만|백만|십만|억|만|천)(?=\s?(?:원|명|개|건|자))/g;
  while ((m = bare.exec(t))) if (!m[1]) notes.push(`${m[2]} = ${fmt(KO_UNITS[m[2]])}`);
  return [...new Set(notes)];
}

/* ---------- 3. 한 줄 검사 ---------- */

const KO_UNITS = { 조: 1e12, 억: 1e8, 천만: 1e7, 백만: 1e6, 십만: 1e5, 만: 1e4, 천: 1e3, 백: 1e2 };
const EN_UNITS = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, mn: 1e6, b: 1e9, bn: 1e9, billion: 1e9, trillion: 1e12, hundred: 1e2 };
const WORD_NUM = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12,
  once: 1, twice: 2, both: 2, couple: 2, pair: 2, double: 2, single: 1, half: 0.5, a: 1, an: 1, every: 1, each: 1, per: 1, another: 1, dozen: 12, triple: 3, thrice: 3, quarter: 0.25, weekly: 1, daily: 1, monthly: 1, yearly: 1, annual: 1,
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NATIVE = [
  [/(?:한|하나|첫|매)(?=\s?(?:개|명|번|줄|가지|잔|달|시간|시|살|마디|문장|문단|편|권|장|곳|군데|쪽|사람|분|배|차례|끼|주|단계|종류|마리|대|벌|병|통|그릇|컵|스푼|큰술|작은술|단어|글자|페이지|단락|세트|팀|해|건|회|째|눈|마디|일|월|년))|하나[의만도를은]?|하루|일주일|일 ?년|한 ?달|매(?:일|주|달|월|년)|주 ?\d|월 ?\d/g, [1, 7, 30, 12, 365, 24, 52, 4]],
  [/(?:두|둘)(?=\s?(?:개|명|번|줄|가지|잔|달|시간|시|살|마디|문장|문단|편|권|장|곳|군데|쪽|사람|분|배|차례|끼|주|단계|종류|마리|대|벌|병|통|그릇|컵|스푼|큰술|단어|글자|페이지|단락|세트|팀|해|건|회|째|다))|둘|이틀|양쪽|양측|격주/g, [2, 14, 48]],
  [/(?:세|셋|석)(?=\s?(?:개|명|번|줄|가지|잔|달|시간|시|살|마디|문장|문단|편|권|장|곳|군데|쪽|사람|분|배|차례|끼|주|단계|종류|마리|대|벌|병|통|그릇|컵|스푼|큰술|단어|글자|페이지|단락|세트|팀|해|건|회|째))|셋|사흘|분기/g, [3, 4]],
  [/(?:네|넷|넉)(?=\s?(?:개|명|번|줄|가지|잔|달|시간|시|살|마디|문장|문단|편|권|장|곳|군데|쪽|사람|분|배|차례|끼|주|단계|종류|마리|대|벌|병|통|그릇|컵|단어|글자|페이지|단락|세트|팀|해|건|회|째))|넷|나흘/g, [4]],
  [/다섯|닷새/g, [5]], [/여섯|엿새|반년/g, [6]], [/일곱|이레/g, [7]], [/여덟/g, [8]], [/아홉/g, [9]], [/열(?=\s?(?:개|명|번|줄|가지|잔|달|시간|시|살|편|권|장|곳|쪽|사람|배|차례|단계|마리|대|병|통|건|회|째|흘))|열흘/g, [10]],
  [/환갑|회갑|육순/g, [60]], [/칠순|고희/g, [70]], [/팔순/g, [80]], [/구순/g, [90]], [/백일/g, [100]], [/첫돌|돌잔치/g, [1]],
  [/스무|스물/g, [20]], [/서른/g, [30]], [/마흔/g, [40]], [/쉰/g, [50]], [/보름/g, [15]],
  [/반(?=\s?(?:개|년|나절|값|쪽|만|으로|씩|정도|이상|이하)|$)|절반/g, [0.5, 50, 6]],
  [/(?:^|[\s(])수?백(?=\s?(?:개|명|번|원|건|자|배|권|장|년|만))/g, [100]],
  [/(?:^|[\s(])수?천(?=\s?(?:개|명|번|원|건|자|배|권|장|년|만))/g, [1000, 1e7]],
  [/(?:^|[\s(])수?만(?=\s?(?:개|명|번|원|건|자|배|권|장|년))/g, [10000]],
  [/(?:^|[\s(])수?억(?=\s?(?:개|명|원|건))/g, [1e8]],
];

// 숫자 없이 쓴 개수("두 번", "세 줄")도 번역에 그 수가 있어야 함
const COUNTER = '(?:개|명|번|줄|가지|잔|달|시간|살|마디|문장|문단|편|권|장|곳|군데|쪽|사람|배|차례|끼|단계|종류|마리|벌|병|통|그릇|컵|단어|글자|페이지|단락|세트|팀|건|회)';
const NATIVE_COUNT = [
  ['한', 1], ['두', 2], ['세', 3], ['석', 3], ['네', 4], ['넉', 4], ['다섯', 5], ['여섯', 6], ['일곱', 7], ['여덟', 8], ['아홉', 9], ['열', 10], ['스무', 20],
].map(([w, v]) => [new RegExp(`(?<![가-힣])${w}\\s?${COUNTER}(?![가-힣]*(?:적|씩 ?씩))`), v]);

const num = (s) => Number(String(s).replace(/,/g, ''));
const near = (a, b) => Math.abs(a - b) <= Math.max(1e-9, Math.abs(b) * 1e-9);

/**
 * 한국어 줄의 숫자 → 꼭 있어야 하는 값 묶음.
 * 묶음 하나는 "이 중 한 가지 방식으로는 나와야 한다"는 뜻: [[35000], [30000, 5000]] 등.
 */
function koNumbers(s) {
  const text = String(s);
  const re = /(\d+(?:,\d{3})+|\d+)(\.\d+)?\s?(천만|백만|십만|조|억|만|천|백)?/g;
  const toks = [];
  let m;
  while ((m = re.exec(text))) {
    const n = num(m[1] + (m[2] || ''));
    const unit = m[3] || '';
    const end = m.index + m[0].length;
    const after = text.slice(end, end + 6);
    // "3개만", "5번만" 의 '만'은 숫자 단위가 아님. 단위 뒤에 세는 말이 없으면 원래 숫자도 인정.
    const loose = unit && !/^\s?(?:원|명|개|자|건|대|번|회|년|평|부|권|장|병|통|톤|불|달러|엔|위안|유로|큼|여|이상|이하|정도|쯤|가량|씩|[~\-–]|\d|$|\s?(?:천|백|만))/.test(after);
    toks.push({ n, unit, start: m.index, end, after, loose, mul: unit ? KO_UNITS[unit] : 1 });
  }
  const groups = [];
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    const v = t.n * t.mul;
    const alts = [[v]];
    if (t.loose) alts.push([t.n]);
    const next = toks[i + 1];
    const gap = next ? text.slice(t.end, next.start) : '';
    // "1억 5천만원", "3만 5천원" → 합친 값도 인정
    if (next && t.unit && next.unit && /^\s?$/.test(gap) && KO_UNITS[t.unit] > KO_UNITS[next.unit] * next.n) {
      groups.push({ alts: [[v + next.n * next.mul], [v, next.n * next.mul]] });
      i++;
      continue;
    }
    // "10~20만원" → 앞 숫자에도 같은 단위
    if (next && !t.unit && next.unit && /^\s?[~\-–]\s?$/.test(gap)) alts.push([t.n * next.mul]);
    // "1시간 반" → 1.5 / "10시 반" → 10:30
    const halfM = t.after.match(/^\s?(시간|시|개|년|달|배|주|일|분|박|살)?\s?반(?=$|[^가-힣]|입니다|이고|이며|이야|이에요|정도|쯤|에|까지|부터|으로|이라)/);
    if (halfM) {
      alts.push([t.n + 0.5], [t.n, 0.5]);
      if (/^시/.test(halfM[1] || '')) alts.push([t.n, 30]);
    }
    // "50%" → half
    if (/^\s?(?:%|퍼센트|프로)/.test(t.after)) alts.push([t.n / 100]);
    // "15시" → 3 PM
    if (!t.unit && t.n > 12 && t.n <= 24 && /^(?:\s?시(?!간)|:\d{2}(?!\d))/.test(t.after)) alts.push([t.n - 12]);
    // "12월" → December
    const month = !t.unit && t.n >= 1 && t.n <= 12 && (/^\s?월/.test(t.after) || /\d{4}[-./]$/.test(text.slice(Math.max(0, t.start - 5), t.start)));
    groups.push({ alts, month: month ? t.n : 0 });
  }
  return groups;
}

/** 한국어 줄에서 숫자 없이 쓴 수(세 줄, 일주일, 천 명 …) → 번역에 숫자로 나와도 되는 값 */
function nativeValues(s) {
  const set = new Set();
  for (const [re, vals] of NATIVE) { re.lastIndex = 0; if (re.test(s)) vals.forEach((v) => set.add(v)); }
  return set;
}

/** 영어 줄에 나온 수. digits: 숫자로 쓴 값, words: 낱말로 쓴 값 */
function enNumbers(s) {
  const text = String(s);
  const digits = [];
  const words = [];
  const re = /(\d+(?:,\d{3})+|\d+)(\.\d+)?(?:\s?(thousand|million|billion|trillion|hundred|bn|mn)\b|(k|m|b)\b)?/gi;
  let m;
  while ((m = re.exec(text))) {
    const n = num(m[1] + (m[2] || ''));
    const unit = (m[3] || m[4] || '').toLowerCase();
    // "5 m" (미터) 같은 경우를 피하려고 한 글자 단위는 숫자에 바로 붙었을 때만
    digits.push({ n, v: unit ? n * EN_UNITS[unit] : n, unit: !!unit, start: m.index, end: m.index + m[0].length });
  }
  // "100 to 200 thousand" → 앞 숫자에도 단위
  for (let i = 0; i + 1 < digits.length; i++) {
    const a = digits[i];
    const b = digits[i + 1];
    if (!a.unit && b.unit && /^\s?(?:to|-|–|~|and|or)\s?$/i.test(text.slice(a.end, b.start))) a.alt = a.n * (b.v / b.n);
  }
  const wre = /\b([a-z]+)(?:[\s-](one|two|three|four|five|six|seven|eight|nine))?(?:\s(hundred|thousand|million|billion))?\b/gi;
  while ((m = wre.exec(text))) {
    const w = m[1].toLowerCase();
    if (!(w in WORD_NUM)) { wre.lastIndex = m.index + m[1].length; continue; }
    let v = WORD_NUM[w];
    if (m[2] && v >= 20 && v % 10 === 0) v += WORD_NUM[m[2].toLowerCase()];
    else if (m[2]) wre.lastIndex = m.index + m[1].length;
    if (m[3]) v *= EN_UNITS[m[3].toLowerCase()];
    words.push(v);
  }
  if (/\ban? (?:hour|day|week|month|year|minute)s? and a half\b|\bone and a half\b/i.test(text)) words.push(1.5);
  return { digits, words };
}

/** 숫자가 그대로 옮겨졌는지. 문제가 없으면 '' */
function numberProblem(orig, out) {
  const need = koNumbers(orig);
  const en = enNumbers(out);
  const have = [...en.digits.flatMap((d) => (d.alt ? [d.v, d.n, d.alt] : [d.v, d.n])), ...en.words];
  const has = (v) => have.some((x) => near(x, v));
  const lower = out.toLowerCase();
  for (const g of need) {
    if (g.alts.some((alt) => alt.every(has))) continue;
    if (g.month && new RegExp(`\\b${MONTHS[g.month - 1]}`, 'i').test(lower)) continue;
    return `숫자 ${g.alts[0].join('·')}이(가) 번역에서 빠지거나 바뀜`;
  }
  for (const [re, v] of NATIVE_COUNT) {
    const m = String(orig).match(re);
    // 하나는 영어에서 단수 명사만으로도 표현되므로("조카 한 명" → "my nephew") 2 이상만 확인
    if (m && v >= 2 && !has(v)) return `"${m[0]}"의 수(${v})가 번역에서 빠지거나 바뀜`;
  }
  // 번역에만 있는 숫자(지어낸 값)는 허용하지 않음
  const allowed = [];
  for (const g of need) for (const alt of g.alts) allowed.push(...alt);
  const rawDigits = (String(orig).match(/\d+(?:\.\d+)?/g) || []).map(Number);
  const native = nativeValues(orig);
  for (const d of en.digits) {
    const cands = d.alt ? [d.v, d.n, d.alt] : [d.v];
    if (cands.some((v) => allowed.some((x) => near(x, v)) || rawDigits.some((x) => near(x, v)) || native.has(v))) continue;
    // "A4", "H2O" 처럼 영문 용어 안의 숫자는 용어 검사에서 다룸
    if (/[A-Za-z]$/.test(out.slice(0, d.start)) && orig.includes(out.slice(0, d.end).match(/[A-Za-z0-9]+$/)[0])) continue;
    return `원문에 없는 숫자 ${d.unit ? d.v : d.n}이(가) 생김`;
  }
  return '';
}

// "75키로까지", "20일까지", "3개까지": 목표·기한·한도이지 양이 아님 → 숫자 바로 앞에 to/by/until/up to 같은 말이 있어야 함
const UNTIL_RE = /(\d+(?:,\d{3})*(?:\.\d+)?)\s?(?:[가-힣A-Za-z%]{1,5})?까지(\s?(?:\S+\s){0,2}?(?:빼|줄이|줄여|줄일|낮추|낮춰|낮출|감량|내리|내려|내릴|떨어뜨|깎))?/g;
const UNTIL_PREP = "(?:to|until|till|by|reach(?:es|ed|ing)?|hit(?:s|ting)?|through|at most|maximum(?: of)?|max(?: of)?|no more than|limit(?:ed)? (?:of|to)|within|under|below|before|no later than|as far as|as low as|as high as|at|[-–~])";
const UNTIL_FILL = "(?:about|around|approximately|roughly|the|a|an|only|just|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?|\\$|₩)";
function untilProblem(orig, out) {
  for (const m of String(orig).matchAll(UNTIL_RE)) {
    const digits = m[1].replace(/,/g, '');
    const n = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',?').replace(/\./g, '\\.');
    const inOut = new RegExp(`(?<![\\d.,])${n}(?![\\d]|[.,]\\d)`);
    if (!inOut.test(out)) continue; // 낱말로 쓰거나 단위를 바꾼 경우는 숫자 검사에 맡김
    // "75키로까지 빼다": 75가 될 때까지 줄인다는 뜻 → "down to 75" (O), "lose up to 75" (X)
    const down = !!m[2];
    const prep = down ? '(?:(?<!\\bup )to|reach(?:es|ed|ing)?|hit(?:s|ting)?|at|until|till)' : UNTIL_PREP;
    const okRe = new RegExp(`\\b${prep}\\s*(?:${UNTIL_FILL}\\s+){0,2}${n}(?![\\d]|[.,]\\d)`, 'i');
    if (!okRe.test(out)) return { n: m[1], phrase: m[0].trim(), down };
  }
  return null;
}

// 한국에서 줄여 쓰는 영문 약어는 풀어 써도 인정
const ALIASES = {
  db: /\b(?:db|databases?)\b/i,
  sw: /\b(?:sw|software)\b/i,
  hw: /\b(?:hw|hardware)\b/i,
  pw: /\b(?:pw|passwords?)\b/i,
  os: /\b(?:os|operating systems?)\b/i,
  ui: /\b(?:ui|user interface|interface)\b/i,
  hr: /\b(?:hr|human resources)\b/i,
  ppt: /\b(?:ppt|powerpoint|slides?|presentation|deck)\b/i,
  pt: /\b(?:pt|presentation|personal training)\b/i,
  sns: /\b(?:sns|social media|social network)/i,
  cs: /\b(?:cs|customer (?:service|support))\b/i,
  as: /\b(?:as|a\/s|after[- ]sales|repair|warranty service)\b/i,
  mt: /\b(?:mt|retreat|team trip|membership training)\b/i,
  ot: /\b(?:ot|orientation|overtime)\b/i,
  pc: /\b(?:pc|computer)\b/i,
  tv: /\b(?:tv|television)\b/i,
  ai: /\b(?:ai|artificial intelligence)\b/i,
  app: /\b(?:app|application)\b/i,
  tip: /\btips?\b/i,
  vs: /\b(?:vs\.?|versus|compared (?:to|with)|or)\b/i,
  ex: /\b(?:ex|e\.g\.|example)\b/i,
  km: /\b(?:km|kilomet(?:er|re)s?)\b/i,
  kg: /\b(?:kg|kilograms?|kilos?)\b/i,
  cm: /\b(?:cm|centimet(?:er|re)s?)\b/i,
  mm: /\b(?:mm|millimet(?:er|re)s?)\b/i,
  ml: /\b(?:ml|millilit(?:er|re)s?)\b/i,
  gb: /\b(?:gb|gigabytes?)\b/i,
  mb: /\b(?:mb|megabytes?)\b/i,
};

/** 원문의 영문 용어·코드·표식이 그대로 있는지. 문제가 없으면 '' */
function termProblem(orig, out) {
  const outLower = out.toLowerCase();
  for (const span of orig.match(/`[^`\n]+`/g) || []) if (!out.includes(span)) return `코드 ${span}이(가) 바뀜`;
  for (const ph of orig.match(/\{\{[^}\n]+\}\}|\[Material \d+\]|https?:\/\/[^\s)]+/g) || []) if (!out.includes(ph)) return `"${ph}" 표식이 빠지거나 바뀜`;
  const rest = orig.replace(/`[^`\n]+`|\{\{[^}\n]+\}\}|\[Material \d+\]|https?:\/\/[^\s)]+/g, ' ');
  for (const term of rest.match(/[A-Za-z][A-Za-z0-9+#]*(?:[.\-_/][A-Za-z0-9+#]+)*/g) || []) {
    if (term.length < 2) continue;
    const low = term.toLowerCase();
    if (outLower.includes(low)) continue;
    if (ALIASES[low] && ALIASES[low].test(out)) continue;
    // 단위(kg, km …)가 숫자에 붙어 있을 때 풀어 쓴 경우
    return `영문 표현 "${term}"이(가) 빠지거나 바뀜`;
  }
  return '';
}

const PROTECTED = /`[^`\n]+`|\{\{[^}\n]+\}\}|\[Material \d+\]|https?:\/\/[^\s)]+/g; // 글자 그대로 옮기는 부분(숫자 검사에서 제외)
const LITERAL_HINT = /(이라는|라는|이라고|라고|그대로|한글|한국어|우리말|국문)/;
const PREFACE = /^(?:sure|certainly|of course|here(?:'s| is| are)|okay|ok)[,!:. ]/i;
const quoteCount = (s) => (String(s).match(/"[^"\n]+"/g) || []).length;

/**
 * 번역된 한 줄을 검사한다.
 * @returns {{ ok: true, text: string, quoteLost: boolean } | { ok: false, reason: string }}
 */
export function reviewTranslatedLine(orig, proposed, { lower = false } = {}) {
  let out = String(proposed ?? '').replace(/\s+/g, ' ').trim();
  out = out.replace(/^(?:translation|english)\s*:\s*/i, '');
  if (!out) return { ok: false, reason: '번역이 비어 있음' };
  if (PREFACE.test(out)) return { ok: false, reason: '번역 대신 대답을 함' };
  // 통째로 감싼 따옴표: 원문이 그렇지 않으면 벗김
  const wrapped = out.match(/^"([^"]+)"[.]?$/);
  if (wrapped && !/^"[^"]+"[.]?$/.test(orig.trim())) out = wrapped[1];
  out = out.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");

  const hangul = out.match(HANGUL_RUN) || [];
  if (hangul.length) {
    const fromOrig = hangul.every((h) => orig.includes(h)) && hangul.join('').length <= out.length * 0.3;
    // 글자 그대로 쓰라는 말("…"라는 대사)이거나, 이름·제목 뒤 괄호 안에 원어를 적은 경우만 허용
    const outside = (out.replace(/\([^()]{1,24}\)/g, ' ').match(HANGUL_RUN) || []);
    const literalOk = fromOrig && (LITERAL_HINT.test(orig) || outside.length === 0);
    if (!literalOk) return { ok: false, reason: `한국어가 남음 ("${(outside[0] || hangul[0])}")` };
  }
  // "…"라는 대사: 따옴표 안의 한국어는 그대로 있어야 함
  for (const lit of orig.matchAll(/"([^"\n]*[가-힣][^"\n]*)"(?=\s?(?:이라는|라는|이라고|라고)(?:\s|$))/g)) {
    if (!out.includes(lit[1])) return { ok: false, reason: `글자 그대로 써야 하는 "${lit[1]}"이(가) 바뀜` };
  }
  const han = (out.match(HAN) || []).filter((c) => !orig.includes(c));
  if (han.length) return { ok: false, reason: '한자·일본어 글자가 섞임' };

  const oLen = orig.replace(/\s/g, '').length;
  if (out.length > Math.max(80, orig.length * 6)) return { ok: false, reason: '원문보다 지나치게 김(내용을 덧붙였을 수 있음)' };
  if (oLen >= 10 && out.length < oLen * 0.45) return { ok: false, reason: '원문보다 지나치게 짧음(내용이 빠졌을 수 있음)' };

  const tp = termProblem(orig, out);
  if (tp) return { ok: false, reason: tp };
  const np = numberProblem(orig.replace(PROTECTED, ' '), out.replace(PROTECTED, ' '));
  if (np) return { ok: false, reason: np };
  const up = untilProblem(orig.replace(PROTECTED, ' '), out.replace(PROTECTED, ' '));
  if (up) return { ok: false, reason: `"${up.phrase}"(목표·기한·한도)가 양으로 바뀜`, hint: up.down
    ? `"${up.phrase}" means reducing until the value becomes ${up.n}: write "get down to ${up.n}" or "reduce to ${up.n}", never "lose ${up.n}" or "lose up to ${up.n}"`
    : `"${up.phrase}" is a target, deadline or limit: write "to ${up.n}", "up to ${up.n}" or "by ${up.n}", not an amount of ${up.n}` };

  if (/\?\s*["')\]]?$/.test(orig.trim()) && !/\?\s*["')\]]?$/.test(out)) return { ok: false, reason: '질문이 질문이 아닌 문장으로 바뀜' };

  // "…above, Write a script." → "…above, write a script."
  if (lower && /^[A-Z][a-z]/.test(out) && !/^I\b/.test(out)) out = out.charAt(0).toLowerCase() + out.slice(1);
  // 통째로 따옴표 강조였던 조건("1000자 이내")은 번역도 따옴표로 감쌈
  if (/^"[^"]+"[.]?$/.test(orig.trim()) && !out.includes('"')) out = `"${out.replace(/[.]$/, '')}"`;
  return { ok: true, text: out, quoteLost: quoteCount(orig) > 0 && quoteCount(out) === 0 };
}

/* ---------- 4. 번역 작업(여러 번에 나눠 보내고 결과를 모음) ---------- */

/**
 * @param {string} draftEn  영어 틀로 만든 초안 (refine(…, { outLang: 'en' }).text)
 * @param {string} raw      사용자가 입력한 원문(참고용)
 */
export function startTranslation(draftEn, raw = '', { batchSize = TRANSLATE_BATCH, memo = null } = {}) {
  const { lines, items } = pickTranslateLines(draftEn);
  // 같은 문장은 한 번만 번역(요청을 끝에서 다시 말하는 모델 형식 등)
  const uniq = [];
  const index = new Map();
  items.forEach((it) => {
    if (!index.has(it.text)) { index.set(it.text, uniq.length); uniq.push({ text: it.text, lower: false }); }
    it.u = index.get(it.text);
  });
  // memo: 앞서 통과한 번역(문장 → 영어). 글을 조금 고쳤을 때 바뀐 줄만 다시 번역한다.
  const results = new Map();
  const todo = [];
  uniq.forEach((x, u) => {
    if (memo && memo.has(x.text)) results.set(u, { ok: true, text: memo.get(x.text), quoteLost: false, memo: true });
    else todo.push(u);
  });
  const queue = [];
  for (let i = 0; i < todo.length; i += batchSize) queue.push(todo.slice(i, i + batchSize));
  return { lines, items, uniq, raw: String(raw || ''), queue, results, retried: false };
}

/** idxs(uniq 번호들)를 번역해 달라는 메시지 */
export function translationMessages(job, idxs, { retry = false } = {}) {
  // 원문 전체는 보내지 않는다: 실측에서 모델이 다른 줄의 내용(금액 등)을 끌어와 덧붙이는 일이 있었음.
  const parts = [];
  if (retry) parts.push('Your previous translation of these lines failed a check (a number, an English term or a marker was changed or dropped, or Korean was left). Translate them again, following every rule exactly.', '');
  parts.push('Lines to translate:', ...idxs.map((u, n) => `${n + 1}. ${job.uniq[u].text}`));
  if (retry) {
    const fb = idxs.map((u, n) => { const r = job.results.get(u); return r && !r.ok && r.hint ? `- line ${n + 1}: ${r.hint}` : ''; }).filter(Boolean);
    if (fb.length) parts.push('', 'What to fix:', ...fb);
  }
  const notes = idxs.flatMap((u, n) => numberNotes(job.uniq[u].text).map((x) => `- line ${n + 1}: ${x}`));
  if (notes.length) parts.push('', 'Number notes (computed for you — use exactly these values):', ...notes);
  return { system: SYSTEM, user: parts.join('\n') };
}

/** 다시 시도할 때 모델에게 알려 줄 영어 설명(화면에는 한국어 이유를 보여 줌) */
function hintFor(reason) {
  let m;
  if ((m = reason.match(/^숫자 ([\d.,·]+)이\(가\) 번역에서/))) return `the number ${m[1].split('·').map((x) => fmt(Number(x))).join(' and ')} must appear, copied exactly`;
  if ((m = reason.match(/^원문에 없는 숫자 ([\d.]+)/))) return `do not write the number ${fmt(Number(m[1]))}: it is not in the line`;
  if ((m = reason.match(/수\((\d+)\)가 번역에서/))) return `the count ${m[1]} must appear`;
  if ((m = reason.match(/^영문 표현 "([^"]+)"/))) return `keep "${m[1]}" exactly as written`;
  if ((m = reason.match(/^코드 (`[^`]+`)/))) return `keep ${m[1]} exactly as written`;
  if ((m = reason.match(/^"([^"]+)" 표식/))) return `keep ${m[1]} exactly as written`;
  if (/^한국어가 남음/.test(reason)) return 'translate every Korean word into English';
  if ((m = reason.match(/^글자 그대로 써야 하는 "([^"]+)"/))) return `keep "${m[1]}" in Korean inside its quotes`;
  if (/^한자/.test(reason)) return 'write in English only';
  if (/질문이/.test(reason)) return 'it is a question: end it with a question mark';
  if (/지나치게 김/.test(reason)) return 'do not add anything that is not in the line';
  if (/지나치게 짧음/.test(reason)) return 'do not drop any part of the line';
  if (/대답/.test(reason)) return 'only translate the line; do not answer it';
  return '';
}

/** 모델 답을 받아 검사 결과를 저장한다. final=false면 받은 줄까지만(스트리밍 중 미리 보기용, 저장 안 함) */
function reviewBatch(job, idxs, modelText) {
  const got = parseNumbered(modelText, idxs.length);
  const res = new Map();
  idxs.forEach((u, n) => {
    if (!got.has(n + 1)) return;
    const proposed = got.get(n + 1);
    const r = reviewTranslatedLine(job.uniq[u].text, proposed);
    res.set(u, r.ok ? r : { ok: false, reason: r.reason, hint: r.hint || hintFor(r.reason), proposed: String(proposed).trim() });
  });
  return res;
}

export function absorbTranslation(job, idxs, modelText) {
  const res = reviewBatch(job, idxs, modelText);
  idxs.forEach((u) => {
    const r = res.get(u) || { ok: false, reason: '모델이 이 줄을 답하지 않음', proposed: '' };
    const prev = job.results.get(u);
    if (prev && prev.ok) return;
    job.results.set(u, r.ok ? r : { ...r, tries: (prev?.tries || 0) + 1 });
  });
  return job;
}

/** 통과한 번역을 memo에 저장(다음 번역에서 재사용) */
export function rememberTranslation(job, memo) {
  job.results.forEach((r, u) => { if (r.ok) memo.set(job.uniq[u].text, r.text); });
  if (memo.size > 600) [...memo.keys()].slice(0, memo.size - 400).forEach((k) => memo.delete(k));
  return memo;
}

/** 번역이 끝난(통과·실패가 정해진) 문장 수 / 전체 */
export function translationProgress(job) {
  return { done: job.results.size, total: job.uniq.length };
}

/** 다시 시도할 줄(한 번만). 없으면 [] */
export function translationRetry(job) {
  if (job.retried) return [];
  const failed = [];
  job.results.forEach((r, u) => { if (!r.ok) failed.push(u); });
  job.retried = true;
  return failed.sort((a, b) => a - b);
}

/**
 * 지금까지의 번역을 초안에 반영한 글.
 * live: 스트리밍 중인 묶음 { idxs, modelText } — 줄이 끝난 것까지만 미리 반영
 */
export function translationText(job, live = null) {
  const out = job.lines.slice();
  const liveRes = live ? reviewBatch(job, live.idxs, live.modelText) : new Map();
  const st = { total: job.items.length, translated: 0, failed: 0, pendingLines: [], failedLines: [], quoteLost: 0, changes: [], rejections: [] };
  const seen = new Set();
  job.items.forEach((it) => {
    let r = job.results.get(it.u);
    if ((!r || !r.ok) && liveRes.get(it.u)?.ok) r = liveRes.get(it.u);
    if (!r) { st.pendingLines.push(it.line); out[it.line] = it.prefix + it.text; return; }
    if (!r.ok) {
      st.failed++;
      st.failedLines.push(it.line);
      out[it.line] = it.prefix + it.text;
      if (!seen.has(it.u)) st.rejections.push({ before: it.text, proposed: r.proposed || '', reason: r.reason });
      seen.add(it.u);
      return;
    }
    let text = r.text;
    if (it.lower && /^[A-Z][a-z]/.test(text) && !/^I\b/.test(text)) text = text.charAt(0).toLowerCase() + text.slice(1);
    out[it.line] = it.prefix + text;
    st.translated++;
    if (r.quoteLost) st.quoteLost++;
    if (!seen.has(it.u)) st.changes.push({ before: it.text, after: r.text });
    seen.add(it.u);
  });
  return { text: out.join('\n'), ...st };
}
