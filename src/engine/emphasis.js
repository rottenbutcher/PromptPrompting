/* ------------------------------------------------------------------ */
/* "AI의 언어"로 강조하기                                                */
/*                                                                    */
/* 굵은 글씨(**)는 사람 눈에는 잘 띄지만, AI에게는 "이 말이 정확히        */
/* 무엇을 가리키는지"를 알려 주지 못한다. 대신 핵심 표현을 "큰따옴표"로   */
/* 감싸면, AI는 그 부분을 글자 그대로의 대상(작품명·비교 대상·조건)으로   */
/* 받아들인다. 여기서는 확실한 경우에만 따옴표를 붙인다.                  */
/* ------------------------------------------------------------------ */

const HAS_QUOTE = /["'“”‘’「」『』`]/;
const HANGUL = /[가-힣]/;
const SENTENCE_END = /(니다|세요|십시오|어요|아요|해요|예요|에요|나요|까요|가요|죠|\?|[.!])\s*$/;
const q = (s) => `"${s}"`;

// 따옴표를 붙이지 않을 흔한 말(대명사·부사 등)
const STOP = new Set(['이것', '그것', '저것', '이거', '그거', '저거', '여기', '거기', '우리', '제가', '저는', '둘', '서로', '무엇', '어느', '누구', '오늘', '내일', '지금', '요즘', '아래', '다음', '위', '이', '그', '저']);
const okTerm = (w) => w.length >= 1 && w.length <= 14 && !STOP.has(w) && !/^\d+$/.test(w);

// 작품·글을 가리키는 말 바로 뒤에 오는 낱말(이 앞에 있는 이름이 작품명·작가명)
const TITLE_CUE = '(?:해석|독후감|감상문|줄거리|결말|시대적 배경|해설|독백|첫 문장|등장인물|번역하고 해설)';
const NOT_TITLE = /(^|\s)(이|그|저|아래|다음|위|제가|내가|제|내)\s|코드|데이터|결과|그래프|쿼리|문장|글|표|자료|로그|에러|오류|수식|도면|회로|지문|본문|내용|부분|구절|영어|한국어|일본어|중국어/;
const PARTICLE_END = /(은|는|이|가|에|로|게|도|서|고|면|때|을|를|의|만|와|과)$/;
const STRICT_PARTICLE = /(은|는|을|를|에|로|게|면|때|만|와|과|해|줘)$/;

/**
 * 문장 속 핵심 표현에 큰따옴표를 붙인다.
 * 이미 따옴표가 있는 문장은 사용자가 직접 강조한 것이므로 건드리지 않는다.
 */
export function quoteTerms(text, lang = 'ko') {
  let t = String(text);
  if (!t.trim() || HAS_QUOTE.test(t)) return t;
  if (lang === 'en' || !HANGUL.test(t)) return t;

  // 1) 한글 문장 속 영어 구절(3단어 이상): 햄릿 to be or not to be 독백 → 햄릿 "to be or not to be" 독백
  t = t.replace(/(^|[^A-Za-z"])([A-Za-z][A-Za-z']*(?: [A-Za-z][A-Za-z']*){2,})(?![A-Za-z"])/g, (m, pre, phrase) => `${pre}${q(phrase)}`);
  //    그 구절 바로 앞, 문장 맨 앞의 이름: 햄릿 "to be…" → "햄릿" "to be…"
  t = t.replace(/^([가-힣]{2,8}) (?=")/, (m, w) => (okTerm(w) && !PARTICLE_END.test(w) ? `${q(w)} ` : m));

  // 2) 비교·대조 대상: 맥북과 그램 중 → "맥북"과 "그램" 중, TCP와 UDP 차이 → "TCP"와 "UDP" 차이
  t = t.replace(/(^|\s)([가-힣A-Za-z0-9+#.]+?)(과|와) ([가-힣A-Za-z0-9+#.]+?)(의)?(?= (?:차이|차이점|중|비교|비율|장단점)(?:[가-힣]{0,2})(?:\s|$|[.?,]))/g,
    (m, sp, a, josa, b, ui) => (okTerm(a) && okTerm(b) ? `${sp}${q(a)}${josa} ${q(b)}${ui || ''}` : m));

  // 3) 작품명·작가명: 김소월 진달래꽃을 해석 → "김소월 진달래꽃"을 해석, 어린왕자 독후감 → "어린왕자" 독후감
  if (!/"/.test(t)) {
    const m = t.match(new RegExp(`^((?:[가-힣A-Za-z0-9]+\\s){0,2}[가-힣A-Za-z0-9]+?)(을|를|의|에서)?\\s(?=${TITLE_CUE})`));
    if (m) {
      const name = m[1];
      const words = name.split(/\s+/);
      const clean = words.every((w) => !STRICT_PARTICLE.test(w));
      if (name.length <= 20 && !NOT_TITLE.test(` ${name} `) && clean && words.every(okTerm)) {
        t = `${q(name)}${m[2] || ''} ${t.slice(m[0].length)}`;
      }
    }
  }

  // 4) "X에서 …다는 게 무슨 뜻" → "X"에서 "…다"는 게 무슨 뜻
  t = t.replace(/^([가-힣A-Za-z0-9]{2,12})에서 ([^"]{4,40}?다)(는|라는) (게|것이|말이) (무슨|어떤) (뜻|의미)/, (m, work, phrase, a, b, c, d) => `${q(work)}에서 ${q(phrase)}${a} ${b} ${c} ${d}`);
  return t;
}

/**
 * 짧은 조건 문구 전체를 큰따옴표로 감싼다: 1000자 이내 → "1000자 이내"
 * 완결된 문장("…해 주세요.")은 문구가 아니므로 문장 속 핵심 표현만 처리한다.
 */
export function quotePhrase(text, lang = 'ko') {
  const t = String(text).trim();
  if (!t || HAS_QUOTE.test(t)) return text;
  if (lang === 'en' || !HANGUL.test(t)) {
    const words = t.split(/\s+/).length;
    if (!/[.!?:]$/.test(t) && words <= 6 && (/\d/.test(t) || words <= 3)) return q(t);
    return text;
  }
  if (/^[가-힣A-Za-z ]{1,12}:\s/.test(t)) return quoteValue(t);
  if (SENTENCE_END.test(t) || t.length > 32) return quoteTerms(t, lang);
  // 한 낱말짜리 부사("쉽게")는 강조할 대상이 아님
  if (!/\d/.test(t) && t.split(/\s+/).length < 2) return text;
  return q(t);
}

/** "대상: 중학생" → 대상: "중학생" (항목 이름은 그대로, 값만 따옴표) */
export function quoteValue(text) {
  const t = String(text);
  if (HAS_QUOTE.test(t)) return t;
  const m = t.match(/^([가-힣A-Za-z ]{1,12}):\s+(.+?)([.]?)$/);
  if (!m || m[2].length > 32 || SENTENCE_END.test(m[2])) return t;
  return `${m[1]}: ${q(m[2])}${m[3]}`;
}

/** 배경 설명 한 줄: "항목: 값" 꼴이면 값에, 아니면 문장 속 핵심 표현에 따옴표 */
export function quoteContext(text, lang = 'ko') {
  if (/^[가-힣A-Za-z ]{1,12}:\s/.test(String(text))) return quoteValue(text);
  return quoteTerms(text, lang);
}
