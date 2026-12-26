/* ------------------------------------------------------------------ */
/* 로컬 AI(Ollama) 문장 다듬기                                          */
/*                                                                    */
/* 작은 로컬 모델에게 프롬프트 전체를 맡기면 틀을 바꾸거나, 예시·답을     */
/* 지어내거나, 질문을 빠뜨리는 일이 잦았다(비교 실험 결과).              */
/* 그래서 틀(제목·태그·목록 기호·코드·자료)은 프로그램이 고정하고,        */
/* 사용자 말에서 나온 문장만 번호를 붙여 모델에게 보낸다. 돌아온 문장은   */
/* 한 줄씩 검사해서 통과한 것만 반영하고, 나머지는 원래 문장을 쓴다.      */
/* ------------------------------------------------------------------ */

const HANGUL = /[가-힣]/;
const MAX_ITEMS = 40;

const bigrams = (s) => {
  const t = String(s).replace(/[^가-힣]/g, '');
  const out = [];
  for (let i = 0; i < t.length - 1; i++) out.push(t.slice(i, i + 2));
  return out;
};
const words = (s) => (String(s).toLowerCase().match(/[a-z][a-z'-]{2,}/g) || []);
const digitRuns = (s) => String(s).match(/\d+(?:[.,]\d+)*/g) || [];
const latinTerms = (s) => String(s).match(/[A-Za-z][A-Za-z0-9+#.\-]*/g) || [];

/** 한 줄이 사용자 입력에서 나온 문장인지(엔진이 넣은 고정 문구가 아닌지) */
function fromUser(text, raw) {
  const bg = bigrams(text);
  if (bg.length >= 3) {
    const rawSet = new Set(bigrams(raw));
    return bg.filter((b) => rawSet.has(b)).length / bg.length >= 0.35;
  }
  const w = words(text);
  if (w.length >= 3) {
    const rawSet = new Set(words(raw));
    return w.filter((x) => rawSet.has(x)).length / w.length >= 0.4;
  }
  return false;
}

const PREFIX_RE = /^(\s*(?:[-*]\s+|\d+\.\s+|>\s+)?(?:\*\*[^*\n]{1,20}\*\*\s*)?)(.*)$/;

/**
 * 초안에서 다듬을 문장을 고른다.
 * @returns {{ lines: string[], items: {line:number, prefix:string, text:string}[] }}
 */
export function pickPolishLines(draft, raw) {
  const lines = String(draft).split('\n');
  const items = [];
  let fence = null; // '```' 또는 '"""'
  let inExample = false;
  let inDoc = false;
  let dataLevel = 0; // "## 참고 자료" 같은 자료 구역 안이면 그 제목의 단계
  const rawFlat = String(raw).replace(/\s+/g, ' ');
  lines.forEach((line, i) => {
    const t = line.trim();
    // 코드 블록부터 확인(코드 안의 "# 주석"을 제목으로 보지 않게)
    const f0 = t.match(/^(```|""")/);
    if (f0) {
      if (!fence) fence = f0[1];
      else if (fence === f0[1]) fence = null;
      return;
    }
    if (fence) return;
    const h = t.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      const level = h[1].length;
      if (dataLevel && level <= dataLevel) dataLevel = 0;
      if (!dataLevel && /(참고 ?자료|^자료 ?\d|첨부|원문|reference|source|document|attached|material|data\b)/i.test(h[2])) dataLevel = level;
      return;
    }
    if (dataLevel) return;
    if (/^<(?:document|reference|source|data|attachment|context_data)s?\b/i.test(t)) inDoc = true;
    if (/^<\/(?:document|reference|source|data|attachment|context_data)s?>/i.test(t)) { inDoc = false; return; }
    if (/^<examples?>/.test(t)) inExample = true;
    if (/^<\/examples?>/.test(t)) { inExample = false; return; }
    if (/^<documents>/.test(t)) inDoc = true;
    if (/^<\/documents>/.test(t)) { inDoc = false; return; }
    if (inExample || inDoc) return;
    if (!t || /^#{1,6}\s/.test(t) || /^<\/?[a-z_]+(\s[^>]*)?>$/.test(t) || /^-{3,}$/.test(t)) return;
    const m = line.match(PREFIX_RE);
    let prefix = m[1];
    let text = m[2];
    // "대상: 임원들" 같은 짧은 항목 이름은 고정
    const kv = text.match(/^([가-힣A-Za-z ]{1,12}:\s+)(.+)$/);
    if (kv && !/[다요]\.?$/.test(kv[1])) { prefix += kv[1]; text = kv[2]; }
    if (text.trim().length < 6) return;
    // "1000자 이내" 처럼 통째로 따옴표로 강조한 조건·값은 고정
    if (/^"[^"]+"[.]?$/.test(text.trim())) return;
    // 사용자가 붙여 넣은 자료를 그대로 옮긴 줄은 손대지 않음
    if (text.trim().length >= 15 && rawFlat.includes(text.trim().replace(/\s+/g, ' '))) return;
    if (!HANGUL.test(text) && words(text).length < 3) return;
    if (!fromUser(text, raw)) return;
    items.push({ line: i, prefix, text });
  });
  return { lines, items: items.slice(0, MAX_ITEMS), raw: String(raw) };
}

/** Ollama에 보낼 메시지(system, user). 고를 문장이 없으면 null */
export function buildPolishMessages(raw, draft, lang = 'ko') {
  const picked = pickPolishLines(draft, raw);
  if (!picked.items.length) return null;
  const ko = lang !== 'en';
  const system = [
    `You are a careful ${ko ? 'Korean' : 'English'} copy editor.`,
    'You will get numbered lines taken from a prompt that a user will send to an AI assistant.',
    "Each line was converted automatically from the user's messy, spoken-style words, so it may be awkward or ungrammatical.",
    'Rewrite each line into one clear, natural line with exactly the same meaning.',
    '',
    'Rules:',
    '- Output exactly one line per input line, in the same order, each starting with its number and a period, like "3. ...".',
    '- Never merge, split, skip or add lines.',
    '- Never add information that is not in that line. Never answer, solve or carry out any request.',
    '- Keep numbers, names, product names, code and English terms exactly as written.',
    '- Text inside double quotes ("...") is an exact key term: keep it and its quotes exactly as written, and do not add new quotes.',
    ko
      ? '- Write in Korean. Keep requests as polite requests ("~해 주세요"), questions as questions, and short noun phrases as short phrases.'
      : '- Write in English. Keep requests as requests, questions as questions, and short phrases as short phrases.',
    '- If a line is already natural, copy it unchanged.',
    '- Output only the numbered lines. No title, no notes.',
  ].join('\n');
  const user = [
    "The user's original words, for reference only (do not output them):",
    '<<<',
    String(raw).trim(),
    '>>>',
    '',
    'Lines to edit:',
    ...picked.items.map((it, n) => `${n + 1}. ${it.text}`),
  ].join('\n');
  return { system, user, picked };
}

const QUESTION_END = /(\?|까요|나요|가요|ㄴ가요|는지요|습니까|일까|할까|될까|인가)\s*[.?]?$/;

/**
 * 모델이 돌려준 한 줄을 검사한다.
 * @returns {{ ok: true, text: string } | { ok: false, reason: string }}
 */
const PARTICLE_TAIL = /(입니다|합니다|습니다|ㅂ니다|에서는|에서|으로|에게|한테|까지|부터|처럼|이나|이랑|랑|을|를|이|가|은|는|에|로|과|와|도|만|의)$/;
const POLITE_END = /(니다|세요|요|까요|나요|가요)[.?!]?$/;
const sentenceCount = (x) => (String(x).match(/[.?!](?=\s|$)/g) || []).length;
const UNIT_TAIL = /(입니다|이에요|예요|이고|이며|이면|인데|이라|으로|에서|까지|부터|정도|짜리|씩|쯤|은|는|이|가|을|를|에|의|로|과|와|도|면)$/;
/** 숫자와 거기에 바로 붙은 단위: "150만 원입니다" → 150만원, "3개를" → 3개, "20mA입니다" → 20mA */
const numUnits = (x) => {
  const t = String(x).replace(/(\d[\d.,]*\s?(?:만|천|억|조)?)\s(원|명|개|번|살|년|월|일|시간|분|초|박|배|자|줄|장|쪽)(?=$|[^가-힣]|입니다|이고|이며|이에요|은|는|이|가|을|를|에|의|로|도|만|짜리|정도)/g, '$1$2').replace(/(\d)\s(만|천|억|조)(?=\s?원|\s|$)/g, '$1$2');
  return (t.match(/\d[\d.,]*(?:[A-Za-z%Ω°]+|[가-힣]+)?/g) || []).map((v) => {
    const m = v.match(/^(\d[\d.,]*)(.*)$/);
    let unit = m[2];
    if (/^[가-힣]/.test(unit)) {
      for (let k = 0; k < 3; k++) unit = unit.replace(UNIT_TAIL, '');
      if (unit.length > 1) unit = unit.replace(/만$/, ''); // "3개만" → 3개 (단, "150만"의 만은 단위)
      unit = unit.slice(0, 3);
    }
    return m[1].replace(/[.,]$/, '') + unit;
  }).sort();
};

const FREE_WORDS = new Set(['같이', '함께', '그리고', '또', '좀', '조금', '그냥', '정말', '진짜']);
const PREDICATE_END = /(니다|세요|어요|아요|해요|까요|나요|가요|는|은|던|고|게|서|면|지|며|다|요|음|함)$/;

/**
 * 사용자 원래 말에 있던 낱말들: 다듬은 문장에도 남아 있어야 함.
 * 명사는 앞 두 글자("목돈"), 활용하는 말(좋으십니다 → 좋지 않으십니다)은 낱말 첫 글자로 확인한다.
 * @returns {{key: string, initial: boolean}[]}
 */
function keyStems(orig, raw) {
  if (!raw) return [];
  const rawFlat = String(raw).replace(/\s+/g, '');
  const out = [];
  for (const w of String(orig).split(/\s+/)) {
    const bare = w.replace(/[^가-힣]/g, '');
    if (bare.length < 2 || FREE_WORDS.has(bare)) continue;
    let stem = bare;
    for (let k = 0; k < 2; k++) stem = stem.length > 2 ? stem.replace(PARTICLE_TAIL, '') || stem : stem;
    const key = stem.slice(0, 2);
    if (key.length !== 2) continue;
    const predicate = PREDICATE_END.test(bare) && !rawFlat.includes(key);
    if (predicate) { if (rawFlat.includes(bare[0])) out.push({ key: bare[0], initial: true }); } else if (rawFlat.includes(key)) {
      out.push(PREDICATE_END.test(bare) ? { key: bare[0], initial: true, alt: key } : { key, initial: false });
    }
  }
  return out;
}
const hasStem = (s, k) => {
  if (!k.initial) return s.replace(/\s/g, '').includes(k.key);
  return (k.alt && s.replace(/\s/g, '').includes(k.alt)) || s.split(/[\s"',.()]+/).some((w) => w.startsWith(k.key));
};

export function reviewPolishedLine(orig, out, raw = '') {
  const no = (reason) => ({ ok: false, reason });
  if (out == null) return no('응답 없음');
  const quotedIn = (x) => (String(x).match(/"[^"\n]+"/g) || []).sort();
  const keepsQuotes = quotedIn(orig).length > 0;
  let s = String(out).trim()
    .replace(/^[.):\]]+\s*/, '')
    .replace(/[“”]/g, '"');
  // 모델이 줄 전체를 따옴표로 감싼 경우만 벗김(원래 문장의 강조 따옴표는 그대로 둠)
  if (!keepsQuotes) s = s.replace(/^["'‘’「」]+|["'‘’「」]+$/g, '');
  s = s
    .replace(/^[-*]\s+/, '')
    .replace(/^\*\*(.+)\*\*$/, '$1')
    .trim();
  if (!s) return no('응답 없음');
  if (/^#|^<|```|"""/.test(s)) return no('형식이 바뀜');
  const o = String(orig).trim();
  // 원래 없던 접속어("그리고", "또한")로 시작하면 떼어 냄, "20mA 입니다" → "20mA입니다"
  s = s.replace(/^(그리고|또한|그래서|그런데|그러면|또)\s+/, (m, c) => (o.startsWith(c) ? m : ''))
    .replace(/([A-Za-z0-9%)])\s+(입니다|이고|이며|이에요|예요)/g, '$1$2');
  if (s === o) return { ok: true, text: o };
  // "큰따옴표"로 강조한 표현은 글자 그대로, 같은 개수로 남아야 함
  if (quotedIn(o).join('|') !== quotedIn(s).join('|')) return no('강조한 표현이 바뀜');
  // 띄어쓰기만 다르면 원래 문장 유지(엔진의 띄어쓰기가 맞춤법에 맞음)
  if (s.replace(/\s/g, '') === o.replace(/\s/g, '')) return { ok: true, text: o };
  // 길이: 너무 줄거나 늘면 내용이 바뀐 것
  if (s.length < o.length * 0.5 || s.length > o.length * 1.5 + 6) return no('길이가 크게 달라짐');
  // 문장 수가 늘면 무언가를 덧붙인 것
  if (sentenceCount(s) > Math.max(1, sentenceCount(o))) return no('문장이 덧붙음');
  // 끝맺은 문장이 "~하는데," 처럼 끊기거나, 존댓말이 반말로 바뀌면 거절
  if (/[.?!]$|니다$|요$/.test(o) && /[,]$|(는데|고|며|서)$/.test(s)) return no('문장이 끝나지 않음');
  if (POLITE_END.test(o) && !POLITE_END.test(s)) return no('존댓말이 사라짐');
  if (/(제가|저는|저를|저도|저에게|(?:^|\s)제\s)/.test(o) && /(내가|나는|나를|나도|나한테|(?:^|\s)내\s)/.test(s)) return no('존댓말이 사라짐');
  // 흔한 맞춤법 오류가 새로 생기면 거절
  if (/(임니다|슴니다|읍니다|됬|할께|몇일|어떻해|않되|안되요|되요|했읍)/.test(s) && !/(임니다|슴니다|읍니다|됬|할께|몇일|어떻해|않되|안되요|되요|했읍)/.test(o)) return no('맞춤법 오류');
  // "싶습니다" → "싶어합니다" 처럼 말하는 사람이 바뀌면 거절
  if (/싶어\s?[하합해했]/.test(s) && !/싶어\s?[하합해했]/.test(o)) return no('뜻이 달라짐');
  // 숫자: 원래 없던 숫자가 생기거나 있던 숫자가 사라지면 거절
  const od = digitRuns(o);
  const sd = digitRuns(s);
  if (sd.some((d) => !od.includes(d)) || od.some((d) => !sd.includes(d))) return no('숫자가 바뀜');
  // 숫자 뒤 단위가 바뀌어도 거절: "월급 250" → "250만원"
  if (numUnits(o).join('|') !== numUnits(s).join('|')) return no('숫자나 단위가 바뀜');
  // "몇 옴" 같은 단위 낱말 보존
  for (const m of o.matchAll(/몇\s?([가-힣A-Za-z]+)/g)) if (!s.includes(m[1])) return no('단위가 바뀜');
  // 사용자 말에 있던 핵심 낱말이 빠지면(목돈 → 큰 돈) 거절
  const lost = keyStems(o, raw).filter((k) => !hasStem(s, k));
  if (lost.length) return no(`핵심 낱말이 빠짐(${lost.slice(0, 2).map((k) => k.alt || k.key).join(', ')})`);
  // 영어 용어(PPT, Python, React …)는 그대로 남아야 함
  const low = s.toLowerCase();
  if (latinTerms(o).some((w) => w.length >= 2 && !low.includes(w.toLowerCase()))) return no('영어 용어가 빠짐');
  // 질문은 질문으로, 질문이 아닌 것은 질문이 아닌 것으로
  const wasQ = QUESTION_END.test(o);
  const isQ = /\?\s*$/.test(s) || QUESTION_END.test(s);
  if (wasQ !== isQ) return no(wasQ ? '질문이 사라짐' : '질문으로 바뀜');
  // 의미 보존: 한글 낱말 조각이 충분히 겹쳐야 함
  const ob = bigrams(o);
  if (ob.length >= 3) {
    const sset = new Set(bigrams(s));
    const overlap = ob.filter((b) => sset.has(b)).length / ob.length;
    if (overlap < 0.4) return no('뜻이 달라짐');
  }
  return { ok: true, text: s };
}

/** 검사를 통과하면 정리된 문장, 아니면 null */
export function checkPolishedLine(orig, out, raw = '') {
  const r = reviewPolishedLine(orig, out, raw);
  return r.ok ? r.text : null;
}

/** 모델 답을 번호별로 나눈다 */
export function parseNumbered(text, count) {
  const map = new Map();
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*(\d{1,3})\s*[.)]+\s*[.):]*\s*(.*)$/);
    if (!m) continue;
    const n = Number(m[1]);
    if (n >= 1 && n <= count && !map.has(n)) map.set(n, m[2]);
  }
  return map;
}

/**
 * 모델 답을 초안에 반영한다. 스트리밍 중에는 받은 줄까지만 넘기면 된다.
 * @returns {{ text: string, changed: number, rejected: number, total: number,
 *   changedLines: number[], waitingLines: number[],
 *   changes: {before: string, after: string}[], rejections: {before: string, proposed: string, reason: string}[] }}
 */
export function applyPolish(draft, picked, modelText) {
  const { lines, items } = picked;
  const out = lines.slice();
  const got = parseNumbered(modelText, items.length);
  const res = { changed: 0, rejected: 0, total: items.length, changedLines: [], waitingLines: [], changes: [], rejections: [] };
  items.forEach((it, n) => {
    if (!got.has(n + 1)) { res.waitingLines.push(it.line); return; }
    const proposed = got.get(n + 1);
    const r = reviewPolishedLine(it.text, proposed, picked.raw || '');
    if (!r.ok) {
      res.rejected++;
      res.rejections.push({ before: it.text, proposed: String(proposed).trim(), reason: r.reason });
      return;
    }
    if (r.text !== it.text.trim()) {
      out[it.line] = it.prefix + r.text;
      res.changed++;
      res.changedLines.push(it.line);
      res.changes.push({ before: it.text, after: r.text });
    }
  });
  return { text: out.join('\n'), ...res };
}
