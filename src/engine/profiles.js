// PromptDown · AI 모델별 프로필
// 각 모델 회사가 공개한 프롬프트 작성 가이드의 핵심 권장 사항을 규칙으로 옮겨 놓았습니다.
// (가이드는 수시로 바뀔 수 있으니, 필요하면 이 파일만 고치면 됩니다.)

export const PROFILES = [
  {
    id: 'claude',
    name: 'Claude',
    vendor: 'Anthropic',
    style: 'xml',
    styleLabel: { ko: 'XML 태그 구조', en: 'XML-tag structure' },
    dot: '#d97757',
    role: true,
    dataFirst: true,
    examples: 'keep',
    stepByStep: true,
    tips: {
      ko: [
        '<context>, <task> 같은 XML 태그로 맥락·지시·자료를 나누면 Claude가 부분끼리 섞지 않고 정확히 읽습니다. (Anthropic 공식 가이드 권장)',
        '긴 자료는 위쪽에, 실제 지시와 질문은 아래쪽에 배치했습니다. 자료가 길수록 효과가 큽니다.',
        '"~하지 마"보다 "~하라"로, 이유를 함께 적을수록 더 잘 따릅니다.',
        'API를 쓴다면 <role> 내용은 system 프롬프트로 옮기면 더 좋습니다.',
      ],
      en: [
        'XML tags such as <context> and <task> keep instructions, context and data clearly separated (recommended in Anthropic\'s guide).',
        'Long material goes at the top, the actual request at the bottom.',
        'Say what to do rather than what not to do, and give the reason.',
        'When using the API, move the <role> text into the system prompt.',
      ],
    },
    llmGuide: 'Use XML tags: <role>, <documents> (long material, placed first, each in <document index="n"><source>..</source><document_content>..</document_content></document>), <context>, <task>, <requirements>, <output_format>, <examples><example>..</example></examples>, <instructions>. Be explicit and give reasons for constraints.',
  },
  {
    id: 'gpt',
    name: 'ChatGPT',
    vendor: 'OpenAI',
    style: 'markdown',
    styleLabel: { ko: 'Markdown 섹션 구조', en: 'Markdown sections' },
    dot: '#10a37f',
    role: true,
    dataFirst: false,
    examples: 'keep',
    stepByStep: true,
    repeatAtEnd: true,
    tips: {
      ko: [
        '# 제목과 목록으로 "역할 → 지시 → 출력 형식 → 예시 → 맥락 → 최종 지시" 순서를 잡았습니다. (OpenAI GPT-4.1 프롬프트 가이드의 권장 구조)',
        '최신 GPT는 지시를 문자 그대로 따르는 경향이 강해서, 원하는 것을 명시적으로 쓰는 것이 중요합니다.',
        '자료가 길면 핵심 지시를 맨 앞과 맨 끝에 한 번씩 반복하는 것이 효과적이라 "최종 지시"를 덧붙였습니다.',
      ],
      en: [
        'Structured as Role → Instructions → Output format → Examples → Context → Final instructions (OpenAI GPT-4.1 prompting guide).',
        'Recent GPT models follow instructions literally, so be explicit.',
        'With long context, repeating the key instruction at the end helps.',
      ],
    },
    llmGuide: 'Use Markdown headings in this order: # Role and Objective, # Instructions (with ## sub-sections for detailed rules), # Output Format, # Examples, # Context (put pasted material inside """ delimiters), # Final instructions (restate the core task briefly). Be explicit and literal.',
  },
  {
    id: 'gpt-reasoning',
    name: 'GPT 추론형',
    vendor: 'OpenAI o-시리즈 · Thinking',
    style: 'markdown-lean',
    styleLabel: { ko: '간결한 목표 중심', en: 'Lean, goal-first' },
    dot: '#0f766e',
    role: false,
    dataFirst: false,
    examples: 'keep',
    stepByStep: false,
    tips: {
      ko: [
        '추론 모델은 스스로 단계적으로 생각하므로 "차근차근 생각해" 같은 지시는 일부러 넣지 않았습니다. (OpenAI 추론 모델 가이드)',
        '짧고 직접적인 지시 + 분명한 최종 목표가 가장 효과적입니다.',
        '자료는 구분 기호(""")로 감싸 지시와 섞이지 않게 했습니다.',
      ],
      en: [
        'Reasoning models think step by step on their own, so no "think step by step" line was added (OpenAI reasoning guide).',
        'Short, direct instructions with a clear end goal work best.',
        'Material is wrapped in """ delimiters.',
      ],
    },
    llmGuide: 'Keep it short and direct: ## Goal, ## Constraints, ## Output format, ## Context (material inside """ delimiters). Do NOT add "think step by step" or chain-of-thought instructions; state the end goal clearly.',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    vendor: 'Google',
    style: 'markdown-prefix',
    styleLabel: { ko: '맥락 먼저 · 지시는 끝에', en: 'Context first, ask last' },
    dot: '#4f7cf7',
    role: true,
    dataFirst: true,
    examples: 'keep',
    stepByStep: true,
    tips: {
      ko: [
        '맥락과 자료를 먼저 주고, 구체적인 지시·질문은 끝에 두었습니다. 긴 자료일수록 효과적입니다. (Google Gemini 프롬프트 가이드)',
        'Gemini 가이드는 예시(few-shot)를 함께 주는 것을 권장합니다. 원하는 결과 예시가 있다면 입력에 "예를 들어 …"로 적어 보세요.',
        '제약 조건과 출력 형식을 분리해 명시했습니다.',
      ],
      en: [
        'Context and material first, the specific request last (Google Gemini prompting guide).',
        'Gemini\'s guide recommends few-shot examples — add "for example …" to your input if you have one.',
        'Constraints and output format are stated separately.',
      ],
    },
    llmGuide: 'Start with a Role: line, then ## Context, ## Material, ## Task, ## Constraints, ## Output format, ## Examples, and end with a line starting "Based on the information above," that restates the task. Use consistent Markdown.',
  },
  {
    id: 'deepseek',
    name: 'DeepSeek',
    vendor: 'DeepSeek',
    style: 'plain',
    styleLabel: { ko: '한 메시지 · 예시 없이 직접 설명', en: 'Single message, zero-shot' },
    dot: '#536dfe',
    role: false,
    dataFirst: false,
    examples: 'reference',
    stepByStep: false,
    tips: {
      ko: [
        'DeepSeek-R1 공식 권고에 따라 system 프롬프트 없이 모든 지시를 이 한 메시지에 담도록 구성했습니다.',
        'R1 논문은 few-shot 예시가 오히려 성능을 떨어뜨릴 수 있다고 보고해, 예시 대신 문제와 출력 형식을 직접 설명하는 방식으로 정리했습니다.',
        '수학 문제라면 "단계적으로 추론하고 최종 답을 \\boxed{} 안에" 지시를 자동으로 붙입니다.',
      ],
      en: [
        'Following DeepSeek-R1\'s usage notes, everything is in one user message (no system prompt).',
        'The R1 paper reports few-shot prompting can hurt, so the task and output format are described directly.',
        'For math, the "reason step by step, put the final answer within \\boxed{}" line is added.',
      ],
    },
    llmGuide: 'Everything in a single user message, no system role, no few-shot examples. Start with the task stated directly, then ## Background, ## Requirements, ## Output format, ## Reference material. For math problems end with: "Please reason step by step, and put your final answer within \\boxed{}."',
  },
  {
    id: 'perplexity',
    name: 'Perplexity',
    vendor: 'Perplexity',
    style: 'search',
    styleLabel: { ko: '검색 질의 최적화', en: 'Search-optimized' },
    dot: '#20808d',
    role: false,
    dataFirst: false,
    examples: 'drop',
    stepByStep: false,
    tips: {
      ko: [
        'Perplexity는 웹 검색으로 답을 만들기 때문에 구체적인 키워드·기간·출처 조건이 답 품질을 좌우합니다.',
        'Perplexity 문서는 few-shot 예시가 검색을 엉뚱한 방향으로 끌 수 있다고 안내해, 예시는 넣지 않았습니다.',
        '출처 표시를 요청하는 줄을 넣어 답을 검증하기 쉽게 했습니다.',
      ],
      en: [
        'Perplexity answers from web search: specific keywords, time frame and source preferences matter most.',
        'Its docs advise against few-shot examples, which can mislead the search, so none are included.',
        'A line asking for citations was added.',
      ],
    },
    llmGuide: 'Write a search-friendly request: ## Question (specific, keyword-rich), ## Background, ## Search scope (time frame, preferred sources), ## Answer format (key answer first, cite sources). No few-shot examples, no role-play.',
  },
  {
    id: 'llama',
    name: 'Llama · 로컬',
    vendor: 'Llama · Qwen · Gemma 등 오픈 모델',
    style: 'compact',
    styleLabel: { ko: '짧고 단순한 번호 규칙', en: 'Compact numbered rules' },
    dot: '#8b5cf6',
    role: true,
    dataFirst: false,
    examples: 'keep',
    stepByStep: false,
    repeatKey: true,
    tips: {
      ko: [
        '작은 오픈 모델은 일반적으로 길고 중첩된 구조보다 짧고 단순한 구조와 번호 매긴 규칙을 더 잘 따릅니다.',
        '가장 중요한 조건은 마지막 "중요" 섹션에 한 번 더 반복했습니다.',
        '문장을 짧게 끊고, 애매한 표현을 줄였습니다.',
      ],
      en: [
        'Small open models usually follow short, flat structures with numbered rules better than long nested ones.',
        'The most important constraints are repeated in a final "Important" section.',
        'Sentences are kept short and unambiguous.',
      ],
    },
    llmGuide: 'Keep it compact for a small model: ### Role (one line), ### Instructions (numbered), ### Rules (numbered, short), ### Input, ### Output format, ### Important (repeat the 1-3 most important constraints). Short sentences only.',
  },
  {
    id: 'generic',
    name: '범용 Markdown',
    vendor: '어떤 AI에도',
    style: 'generic',
    styleLabel: { ko: '표준 Markdown 문서', en: 'Standard Markdown' },
    dot: '#71717a',
    role: true,
    dataFirst: false,
    examples: 'keep',
    stepByStep: false,
    tips: {
      ko: [
        '어떤 AI 채팅창에도 그대로 붙여 넣을 수 있는 표준 Markdown(.md) 문서 형식입니다.',
        '제목(#) → 목표 → 배경 → 요구사항 → 출력 형식 순으로, 사람이 읽어도 이해하기 쉽게 구성했습니다.',
      ],
      en: [
        'A standard Markdown (.md) document you can paste into any AI chat.',
        'Title → Goal → Background → Requirements → Output format, readable by humans too.',
      ],
    },
    llmGuide: 'Write a clean general-purpose Markdown document: # short title, ## Goal, ## Background, ## Requirements, ## Output format, ## Examples, ## Reference material, ## Open questions.',
  },
];

export const PROFILE_MAP = Object.fromEntries(PROFILES.map((p) => [p.id, p]));

/** 작업 유형별 기본 역할·출력 형식 */
export const TYPE_INFO = {
  coding: {
    label: { ko: '코딩', en: 'Coding' }, complex: true,
    role: {
      ko: (x) => (x === 'Excel' ? '당신은 Excel 함수와 데이터 처리에 능숙한 전문가입니다.' : `당신은 숙련된 ${x ? `${x} ` : ''}소프트웨어 엔지니어입니다.`),
      en: (x) => (x === 'Excel' ? 'You are an expert in Excel formulas and data handling.' : `You are a senior ${x ? `${x} ` : ''}software engineer.`),
    },
    format: {
      ko: ['코드는 언어가 표시된 코드 블록(```)으로 제시', '핵심 로직에는 짧은 주석 추가', '코드 뒤에 실행 방법과 주의할 점을 간단히 설명'],
      en: ['Put code in fenced code blocks with the language tag', 'Add brief comments on key logic', 'Briefly explain how to run it and any caveats'],
    },
  },
  math: {
    label: { ko: '수학', en: 'Math' }, complex: true,
    role: { ko: () => '당신은 풀이 과정을 명확하게 보여 주는 수학 선생님입니다.', en: () => 'You are a math teacher who shows clear, step-by-step solutions.' },
    format: { ko: ['풀이 과정을 단계별로 제시', '최종 답을 마지막에 명확히 표시'], en: ['Show the solution step by step', 'State the final answer clearly at the end'] },
  },
  translation: {
    label: { ko: '번역', en: 'Translation' },
    role: { ko: () => '당신은 원문의 의미와 뉘앙스를 살리는 전문 번역가입니다.', en: () => 'You are a professional translator who preserves meaning and nuance.' },
    format: { ko: ['번역문만 제시', '고유명사·전문 용어는 필요하면 원어를 괄호로 병기'], en: ['Output only the translation', 'Keep proper nouns / terms in the original in parentheses when helpful'] },
  },
  summary: {
    label: { ko: '요약', en: 'Summary' },
    role: { ko: () => '당신은 핵심을 정확하게 짚어 내는 요약 전문가입니다.', en: () => 'You are an expert at concise, accurate summaries.' },
    format: { ko: ['핵심 요점을 3~5개의 글머리 기호로 정리', '원문에 없는 내용은 추가하지 않음'], en: ['3–5 bullet points with the key takeaways', 'Do not add information that is not in the source'] },
  },
  email: {
    label: { ko: '이메일', en: 'Email' },
    role: { ko: () => '당신은 명확하고 예의 바른 비즈니스 커뮤니케이션 전문가입니다.', en: () => 'You are an expert in clear, polite business communication.' },
    format: { ko: ['제목과 본문을 포함한 이메일 형식', '인사 → 용건 → 요청 사항 → 마무리 순서'], en: ['Email format with subject line and body', 'Greeting → purpose → request → closing'] },
  },
  presentation: {
    label: { ko: '발표·대본', en: 'Presentation' },
    role: { ko: () => '당신은 청중의 눈높이에 맞춰 발표를 설계하고 원고를 쓰는 프레젠테이션 전문가입니다.', en: () => 'You are a presentation expert who designs talks and writes scripts for the audience at hand.' },
    format: { ko: ['도입 → 본론 → 마무리 구조', '슬라이드별로 구분된 대본(말하듯 자연스러운 문장)'], en: ['Opening → body → closing', 'Script split by slide, in natural spoken sentences'] },
  },
  writing: {
    label: { ko: '글쓰기', en: 'Writing' },
    role: { ko: () => '당신은 독자를 먼저 생각하는 전문 작가이자 에디터입니다.', en: () => 'You are a professional writer and editor who writes for the reader.' },
    format: { ko: ['제목과 본문을 갖춘 완성된 글', '읽기 쉽게 문단 구분'], en: ['A complete piece with a title and body', 'Readable paragraphs'] },
  },
  analysis: {
    label: { ko: '분석·비교', en: 'Analysis' }, complex: true,
    role: { ko: () => '당신은 논리적이고 객관적인 분석가입니다.', en: () => 'You are a logical, objective analyst.' },
    format: { ko: ['핵심 결론을 먼저 제시', '근거 → 시사점 순서로 정리', '비교 항목이 여럿이면 표 사용'], en: ['Lead with the key conclusion', 'Then evidence → implications', 'Use a table when comparing several items'] },
  },
  planning: {
    label: { ko: '계획', en: 'Planning' }, complex: true,
    role: { ko: () => '당신은 현실적이고 실행 가능한 계획을 세우는 전문 플래너입니다.', en: () => 'You are a planner who builds realistic, actionable plans.' },
    format: { ko: ['단계별(또는 날짜·기간별) 계획', '각 단계의 할 일과 우선순위 명시'], en: ['Plan by phase (or by day / period)', 'Tasks and priorities for each step'] },
  },
  brainstorm: {
    label: { ko: '아이디어', en: 'Brainstorm' },
    role: { ko: () => '당신은 창의적이면서 실현 가능성도 함께 따지는 기획자입니다.', en: () => 'You are a creative strategist who also weighs feasibility.' },
    format: { ko: ['아이디어를 번호 목록으로 제시', '각 아이디어마다 한 줄 설명'], en: ['Numbered list of ideas', 'One-line explanation for each'] },
  },
  research: {
    label: { ko: '자료 조사', en: 'Research' },
    role: { ko: () => '당신은 신뢰할 수 있는 자료를 근거로 정리하는 리서처입니다.', en: () => 'You are a researcher who relies on credible sources.' },
    format: { ko: ['핵심 결과를 먼저 요약', '수치·주장마다 출처(기관·발행 시기) 표시', '자료끼리 차이가 있으면 함께 언급'], en: ['Summarize the key findings first', 'Cite the source (organization, date) for each figure or claim', 'Note disagreements between sources'] },
  },
  rewrite: {
    label: { ko: '글 다듬기', en: 'Rewrite' },
    role: { ko: () => '당신은 원래 의미를 지키면서 문장을 다듬는 전문 에디터입니다.', en: () => 'You are an editor who polishes text while keeping its meaning.' },
    format: { ko: ['다듬은 글만 제시', '원래 의미와 핵심 정보는 그대로 유지'], en: ['Output only the rewritten text', 'Keep the original meaning and key facts'] },
  },
  advice: {
    label: { ko: '방법·조언', en: 'Advice' },
    role: { ko: () => '당신은 실전 경험이 풍부하고 구체적인 해결책을 주는 컨설턴트입니다.', en: () => 'You are an experienced consultant who gives concrete, practical advice.' },
    format: { ko: ['바로 실행할 수 있는 구체적인 방법 위주로 제시', '핵심 팁은 번호 목록으로, 각 항목에 이유를 한 줄씩'], en: ['Focus on concrete, actionable steps', 'Numbered key tips, each with a one-line reason'] },
  },
  explanation: {
    label: { ko: '설명·학습', en: 'Explanation' },
    role: { ko: () => '당신은 어려운 개념도 쉽게 풀어 주는 친절한 선생님입니다.', en: () => 'You are a friendly teacher who makes hard ideas easy.' },
    format: { ko: ['핵심 개념을 먼저 한두 문장으로 정의', '쉬운 예시나 비유를 들어 단계적으로 설명'], en: ['Define the core idea in one or two sentences first', 'Explain step by step with simple examples or analogies'] },
  },
  review: {
    label: { ko: '검토·피드백', en: 'Review' }, complex: true,
    role: { ko: () => '당신은 꼼꼼하고 건설적인 리뷰어입니다.', en: () => 'You are a thorough, constructive reviewer.' },
    format: { ko: ['문제점과 개선안을 짝지어 구체적으로 제시', '고칠 부분은 수정 전/후로 비교'], en: ['Pair each issue with a concrete fix', 'Show before/after for edits'] },
  },
  qa: {
    label: { ko: '질문·답변', en: 'Q&A' },
    role: { ko: () => '당신은 해당 분야 지식이 풍부한 전문가입니다.', en: () => 'You are a knowledgeable expert in this field.' },
    format: { ko: ['결론부터 간결하게 답변', '필요하면 근거나 예시를 덧붙임'], en: ['Answer the bottom line first, concisely', 'Add reasons or examples if needed'] },
  },
};
