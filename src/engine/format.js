// PromptDown · 포맷터
// 분석 결과를 모델별 양식(XML / Markdown / 검색형 / 간결형 …)으로 조립합니다.

import { TYPE_INFO } from './profiles.js';
import { quoteTerms, quotePhrase, quoteContext } from './emphasis.js';

const H = {
  ko: {
    role: '역할', roleObjective: '역할과 목표', objective: '목표', task: '작업', instructions: '지시사항', details: '세부 요구사항',
    questions: '질문', context: '배경', requirements: '요구사항', constraints: '제약 조건', format: '출력 형식', examples: '예시',
    example: '예시', data: '자료', notes: '진행 방식', final: '최종 지시', input: '입력', rules: '규칙', important: '중요',
    search: '검색 조건', answerFormat: '답변 형식', reference: '참고 자료', open: '확인이 필요한 정보', goal: '목표', material: '자료',
  },
  en: {
    role: 'Role', roleObjective: 'Role and Objective', objective: 'Objective', task: 'Task', instructions: 'Instructions', details: 'Detailed requirements',
    questions: 'Questions', context: 'Context', requirements: 'Requirements', constraints: 'Constraints', format: 'Output format', examples: 'Examples',
    example: 'Example', data: 'Material', notes: 'Approach', final: 'Final instructions', input: 'Input', rules: 'Rules', important: 'Important',
    search: 'Search scope', answerFormat: 'Answer format', reference: 'Reference material', open: 'Open questions', goal: 'Goal', material: 'Material',
  },
};

function asRequestKo(o) {
  const s = o.replace(/[.\s]+$/, '');
  if (/(주세요|니다|하세요|십시오|해요)$/.test(s)) return `${s}.`;
  if (/[?]$/.test(s)) return s;
  return `${s}해 주세요.`;
}

const T = {
  ko: {
    audience: (a) => `대상: ${a}`,
    goal: (g) => (/(니다|세요|요)$/.test(g) ? `${g}.` : `목적: ${g}`),
    answerQuestions: '다음 질문에 답해 주세요.',
    includeLead: '다음 내용을 반영해 주세요.',
    includeItem: (d) => `반영할 내용: ${d}`,
    askMissing: (list) => `다음 정보가 주어지지 않았습니다: ${list}. 결과에 큰 영향을 준다면 먼저 질문하고, 그렇지 않다면 합리적인 가정을 밝힌 뒤 진행해 주세요.`,
    step: '답하기 전에 요구사항을 하나씩 확인하며 단계적으로 생각해 주세요.',
    deepseekMath: '단계적으로 추론하고, 최종 답은 \\boxed{} 안에 적어 주세요.',
    basedOnAbove: (o) => `위 정보를 바탕으로 ${asRequestKo(o)}`,
    finalRestate: (o) => `위 지시사항과 출력 형식을 지켜 ${asRequestKo(o)}`,
    answerAbove: '위 정보를 바탕으로 질문에 답해 주세요.',
    periodDefault: '기간: 특별한 언급이 없으므로 가능한 한 최신 정보를 우선',
    period: (p) => `기간: ${p}`,
    sources: '출처: 공식 자료와 신뢰할 수 있는 매체를 우선',
    citeAnswer: ['핵심 답변을 먼저 제시', '주요 주장마다 출처 표시'],
    refNote: '아래는 참고용 예시입니다. 형식을 그대로 따라 할 필요는 없습니다.',
    dataLabel: (d) => `자료 ${d.id}${d.kind === 'code' ? ` (코드${d.lang ? ` · ${d.lang}` : ''})` : d.kind === 'log' ? ' (오류 메시지)' : d.kind === 'quote' ? ' (인용문)' : ''}`,
    refersData: '아래 자료를 참고해 주세요.',
    importantLang: (l) => `${l}로 답변`,
    styleRef: (e) => `참고할 느낌: ${e}`,
    perspective: (r) => `답변 관점: ${r.replace(/^(너는|넌|당신은)\s*/, '').replace(/[.]$/, '')}`,
  },
  en: {
    audience: (a) => `Audience: ${a}`,
    goal: (g) => `Purpose: ${g}`,
    answerQuestions: 'Please answer the following questions.',
    includeLead: 'Include the following:',
    includeItem: (d) => `Include: ${d}`,
    askMissing: (list) => `The following was not specified: ${list}. If it matters a lot, ask me first; otherwise state your assumptions and proceed.`,
    step: 'Before answering, think it through step by step, checking each requirement.',
    deepseekMath: 'Please reason step by step, and put your final answer within \\boxed{}.',
    basedOnAbove: (o) => `Based on the information above, ${/^[A-Z][a-z]/.test(o) ? o.charAt(0).toLowerCase() : o.charAt(0)}${o.slice(1)}${/[.!?]$/.test(o) ? '' : '.'}`,
    answerAbove: 'Based on the information above, answer the questions.',
    finalRestate: (o) => `Following the instructions and output format above: ${o}${/[.!?]$/.test(o) ? '' : '.'}`,
    periodDefault: 'Time frame: not specified — prefer the most recent information',
    period: (p) => `Time frame: ${p}`,
    sources: 'Sources: prefer official and reputable sources',
    citeAnswer: ['Give the key answer first', 'Cite a source for each major claim'],
    refNote: 'Reference only — no need to copy this format.',
    dataLabel: (d) => `Material ${d.id}${d.kind === 'code' ? ` (code${d.lang ? ` · ${d.lang}` : ''})` : d.kind === 'log' ? ' (error message)' : d.kind === 'quote' ? ' (quote)' : ''}`,
    refersData: 'See the material below.',
    importantLang: (l) => `Answer in ${l}`,
    styleRef: (e) => `Reference style: ${e}`,
    perspective: (r) => `Perspective: ${r.replace(/^(you are|act as)\s*/i, '').replace(/[.]$/, '')}`,
  },
};

/* ------------------------------------------------------------------ */
/* 공통 조각 만들기                                                     */
/* ------------------------------------------------------------------ */

const SUBGENRE_FORMATS = {
  haiku: { ko: ['5·7·5 음절의 세 줄', '계절감이 드러나는 한 장면'], en: ['Three lines in a 5-7-5 syllable pattern', 'One vivid seasonal image'] },
  sijo: { ko: ['초장·중장·종장을 한 줄씩 나눠 쓰기', '제목 포함'], en: ['Three lines (opening, middle, closing)', 'Include a title'] },
  poem: { ko: ['연과 행을 나눈 시 형식', '제목 포함'], en: ['Poem form with stanzas and line breaks', 'Include a title'] },
  lyrics: { ko: ['절(verse)과 후렴(chorus)을 표시해 구분', '부르기 쉬운 길이의 행'], en: ['Label verses and chorus', 'Singable line lengths'] },
  speech: { ko: ['소리 내어 읽기 좋은 말하듯 자연스러운 문장', '도입 → 이야기 → 마무리 순서'], en: ['Natural spoken sentences that read well aloud', 'Opening → story → closing'] },
  message: { ko: ['바로 보낼 수 있는 메시지 본문만', '메신저에 맞게 짧은 문단'], en: ['Only the message text, ready to send', 'Short paragraphs suited to chat'] },
  plot: { ko: ['발단 → 전개 → 위기 → 절정 → 결말 순서로 정리', '핵심 장면은 따로 표시'], en: ['Exposition → rising action → climax → falling action → resolution', 'Mark key scenes'] },
  story: { ko: ['제목과 본문을 갖춘 완성된 이야기', '장면이 바뀔 때 문단 구분'], en: ['A complete story with a title', 'New paragraph for each scene change'] },
};

function buildParts(a, profile, opts) {
  const lang = a.lang;
  // out: 틀(고정 문구)에 쓸 언어. 영어 번역용 초안은 틀만 영어로 만들고 사용자 문장은 로컬 AI가 옮긴다.
  const out = opts.outLang === 'en' || opts.outLang === 'ko' ? opts.outLang : lang;
  const t = T[out];
  const info = TYPE_INFO[a.type] || TYPE_INFO.qa;

  let role = '';
  if (a.userRole) role = a.userRole;
  else if (opts.addRole !== false && profile.role) role = info.role[out](a.codeLang);

  const tasks = [...a.tasks];
  const questions = [...a.questions];
  if (!tasks.length && !questions.length && a.constraints.length) tasks.push(a.constraints.shift());

  // 배경이 길면(4줄 이상) 목적을 먼저 보여 줌
  const goalLines = a.goals.map((g) => t.goal(g.replace(/[.]$/, '')));
  const context = [
    ...(a.context.length >= 4 ? goalLines : []),
    ...a.context,
    ...(a.context.length >= 4 ? [] : goalLines),
    ...(a.audience.length ? [t.audience(a.audience.join(', '))] : a.audienceSegs),
  ];

  const requirements = [...a.constraints];
  const userFormats = [...a.formats];
  for (const f of a.spec.format) {
    if (a.spec.formatExplicit.includes(f)) continue; // 사용자가 직접 쓴 형식 문장에 이미 들어 있음
    const covered = userFormats.some((x) => x.includes(f.replace(/\(.*\)/, ''))) || a.tasks.some((x) => /표|table/i.test(x) && /표|table/i.test(f));
    if (!covered) userFormats.push(f);
  }
  const sub = (a.type === 'writing' || (a.type === 'presentation' && a.subgenre === 'speech')) && SUBGENRE_FORMATS[a.subgenre];
  // 요청이 여러 개이거나 사용자가 조건을 이미 자세히 적은 긴 프롬프트에는 유형별 기본 형식을 덧붙이지 않음(충돌 방지)
  const detailed = tasks.length + questions.length >= 3 || requirements.length >= 4;
  let autoFormats = (opts.typeDefaults !== false && userFormats.length === 0 && !detailed) ? (sub ? sub[out] : info.format[out]) : [];
  const askText = [...tasks, ...questions, ...requirements].join(' ');
  // 발표 "목차·구성안"을 원하면 대본 형식 대신 슬라이드 구성 형식
  if (autoFormats.length && a.type === 'presentation' && /(목차|구성안|개요|아웃라인|outline|구성)/i.test(askText) && !/(대본|스크립트|원고|멘트|script)/i.test(askText)) {
    autoFormats = out === 'ko' ? ['슬라이드별 제목과 핵심 내용'] : ['Slide-by-slide titles and key points'];
  }
  // 사용자가 분량·개수를 정했으면, 모양·분량을 정해 버리는 기본 형식은 붙이지 않음(충돌 방지)
  if (autoFormats.length && (a.spec.length.length || a.spec.count.length)) {
    autoFormats = autoFormats.filter((x) => !/(\d|글머리|번호 ?목록|목록으로|문단|한두|대본|완성된|제목과 본문|제목 포함|연과 행|bullet|numbered|paragraph|script|complete|title)/i.test(x));
  }
  // 요청이 둘 이상이면 "~만 제시"는 다른 요청과 충돌
  if (autoFormats.length && tasks.length + questions.length >= 2) autoFormats = autoFormats.filter((x) => !/(만 제시|only)/i.test(x));

  const notes = [];
  if (opts.askIfMissing !== false && a.missing.length) notes.push(t.askMissing(a.missing.map((m) => (m.labels && m.labels[out]) || m.label).join(', ')));
  const wantStep = opts.stepByStep !== false && profile.stepByStep && info.complex;
  if (wantStep) notes.push(t.step);
  const mathLine = profile.id === 'deepseek' && a.type === 'math' ? t.deepseekMath : '';

  const data = a.data.map((d) => ({ ...d, label: t.dataLabel(d) }));
  // 핵심 표현은 굵은 글씨 대신 "큰따옴표"로 (AI가 글자 그대로의 대상·조건으로 읽음)
  if (opts.quoteKey !== false) {
    const each = (arr, fn) => arr.forEach((x, i) => { arr[i] = fn(x, lang); });
    each(tasks, quoteTerms);
    each(questions, quoteTerms);
    each(context, quoteContext);
    each(requirements, quotePhrase);
    for (let i = 0; i < a.formats.length && i < userFormats.length; i++) userFormats[i] = quotePhrase(userFormats[i], lang);
  }
  // 한국어로 쓴 글을 영어 프롬프트로 옮길 때: 답변 언어를 따로 정하지 않았다면 한국어로 답하게 한다(설정에서 변경).
  if (out === 'en' && lang === 'ko' && !a.spec.language.length && opts.answerLang !== 'en') requirements.push('Write your answer in Korean.');
  return { lang, out, t, role, objective: a.objective, questionsFirst: !!a.questionsFirst, tasks, details: a.details || [], questions, context, requirements, userFormats, autoFormats, formats: [...userFormats, ...autoFormats], examples: a.examples, data, notes, mathLine, info };
}

const bullets = (arr) => arr.map((x) => `- ${x}`).join('\n');
const numbered = (arr) => arr.map((x, i) => `${i + 1}. ${x}`).join('\n');
const fence = (d) => {
  if (d.kind === 'code' || d.kind === 'log') return `\`\`\`${d.lang || ''}\n${d.content}\n\`\`\``;
  return d.content;
};
const joinBlocks = (arr) => arr.filter((x) => x && String(x).trim()).join('\n\n');

function taskBody(p, withDetails = true) {
  const out = [];
  if (p.questionsFirst && p.questions.length) {
    // 질문이 본론이고 요청은 덧붙인 말: 질문 → 요청 순서
    out.push(p.questions.length === 1 ? p.questions[0] : `${p.t.answerQuestions}\n${numbered(p.questions)}`);
    out.push(p.tasks.length === 1 ? p.tasks[0] : numbered(p.tasks));
    if (withDetails && p.details.length) out.push(`${p.t.includeLead}\n${bullets(p.details)}`);
    return out.join('\n\n');
  }
  if (p.tasks.length === 1) out.push(p.tasks[0]);
  else if (p.tasks.length > 1) out.push(numbered(p.tasks));
  if (withDetails && p.details.length) out.push(`${p.t.includeLead}\n${bullets(p.details)}`);
  if (p.questions.length) {
    if (p.tasks.length) out.push(`${p.t.answerQuestions}\n${numbered(p.questions)}`);
    else out.push(p.questions.length === 1 ? p.questions[0] : numbered(p.questions));
  }
  return out.join('\n\n');
}

/* ------------------------------------------------------------------ */
/* 모델별 렌더러                                                        */
/* ------------------------------------------------------------------ */

const tag = (name, body, attrs = '') => (body && body.trim() ? `<${name}${attrs}>\n${body}\n</${name}>` : '');

function renderXml(p) {
  const docs = p.data.length
    ? `<documents>\n${p.data.map((d) => `<document index="${d.id}">\n<source>${d.label}</source>\n<document_content>\n${fence(d)}\n</document_content>\n</document>`).join('\n')}\n</documents>`
    : '';
  const examples = p.examples.length ? `<examples>\n${p.examples.map((e) => `<example>\n${e}\n</example>`).join('\n')}\n</examples>` : '';
  const instructions = [...p.notes, ...(p.mathLine ? [p.mathLine] : [])];
  return joinBlocks([
    tag('role', p.role),
    docs,
    tag('context', bullets(p.context)),
    tag('task', taskBody(p)),
    tag('requirements', bullets(p.requirements)),
    tag('output_format', bullets(p.formats)),
    examples,
    tag('instructions', bullets(instructions)),
  ]);
}

function section(level, title, body) {
  if (!body || !String(body).trim()) return '';
  return `${'#'.repeat(level)} ${title}\n${body}`;
}

function dataMarkdown(p, level, style = 'fence') {
  return p.data.map((d) => {
    const body = (style === 'quote' && d.kind !== 'code' && d.kind !== 'log') ? `"""\n${d.content}\n"""` : fence(d);
    return `${'#'.repeat(level)} ${d.label}\n${body}`;
  }).join('\n\n');
}

function renderGpt(p, profile, h) {
  const roleLine = joinBlocks([p.role, p.objective ? `${h.objective}: ${p.objective}` : '']).replace(/\n\n/, '\n');
  const instr = joinBlocks([
    taskBody(p),
    section(2, h.details, bullets(p.requirements)),
    section(2, h.notes, bullets(p.notes)),
  ]);
  const examples = p.examples.map((e, i) => `## ${h.example} ${i + 1}\n${e}`).join('\n\n');
  const contextBody = joinBlocks([
    section(2, h.context, bullets(p.context)),
    dataMarkdown(p, 2, 'quote'),
  ]);
  const long = p.data.length > 0 || (p.requirements.length + p.context.length) >= 4;
  const final = !long ? '' : p.tasks[0] ? p.t.finalRestate(p.tasks[0]) : p.questions.length ? p.t.answerAbove : '';
  return joinBlocks([
    section(1, p.objective || !p.role ? h.roleObjective : h.role, roleLine),
    section(1, h.instructions, instr),
    section(1, h.format, bullets(p.formats)),
    section(1, h.examples, examples),
    section(1, h.context, contextBody.replace(new RegExp(`^## ${h.context}\\n`), '')),
    section(1, h.final, final),
  ]);
}

function renderGptLean(p, profile, h) {
  return joinBlocks([
    p.role,
    section(2, h.goal, taskBody(p)),
    section(2, h.constraints, bullets([...p.requirements, ...p.notes])),
    section(2, h.format, bullets(p.formats)),
    section(2, h.context, bullets(p.context)),
    section(2, h.examples, p.examples.map((e) => `"""\n${e}\n"""`).join('\n')),
    p.data.length ? section(2, h.data, dataMarkdown(p, 3, 'quote')) : '',
  ]);
}

function renderGemini(p, profile, h) {
  const roleLine = p.role ? `"${h.role}": ${p.role}` : '';
  const examples = p.examples.map((e, i) => `${h.example} ${i + 1}:\n"""\n${e}\n"""`).join('\n\n');
  const hasLead = p.data.length || p.context.length;
  const anchor = !hasLead ? '' : p.tasks[0] ? `---\n${p.t.basedOnAbove(p.tasks[0])}` : p.questions.length ? `---\n${p.t.answerAbove}` : '';
  return joinBlocks([
    roleLine,
    section(2, h.context, bullets(p.context)),
    p.data.length ? section(2, h.material, dataMarkdown(p, 3)) : '',
    section(2, h.task, taskBody(p)),
    section(2, h.constraints, bullets(p.requirements)),
    section(2, h.format, bullets(p.formats)),
    section(2, h.examples, examples),
    section(2, h.notes, bullets(p.notes)),
    anchor,
  ]);
}

function renderPlain(p, profile, h) {
  const ref = p.examples.length ? `${p.t.refNote}\n${p.examples.map((e) => `"""\n${e}\n"""`).join('\n')}` : '';
  return joinBlocks([
    p.role,
    taskBody(p),
    section(2, h.context, bullets(p.context)),
    section(2, h.requirements, bullets([...p.requirements, ...p.notes])),
    section(2, h.format, bullets(p.formats)),
    p.data.length ? section(2, h.reference, dataMarkdown(p, 3, 'quote')) : '',
    section(2, h.examples, ref),
    p.mathLine,
  ]);
}

function renderSearch(p, profile, h, a) {
  const periodMatch = (a.segments.map((s) => s.text).join(' ').match(/(최근\s?\d*\s?(?:년|개월|달|주)?|최신|올해|작년|지난\s?\d*\s?(?:년|달|주)|\d{4}년(?:\s?이후|\s?부터)?|이번\s?(?:달|주|분기)|요즘|latest|recent(?:ly)?|this year|last year|since \d{4}|in \d{4})/i) || [])[0];
  const scope = [periodMatch ? p.t.period(periodMatch) : p.t.periodDefault, p.t.sources];
  // Perplexity는 few-shot 예시를 넣지 않는 대신, 사용자가 든 예시는 "참고할 느낌" 요구사항으로 바꿉니다.
  const styleRefs = p.examples.map((e) => p.t.styleRef(e));
  return joinBlocks([
    section(2, h.questions, taskBody(p)),
    section(2, h.context, bullets([...(p.role ? [p.t.perspective(p.role)] : []), ...p.context])),
    section(2, h.search, bullets(scope)),
    section(2, h.requirements, bullets([...p.requirements, ...styleRefs])),
    section(2, h.answerFormat, bullets([...p.t.citeAnswer, ...p.userFormats])),
    p.data.length ? section(2, h.reference, dataMarkdown(p, 3)) : '',
    p.notes.length ? section(2, h.notes, bullets(p.notes.filter((n) => n !== p.t.step))) : '',
  ]);
}

function renderCompact(p, profile, h, a) {
  const steps = [...p.tasks, ...p.details.map((d) => `${p.t.includeItem(d)}`)];
  const qPart = p.questions.length ? `${p.t.answerQuestions}\n${numbered(p.questions)}` : '';
  const instructions = (p.questionsFirst ? [qPart, numbered(steps)] : [numbered(steps), qPart]).filter(Boolean).join('\n\n');
  const rules = [...p.requirements, ...p.notes];
  const important = [];
  if (p.userFormats[0]) important.push(p.userFormats[0]);
  for (const r of p.requirements) if (/(지 ?마|말고|없이|빼고|금지|절대|never|don'?t|avoid|without)/i.test(r)) important.push(r);
  if (a.spec.language[0]) important.push(p.t.importantLang(a.spec.language[0]));
  if (a.spec.length[0] && !important.some((x) => x.includes(a.spec.length[0]))) important.push(a.spec.length[0]);
  return joinBlocks([
    section(3, h.role, p.role),
    section(3, h.context, bullets(p.context)),
    section(3, h.instructions, instructions),
    section(3, h.rules, numbered(rules)),
    p.data.length ? section(3, h.input, dataMarkdown(p, 4)) : '',
    section(3, h.examples, p.examples.join('\n\n')),
    section(3, h.format, bullets(p.formats)),
    important.length ? section(3, h.important, bullets([...new Set(important)].slice(0, 3))) : '',
  ]);
}

function renderGeneric(p, profile, h, a) {
  const title = p.objective ? `# ${p.objective}` : '';
  return joinBlocks([
    title,
    p.role ? `> ${p.role}` : '',
    section(2, p.tasks.length ? h.goal : h.questions, taskBody(p)),
    section(2, h.context, bullets(p.context)),
    section(2, h.requirements, bullets(p.requirements)),
    section(2, h.format, bullets(p.formats)),
    section(2, h.examples, p.examples.map((e) => `- ${e}`).join('\n')),
    p.data.length ? section(2, h.reference, dataMarkdown(p, 3)) : '',
    section(2, h.open, a.missing.length && p.notes.length ? bullets([p.notes[0]]) : ''),
    p.notes.length > (a.missing.length ? 1 : 0) ? section(2, h.notes, bullets(p.notes.slice(a.missing.length ? 1 : 0))) : '',
  ]);
}

const RENDERERS = {
  xml: renderXml,
  markdown: renderGpt,
  'markdown-lean': renderGptLean,
  'markdown-prefix': renderGemini,
  plain: renderPlain,
  search: renderSearch,
  compact: renderCompact,
  generic: renderGeneric,
};

/**
 * @returns {{ text: string, parts: object }}
 */
export function formatPrompt(analysis, profile, opts = {}) {
  const p = buildParts(analysis, profile, opts);
  const headLang = opts.outLang === 'en' ? 'en' : opts.headingLang && opts.headingLang !== 'auto' ? opts.headingLang : analysis.lang;
  const h = H[headLang] || H.ko;
  const render = RENDERERS[profile.style] || renderGeneric;
  const text = render(p, profile, h, analysis).replace(/\n{3,}/g, '\n\n').trim() + '\n';
  return { text, parts: p };
}
