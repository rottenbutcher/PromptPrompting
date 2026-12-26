// PromptDown · 텍스트 정리 유틸
// 이 파일의 모든 처리는 정해진 규칙(정규식)으로만 이뤄지며, 네트워크를 전혀 사용하지 않습니다.

const B = '(?<![가-힣A-Za-z0-9])'; // 단어 앞 경계 (한글은 \b가 동작하지 않음)
const A = '(?![가-힣A-Za-z0-9])'; // 단어 뒤 경계

/* ------------------------------------------------------------------ */
/* 1. 군더더기 말 (필러) · 이모티콘                                     */
/* ------------------------------------------------------------------ */

const FILLERS = [
  '으*음+', '어+', '아+', '에+', '흠+', '엄+',
  '그니까', '그니깐', '그러니까', '그러니깐', '뭐랄까', '뭐냐면', '뭐냐하면',
  '있잖아요?', '저기요?', '아무튼', '암튼', '막', '좀', '그냥', '혹시',
];
const FILLER_RE = new RegExp(`(?<![\'"’”)\\]0-9A-Za-z])${B}(?:${FILLERS.join('|')})${A}[,.]?`, 'g');
const ATTACHED_JOM_RE = /([가-힣])좀(?=[\s,.!?]|$)/g; // "대본좀" → "대본"
const JAMO_RE = /(?<![가-힣])[ㄱ-ㅎㅏ-ㅣ]+(?![가-힣])/g; // ㅋㅋ, ㅎㅎ, ㅠㅠ, ㅇㅇ …
const EMOTICON_RE = /\^+[_\-.]?\^+|;{2,}|(?<![\w])[:;][-']?[)(DPp](?![\w])|T_T|TㅅT/g;
const EMOJI_RE = /\p{Extended_Pictographic}\uFE0F?/gu;
const EN_FILLER_RE = /\b(?:u+m+|u+h+|e+r+m+|hmm+|you know|kinda|sorta|lol|lmao|haha+|hehe+)\b[,.]?/gi;

/** 군더더기 말을 지우고 몇 개를 지웠는지 함께 돌려줍니다. */
export function removeFillers(text) {
  let count = 0;
  const bump = () => { count++; return ''; };
  let t = text
    .replace(JAMO_RE, bump)
    .replace(EMOTICON_RE, bump)
    .replace(EMOJI_RE, bump)
    .replace(EN_FILLER_RE, bump)
    .replace(FILLER_RE, bump)
    .replace(ATTACHED_JOM_RE, (_m, ch) => { count++; return ch; })
    // 말 시작의 "그 내가…", "저 제가…" 같은 머뭇거림
    .replace(/(^|[\n.!?]\s*)(?:그|저)\s+(?=(?:내가|제가|나는|저는|난|우리|뭐|있잖아|그러니까|그니까)(?:\s|$))/g, (m, lead) => { count++; return lead; });
  return { text: tidySpaces(t), count };
}

export function tidySpaces(t) {
  return t
    .replace(/[ \t]+/g, ' ')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/^[\s,.]+/, '')
    .replace(/([,.]){2,}/g, '$1')
    .trim();
}

/* ------------------------------------------------------------------ */
/* 2. 문장부호 정리                                                     */
/* ------------------------------------------------------------------ */

export function normalizePunctuation(t, charsOnly = false) {
  t = t.replace(/\r\n?/g, '\n').replace(/\u00A0/g, ' ');
  t = t.replace(/[？]/g, '?').replace(/[！]/g, '!').replace(/[，]/g, ',');
  // charsOnly: 자료(코드·로그·붙여 넣은 글)를 떼어 내기 전에는 글자만 통일하고, 물결표·말줄임표 정리는 자료를 뺀 뒤에 함
  if (charsOnly) return t;
  // 물결표: 숫자 사이(5~10분)는 범위라서 남기고, 나머지는 지움
  t = t.replace(/~+/g, (m, off, s) => {
    const prev = s[off - 1] || ''; const next = s[off + m.length] || '';
    if (/\d/.test(prev) && /\s?\d/.test(s.slice(off + m.length, off + m.length + 2))) return '~';
    if (m.length > 1) return ' ';
    if (/[0-9A-Za-z가-힣]/.test(prev) && /[0-9A-Za-z가-힣]/.test(next)) return '~'; // 1세대~4세대, B열~AF열
    if (prev === ' ' && next === ' ' && /[A-Za-z0-9_)]/.test(s[off - 2] || '') && /[A-Za-z0-9_(]/.test(s[off + 2] || '')) return '~'; // y ~ x1 + x2
    if ((!prev || /[\s'"‘“(]/.test(prev)) && /[가-힣]/.test(next)) return '~'; // "~했다" 체, ~것 같다
    return ' ';
  });
  // "풀어줘ㅠ 수요함수가 …", "없어 ㅋㅋㅋ 8급 수준?" — 감탄 자모 뒤에서 말이 끊김
  t = t.replace(/([가-힣A-Za-z0-9])[ \t]*[ㅋㅎㅠㅜ]+[ \t]+(?=\S)/g, '$1\n');
  // 말줄임표는 문장 경계로 취급
  t = t.replace(/[ \t]*(?:(?<![/\\])\.{2,}(?![/\\])|…+)[ \t]*/g, '\n');
  t = t.replace(/!{2,}/g, '!').replace(/\?{2,}/g, '?').replace(/\?!|!\?/g, '?');
  return t;
}

/* ------------------------------------------------------------------ */
/* 3. 자료 블록 추출 (코드·로그·인용문·긴 본문은 원문 그대로 보존)        */
/* ------------------------------------------------------------------ */

const CODE_LINE_RE = /^\s*(?:def |class |import |from \S+ import|function\b|const |let |var |public |private |protected |return\b|if ?\(|for ?\(|while ?\(|#include|@\w+|SELECT\b|INSERT\b|UPDATE\b|DELETE\b|CREATE\b|<\/?[a-z][\w-]*[^>]*>|[{}\])]+;?\s*$|.*;\s*$|.*\)\s*\{\s*$|.*=>\s*\{?\s*$|\s{4,}\S|\t+\S|Traceback|\s*at \S+ \(|\s*File ".*", line \d+)/;
const ERROR_LINE_RE = /\b\w*(?:Error|Exception|Warning)\b\s*:|Traceback \(most recent call last\)|^\s*at \S+ \(.*:\d+:\d+\)|^\s*(?:\d{4}[/-]\d{2}[/-]\d{2}[ T][\d:.]+\s+)?\[(?:error|warn|warning|crit|critical|fatal|emerg|alert)\]|\bconnect\(\) failed\b|\(\d+: [A-Z][a-z]+(?: [a-z]+)+\)/;
const BULLET_RE = /^\s*(?:[-*•·]|\d+[.)])\s+/;

export function guessCodeLang(code) {
  if (/^\s*(def |import |from \S+ import|print\()/m.test(code) || /:\s*$/m.test(code) && /^\s{4}\S/m.test(code)) return 'python';
  if (/\b(const|let|function|=>|console\.log|document\.)/.test(code)) return /:\s*(string|number|boolean)\b|interface |<\w+>\(/.test(code) ? 'typescript' : 'javascript';
  if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE)\b/im.test(code)) return 'sql';
  if (/#include|std::|cout\s*<</.test(code)) return 'cpp';
  if (/public (static )?(class|void)|System\.out/.test(code)) return 'java';
  if (/^\s*<\/?[a-z][\w-]*[^>]*>/im.test(code)) return 'html';
  if (/Traceback|Error:|Exception/.test(code)) return 'text';
  return '';
}

/** 사용자가 AI에게 직접 말하는 문단인지: 문장 절반 이상이 반말로 끝나거나, 1인칭으로 사정을 말함 */
function isOwnVoice(p) {
  if (p.split('\n').filter((l) => l.trim()).length >= 3 && !/(내가|나는|난 |우리|저는|제가|저희)/.test(p)) return false; // 시·가사처럼 줄이 나뉜 글
  const sents = p.split(/(?<=[.!?])\s+|\n/).map((x) => x.trim().replace(/[.!?]+$/, '')).filter(Boolean);
  if (!sents.length) return false;
  const banmal = sents.filter((x) => /(?:어|아|야|해|돼|지|네|래|거든|는데|인데|은데|잖아|더라|고|음|임|함|ㅋ|ㅎ|ㅠ)$/.test(x) && !/(다|니다|요|까)$/.test(x)).length;
  if (banmal / sents.length >= 0.5) return true;
  const first = /(^|\s)(내가|나는|난|나도|우리 ?(?:회사|팀|집|동아리|학교|가족)|저는|제가|저희)(\s|$)/.test(p);
  const plan = /(려고|ㄹ 거|할 거|예정|계획|싶어|싶습니다|싶어요|고민|필요해|필요합니다|해야 (?:해|돼|합니다|해요|하는데))/.test(p);
  return first && plan && banmal / sents.length >= 0.25;
}

function looksLikeRequest(p) {
  return /(줘|주세요|줄래|부탁|해 ?봐|하세요|해라|알려|please|\bpl[sz]\b|can you|could you|give me|tell me|help me|\?\s*$)/i.test(p)
    || /^\s*(?:translate|proofread|summari[sz]e|tighten|rewrite|paraphrase|shorten|simplify|polish|explain|fix|edit)\b/i.test(p);
}

/**
 * 원문에서 코드/로그/인용문/긴 본문을 떼어 내 "자료"로 보존합니다.
 * 반환: { text: 자료 자리에 표식이 들어간 본문, blocks: [{kind, lang, content}] }
 */
export function extractBlocks(input) {
  const blocks = [];
  const put = (b) => { blocks.push(b); return `\n[[BLOCK${blocks.length}]]\n`; };
  let t = input.replace(/\r\n?/g, '\n');

  // (1) ``` 코드 블록
  t = t.replace(/```[ \t]*([\w#+.-]*)[^\n]*\n([\s\S]*?)(?:```|$)/g, (_m, lang, body) =>
    put({ kind: 'code', lang: lang || guessCodeLang(body), content: body.replace(/\s+$/, '') }));

  // (2) 코드처럼 생긴 줄이 2줄 이상 이어지거나, 오류 메시지 줄
  const lines = [];
  for (const line of t.split('\n')) {
    const idx = ERROR_LINE_RE.test(line) ? line.search(/\s[가-힣]/) : -1;
    if (idx > 0) lines.push(line.slice(0, idx), line.slice(idx + 1));
    else lines.push(line);
  }
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\[\[BLOCK\d+\]\]$/.test(line.trim())) { out.push(line); continue; }
    const isCode = CODE_LINE_RE.test(line) && !/[가-힣]{4,}/.test(line.replace(/(["'`]).*?\1|\/\/.*|#.*$/g, ''));
    const isErr = ERROR_LINE_RE.test(line);
    if (isCode || isErr) {
      let j = i;
      const run = [];
      while (j < lines.length) {
        const l = lines[j];
        const code = (CODE_LINE_RE.test(l) && !/[가-힣]{4,}/.test(l.replace(/(["'`]).*?\1|\/\/.*|#.*$/g, ''))) || ERROR_LINE_RE.test(l);
        const blankInside = l.trim() === '' && j + 1 < lines.length && CODE_LINE_RE.test(lines[j + 1]);
        if (code || blankInside) { run.push(l); j++; } else break;
      }
      const hasErr = run.some((l) => ERROR_LINE_RE.test(l));
      if (run.length >= 2 || hasErr) {
        const content = run.join('\n').replace(/\s+$/, '');
        out.push(put({ kind: hasErr && !run.some((l) => CODE_LINE_RE.test(l) && !ERROR_LINE_RE.test(l)) ? 'log' : 'code', lang: guessCodeLang(content), content }).trim());
        i = j - 1;
        continue;
      }
    }
    out.push(line);
  }
  t = out.join('\n');

  // (2-1) 한 줄짜리 JSON
  t = t.split('\n').map((line) => {
    const s = line.trim();
    if (!/^[[{]/.test(s) || s.length < 8) return line;
    try { JSON.parse(s); return put({ kind: 'code', lang: 'json', content: s }).trim(); } catch { return line; }
  }).join('\n');

  // (3) 25자 이상 긴 인용문 → [자료 N]
  //     단, 통째로 붙여 넣은 글(빈 줄 뒤의 긴 문단) 안의 인용문은 그 글의 일부이므로 건드리지 않음
  t = t.split(/(\n\s*\n)/).map((para, idx) => {
    if (idx % 2 === 1) return para;
    if (idx > 0 && para.trim().length >= 120 && !looksLikeRequest(para) && !isOwnVoice(para)) return para;
    return para.replace(/["“”「『]([^"“”」』\n]{25,})["”」』]/g, (_m, body) => {
      blocks.push({ kind: 'quote', lang: '', content: body.trim() });
      return ` [자료 ${blocks.length}] `;
    });
  }).join('');

  // (4) "…해줘:" 다음에 이어지는 본문
  const LABEL_LINE_RE = /^\s*(?:조건|제약|제약 ?조건|요구 ?사항|규칙|형식|출력|출력 ?형식|포맷|대상|독자|청중|톤|말투|어조|문체|분량|길이|예시|예|목표|목적|배경|상황|맥락|작업|요청|할 ?일|질문|역할|constraints?|requirements?|rules?|format|output|audience|tone|length|examples?|goal|objective|context|background|task|request|question|role)\s*[:：]/i;
  const ls = t.split('\n');
  for (let i = 0; i < ls.length - 1; i++) {
    if (!/[:：]\s*$/.test(ls[i]) || LABEL_LINE_RE.test(ls[i]) || /^\s*\[\[BLOCK/.test(ls[i + 1] || '')) continue;
    if (i > 0 && ls[i - 1].trim() !== '' && !looksLikeRequest(ls[i])) continue; // 붙여 넣은 글 중간의 "…:" 줄은 안내문이 아님
    let j = i + 1;
    const body = [];
    while (j < ls.length && !(ls[j].trim() === '' && body.length) && !LABEL_LINE_RE.test(ls[j])) { body.push(ls[j]); j++; }
    const text = body.join('\n').trim();
    const allShortBullets = body.filter((l) => l.trim()).every((l) => BULLET_RE.test(l) && l.length < 60);
    if (text.length >= 30 && !allShortBullets && !/^\[\[BLOCK\d+\]\]$/.test(text)) {
      blocks.push({ kind: 'text', lang: '', content: text });
      ls.splice(i + 1, body.length, `[[BLOCK${blocks.length}]]`);
    }
  }
  t = ls.join('\n');

  // (4-1) 한 줄 안의 "다음 글을 공손하게 바꿔줘: 원문"
  t = t.split('\n').map((line) => {
    const m = line.match(/^(.*?(?:다음|아래|이) ?(?:글|문장|문단|내용|텍스트|메시지|메일)[^:：]{0,40}?)[:：]\s*(.{12,})$/);
    if (!m || /^\[\[BLOCK/.test(m[2])) return line;
    blocks.push({ kind: 'quote', lang: '', content: m[2].trim() });
    return `${m[1].trim()} [자료 ${blocks.length}]`;
  }).join('\n');

  // (4-2) 문장 속 SQL: "이 쿼리 느린데 최적화 해줘 SELECT * FROM … 인덱스는 …"
  t = t.split('\n').map((line) => {
    if (!/[가-힣]/.test(line) || /^\s*\[\[BLOCK/.test(line)) return line;
    return line.replace(/(^|[\s:])((?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+TABLE|WITH)\b[^\n가-힣]{12,}?)(?=\s+[가-힣]|$)/gi, (m, pre, sql) => {
      const ok = /^select/i.test(sql) ? /\bfrom\b/i.test(sql) : /\b(into|set|table|as)\b/i.test(sql);
      return ok ? `${pre}${put({ kind: 'code', lang: 'sql', content: sql.trim() })}` : m;
    });
  }).join('\n');

  // (4-3) 첫 줄 요청 + 바로 아래 붙여 넣은 글(빈 줄 없이): "내가 쓴 시인데 피드백 해줘\n새벽이 오면\n…"
  {
    const L = t.split('\n');
    const REF2 = /(회의록|메모|녹취|이 ?(?:소설|시|글|문장|문단|가사|초록|내용|이야기|대본|메일|편지)|내가 쓴|제가 쓴|아래|다음 ?(?:글|문장|내용)|원문|초록|번역|요약|피드백|이어서|교정|첨삭|다듬|고쳐|해석|분석|translate|summari[sz]e|proofread|below|following)/i;
    const INSTR = /(짧게|길게|자세히|간단히|\d+\s?(?:줄|자|문장|개|단어)|표로|목록|말투|톤|정도로|형식|으로 해|로 해)/;
    for (let i = 0; i < L.length - 1; i++) {
      const head = L[i];
      if (!head.trim() || /^\s*\[\[BLOCK/.test(head) || BULLET_RE.test(head) || LABEL_LINE_RE.test(head) || !REF2.test(head)) continue;
      let j = i + 1;
      const body = [];
      while (j < L.length && L[j].trim() && !/^\s*\[\[BLOCK/.test(L[j])) { body.push(L[j]); j++; }
      if (!body.length) continue;
      const text = body.join('\n').trim();
      const listSource = /(회의록|메모|노트|녹취|기록|목록|일지|내용)/.test(head) && body.length >= 2 && body.every((l) => BULLET_RE.test(l)) && !body.some((l) => looksLikeRequest(l) || INSTR.test(l));
      const instrLike = !listSource && (body.some((l) => looksLikeRequest(l) || BULLET_RE.test(l) || LABEL_LINE_RE.test(l)) || (text.length < 40 && INSTR.test(text)));
      const contentLike = body.length >= 2 || /([다요음함죠]|니다)[.!]?(\s|$)/.test(text) || text.length >= 60;
      if (!instrLike && contentLike && text.length >= 20) {
        blocks.push({ kind: 'text', lang: '', content: text });
        L.splice(i + 1, body.length, `[[BLOCK${blocks.length}]]`);
      }
    }
    t = L.join('\n');
  }

  // (5) 요청 없이 길게 붙여 넣은 문단 → 자료
  //     단, 사용자가 AI에게 직접 말하는 문단(반말·1인칭으로 상황을 설명)은 자료가 아니라 배경 설명
  const paras = t.split(/\n\s*\n/);
  if (paras.length >= 2 && paras.some((p) => looksLikeRequest(p))) {
    const REF_RE = /(아래|다음|이 ?글|이거|이것|내 ?글|자소서|자기소개서|기사|원문|본문|문장|문단|텍스트|내용|메일|초안|초록|번역|요약|교정|첨삭|퇴고|윤문|below|following|this text|this draft|this (?:paragraph|abstract|email|essay|passage|sentence|section|summary|message|letter|post|intro|conclusion)|proofread|translate|summari[sz]e|paraphrase|tighten|rewrite|polish (?:this|my)|edit (?:this|my)|my (?:paragraph|abstract|essay|draft|email|cover letter))/i;
    const referenced = paras.some((p) => looksLikeRequest(p) && REF_RE.test(p));
    const isData = paras.map((p) => {
      const s = p.trim();
      if (!s || /^\[\[BLOCK\d+\]\]$/.test(s)) return false;
      const allBullets = s.split('\n').every((l) => BULLET_RE.test(l));
      const long = s.length >= 160 || s.split('\n').length >= 3 || (referenced && s.length >= 40 && !allBullets);
      return long && !looksLikeRequest(s) && !isOwnVoice(s);
    });
    // (5-2) 짧게 붙여 넣은 글: "맞춤법 봐줘\n\n몇일 뒤에 뵈요 …", "팀장님한테 보낼 카톡인데 정중하게 바꿔줘\n\n팀장님 저 내일 …"
    //       요청 문단이 "이미 있는 글을 손봐 달라"는 내용이면, 빈 줄 뒤의 글은 짧아도 그대로 보존해야 하는 자료
    if (!blocks.length && !isData.some(Boolean)) {
      const EDIT_RE = /(다시\s?(?:써|작성|적어|만들)|재작성|맞춤법|띄어쓰기|오타|교정|첨삭|퇴고|윤문|고쳐|다듬|바꿔|바꾸|번역|옮겨|요약|줄여|늘려|검토|피드백|평가|채점|해석|이어서|답장|반박|봐\s?(?:줘|주세요|줄래|주실|주라)|어때|어떤지|어색|이상한|이상해|자연스럽|틀린|맞는지|구멍|문제점|무슨 ?뜻|proofread|translate|summari[sz]e|paraphrase|tighten|rewrite|polish|shorten|simplify|feedback|critique|improve|\bedit\b|\bfix\b|\bcheck\b|\breview\b)/i;
      const STRONG_RE = /((?:카톡|문자|메일|이메일|메시지|답장|댓글|글|문장|문단|시|가사|대사|자소서|자기소개서|초안|논증|답안|후기|리뷰|공지|공지문|사과문|편지|소개글|멘트|대본|번역|초록|일기|독후감|보고서|기사|에세이|레포트)\s?(?:인데|이야|임|입니다|이에요|예요|이거든|야)(?=[\s,.]|$)|내가 쓴|제가 쓴|내가 적은|(?:쓴|적은|작성한|써 ?본)\s?(?:건데|거야|거임|것인데|겁니다|거예요|거에요|것입니다)|아래|다음 ?(?:글|문장|내용|메일)|맞춤법|띄어쓰기|오타|교정|첨삭|proofread|translate|below|following|this (?:paragraph|abstract|email|essay|passage|sentence|message|letter))/i;
      const OWNED_RE = /((?:카톡|문자|메일|이메일|메시지|답장|댓글|글|문장|문단|시|가사|대사|자소서|자기소개서|초안|논증|답안|후기|리뷰|공지문|사과문|편지|소개글|멘트|대본|초록|일기|독후감|에세이|레포트)\s?(?:인데|이야|임|입니다|이에요|예요|이거든)(?=[\s,.]|$)|내가 쓴|제가 쓴|내가 적은|(?:쓴|적은|작성한|써 ?본)\s?(?:건데|거야|거임|것인데|겁니다|거예요|거에요|것입니다)|(?:제|내)\s(?:답변|글|메일|초안|문장|번역|답안|자소서)(?:이|은|을|인데|에)?(?=\s))/;
      const INSTR2 = /^(?:그리고|또|추가로|참고로|단,|대신|아 그리고|아 참|특히)\s|^(?:주제|제목|대상|분량|형식|톤|말투|기한|마감|조건|예산|목적|용도|독자|길이|언어|기간|인원|장소|날짜|시간)(?:은|는|:)|(?:특히|위주|중심으로|말고|형식|표로|부분만|부분 위주)/m;
      const BANMAL_REQ = /(줘|줄래|해 ?봐|주라|줘요)[.!?~]*\s*$/;
      const shortInstr = (x) => x.length < 40 && /(짧게|길게|자세히|간단히|\d+\s?(?:줄|자|문장|개|단어)\s?(?:로|으로|이내|정도)|표로|목록으로|말투|톤으로|으로 해|로 해|(?:게|으로)[.!]?$)/.test(x);
      const h = paras.findIndex((p) => looksLikeRequest(p) && (EDIT_RE.test(p) || OWNED_RE.test(p)) && !/\[\[BLOCK/.test(p));
      if (h !== -1 && h + 1 < paras.length) {
        const strong = STRONG_RE.test(paras[h]) || OWNED_RE.test(paras[h]);
        const okFirst = (x) => {
          if (x.length < 8 || /\[\[BLOCK/.test(x) || x.split('\n').every((l) => BULLET_RE.test(l) || LABEL_LINE_RE.test(l))) return false;
          if (INSTR2.test(x) || shortInstr(x)) return false;
          if (strong) return !(BANMAL_REQ.test(x) && /(정리해|요약해|번역해|설명해|알려|써|고쳐|바꿔|봐|해)\s?(?:줘|줄래|주라|줘요)[.!?~]*\s*$/.test(x) && x.length < 60);
          if (/(^|\s)(저는|제가|저희|우리는|우리가)\s/.test(x) || isOwnVoice(x) || BANMAL_REQ.test(x)) return false;
          return !(x.length < 60 && /\?\s*$/.test(x));
        };
        const s1 = paras[h + 1].trim();
        if (okFirst(s1)) {
          isData[h + 1] = true;
          for (let k = h + 2; k < paras.length; k++) {
            const x = paras[k].trim();
            if (!x || /\[\[BLOCK/.test(x) || looksLikeRequest(x) || INSTR2.test(x) || shortInstr(x) || isOwnVoice(x)) break;
            isData[k] = true;
          }
        }
      }
    }
    // 이어진 자료 문단은 한 덩어리(같은 글의 여러 문단)로 묶음
    const outParas = [];
    for (let i = 0; i < paras.length; i++) {
      if (!isData[i]) { outParas.push(paras[i]); continue; }
      const group = [paras[i].trim()];
      while (i + 1 < paras.length && isData[i + 1]) group.push(paras[++i].trim());
      blocks.push({ kind: 'text', lang: '', content: group.join('\n\n') });
      outParas.push(`[[BLOCK${blocks.length}]]`);
    }
    t = outParas.join('\n\n');
  }

  return { text: t, blocks };
}

/* ------------------------------------------------------------------ */
/* 4. 문장 다듬기 (반말·구어체 → 깔끔한 지시문)                           */
/* ------------------------------------------------------------------ */

const ACRONYMS = ['ppt', 'api', 'sql', 'json', 'html', 'css', 'ui', 'ux', 'ai', 'seo', 'csv', 'pdf', 'url', 'db', 'sns', 'faq', 'kpi', 'okr', 'b2b', 'b2c', 'ceo', 'cto', 'gpt', 'llm', 'ios', 'aws', 'gcp', 'http', 'xml', 'yaml', 'vba', 'mvp', 'roi', 'crm', 'erp', 'cpu', 'gpu', 'ram', 'ssd', 'usb', 'rpg', 'npc', 'swot', 'ppt'];
const ACRONYM_RE = new RegExp(`(?<![A-Za-z0-9./_\\\\-])(${[...new Set(ACRONYMS)].join('|')})(?![A-Za-z0-9_]|:\\/\\/|\\.[A-Za-z]|-[A-Za-z])`, 'gi');

const hasJongseongL = (ch) => {
  const c = ch.charCodeAt(0) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 === 8; // 받침 ㄹ
};

/** 띄어쓰기·맞춤법 중 자주 틀리는 것만 안전하게 고칩니다. */
function fixSpacing(t) {
  t = t
    .replace(/다음주/g, '다음 주').replace(/이번주/g, '이번 주')
    .replace(/야\s?돼서/g, '야 해서').replace(/야\s?(되|돼)(?=는|고|지|니|면)/g, '야 하')
    .replace(/안되/g, '안 되').replace(/안돼/g, '안 돼')
    .replace(/(는|던)거(?![가-힣])/g, '$1 것').replace(/(는|던)거야/g, '$1 것입니다').replace(/(는|던)거를/g, '$1 것을');
  // 받침 ㄹ + 거/수: "할거니까" → "할 것이므로", "할수" → "할 수"
  t = t.replace(/([가-힣])거(?=니까|라서|야|예요|에요|임|면|고|든|\s?같|[\s.!?,]|$)/g, (m, ch) => (hasJongseongL(ch) ? `${ch} 거` : m));
  t = t.replace(/([가-힣])수(?=(?:도|는)?\s?[있없])/g, (m, ch) => (hasJongseongL(ch) ? `${ch} 수` : m)).replace(/ 수(도|는)?(있|없)/g, ' 수$1 $2');
  t = t.replace(/ 거니까/g, ' 것이므로').replace(/ 거라서/g, ' 것이라서').replace(/ 거\s?같/g, ' 것 같')
    .replace(/ 거야(?=[\s.!?]|$)/g, ' 것입니다').replace(/ 거예요| 거에요/g, ' 것입니다');
  t = t.replace(/(다음|이번|지난)달/g, '$1 달').replace(/지난주/g, '지난 주');
  // "안와서" → "안 와서" (부정 '안' + 동사)
  t = t.replace(/(^|[^가-힣])안(?!보리|보장|보관|보(?:[\s.,]|$|[가를와에의도]))(?=(?:좋|걷|먹|와|오|되|돼|된|됨|됐|가|갔|해|했|하|할|함|맞|들|보|봐|봤|써|쓰|읽|열|풀|잡|끝|나와|나오|나요|나서|줘|줬|자요|잤|움직|늘|줄어|떠|켜|꺼|올라|내려|울|웃|빠져|맞아|맞는|씻|입|감|닫|변해|변하|생겨|생기|멈춰|멈추|친[하해한함했]|어울|비싸|싸|크|작|길|짧|빨라|빠르|느려|느리|맞춰|나가|나갔|나와서|들어가|들어와|잡혀|팔려|사|샀|켜져|꺼져|열려|닫혀|보여|들려|쉬|넘어|내려가|올라가))/g, '$1안 ');
  // 받침 ㄹ + 때: "출근할때" → "출근할 때"
  t = t.replace(/([가-힣])때(?![가-힣])/g, (m, ch) => (hasJongseongL(ch) ? `${ch} 때` : m));
  // "실용적인걸로" → "실용적인 것으로", "나누는게" → "나누는 게"
  t = t.replace(/(인|는|은|한|운|된|던|일|할|될|쓸|볼|갈|올)(걸로|것으로)(?=[\s.,!?]|$)/g, '$1 것으로')
    .replace(/(는|던|ㄴ|인|한|된|운|할|될)게(?=\s(?:좋|나|맞|뭐|뭘|무엇|어때|더|아니|있|없|중요|낫|필요|편|가능))/g, '$1 게')
    .replace(/(는|던|인|한|된|운)게(?=[\s?]*$)/g, '$1 게');
  t = t.replace(/(^|\s)뭐 (해야|하면|할지|하는지|해|입어야|먹어야|사야|준비해야|챙겨야)/g, '$1무엇을 $2').replace(/(\S) 이런 ?(?:거|것) 무엇을/g, '$1 등 무엇을');
  t = t.replace(/(이런|그런|저런|어떤|무슨|좋은|싼|비싼)거(?![가-힣])/g, '$1 것').replace(/야\s?될지/g, '야 할지').replace(/(^|\s)뭔지/g, '$1무엇인지').replace(/(^|\s)뭔가요/g, '$1무엇인가요');
  t = t.replace(/몇(?=[가-힣A-Za-z])(?!몇)/g, '몇 ').replace(/왜(그래|이래|저래|그럴까|안 ?돼|그럼|이럼)/g, '왜 $1').replace(/왜그런/g, '왜 그런');
  t = t.replace(/([가-힣])(할|볼|알|갈|살|쓸|챙길|주의할|고려할|조심할)점(?=[\s을이은도]|$)/g, '$1$2 점').replace(/(을|할|볼|먹을|쓸|갈|읽을|들을|살)만한/g, '$1 만한')
    .replace(/(만한|좋은|맛있는|괜찮은|쉬운|어려운|싼|비싼|예쁜|편한|간단한|건강한|가벼운|든든한|같은|다른|새로운|재밌는|재미있는|유명한|중요한|필요한)거(?=\s|$)/g, '$1 것')    .replace(/(만한|좋은|맛있는|괜찮은|쉬운|싼|예쁜|편한|간단한|건강한|가벼운|든든한)거(?=\s|$)/g, '$1 것').replace(/(만한|좋은|맛있는|괜찮은|쉬운|싼|예쁜|편한|간단한|건강한|가벼운|든든한)거(를|는|가)(?=\s)/g, (m, a, p) => `${a} 것${({ 를: '을', 는: '은', 가: '이' })[p]}`).replace(/(다는|라는|하는|되는|있는|없는)게(?=\s(?:무슨|뭐|무엇|어떤|맞|사실|정말))/g, '$1 게');
  t = t.replace(/(^|\s)한 (\d+|천|백|만|수십|수백|수천)\s?(명|개|원|번|살|권|곡)(\s*(?:정도|쯤|가량))?/g, (m, sp, n, u, approx) => { const gap = /^\d/.test(n) ? '' : ' '; return approx ? `${sp}${n}${gap}${u}${approx}` : `${sp}약 ${n}${gap}${u}`; }).replace(/(천|백|만)(명|개|권|곡)(?![가-힣])/g, '$1 $2');
  t = t.replace(/(시|글|노래|편지|소설|수필|동화)\s?한편(?=\s|$)/g, "$1 한 편").replace(/(시|노래|곡)\s?한곡/g, "$1 한 곡");
  // "준비중" → "준비 중"
  t = t.replace(/(준비|공부|작업|진행|운동|검토|대기|개발|학습|사용|구직|연애|휴가|출장|이사|공사|회의|통화|수업|식사|고민|생각|여행|제작|수정|분석|설계|정리|쓰는|하는|보는|읽는|만드는|찾는|배우는|알아보는|기다리는|준비하는|공부하는)중(?=[\s.,!?]|$|이|임|입)/g, '$1 중');
  return t;
}

const RANG_SKIP = new Set(['사랑', '자랑', '파랑', '노랑', '가랑', '호랑', '하랑', '마랑', '두랑', '이랑', '고랑', '도랑', '소랑', '수랑', '무랑']);
/** 구어체 조사 "이랑/랑" → "과/와" ("계란이랑 양파" → "계란과 양파") */
function formalParticles(t) {
  t = t.replace(/([가-힣A-Za-z0-9]+?)(이랑|랑) 같이(?=\s)/g, (m, word, p) => (RANG_SKIP.has(word + p) ? m : `${word}${p} 함께`));
  return t.replace(/([가-힣A-Za-z0-9]+?)(이랑|랑)(?=\s|$)/g, (m, word, p) => {
    if (RANG_SKIP.has(word + p) || RANG_SKIP.has(m) || /(자랑|사랑|신랑|명랑|방랑|유랑|화랑|호랑|파랑|노랑)$/.test(m)) return m;
    const last = word.slice(-1);
    if (p === '이랑') return /[가-힣]/.test(last) && hasBatchim(last) ? `${word}과` : m;
    if (/[가-힣]/.test(last)) return hasBatchim(last) ? m : `${word}와`;
    return `${word}와`;
  });
}

/** 동사 없이 끝난 작업 문장 마무리: "아이디어 3개" → "아이디어 3개를 제안해 주세요", "원문과 같이 해석" → "…해석해 주세요" */
function finishBareTask(t) {
  const BARE = /(정리|요약|번역|작성|설명|분석|추천|비교|수정|검토|해석|계산|풀이|설계|유도|최적화|정의|각색|증명|교정|첨삭)[.]?$/;
  if (BARE.test(t)) {
    t = t.replace(/[.]$/, '');
    // "이력서 영문 번역" → "이력서 영문으로 번역" (옮길 언어)
    t = t.replace(/(?<!(?:^|\s)(?:이|그|저|아래|다음|위)\s)(영문|국문|한글|영어|한국어|일본어|중국어|스페인어|프랑스어|독일어)\s번역$/, (m, l) => `${l}${/[문글]$/.test(l) ? '으로' : '로'} 번역`);
    // "5줄 요약" → "5줄로 요약", "3문장 정리" → "3문장으로 정리"
    t = t.replace(/(\d+\s?)(줄|자|글자|단어|페이지|쪽|문장|문단|단락|장)(\s?(?:이내|이하|내외|정도))?\s(요약|정리|작성|설명|번역)$/, (m, n, u, lim, v) => `${n}${u}${lim || ''}${lim ? '로' : /(문장|문단|단락|장)$/.test(u) ? '으로' : '로'} ${v}`);
    return `${t}해 주세요`;
  }
  if (/(주세요|하세요|십시오|바랍니다|부탁합니다|[.?!])$/.test(t)) return t;
  if (/(목차|개요|대본|초안|보고서|계획서|계획표|일정표|식단표|문제|질문|퀴즈|요약|정리|구성안)\s(?:\S+\s)?\d+\s?(?:장|쪽|페이지|개|문항|문제|줄|자)$/.test(t)) return `${t}${/[장쪽줄]$/.test(t) && !/[개제자]$/.test(t) ? '으로' : '로'} 작성해 주세요`;
  const idea = t.match(/(아이디어|후보|방안|제목|이름|메뉴|문구|키워드|슬로건)\s?((?:\d+|한|두|세|네|다섯)\s?(?:개|가지))(만)?$/);
  if (idea) return `${t}를 제안해 주세요`;
  // "…써먹을 수 있는 방향으로 3개만" → "… 3개만 제시해 주세요"
  if (/(?:으로|로|에서|중에|위주로)\s(?:\d+|한|두|세|네|다섯)\s?(?:개|가지)만$/.test(t)) return `${t} 제시해 주세요`;
  if (/(정리|요약|번역|작성|설명|분석|추천|비교|수정|검토|해석|계산|풀이|설계|유도|최적화|정의|각색|증명)$/.test(t)) return `${t}해 주세요`;
  return t;
}

/** "어린왕자 독후감 작성해 주세요" → "어린왕자 독후감을 작성해 주세요" (명사 바로 뒤 동사에 목적격 조사) */
const ADVERBS = new Set(['딱', '그냥', '제발', '얼른', '미리', '일단', '우선', '대충', '최대한', '되도록', '가능하면', '대해', '관해', '위해', '통해', '대하여', '관하여', '다시', '새로', '빨리', '간단히', '자세히', '대충', '잘', '좀', '같이', '함께', '직접', '먼저', '바로', '꼭', '정확히', '따로', '전부', '모두', '다', '한번', '한 번', '쉽게', '짧게', '길게', '대신', '마저', '계속', '이어서', '처음부터', '그대로', '각각', '하나씩', '차례로', '또', '더']);
function addObjectParticle(t) {
  const P = (w) => `${w}${hasBatchim(w.slice(-1)) ? '을' : '를'}`;
  const okW = (w) => !ADVERBS.has(w) && !NOT_OBJ.test(w) && !NOT_OBJ_WORD.has(w);
  // "열역학 제2법칙 쉽게 설명해 주세요" → "…제2법칙을 쉽게 설명해 주세요"
  t = t.replace(/(^|\s)([가-힣0-9]+)\s(쉽게|자세히|간단히|짧게|간단하게|자세하게|간략하게|구체적으로|다시|새로|정확하게|꼼꼼하게|순서대로|차례대로|단계별로|하나씩)\s(작성|요약|정리|번역|분석|추천|비교|검토|수정|해석|설계|계산|설명|첨삭|교정|소개)(해 주세요)/, (m, sp, w, adv, v, e) => (okW(w) || OBJ_OK.test(w) ? `${sp}${P(w)} ${adv} ${v}${e}` : m));
  // "윤동주 서시 시대적 배경과 함께 설명해 주세요" → "윤동주 서시를 시대적 배경과 함께 설명해 주세요"
  t = t.replace(/(^|\s)([가-힣0-9]+)\s((?:[가-힣]+(?:적|한|운|는|은|의)\s)?[가-힣]+(?:과|와)\s(?:함께|같이)\s(?:작성|설명|해석|정리|비교|번역|요약|분석|소개|풀이|계산)해 주세요)/, (m, sp, w, rest) => (okW(w) ? `${sp}${P(w)} ${rest}` : m));
  return t.replace(/(^|\s)([가-힣]+)\s(작성|요약|정리|번역|분석|추천|비교|검토|수정|해석|설계|계산|설명|각색|풀이|제안|최적화|리뷰|유도|증명|구현|제어|학습|개발|측정|첨삭|교정|감수|채점|소개|구현|보여|그려|만들어|골라|찾아|뽑아|짜|알려|추천해)((?:해)? 주세요|합니다|하고 있습니다|하려고 합니다)(?=[.\s]|$)/, (m, sp, w, verb, end) => {
    const native = /^(보여|그려|만들어|골라|찾아|뽑아|짜|알려|추천해)$/.test(verb);
    if (native !== (end === ' 주세요')) return m;
    if (ADVERBS.has(w) || w.length < 1) return m;
    if (/(을|를|은|는|에|로|과|와|도|만|게|히|고|의|께|이|가|서|며|면|지|요|다|든|나|랑|한|할|운|된|던|적|인|중|에서|부터|까지|처럼|대로)$/.test(w) && !/(보고서|소개서|계획서|신청서|설명서|제안서|기획서|이력서|사유서|각서|명세서|독후감|가사|편지|요리|시|동시|대사|시나리오|일기|수필|기사|연설|축사|메일|이메일|메시지|문자|답장|카톡|공지|후기|리뷰|문서|자료|대본|발표|노래|소설|단편|플롯|코드|쿼리|함수|논문|초록|목차|표|이야기|문장|문단|속도|온도|습도|밀도|강도|농도|각도|정확도|난이도|빈도|한도|경도|전압|전류|모델|회로|시스템|데이터|프로그램|모터|센서|구조|공정)$/.test(w)) return m;
    const last = w.slice(-1);
    return `${sp}${w}${hasBatchim(last) ? '을' : '를'} ${verb}${end}`;
  });
}

const NOT_OBJ = /(을|를|은|는|에|로|과|와|도|만|게|히|고|의|께|이|가|서|며|면|지|요|다|든|나|랑|한|할|운|된|던|적|인|중|에서|부터|까지|처럼|대로)$/;
const NOT_OBJ_WORD = new Set(['이걸', '그걸', '저걸', '이게', '그게', '뭘', '오늘', '내일', '어제', '요즘', '지금', '이번', '다음', '나중', '앞으로', '그럼', '그러면', '그래서', '이거', '그거', '저거', '이건', '그건', '진짜', '정말', '너무', '많이', '조금', '좀', '빨리', '같이', '함께', '처음', '먼저', '보통', '주로', '가끔', '매일', '항상', '요새', '이제', '아직', '벌써', '혹시', '대체', '도대체']);
const OBJ_OK = /(비율|식단|일정|코스|계획|순서|방법|공부|운동|관리|투자|저축|예산|메뉴|운동법|자세|습관|시간|돈|월급|용돈|선물|옷|음식|요리|청소|정리|공부법|목표|노트북|폰|휴대폰|차|집|방|코드|시스템|모터|속도|온도|데이터|모델|파일|사진)$/;
const OBJ_VERBS = /^(사|팔|바꾸|배우|만들|고치|구하|찾|모으|줄이|늘리|끊|키우|보내|정하|짜|읽|쓰|먹|입|준비하|시작하|그만두|옮기|빌리|갚)/;
/** "식단 어떻게 짜면" → "식단을 어떻게 짜면", "노트북 사려고 합니다" → "노트북을 사려고 합니다", "렌트카 있습니다" → "렌트카가 있습니다" */
function addParticles(t) {
  const okNoun = (w) => w.length >= 1 && !NOT_OBJ_WORD.has(w) && (!NOT_OBJ.test(w) || OBJ_OK.test(w));
  t = t.replace(/(^|\s)([가-힣]{1,8}) 어떻게 (?!되|돼|생각|지내|보|느끼|해야 하나요\?$)/, (m, sp, w) => (okNoun(w) ? `${sp}${w}${hasBatchim(w.slice(-1)) ? '을' : '를'} 어떻게 ` : m));
  t = t.replace(/^([가-힣]{2,8}) ([가-힣]+려고 합니다)$/, (m, w, v) => (okNoun(w) && OBJ_VERBS.test(v) ? `${w}${hasBatchim(w.slice(-1)) ? '을' : '를'} ${v}` : m));
  t = t.replace(/(^|\s)([가-힣]{2,8}) (필요합니다|중요합니다|부족합니다)$/, (m, sp, w, v) => (okNoun(w) && !/^(정말|너무|많이|조금|꼭|매우|아주)$/.test(w) ? `${sp}${w}${hasBatchim(w.slice(-1)) ? '이' : '가'} ${v}` : m));
  t = t.replace(/^(이|그|저) ([가-힣]{1,6}) (너무|좀|자꾸|계속|많이|잘|안|갑자기|자주) /, (m, d, w, adv) => (okNoun(w) || /^(쿼리|코드|앱|폰|차|컴퓨터|노트북|프로그램|사이트|서버)$/.test(w) ? `${d} ${w}${hasBatchim(w.slice(-1)) ? '이' : '가'} ${adv} ` : m));
  t = t.replace(/^([가-힣]{2,8}) (있습니다|없습니다)$/, (m, w, v) => (okNoun(w) && !/^(수|것|적|줄|리|바)$/.test(w) ? `${w}${hasBatchim(w.slice(-1)) ? '이' : '가'} ${v}` : m));
  return t;
}

/** 요청 어미("써줘", "알려줄래?")를 정중한 지시형으로 바꿉니다. */
function normalizeRequestEnding(t) {
  t = t
    .replace(/(해|하)\s?(줘요|줘|주라|줄래요|줄래|줄 수 있(?:어|나요|을까|니|을까요)|주실래요|주실 수 있나요|주시겠어요|주세요)(?=[\s.!?,]|$)/g, '해 주세요')
    .replace(/\s?(줘요|줘|주라|줄래요|줄래|줄 수 있(?:어|나요|을까|니|을까요)|주실래요|주실 수 있나요|주시겠어요|주세요)(?=[\s.!?,]|$)/g, ' 주세요')
    .replace(/해\s?봐(?=[\s.!?,]|$)/g, '해 보세요')
    .replace(/부탁해(?=[\s.!?,]|$)/g, '부탁합니다')
    .replace(/(^|\s)써 주세요/g, '$1작성해 주세요')
    .replace(/(^|\s)짜 주세요/g, '$1작성해 주세요')
    .replace(/(해|하)\s?주(?:시)?고$/, '해 주세요').replace(/\s?주(?:시)?고$/, ' 주세요').replace(/(^|\s)짜 주세요$/, '$1작성해 주세요')
    .replace(/부탁(?:드려요|해요|드릴게요)(?=[\s.!?,]|$)/g, '부탁드립니다')
    .replace(/(피드백|설명|정리|요약|번역|분석|추천|비교|검토|수정|해석|최적화|리뷰|설계|계산|유도) 해 주세요/g, '$1해 주세요')
    .replace(/주세요\s*\?/g, '주세요.')
    .replace(/도와 주세요/g, '도와주세요')
    .replace(/(정리|요약|번역|작성|설명|분석|추천|비교|수정|검토|정리|추가|삭제|변환)해$/g, '$1해 주세요');
  return t;
}

/** 반말 서술을 존댓말 서술로 바꿉니다(배경 설명용). */
function politeDeclarative(t) {
  // "이거 재료역학 과제인데" → "재료역학 과제입니다", "못정하겠어" → "못 정하겠어"
  t = t.replace(/^이거\s(?=\S+(?:\s\S+)?\s?(?:과제|숙제|문제|시험|레포트|리포트|보고서|발표)(?:인데|야|임|입니다|이야)$)/, '');
  t = t.replace(/(^|\s)못(정하|외우|찾겠|풀겠|쓰겠|고르|끝내|알아듣)/g, '$1못 $2');
  // 명사 + "ㄴ데"가 붙어 줄어든 말: "코든데" → "코드입니다"
  t = t.replace(/(코든데|문젠데|과젠데|숙젠데|주젠데|얘긴데|이윤데|결관데|상탠데)$/, (m) => ({ 코든데: '코드입니다', 문젠데: '문제입니다', 과젠데: '과제입니다', 숙젠데: '숙제입니다', 주젠데: '주제입니다', 얘긴데: '얘기입니다', 이윤데: '이유입니다', 결관데: '결과입니다', 상탠데: '상태입니다' }[m]));
  // "반박할텐데" → "반박할 것입니다", "순종적인 건가" → "순종적인지 궁금합니다"
  t = t.replace(/([가-힣])\s?텐데$/, (m, ch) => ((ch.charCodeAt(0) - 0xac00) % 28 === 8 ? `${ch} 것입니다` : m)).replace(/인 건가$/, '인지 궁금합니다');
  if (/(입니다|합니다)$/.test(t)) return t;
  // "뽑아놨어·강조하셨어" → "…습니다" (받침 ㅆ + 어)
  const ss = t.match(/([가-힣])어$/);
  if (ss && (ss[1].charCodeAt(0) - 0xac00) % 28 === 20) return `${t.slice(0, -1)}습니다`;
  const MAP = [
    [/(있|없|됐|했|았|었)거든요?$/, '$1습니다'], [/되거든요?$/, '됩니다'],
    [/(다|라)던데$/, '$1고 합니다'], [/([가-힣])신대요?$/, '$1신다고 합니다'],
    [/(밀|걸|들|떨|쏠|몰|풀|틀|헷갈|달|끌|팔|올|흘|날|갈)려$/, '$1립니다'], [/걸림$/, '걸렸습니다'],
    [/([가-힣])\s?텐데$/, (m, ch) => ((ch.charCodeAt(0) - 0xac00) % 28 === 8 ? `${ch} 것입니다` : m)],
    [/긴 함$/, '긴 합니다'], [/(이내|이하|이상|미만|정도|안팎)야$/, '$1입니다'], [/인 건가$/, '인지 궁금합니다'],
    [/([가-힣])는대요?$/, '$1는다고 합니다'], [/(넓|좁|많|길|짧|없|있|높|낮|어렵|쉽|좋|싫|았|었|했|였|겠)대요?$/, '$1다고 합니다'],
    [/([가-힣])\s?때문에$/, '$1 때문입니다'],
    [/(으)?려는데$|(으)?려고 (?:하는데|해|함)$/, (m, a, b) => `${a || b || ''}려고 합니다`],
    [/(정도|쯤|가량|명|개|살|원|년|개월|달|일|번째|위)(?:이)?고$/, '$1입니다'], [/하고 있는데$/, '하고 있습니다'], [/중인데$/, '중입니다'], [/하는데$/, '합니다'], [/했는데$/, '했습니다'],
    [/있는데$/, '있습니다'], [/없는데$/, '없습니다'], [/됐는데$/, '됐습니다'], [/되는데$/, '됩니다'],
    [/(었|았|였)는데$/, '$1습니다'], [/싶은데$/, '싶습니다'], [/같은데$/, '같습니다'], [/운데$/, '운 상황입니다'],
    [/인데$/, '입니다'], [/은데$/, '습니다'], [/는데$/, '는 상황입니다'],
    [/중이야$/, '중입니다'], [/이야$/, '입니다'], [/있어$/, '있습니다'], [/없어$/, '없습니다'], [/했어$/, '했습니다'],
    [/됐어$/, '됐습니다'], [/(었|았|였|겠|갔|왔|봤|썼|샀|났|줬|졌|랐|렀|웠|뒀|꿨|췄)어$/, '$1습니다'], [/싶어$/, '싶습니다'], [/이거든요?$/, '입니다'], [/하거든요?$/, '합니다'],
    [/(었|았|였|했|됐|겠|갔|왔|봤|썼|샀|났|줬|졌|랐|렀|웠|있|없)고$/, '$1습니다'],
    [/긴 한데$/, '긴 합니다'], [/한데$/, '합니다'], [/같아$/, '같습니다'], [/(?:ㄹ |을 |할 |될 |일 )?거야$/, (m) => m.replace(/거야$/, '것입니다')],
    [/되고요$/, '됩니다'], [/하고요$/, '합니다'], [/(있|없)고요$/, '$1습니다'], [/이고요$/, '입니다'],
    [/야 해$/, '야 합니다'], [/면 (안 )?돼$/, '면 $1됩니다'], [/흘러$/, '흐릅니다'], [/몰라$/, '모릅니다'], [/달라$/, '다릅니다'], [/빨라$/, '빠릅니다'], [/느려$/, '느립니다'], [/올라$/, '오릅니다'],
    [/어려워$/, '어렵습니다'], [/쉬워$/, '쉽습니다'], [/많아$/, '많습니다'], [/힘들어$/, '힘듭니다'], [/비싸$/, '비쌉니다'], [/좋아$/, '좋습니다'], [/싫어$/, '싫습니다'],
    [/([가-힣])해$/, '$1합니다'], [/(\s)해$/, '$1합니다'], [/([가-힣])돼$/, '$1됩니다'],
    [/(하|으|이|계|주)셔$/, '$1십니다'],
    [/이고$/, '입니다'], [/이며$/, '입니다'], [/있고$/, '있습니다'], [/없고$/, '없습니다'], [/했고$/, '했습니다'],
    [/(있|없|했|였)음$/, '$1습니다'], [/([가-힣0-9])임$/, '$1입니다'], [/([가-힣])(?<!포|명|서|편|관|납|군)함$/, '$1합니다'], [/에러나$/, '에러가 납니다'], [/안 ?돼$/, '안 됩니다'],
    [/(\d[가-힣A-Za-z%]{0,3})래$/, '$1라고 합니다'], [/([0-9%A-Za-z])(?:이)?야$/, '$1입니다'], [/([가-힣]{2,})야$/, (m, w) => (/(해|돼|되|어|아|여|와|워|봐|가|써|줘|져|서|켜|나|사|자|타|내|세|춰|꿔|려|라|겨|쳐|혀|펴)$/.test(w) && !/(남자|여자|기자|의자|과자|환자|부자|혼자|글자|숫자|문자|제자|학자|저자|독자|사용자|개발자|담당자|초보자|전공자|국가|평가|작가|휴가|물가|주가|대가|결과가|이야기|얘기|기타|친구|회사|의사|교사|강사|판사|기사|역사|행사|조사|검사|인사|이사|감사|숙제|문제|과제|주제|소재|인재|미래|노래|거래|계좌|강좌|나라|자라|소라|카메라|드라마|파라|보라)$/.test(w) ? m : `${w}입니다`)], [/(\s|^)중$/, '$1중입니다'],
    [/나와$/, '나옵니다'], [/떠$/, '뜹니다'], [/모르겠어$|모르겠음$/, '모르겠습니다'],
    [/(이|하)거든요?$/, (m, a) => (a === '이' ? '입니다' : '합니다')],
  ];
  // "싸웠는데" → "싸웠습니다", "받는데" → "받습니다", "가는데" → "갑니다"
  const nn = t.match(/([가-힣])데$/);
  if (nn && !/[는인은던한]$/.test(nn[1])) {
    const c = nn[1].charCodeAt(0) - 0xac00;
    if (c >= 0 && c < 11172 && c % 28 === 4) return `${t.slice(0, -2)}${String.fromCharCode(nn[1].charCodeAt(0) - 4 + 17)}니다`; // 느린데 → 느립니다
  }
  if (/[가-힣]{2,}화거든요?$/.test(t) && /(?:이|가|은|는)\s/.test(t)) return t.replace(/거든요?$/, '입니다');
  const nd = t.match(/([가-힣])(는데|거든요?)$/);
  if (nd && !/(려|하|있|없|되|됐)$/.test(nd[1])) {
    const ch = nd[1];
    const code = ch.charCodeAt(0) - 0xac00;
    const jong = code % 28;
    if (code >= 0 && code < 11172) {
      if (jong === 0) return `${t.slice(0, -1 - nd[2].length)}${String.fromCharCode(ch.charCodeAt(0) + 17)}니다`;
      if (jong !== 8) return `${t.slice(0, -nd[2].length)}습니다`;
    }
  }
  for (const [re, rep] of MAP) if (re.test(t)) return t.replace(re, rep);
  // 해요체 → 합니다체: "안 먹어요" → "안 먹습니다", "안 와요" → "안 옵니다"
  if (/요$/.test(t) && !/(세요|주세요|니다요|[가까나]요)$/.test(t)) {
    const y = endingToPolite(t.slice(0, -1) + '서');
    if (y !== t.slice(0, -1) + '서') return y;
    if (/(이에|예)요$/.test(t)) return t.replace(/(이에|예)요$/, '입니다');
  }
  const nom = nominalToPolite(t);
  if (nom !== t) return nom;
  const seo = endingToPolite(t);
  if (seo !== t) return seo;
  return promiseToPolite(t);
}

const NOMINAL = {
  큼: '큽니다', 뜸: '뜹니다', 마심: '마십니다', 드심: '드십니다', 느림: '느립니다', 빠름: '빠릅니다', 됨: '됩니다', 모름: '모릅니다', 바쁨: '바쁩니다',
  아픔: '아픕니다', 다름: '다릅니다', 비쌈: '비쌉니다', 예쁨: '예쁩니다', 고픔: '고픕니다', 어려움: '어렵습니다', 쉬움: '쉽습니다',
  추움: '춥습니다', 더움: '덥습니다', 무거움: '무겁습니다', 가벼움: '가볍습니다', 가까움: '가깝습니다', 시끄러움: '시끄럽습니다',
};
const UM_NOUNS = /(얼음|걸음|울음|웃음|믿음|젊음|죽음|묶음|볶음|조금|지금|처음|다음|마음|이름|요즘)$/;
/** "하루에 3잔 마심" → "하루에 3잔 마십니다", "오버슈트가 너무 큼" → "…큽니다" */
function nominalToPolite(t) {
  const m = t.match(/([가-힣]+)$/);
  if (!m) return t;
  const w = m[1];
  for (const [k, v] of Object.entries(NOMINAL)) if (w.endsWith(k)) return t.slice(0, t.length - k.length) + v;
  if (/[가-힣]음$/.test(w) && !UM_NOUNS.test(w)) {
    const ch = w.slice(-2, -1);
    if (hasBatchim(ch)) return `${t.slice(0, -1)}습니다`; // 많음 → 많습니다, 좋음 → 좋습니다
  }
  return t;
}

/** 이유절 "~아서/어서" → 서술형: "무릎이 안 좋으셔서" → "무릎이 안 좋으십니다" */
const SEO_MAP = [
  [/셔서$/, '십니다'], [/와서$/, '옵니다'], [/봐서$/, '봅니다'], [/줘서$/, '줍니다'], [/해서$/, '합니다'], [/돼서$/, '됩니다'],
  [/가서$/, '갑니다'], [/써서$/, '씁니다'], [/빠서$/, '쁩니다'], [/파서$/, '픕니다'], [/나서$/, '납니다'], [/커서$/, '큽니다'],
  [/려서$/, '립니다'], [/쳐서$/, '칩니다'], [/져서$/, '집니다'], [/켜서$/, '킵니다'], [/겨서$/, '깁니다'], [/녀서$/, '닙니다'],
  [/몰라서$/, '모릅니다'], [/올라서$/, '올랐습니다'], [/달라서$/, '다릅니다'], [/빨라서$/, '빠릅니다'], [/골라서$/, '고릅니다'], [/잘라서$/, '자릅니다'], [/불러서$/, '부릅니다'], [/모자라서$/, '모자랍니다'], [/자라서$/, '자랍니다'], [/놀라서$/, '놀랐습니다'], [/걸려서$/, '걸립니다'], [/밀려서$/, '밀립니다'],
  [/(이)?라서$/, '입니다'], [/이어서$|여서$/, '입니다'],
];
function endingToPolite(t) {
  if (!/서$/.test(t)) return t;
  for (const [re, rep] of SEO_MAP) if (re.test(t)) return t.replace(re, rep);
  // ㅂ 불규칙: "추워서" → "춥습니다"
  let m = t.match(/([가-힣])워서$/);
  if (m) {
    const code = m[1].charCodeAt(0) - 0xac00;
    if (code >= 0 && code < 11172 && code % 28 === 0) return `${t.slice(0, -3)}${String.fromCharCode(m[1].charCodeAt(0) + 17)}습니다`;
  }
  // 받침 있는 줄기 + 아서/어서: "많아서" → "많습니다", "없어서" → "없습니다"
  m = t.match(/([가-힣])(아|어)서$/);
  if (m && hasBatchim(m[1])) return `${t.slice(0, -2)}습니다`;
  return t;
}

/** 약속형 "넣을게" → "넣겠습니다" */
function promiseToPolite(t) {
  if (/을게$/.test(t)) return t.replace(/을게$/, '겠습니다');
  const m = t.match(/(할|줄|볼|갈|올|쓸|알릴|만들|드릴|보낼|채울|정할|고칠|올릴|넘길)게$/);
  if (!m) return t;
  const w = m[1];
  const last = w.slice(-1);
  const stripped = String.fromCharCode(last.charCodeAt(0) - 8); // 받침 ㄹ 제거
  return `${t.slice(0, -(w.length + 1))}${w.slice(0, -1)}${stripped}겠습니다`;
}

const hasBatchim = (ch) => {
  const code = ch.charCodeAt(0) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
};

/** 반말 질문 → 존댓말 질문. "헬스장이 나아 홈트가 나아?" → "헬스장과 홈트 중 어느 쪽이 나은가요?" */
function politeQuestion(t) {
  let q = t.replace(/\s*\?+\s*$/, '').replace(/(^|\s)뭘(?=\s)/g, '$1무엇을').replace(/(^|\s)뭐가(?=\s)/g, '$1무엇이');
  const pre = [
    [/뭔 ?(뜻|의미)(?:이야|야|임|이지|지|인가|일까|냐)?$/, '무슨 $1인가요'], [/무슨 (뜻|의미)(?:이야|야|임|이지|지|일까|냐)$/, '무슨 $1인가요'],
    [/아니야$/, '아닌가요'], [/아님$/, '아닌가요'],
    [/([가-힣]+?)\s?(?:거|건)야 (?:아닌|아니)\s?(?:거|건)?야$/, '$1 것인가요, 아닌가요'], [/([가-힣]+?)\s?(?:거|건)야 안\s?([가-힣]{1,4}?)\s?(?:거|건)야$/, '$1 것인가요, 안 $2 것인가요'],
    [/뭐(?:임|지|냐)$/, '무엇인가요'], [/뭐라고 (?:해|함|하지|하나)$/, '뭐라고 하나요'],
    [/(가능|필요|중요|충분|적절|적당|적합|타당|유효|유의|안전|위험|정확|동일|비슷|유리|불리|합법|불법|심각|정상|유사|복잡|간단)(?:해|함)$/, '$1한가요'],
    [/야\s?(?:함|됨|해|돼)$/, '야 하나요'], [/([가-힣]) ?(?:거임|건가|거냐|거지|건지)$/, (m, ch) => (ch === '인' ? '인가요' : (ch.charCodeAt(0) - 0xac00) % 28 === 4 ? `${ch} 건가요` : m)],
    [/([가-힣])함$/, '$1하나요'], [/([가-힣A-Za-z0-9%])임$/, '$1인가요'],
    [/어떡해요?$/, '어떻게 해야 하나요'], [/어떡하(?:지|죠|나요)$/, '어떻게 해야 할까요'], [/왜 (?:그래|이래|저래|그럼|이럼)(?:요)?$/, '왜 그런가요'], [/무슨 (뜻|의미)$/, '무슨 $1인가요'], [/뭔 ?뜻$/, '무슨 뜻인가요'], [/방법 (있|없)을까$/, '방법이 $1을까요'],
    [/야\s?(?:하나|되나|될까|돼|되|할까)$/, '야 할까요'], [/인 ?(?:거지|거야|것이야|것입니다)$/, '인가요'],
    [/(는|은|ㄴ|한|된|운) ?(?:거지|거야|것이야|것입니다)$/, '$1 건가요'], [/([A-Za-z0-9%])(?:이)?야$/, '$1인가요'],
    [/(차이|문제|에러|오류|속도|결과)\s왜 (나|생겨|달라|느려|빨라)$/, (m, n, v) => `${n}${hasBatchim(n.slice(-1)) ? '이' : '가'} 왜 ${({ 나: '나나요', 생겨: '생기나요', 달라: '다른가요', 느려: '느린가요', 빨라: '빠른가요' })[v]}`],
    [/왜 (나|생겨)$/, (m, v) => `왜 ${v === '나' ? '나나요' : '생기나요'}`],
    [/(괜찮|맞|좋|나)을까$/, '$1을까요'], [/(되|하|있|없)나$/, '$1나요'], [/괜찮아$/, '괜찮나요'],
    [/있음$/, '있나요'], [/없음$/, '없나요'], [/됨$/, '되나요'], [/맞음$/, '맞나요'], [/가능(?:함)?$/, '가능한가요'], [/좋음$/, '좋은가요'],
  ];
  const cmp2 = q.match(/^(.*?)([가-힣A-Za-z0-9]+?)(?:이랑|랑|하고|과|와)\s([가-힣A-Za-z0-9]+?)\s?중에?\s?(?:뭐가|무엇이|뭐|어느 ?게|어떤 ?게|어느 쪽이|어떤 걸|무엇을)?\s?(더\s)?(나음|나아|좋아|좋음|나을까|좋을까|낫나|나은지|낫지|나은가요|좋은가요|추천|괜찮아|괜찮을까)$/);
  if (cmp2) {
    const a = cmp2[2];
    const josa = /[가-힣]$/.test(a) ? (hasBatchim(a.slice(-1)) ? '과' : '와') : '와';
    return `${cmp2[1]}${a}${josa} ${cmp2[3]} 중 어느 쪽이 ${cmp2[4] || ''}${/좋/.test(cmp2[5]) ? '좋은가요' : '나은가요'}?`;
  }
  for (const [re, rep] of pre) if (re.test(q)) return `${q.replace(re, rep)}?`;
  if (/(무엇이|뭐가) (더 )?나음$/.test(q)) return `${q.replace(/(무엇이|뭐가) (더 )?나음$/, '어느 쪽이 $2나은가요')}?`;
  if (/나음$/.test(q)) return `${q.replace(/나음$/, '나은가요')}?`;
  // "출근할 때 뭐 입지" → "출근할 때 무엇을 입으면 좋을까요?"
  const ji = q.match(/^(.*?)(?:(뭐|무엇을|어떻게|언제|어디서|어디에|어디로|누구랑|몇 [가-힣]+|어떤 [가-힣]+)\s)([가-힣]+)지$/);
  if (ji && !/(는|인|ㄴ|은|을|할|될|일)$/.test(ji[3])) {
    let stem = ji[3];
    let last = stem.slice(-1);
    // "뭐 살지"(사다) · "뭐 볼지"(보다): 받침 ㄹ은 어미 — "만들지·팔지·놀지"처럼 원래 ㄹ로 끝나는 말은 그대로
    if (hasJongseongL(last) && !/(만들|팔|놀|걸|열|알|들|풀|벌|울|끌|밀|빌|늘|줄)$/.test(stem) && !(last === '살' && /^어디/.test(ji[2]))) {
      stem = stem.slice(0, -1) + String.fromCharCode(last.charCodeAt(0) - 8);
      last = stem.slice(-1);
    }
    const cond = hasBatchim(last) && !hasJongseongL(last) ? `${stem}으면` : `${stem}면`;
    return `${ji[1]}${ji[2] === '뭐' ? '무엇을' : ji[2]} ${cond} 좋을까요?`;
  }
  // "식단 어떻게 짜?" → "식단을 어떻게 짜면 좋을까요?"
  const CONJ = { 짜: '짜면', 해: '하면', 써: '쓰면', 봐: '보면', 가: '가면', 와: '오면', 줘: '주면', 먹어: '먹으면', 입어: '입으면', 만들어: '만들면', 골라: '고르면', 바꿔: '바꾸면', 나눠: '나누면', 찾아: '찾으면', 배워: '배우면', 외워: '외우면', 고쳐: '고치면', 시작해: '시작하면', 정해: '정하면', 준비해: '준비하면' };
  const hw = q.match(/^(.*\b|.*\s)?(어떻게|어디서|언제|뭘|무엇을)\s(.*?)([가-힣]+)$/);
  if (hw) {
    const w = hw[4];
    let c = CONJ[w];
    if (!c && /[가-힣]해$/.test(w) && !/(설명|정리|요약|번역|작성|분석|추천|비교)해$/.test(w)) c = `${w.slice(0, -1)}하면`;
    if (c) return `${hw[1] || ''}${hw[2]} ${hw[3]}${c} 좋을까요?`;
  }
  if (/(요|니까|습니까|죠)$/.test(q)) return /\?$/.test(t) || /(요|죠)$/.test(q) ? `${q}?` : t;
  const cmp = q.match(/^(.*?)([가-힣A-Za-z0-9]+?)(?:이|가)\s?(나아|좋아|낫나|나을까|나음)\s+([가-힣A-Za-z0-9 ]+?)(?:이|가)?\s?(?:나아|좋아|낫나|나을까|나음)$/);
  if (cmp) {
    const a = cmp[2];
    const josa = /[가-힣]$/.test(a) ? (hasBatchim(a.slice(-1)) ? '과' : '와') : '와';
    return `${cmp[1]}${a}${josa} ${cmp[4].trim()} 중 어느 쪽이 ${cmp[3] === '좋아' ? '좋은가요' : '나은가요'}?`;
  }
  const rules = [
    [/어때$/, '어떤가요'], [/뭐야$/, '무엇인가요'], [/거야$/, '건가요'], [/(나|좋)아$/, (m, s) => (s === '나' ? '나은가요' : '좋은가요')],
    [/(있|없)어$/, '$1나요'], [/(되|돼)$/, '되나요'], [/왜 이래$/, '왜 이런가요'], [/(?<=\S\s|^)해$/, '하나요'],
    [/([가-힣])해$/, '$1하나요'], [/(맞|괜찮|같|많|적|크|작)아$/, '$1나요'], [/(맞|괜찮|좋|같)지$/, '$1죠'],
    [/([가-힣])이야$/, '$1인가요'], [/(?=[가-힣])([^해돼되하써봐줘와])야$/, '$1인가요'], [/([가-힣])니$/, '$1나요'], [/([가-힣])냐$/, '$1나요'], [/([가-힣])까$/, '$1까요'],
  ];
  for (const [re, rep] of rules) {
    if (re.test(q)) return `${q.replace(re, rep)}?`;
  }
  return t;
}

function politePronouns(t) {
  // "직장 내 차별", "기간 내 제출"의 "내"는 '안'이라는 뜻 → 바꾸지 않음
  t = t.replace(/((?:직장|회사|학교|조직|팀|부서|기간|기한|범위|업계|그룹|교실|병원|기관|가정|집단|사회|지역|시간|예산|한도|국|도시|교내|사내|건물|시설|단지|구역|[0-9]+\S{0,3})\s)내(?=\s)/g, '$1\u2065');
  return politePronounsCore(t).replace(/\u2065/g, '내');
}
function politePronounsCore(t) {
  return t
    .replace(new RegExp(`(?<!(?:[이가]|느낌|티|맛|냄새|소리|생각|기억|화|짜증|열|땀|향|멋|신|흥|재미|효과|차이|고장|사고|구멍|결론|광|윤|빛|눈물|피|힘|겁|소문|탈|병|틈)\\s?)${B}나는${A}`, 'g'), '저는').replace(new RegExp(`${B}난${A}`, 'g'), '저는')
    .replace(new RegExp(`${B}내가${A}`, 'g'), '제가').replace(new RegExp(`${B}나를${A}`, 'g'), '저를')
    .replace(new RegExp(`${B}나도${A}`, 'g'), '저도').replace(new RegExp(`${B}나한테${A}`, 'g'), '저에게')
    .replace(new RegExp(`${B}내(?=\\s)`, 'g'), '제');
}

/**
 * 문장 하나를 다듬습니다.
 * kind: 'task' | 'context' | 'constraint' | 'question' | 'plain'
 */
export function polish(text, kind = 'plain', lang = 'ko') {
  let t = text.trim().replace(BULLET_RE, '');
  if (!t) return '';
  if (lang === 'en') {
    t = t.replace(/^(?:(?:and|also|but|so|plus|btw|ok|okay|well|basically|like|anyway)[,\s]+)+/i, '');
    t = t.replace(/^(?:pl[sz]|please)[,\s]+/i, '').replace(/[,\s]+(?:pl[sz]|please)(?=[.!?:]?$|[.:,])/i, '');
    t = t.replace(/\bim\b/gi, "I'm").replace(/\b(do|does|did|is|was|would|should|could|ca|wo|are|have|has)nt\b/gi, "$1n't").replace(/\b(korean|english|japanese|chinese|french|spanish|german)\b/g, (m) => m.charAt(0).toUpperCase() + m.slice(1));
    t = t.replace(/\bi\b/g, 'I').replace(/\bi'(m|ve|d|ll)\b/g, "I'$1");
    if (!/^[a-z]+[A-Z0-9]/.test(t)) t = t.charAt(0).toUpperCase() + t.slice(1);
    if (kind === 'task' || kind === 'context') t = t.replace(/([^.!?:])$/, '$1.');
    if (kind === 'constraint') t = t.replace(/[.?]+$/, '');
    if (kind === 'question' && !/[?.!]$/.test(t)) t += '?';
    return t;
  }
  t = t.replace(ACRONYM_RE, (m) => m.toUpperCase());
  t = fixSpacing(t);
  t = politePronouns(t);
  t = formalParticles(t);
  t = t.replace(/^(그리고|근데|그런데|또한|그래서|참고로|추가로|게다가)\s+/, '').replace(/^(?:일단|우선은?)\s+(?=\S+\s)/, '');
  t = t.replace(/야\s?(되요|돼요|돼|되나요|되나|됩니까|된다|됩니다)(?=[.!?,]?\s*$)/g, kind === 'question' || /\?\s*$/.test(t) ? '야 하나요' : '야 합니다');
  t = t.replace(/^그\s+(?=(?:내가|나는|난|제가|저는|우리|저희|이거|그거)\s)/, '');
  if (kind !== 'question') t = normalizeRequestEnding(t).replace(/지\s?마[.!]?$/, '지 마세요').replace(/지\s?말고[.!]?$/, '지 마세요').replace(/야 해[.!]?$/, '야 합니다');
  if (kind === 'context' && /^주로\s/.test(t) && !/[다요음함]$/.test(t)) t = `용도: ${t}`;
  const kv = t.match(/^(배경|주인공|장르|시점|결말|주제|등장인물|예산|기간|인원|장소|용도|조건|분량)(?:은|는)\s+(.+)$/);
  if (kv && (kind === 'context' || kind === 'constraint') && !/(니다|세요|[다요])$/.test(kv[2])) t = `${kv[1]}: ${kv[2].replace(/사이(?:고|이고|인데|야)$/, '사이\u0002').replace(/(?<=[가-힣A-Za-z0-9'"’”)\]])(?:인데|이고|이며|이야|임|이구|고)$/, '').replace('\u0002', '')}`;
  // "…요청 메일 보내야돼 써줘" → "…요청 메일 써줘"
  if (kind === 'task') t = t.replace(/\s(?:보내|써|제출해|내|올려)야\s?(?:돼|해|함|됨|하는데|되는데)\s(?=(?:좀\s)?(?:써|작성해|만들어)\s?(?:줘|주세요))/, ' ');
  if (kind === 'task') t = addObjectParticle(finishBareTask(t));
  if (kind === 'context') {
    t = t.replace(/(필요|원)하고$/, '$1합니다');
    t = addParticles(addObjectParticle(politeDeclarative(t.replace(/[,.]+$/, ''))));
    if (!/[:：]/.test(t) && t.length <= 30 && /[가-힣]/.test(t) && /[가-힣A-Za-z0-9%]$/.test(t) && !/(다|요|음|함|임|됨|니다|세요|까|나|게|로|서|고|며|면|을|를|에|도|만|와|과|지|상황|어|아|여|려|데|든|대|림|돼|해|줘|져|워|와|봐|가|이)$/.test(t)) t += '입니다';
  }
  if (kind === 'constraint' && /나중에/.test(t) && /(넣|채|추가|입력|적)(?:을게|을 거|을 것|겠)/.test(t) && !/(빈칸|비워|남겨)/.test(t)) {
    t = `${t.replace(/\s*(?:제가\s*)?나중에.*$/, '')} 나중에 제가 직접 넣을 예정이니 빈칸으로 남겨 주세요`;
  }
  if (kind === 'constraint') {
    t = t.replace(/(필요|원)하고$/, '$1합니다');
    t = t.replace(/야\s?(?:하고|되고|하며)[.]?$/, '야 합니다').replace(/(포함|추가|명시|언급|표시|기재)하고[.]?$/, '$1해 주세요').replace(/수 있게[.]?$/, '수 있게 해 주세요');
    t = t.replace(/\s*(이고|이며|하고|이구)$/, '').replace(/[?.,]+$/, '').replace(/(으로|로|게|만|까지|정도|이내|이하)요$/, '$1').replace(/(은|는|도) 그대로(?:요|임|야|입니다)?$/, '$1 그대로 유지해 주세요');
    // 조건에서는 "…게 해"를 서술로 바꾸지 않음 (상태를 말하는 "중요해/필요해"만 바꿈)
    if (!/[가-힣](?:해|돼)$/.test(t) || /(중요|필요|불편|가능|부족|충분)해$|(?:야|면)\s?(?:안\s)?(?:돼|해)$/.test(t)) t = politeDeclarative(t);
  }
  if (kind === 'question') t = addParticles(politeQuestion(t.replace(/\s*$/, '')));
  // 끝맺음 마침표
  if (/(니다|세요|해요|이에요|예요|어요|아요|습니다|입니다)$/.test(t)) t += '.';
  return tidySpaces(t);
}

/** "PPT 대본 작성해 주세요." → "PPT 대본 작성" 처럼 짧은 제목으로 만듭니다. */
export function toTitle(task, lang = 'ko') {
  let t = task.replace(/[.!?]+$/, '').replace(/^아래 /, '').trim();
  if (lang === 'en') {
    t = t.replace(/^(please|can you|could you|would you|i need you to|i want you to)\s+/i, '');
    t = t.charAt(0).toUpperCase() + t.slice(1);
    return t.length > 60 ? `${t.slice(0, 60).replace(/\s+\S*$/, '')}…` : t;
  }
  t = t.replace(/^.*?[가-힣](?:이|가|은|는)\s(?:\S+\s){0,4}?\S*(?:아서|어서|해서|와서|워서|져서|라서|셔서|니까|는데)\s+(?=\S{2,})/, '');
  t = t
    .replace(/구해 주세요$/, '구하기').replace(/봐 ?주세요$/, '검토').replace(/풀어 ?주세요$/, '풀이').replace(/말해 ?주세요$/, '설명').replace(/도와 ?주세요$/, '돕기').replace(/내 ?주세요$/, '내기').replace(/들어 ?주세요$/, '들기').replace(/줄여 ?주세요$/, '줄이기').replace(/잡아 ?주세요$/, '잡기')
    .replace(/\s*(해 주세요|해주세요|하세요|해 보세요|부탁합니다|해라)$/, '')
    .replace(/\s*주세요$/, '')
    .replace(/(\S)\s?(써|짜)$/, '$1 작성').replace(/만들어$/, '제작').replace(/알려$/, '안내')
    .replace(/고쳐$/, '수정').replace(/바꿔$/, '변경').replace(/찾아$/, '찾기').replace(/보여$/, '제시')
    .replace(/가르쳐$/, '설명').replace(/골라$/, '선정').replace(/지어$/, '짓기').replace(/뽑아$/, '추출')
    .replace(/([가-힣])해$/, '$1');
  t = t.replace(/(을|를)\s+(작성|정리|요약|번역|설명|분석|추천|비교|수정|검토|제작|안내|변경|해석|설계|계산|각색|풀이|제안|최적화|리뷰)$/, ' $2');
  return t.length > 48 ? `${t.slice(0, 46)}…` : t;
}

export function detectLang(text) {
  const ko = (text.match(/[가-힣]/g) || []).length;
  const en = (text.match(/[A-Za-z]/g) || []).length;
  return ko >= en * 0.3 || ko > 20 ? 'ko' : 'en';
}

export { BULLET_RE };
