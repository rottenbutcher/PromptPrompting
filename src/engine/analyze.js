// PromptDown · 분석기
// 막 쓴 글을 문장 단위로 쪼개고, 각 문장이 "작업 / 배경 / 제약 / 형식 / 질문 …" 중 무엇인지 규칙으로 분류합니다.

import { extractBlocks, normalizePunctuation, removeFillers, polish, toTitle, detectLang, tidySpaces, BULLET_RE } from './text.js';

/* ------------------------------------------------------------------ */
/* 패턴                                                                */
/* ------------------------------------------------------------------ */

export const RE = {
  request: /(\bpl[sz]\b|줘|주세요|주고(?![가-힣])|주시고(?![가-힣])|주라|줄래|줄 수 있|주실|주시겠|해 ?봐|봐 ?줘|부탁|바래|바랍니다|하세요|해라|하시오|할 것$|원해|원합니다|필요해|필요합니다|please|can you|could you|would you|i need|i'd like|help me)/i,
  taskVerb: /(작성|봐 ?(?:줘|주세요|줄래)|확인해|점검해|출제|조언|도와|말해 ?(?:줘|주세요)|짚어|던져 ?(?:줘|주세요)|(?:을|를|좀|개|가지|만)\s?내 ?(?:줘|주세요)|좁혀|정해 ?(?:줘|주세요)|잡아 ?(?:줘|주세요)|들어 ?(?:줘|주세요)|세워 ?(?:줘|주세요)|제시해|소개해|나열해|구성해|써|쓰|(?<![날진가공타괴])짜(?![리증])|만들|구해|구하|유도|설계|해석|증명|각색|피드백|이어서 써|생성|그려|코딩|구현|개발|설명|알려|가르쳐|정리|요약|번역|분석|추천|비교|고쳐|수정|검토|리뷰|첨삭|교정|다듬|변환|바꿔|계획|기획|찾아|조사|제안|평가|계산|풀어|답해|답변|뽑아|골라|지어|브레인스토밍|예측|진단|해결|디버그|디버깅|최적화|리팩터|^\s*(?:write|create|make|build|explain|summari[sz]e|translate|analy[sz]e|recommend|compare|fix|review|generate|draft|design|plan|list|find|solve|answer|implement|debug|refactor|optimi[sz]e|give|tell|show|help|email|brainstorm|suggest|outline|proofread|rewrite|rephrase|paraphrase|describe|define|calculate|compute|convert|check|critique|edit|simplify|shorten|estimate|derive|prove|interpret|prepare|propose|come up with|turn|quiz|teach|walk me through|break down|sum up|polish|correct|identify|outline|name|pick|rank|rate|grade|evaluate|assess|diagnose|predict|simulate|plot|draw|code|script|format|clean up|tidy up|organi[sz]e|categori[sz]e|classify|extract|structure)\b|\b(?:write|create|make|build|explain|summari[sz]e|translate|analy[sz]e|recommend|compare|fix|review|generate|draft|design|plan|implement|debug|refactor)\b)/i,
  weakVerb: /(정리|보여|만들|작성|써|출력|남겨|넣어|빼|붙여|달아|해 주|해줘|맞춰|format|show|use|keep|make it)/i,
  formatAdv: /((?:두괄식|미괄식|서술식|문답식|대화체|구어체|문어체|표|테이블|리스트|목록|불릿|글머리|번호|json|csv|yaml|마크다운|markdown|html|코드 ?블록|개조식|erd|다이어그램)\s?(?:으로|로|형식|형태)|기준으로 표$|단계별로|번호 ?매겨|\bas a (?:table|list)\b|\bin (?:a )?(?:table|bullet|markdown|json)\b)/i,
  format: /(표로|표 ?형식|표 ?형태|테이블로|테이블 ?형식|테이블 ?형태|목록|리스트|불릿|글머리|번호 ?매겨|번호로|단계별|개조식|json|csv|yaml|마크다운|markdown|코드 ?블록|html로|형식으로|형태로|양식|템플릿|포맷|\btable\b|bullet|numbered|step[- ]by[- ]step|\bformat\b)/i,
  length: /(\d+\s*(?:자|글자|단어|줄|문장|문단|단락|페이지|쪽|장|분|초|연|행|구|절)(?![가-힣])|\d+\s*(?:자|글자|단어|줄|문장|문단|단락|페이지|쪽|장|분|초)\s*(?:이내|이하|이상|내외|정도|안팎|미만|분량)|\d+\s*(?:words?|sentences?|lines?|paragraphs?|pages?|characters?|chars?|minutes?)\b|짧게|짧고|짧은|길게|길지|간단히|간단하게|간략|간결|자세히|자세하게|상세|분량|길이(?!\s?\d)|한 ?줄로|한 ?문장으로|핵심만|\bbrief\b|\bshort\b|concise|detailed|in detail)/i,
  count: /((?:\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?:개|가지|명|곳|종류)(?=만|씩|정도|까지|쯤|이내|이상|로|를|$|[^가-힣])|\b\d+\s*(?:items?|ideas?|options?|examples?|stanzas?)\b)/i,
  tone: /(말투|톤|어조|문체|느낌으로|느낌$|스타일로|감정적|분위기|딱딱|친근|부드럽|정중|공손|격식|캐주얼|유머|재밌|재미있|재치|진지|전문적|감성|감동|웃기|웃긴|담담|잔잔|서정|희망적|밝게|어둡게|무겁지|가볍게|뻔하지|따뜻|차분|자신감|유쾌|발랄|존댓말|반말|해요체|합니다체|\btone\b|casual|formal|friendly|professional|humorous|witty)/i,
  langOut: /((?:영어|한국어|한글|일본어|중국어|스페인어|프랑스어|독일어|베트남어|러시아어)(?:로|으로)(?![가-힣])|\bin (?:english|korean|japanese|chinese|spanish|french|german)\b)/i,
  negative: /(하지 ?마|하지 ?말|지 ?마(?![가-힣])|지 ?말고|말아 ?줘|말아 ?주세요|지 ?않게|지 ?않도록|없이|빼고|빼 ?줘|제외|금지|절대|안 ?돼|안 ?되게|피해|피하고|삼가|don'?t|do not|never|avoid|without)/i,
  audience: /([가-힣]+(?:이|가|들이|께서)\s(?:읽을|볼|들을|보실|읽으실)\s?(?:거|것|예정|글|자료)|대상은|대상:|대상으로|청중|(?<!구)독자|읽는 사람|듣는 사람|타깃|타겟|눈높이|이해할 수 있게|이해하기 쉽게|알아들을 수|for beginners|\baudience\b|target reader)/i,
  audienceNoun: /(초보자?|입문자|비전공자|전문가|초등학생|중학생|고등학생|대학생|직장인|임원진?|상사|팀장님?|고객|교수님?|아이|어린이|학부모|신입(?:사원)?|시니어|어르신|외국인|개발자|디자이너|마케터)(?:들)?(?:\s?(?:눈높이|수준(?:으로|에서|에 맞)|대상)|도|용|에게|한테|을 위한|를 위한|을 위해|를 위해|수준)/,
  goal: /(위해서?|위한|하려고|하려는|려고 해|려고 함|려고 합니다|려고요|려 합니다|으려고|싶어서|하고 싶|싶은데|싶어$|싶습니다|목적은|목표는|용도는|에 쓸|에 쓰려고|에 올릴|에 올리려고|에 사용할|할 수 있게|\bin order to\b|\bso that\b|\bmy goal\b|\bthe goal\b|\bpurpose\b)/i,
  example: /^(예를 ?들어|예를 ?들면|예컨대|예시로|예시는|예\)|ex\)|e\.g\.|for example|for instance)|(이런 ?식으로|처럼 써|같은 느낌으로|같은 스타일로)/i,
  question: /(뭐야|뭐예요|뭔가요|뭔지|뭘까|무엇인가|어떻게|어떤|어떡|왜|언제|어디|누구|누가|몇|얼마|무슨|어느|(?:^|\s)뭐(?=\s|가|를|라|임|지|냐|$)|(?:^|\s)뭘(?=\s)|(?:^|\s)뭔(?=\s)|인가요|일까(?!지)|할까|될까|나요$|까요$|을까$|냐$|맞아$|맞나요|가능해|가능한가요|^\s*(?:what|how|why|when|where|who|which|is there|are there|can i|should i|do i|does|is it)\b)/i,
  context: /^(저는|제가|저희|우리|현재|지금|요즘|최근|원래|사실|I am|I'm|we are|we're|currently|my |our )|(입니다|이에요|예요|습니다|있어요|해요|했어요|이다|였다|했다|한다|있다|없다|중이다|상황)\.?$/i,
  role: /^(너는|넌|당신은|you are|act as)\s|(전문가처럼|역할을 (?:해|맡아)|처럼 행동|입장에서|빙의(?:해|해서|한|하고)\s)/i,
};

const LABELS = [
  [/^(역할|role)\s*[:：]\s*/i, 'role'],
  [/^(목표|목적|goal|objective|purpose)\s*[:：]\s*/i, 'goal'],
  [/^(배경|상황|맥락|context|background)\s*[:：]\s*/i, 'context'],
  [/^(작업|요청|할 ?일|task|request)\s*[:：]\s*/i, 'task'],
  [/^(조건|제약|제약 ?조건|요구 ?사항|규칙|constraints?|requirements?|rules?)\s*[:：]\s*/i, 'constraint'],
  [/^(형식|출력|출력 ?형식|포맷|format|output)\s*[:：]\s*/i, 'format'],
  [/^(대상|독자|청중|audience)\s*[:：]\s*/i, 'audience'],
  [/^(톤|말투|어조|문체|tone)\s*[:：]\s*/i, 'constraint'],
  [/^(분량|길이|length)\s*[:：]\s*/i, 'constraint'],
  [/^(예시|예|example)\s*[:：]\s*/i, 'example'],
  [/^(질문|question)\s*[:：]\s*/i, 'question'],
];

/* ------------------------------------------------------------------ */
/* 작업 유형                                                            */
/* ------------------------------------------------------------------ */

export const TYPE_RULES = [
  ['coding', /(matlab|아두이노|arduino|erd|스키마|db 설계|펌웨어|임베디드|plc|verilog|vhdl|코드|코딩|프로그램|프로그래밍|함수|스크립트|버그|에러|오류|디버그|디버깅|api|sql|쿼리|파이썬|python|자바스크립트|javascript|typescript|타입스크립트|react|리액트|vue|node\.?js|html|css|알고리즘|클래스|컴파일|빌드|배포|깃허브|git|정규식|regex|데이터베이스|백엔드|프론트엔드|크롤링|크롤러|매크로|엑셀 함수|vba|\bcode\b|function|\bbug\b|compile)/gi],
  ['math', /(수학 ?문제|수학적|방정식|미분|적분|확률 문제|증명|계산해|계산하|구해|구하는|구하기|공식 ?유도|유도해|산출|몇\s?(?:옴|Ω|A|V|W|kW|와트|암페어|N|kN|Pa)(?![a-z])|굽힘 ?모멘트|효율도|레이놀즈 수|문제 ?풀이|풀이 ?과정|기하|행렬|\bcalculate\b|\bformula\b|[a-z]\^\d|\d\s?[a-z]\s?[+\-=]|=\s?0(?!\d)|\bmath\b|equation|integral|derivative|\bproof\b|\bsolve for\b)/gi],
  ['translation', /(번역|영작|의역|직역|translate|translation)/gi],
  ['summary', /(회의록|미팅 ?노트|meeting notes|\bminutes\b|요약|줄여 ?줘|줄여 ?주세요|핵심만|간추려|summary|summari[sz]e|tl;?dr)/gi],
  ['email', /(이메일|메일|email|e-mail|답장|회신)/gi],
  ['presentation', /(발표|ppt|프레젠테이션|대본|스피치|슬라이드|연설|presentation|slides?|speech)/gi],
  ['rewrite', /(문체로|톤으로|말투로 바꿔|바꿔 ?줘|바꿔 ?주세요|다듬어|윤문|고쳐 ?써|다시 ?써|rewrite|rephrase|paraphrase|reword)/gi],
  ['review', /(검토|피드백|첨삭|교정|맞춤법|퇴고|코드 ?리뷰|평가해|review|proofread|feedback|critique)/gi],
  ['research', /(찾아 ?줘|찾아 ?주세요|조사해|리서치|최신 자료|자료 찾|출처|통계 자료|근거 자료|\bresearch\b|find (?:me )?(?:sources|data|studies))/gi],
  ['analysis', /(분석|비교|장단점|원인|트렌드|추세|통계|인사이트|시장 ?조사|swot|중에 ?(?:뭐가|어느|어떤|뭘)|중 어느 쪽|뭐가 (?:더 )?나|어느 (?:쪽|게) (?:더 )?(?:나|좋)|\bvs\.?\b|analy[sz]e|analysis|compare|comparison|pros and cons)/gi],
  ['planning', /(계획|플랜|일정|로드맵|스케줄|전략|커리큘럼|루틴|여행 ?코스|식단|코스로|\bplan\b|roadmap|schedule|strategy|itinerary|meal plan)/gi],
  ['brainstorm', /(\bnames? for\b|\bname ideas\b|아이디어|브레인스토밍|추천|제안|이름 ?지어|이름 ?추천|네이밍|슬로건|\bideas?\b|brainstorm|suggest|recommend|naming)/gi],
  ['advice', /(방법 ?(?:있을까|없을까|있나|있어|없나)|가르치는 방법|는 ?법|방법|노하우|팁|조언|고민|어떻게 하면|어떻게 해야|어떻게 [가-힣 ]{0,12}(?:좋을까|나을까)|비율|어떡해|어떡하|모르겠|해결 ?방법|how (?:to|can i|should i)|advice|\btips?\b)/gi],
  ['writing', /(작성|써 ?줘|써 ?주세요|\bwrite\b)/gi, 0.4],
  ['writing', /(시조|시 ?한 ?편|시를|동시|단편|수필|축사|건배사|편지|독후감|플롯|시나리오|메시지 (?:작성|써)|카톡으로 보낼|lyrics|stanzas?|글을|글 |글$|자기소개서|자기소개|이력서|세계관|캐릭터 설정|cover letter|resume|\bletter\b|블로그|에세이|자소서|자기소개서|기사|소설|가사|카피|문구|게시물|포스팅|보고서|리포트|후기|캡션|원고|소개글|공지|essay|blog|article|story|poem|\bcopy\b|\bpost\b|report)/gi],
  ['explanation', /(알려 ?줘|알려 ?주세요)/gi, 0.4],
  ['explanation', /(설명|이해가|뭐야|무엇|원리|개념|가르쳐|공부|배우|차이가|차이점|차이(?=\s|$)|무슨 ?의미|무슨 ?뜻|의미야|상징|해석해|해석$|explain|what is|how does|teach)/gi],
];

const CODE_LANGS = [
  [/(python|파이썬)/i, 'Python'], [/(typescript|타입스크립트)/i, 'TypeScript'], [/(javascript|자바스크립트|node\.?js|\bjs\b)/i, 'JavaScript'],
  [/(react|리액트)/i, 'React'], [/(\bjava\b|자바(?!스크립트))/i, 'Java'], [/(c\+\+|씨쁠쁠)/i, 'C++'], [/(c#|씨샵)/i, 'C#'],
  [/(\bgo\b|golang|고랭)/i, 'Go'], [/(\brust\b|러스트)/i, 'Rust'], [/(kotlin|코틀린)/i, 'Kotlin'], [/(swift|스위프트)/i, 'Swift'],
  [/(\bsql\b|쿼리|my ?sql|postgres(?:ql)?|sqlite|mariadb|oracle db)/i, 'SQL'], [/(matlab|매트랩)/i, 'MATLAB'], [/(arduino|아두이노)/i, 'Arduino (C/C++)'], [/(stm32|\bHAL\b|HAL_|펌웨어|firmware|esp32|\bavr\b|cubemx|cubeide|임베디드|\bRTOS\b)/i, 'C (임베디드)'], [/(\bgit\b|깃허브|github)/i, 'Git'], [/(\bvba\b|엑셀 ?매크로)/i, 'Excel VBA'], [/(엑셀|excel|스프레드시트|구글 ?시트|google sheets)/i, 'Excel'], [/(\bhtml\b|\bcss\b)/i, 'HTML/CSS'], [/(\bphp\b)/i, 'PHP'],
];

/* ------------------------------------------------------------------ */
/* 문장 쪼개기                                                          */
/* ------------------------------------------------------------------ */

const CONNECTIVE_RE = /(^|\s)(그리고요?|그니까|그러니까|근데|그런데|그러고|글구|또한|아 ?참|참고로|(?<![이가을를은는도에]\s)추가로|게다가|덧붙여서?(?!\s?(?:주|줘|줄|달))|아 맞다|그 ?외에도?|and also|also,?|plus|additionally|btw)(?=[\s,]|$),?/gi;
// 영어: 쉼표 뒤에 지시·조건이 이어지면 쪼갬 ("…, keep it under 300 words")
const EN_COMMA_SPLIT_RE = /,\s+(?=(?:keep|make|use|avoid|don'?t|do not|no|include|add|write|be|please|limit|focus|mention|start|end|format|in|under|less than|around|about|but|show|give|explain|provide|derive|list|compare|tell)\b|[a-z ]{0,30}\d)/gi;
const REQUEST_END_SPLIT_RE = /(줘|주세요|줄래요?|해 ?봐|부탁해요?|부탁드려요|부탁드립니다|바래요?|바랍니다|해라|하세요|해 ?주고|주시고|줘 ?가지고)([.!?]*)\s+(?=\S)/g;
const BG_SPLIT_RE = /(는데|인데|은데|던데|한데|거든)([,.]?)\s+(?!(?:있으면|없으면|있는지|없는지|있나|있어|없어|없이)(?:\s|$))(?!\S+(?:\s\S+)?(?:게|하게|히|스럽게)[.!]?$)(?!(?:이게 |그게 |그거 |이거 )?(?:맞는지|맞나|맞아|맞냐|맞죠|맞지|진짜야|사실이야|정말이야)(?:\s|\?|$))(?!(?:그|이)\s?(?:근거|이유|내용|부분|말|얘기|차이|방법|원인|것|게|걸|건|거)(?:[가-힣]{0,2})\s)(?=\S)/g;
// "느린데", "큰데" 처럼 받침 ㄴ + 데
const BG_N_SPLIT_RE = /([가-힣])데([,.]?)\s+(?!(?:있으면|없으면|있는지|없는지|있나|있어|없어|없이)(?:\s|$))(?!\S+(?:\s\S+)?(?:게|하게|히|스럽게)[.!]?$)(?!(?:이게 |그게 |그거 |이거 )?(?:맞는지|맞나|맞아|맞냐|맞죠|맞지|진짜야|사실이야|정말이야)(?:\s|\?|$))(?!(?:그|이)\s?(?:근거|이유|내용|부분|말|얘기|차이|방법|원인|것|게|걸|건|거)(?:[가-힣]{0,2})\s)(?=\S)/g;
const NOMINAL_END = '마심|드심|먹음|좋아함|싫어함|원함|필요함|많음|적음|큼|작음|높음|낮음|느림|빠름|심함|좋음|나쁨|같음|됨|안 ?됨|모름|않음|못함|싶음|어려움|쉬움';
const CLAUSE_SPLIT_RE = new RegExp(`(이고|이며|있고|없고|했고|였고|이구|필요하고|원하고|있음|없음|했음|였음|${NOMINAL_END}|[0-9a-zA-Z가-힣](?<!프레|게|타|네|모|라|채|책|레|크|스|드|블|체|싸|리|팀|홈)임)([,.]?)\\s+(?=\\S)`, 'g');
// 물음표·마침표 없이 끝난 문장: "안먹어요 어떻게…", "좋을까 카톡으로…", "70%야 과적합…"
const SENT_END_SPLIT_RE = /((?<!필|중|수|주|강|소|동|개|조|사)요|니다|짜리야|짜리임|짜리고|잖아|거든요|할까|될까|좋을까|나을까|볼까|갈까|먹을까|살까|쓸까|있을까|없을까|괜찮을까|어때|뭐야|거야|의미야|뜻이야|야 ?하나|야 ?되나|어떡해|어떡하지|모르겠어|모르겠음|모르겠다|궁금해|궁금함|(?<=[0-9%A-Za-z)])(?:이야|야)|(?<=\d[가-힣A-Za-z%]{0,3})래)([,.]?)\s+(?=\S)/g;
// "이 코드 돌리면 이상한 글자만 나와 왜그래" → 끝의 짧은 질문 떼기
const TAIL_Q_SPLIT_RE = /([아어와요다음함해돼나져겨워뜸남됨짐옴감])\s+(?=(?:왜|어떡해|어떻게 해)\S*(?:\s\S+)?\??$)/;
// "반어법이 뭔지도 같이 시험 공부중이야"
const ALSO_SPLIT_RE = /((?:도|랑|과|와)\s?(?:같이|함께))\s+(?!\S*(?:해|줘|주세요|알려|설명|써|작성|정리|보여|해석|번역|요약|비교|분석|추천|구해|계산))(?=\S)/g;
// 이유절: "아빠가 무릎이 안좋으셔서 많이 안걷는 코스로 일정 짜줘"
const REASON_RE = /^(.*?[가-힣](?:이|가|은|는)\s(?:[^\s]+\s){0,4}?[가-힣]*(?:아서|어서|여서|해서|와서|워서|셔서|봐서|줘서|돼서|가서|써서|나서|커서|빠서|파서|려서|쳐서|져서|라서))\s+(\S.*)$/;
// 문장 안의 짧은 설정 묶음: "배경은 2150년 화성 주인공은 …", "주제는 할머니 손맛 담담한 문체로"
const TOPIC_SPLIT_RE = /(?<!전체|총|참석|예상|최대|최소|참가|모집|필요|연간|월간|주간|올해|내년|이번|인당|전체적인|남은|현재|실제|평균|한 달|하루)\s+(?=(?:배경|주인공|장르|시점|결말|주제|등장인물|예산|기간|인원|장소|용도|조건|분량)(?:은|는)\s)/g;
const TAIL_MOD_SPLIT_RE = /(?<!같은|처럼|같이|이런|그런|저런)\s+(?=(?:(?!수\s)\S+\s(?:있게|없게|되게|나게)|[가-힣]+(?:한|운|은|는)\s(?:문체|말투|톤|어조|스타일|느낌)(?:로|으로))$)/;
// 혼자서는 뜻이 없는 꼬리: "주세요.", "됩니다.", "설명해 주세요", "싶고"
const ORPHAN_RE = /^(?:(?:좀|꼭|같이|함께|따로|한번|다시)\s)?(?:(?:[가-힣]{1,3}해|써|적어|알려|말해|봐|만들어|달아|넣어|골라|뽑아|짜|풀어|고쳐|들어|내|잡아)\s?)?(?:줘|주세요|주시고|주고|주시면 (?:좋겠|감사)[가-힣]*|주면 (?:좋겠|돼)[가-힣]*|주시기 바랍니다|부탁[가-힣]*|됩니다|합니다|싶고|싶어요?|싶습니다)[.!]?$/;
const FEEL_SPLIT_RE = /(느낌|분위기)\s+(?!(?:유지|있|살|나|좋|맞|그대로|처럼|으로|로|있게|띄|깨|파악|전환|메이커|반전|조성|잡|안|없|덜|잘|못|물씬|확)\S*)(?=\S)/g;
const PARAM_SPLIT_RE = /(코드|함수|스크립트|프로그램|그래프|시뮬레이션|구하는 법|구하는 방법|계산하는 법|계산법|공식)\s+(?=[가-힣A-Za-z]+\s?[0-9])/g;
const COMPARE_SPLIT_RE = /\s+(?=[가-힣A-Za-z0-9]+(?:이랑|랑|하고|과|와)\s[가-힣A-Za-z0-9]+\s?중에?\s)/g;
const CHAIN_SPLIT_RE = /((?:수준|기준|형태|형식|위주|중심|방식)(?:으로|로)|\d+\s?(?:자|글자|단어|줄|분|페이지|쪽)(?:\s?(?:이내|이하|내외|정도|미만|분량))?)\s+(?!(?:이내|이하|내외|정도|미만|분량|이상|안팎|안에|안으로|내로|내에|만에)(?:로|으로|에|의|여야|이어야)?요?(?:\s|$|[.,]))(?=\S)/g;
const COMMA_SPLIT_RE = /(로|게|고|음|임|함|(?<!필|중|수|주|강|소|동|개|조|사|가|민)요|다|서|며|면|데|도록)\s*,\s+(?=\S)/g;

const hasNieun = (ch) => {
  const c = ch.charCodeAt(0) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 === 4; // 받침 ㄴ
};

// 구두점 없이 이어 쓴 말: "…모임이 있어 근데…", "…처음이야 플라스크는…" 처럼 반말로 끝난 자리에서 쪼갬
const NOT_NEW_CLAUSE = '(?!(?:보이|보여|보일|보임|봐|볼|본|하[는고지며면]|줘|주[세시고면]|져|질|진|야\\s|요(?:\\s|$)|라고|[?,.!]))';
const INFORMAL_END_RE = new RegExp(`([가-힣])(어|아)\\s+${NOT_NEW_CLAUSE}(?=\\S)`, 'g');
const INFORMAL_WORD_RE = new RegExp(`(없어|싶어|같아|거든|잖아|더라|더라고|이야|거야|몰라|(?:하|으|이|계|주)셔|(?:중요|필요|불편|궁금|가능|불가능|복잡|간단|부족|충분|답답|막막|애매|급|심각|유명|다양|비슷|이상|깔끔|편)해|(?:야|면|도)\\s?(?:안\\s?)?(?:돼|해)|힘들어|어려워|쉬워|많아|적어|느려|빨라|비싸)\\s+${NOT_NEW_CLAUSE}(?=\\S)`, 'g');
// "…50대 남자야 이름은…" : 명사+야 뒤에 새 주제(…은/는/이/가)나 이어 주는 말이 올 때
const COPULA_YA_RE = /([가-힣A-Za-z0-9]{2,})야\s+(?=(?:[가-힣A-Za-z0-9]+(?:은|는|이|가)|일단|우선|먼저|지금|현재|요즘|원래|아직)\s)/g;
const VERB_YA = /(해|돼|되|어|아|여|와|워|봐|가|써|줘|져|서|켜|나|사|자|타|내|세|춰|꿔|려|라|겨|쳐|혀|펴|이)$/;
const jongOf = (ch) => { const c = ch.charCodeAt(0) - 0xac00; return c >= 0 && c < 11172 ? c % 28 : -1; };

function splitRunOn(p) {
  p = p.replace(INFORMAL_END_RE, (m, ch, e) => (jongOf(ch) === 20 && e === '어' ? `${ch}${e}\u0001` : m)); // 했어·있어·남았어·좋겠어 …
  p = p.replace(INFORMAL_WORD_RE, '$1\u0001');
  p = p.replace(COPULA_YA_RE, (m, w) => (VERB_YA.test(w) ? m : `${w}야\u0001`));
  p = p.replace(/((?:들어가|있어|포함돼|포함되어|나와|담겨|넣어)야\s?(?:하고|되고|하며))\s+(?=\S)/g, '$1\u0001');
  // "…좋겠고 한 달에…", "…뽑을 수 있게 서버 비용은…", "…만원 이하로 학기 시작이…"
  p = p.replace(/(좋겠고|좋겠는데|좋겠어|좋겠음)\s+(?=\S)/g, '$1\u0001');
  p = p.replace(/([가-힣](?:고|서|게))\s+(?=(?:마지막에는?|마지막으로|끝에는?|맨 끝에|맨 앞에|처음에는?|도입부에는?|서론에는?|결론에는?)\s)/g, '$1\u0001');
  p = p.replace(/((?:수 있게|수 있도록|않게|않도록|없게|없도록))\s+(?=(?:\S+\s){0,1}[가-힣A-Za-z0-9]+(?:은|는)\s)/g, '$1\u0001');
  p = p.replace(/((?:원|명|개|분|시간|일|주|개월|자|쪽|장)\s?(?:이하로|이내로|이상으로|안으로))\s+(?=(?:\S+\s){0,1}[가-힣A-Za-z0-9]+(?:은|는|이|가)\s)/g, '$1\u0001');
  return p;
}

function splitSegments(text) {
  // "유의한거야 아닌거야", "되는거야 안되는거야" → 한 질문으로 묶음(\u2060: 나누지 않는 자리 표시)
  text = text.replace(/([가-힣]+\s?(?:거|건)야)\s+((?:아닌|안\s?[가-힣]{1,4})\s?(?:거|건)야|아니야)(?![가-힣])\??/g, '$1\u2060$2?');
  text = text.replace(/((?:^|\s)(?:뭐가|뭐|뭔|무슨|어떤 ?게|어디가|누가)\s[가-힣]{1,6}(?<![어아해여워와봐줘쳐켜져려써커])(?:이야|야|임|일까))\s+(?=\S)/g, '$1\n');
  const segs = [];
  let carryLabel = null;
  const lines = text.split('\n');
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) { carryLabel = null; continue; }
    if (/^\[\[BLOCK\d+\]\]$/.test(line)) continue;

    // "조건:" 처럼 제목만 있는 줄 → 아래 글머리 줄에 분류를 물려줌
    let label = null;
    let body = line;
    for (const [re, cat] of LABELS) {
      if (re.test(body)) { label = cat; body = body.replace(re, ''); break; }
    }
    if (label && !body.trim()) { carryLabel = label; continue; }
    const isBullet = BULLET_RE.test(line);
    if (!label && isBullet && carryLabel) label = carryLabel;
    if (!isBullet && !label) carryLabel = null;
    body = body.replace(BULLET_RE, '');

    // 문장부호 기준
    body = body.replace(/\([^()\n]{1,80}\)/g, (m) => m.replace(/,/g, '\u2063').replace(/ /g, '\u2064'));
    const sentences = body.replace(/\b(dr|mr|mrs|ms|prof|vs|etc|e\.g|i\.e|no|st|approx|fig|eq|inc|ltd|jr|sr)\.\s+(?=\S)/gi, '$1.\u2061').split(/(?<=[.!?])\s+/).map((x) => x.replace(/\u2061/g, ' '));
    for (const sentence of sentences) {
      // 접속사 기준
      const marked = sentence.replace(/([가까나]요|[가까냐]),\s?(아니면|혹은|또는)\s(?=[^?]{2,40}\?)/g, '$1\u2060$2\u2060').replace(CONNECTIVE_RE, (_m, pre, conn) => `${pre}\u0001${conn.replace(/,$/, '').trim()}\u0002`);
      const pieces = marked.split('\u0001');
      for (const piece of pieces) {
        let conn = null;
        let p = piece;
        const m = p.match(/^([^\u0002]*)\u0002/);
        if (m) { conn = m[1]; p = p.slice(m[0].length); }
        // 요청 어미 뒤에 말이 이어지면 쪼갬
        p = p.replace(REQUEST_END_SPLIT_RE, '$1$2\u0001');
        // "~는데" 배경절 쪼갬
        p = p.replace(BG_SPLIT_RE, '$1$2\u0003\u0001');
        p = p.replace(BG_N_SPLIT_RE, (m, ch, punct) => (hasNieun(ch) ? `${ch}데${punct}\u0003\u0001` : m));
        p = p.replace(SENT_END_SPLIT_RE, '$1$2\u0001');
        // "…안 뗐음 반품비는…": 과거·상태를 말하는 "-ㅆ음/없음" 뒤에서 문장이 끝남
        p = p.replace(/([가-힣])음\s+(?=\S)/g, (m, ch) => ([18, 20].includes((ch.charCodeAt(0) - 0xac00) % 28) ? `${ch}음\u0001` : m));
        p = p.replace(/([가-힣](?:(?<!포|명|서|편|관|납|군|결|위|보|상|도|취|지|승|신)함|(?<!포)됨|걸림|밀림|떠밀림|바뀜|생김|모름|없긴 함))\s+(?=\S+\s\S)/g, '$1\u0001');
        p = p.replace(/((?:없|있|하)긴 함)\s+(?=\S)/g, '$1\u0001');
        // "…너무 넓대 스튜어트 홀…", "…502 떠 백엔드는…"
        p = p.replace(/((?:넓|좁|많|길|짧|없|있|높|낮|어렵|쉽|좋|싫|았|었|했|였|겠)(?:대|대요))\s+(?=\S+\s\S)/g, '$1\u0001');
        p = p.replace(/([가-힣]는대요?)\s+(?=\S+\s\S)/g, '$1\u0001');
        p = p.replace(/((?:은|는|도|면)\s안\s?돼)\s+(?=[가-힣A-Za-z]+\s\S)/g, '$1\u0001');
        p = p.replace(/((?:에러|오류|\d{3})(?:가|이)?\s?(?:떠|뜸|뜬다|떴어|떴음))\s+(?=\S+\s\S)/g, '$1\u0001');
        p = splitRunOn(p);
        p = p.replace(CLAUSE_SPLIT_RE, '$1$2\u0001');
        p = p.replace(ALSO_SPLIT_RE, '$1\u0001');
        p = p.replace(COMMA_SPLIT_RE, '$1\u0001');
        if (!/[가-힣]/.test(p)) p = p.replace(EN_COMMA_SPLIT_RE, '\u0001');
        p = p.replace(TOPIC_SPLIT_RE, '\u0001');
        p = p.replace(PARAM_SPLIT_RE, '$1\u0001');
        p = p.replace(/(방법|법|이유|원인|차이|과정|순서)\s+(?=(?:\S+\s){0,2}(?:예시|예제|코드|예문|그림|출처|사례)(?:도|까지|랑 ?같이|도 ?같이)$)/, '$1\u0001');
        p = p.replace(COMPARE_SPLIT_RE, (m, off, str) => (str.slice(0, off).trim().split(/\s+/).length >= 2 ? '\u0001' : m));
        // "저녁 뭐 해먹지 20분 안에…" → 의문사가 앞에 있는 "~지" 뒤에서 쪼갬
        p = p.replace(/([가-힣]+지)\s+(?!(?:않|말|마|못|만|도|는|를))(?=\S)/g, (m, w, off, str) => {
          const before = str.slice(0, off);
          return /(뭐|뭘|무엇|어떻게|언제|어디|누구|몇|무슨|어느)/.test(before.split('\u0001').pop()) && !/(는지|인지|은지|을지|할지|될지|던지|건지|한지|운지|런지|쁜지|은건지|는건지)$/.test(w) ? `${w}\u0001` : m;
        });
        const sentStart = segs.length;
        for (let part of p.split('\u0001')) {
          const bg = part.includes('\u0003');
          part = part.replace(/\u0003/g, '').trim();
          // "뭐 살지 ‖ 고민인데", "뭐 볼지 ‖ 모르겠어" — 질문을 감싸던 말만 남은 조각은 버림
          if (segs.length > sentStart || /\u0001/.test(p)) part = part.replace(/^(?:고민(?:이야|인데|이에요|입니다|임|중이야|중인데|중)|모르겠(?:어요|어|음|습니다|다|네|는데)|궁금(?:해요|해|함|합니다|한데))[.!,]?(?:\s+|$)/, '').trim();
          if (!part) continue;
          // 이유절 떼기 (뒤에 요청·질문이 이어질 때만)
          const rm = part.match(REASON_RE);
          const sub = [];
          if (rm && (RE.request.test(rm[2]) || RE.taskVerb.test(rm[2]) || /\?$/.test(rm[2])) && !ORPHAN_RE.test(rm[2]) && !/(왜|어떻게|뭐가|뭘|무엇|언제|어디|누가|얼마나|몇)\s/.test(rm[1])) sub.push({ t: rm[1], reason: true }, { t: rm[2] });
          else sub.push({ t: part });
          for (const x of sub) {
            let pieces = [x.t];
            const tq = x.t.match(TAIL_Q_SPLIT_RE);
            if (tq && x.t.split(/\s+/).length >= 3) pieces = [x.t.slice(0, tq.index + 1), x.t.slice(tq.index + tq[0].length)];
            pieces = pieces.flatMap((y) => y.replace(FEEL_SPLIT_RE, '$1\u0001').replace(TAIL_MOD_SPLIT_RE, '\u0001').split('\u0001'));
            for (const y of pieces) {
              const piece = y.trim();
              if (!piece) continue;
              segs.push({ raw: piece.replace(/\u2063/g, ',').replace(/\u2064/g, ' '), conn, bg: x.reason ? false : bg, reason: !!x.reason, label, bullet: isBullet && !label });
              conn = null;
            }
          }
        }
        for (let k = segs.length - 1; k > sentStart; k--) {
          const cur = segs[k]; const prev = segs[k - 1];
          if (cur.conn || cur.reason || prev.bg || prev.reason || /[.?!]$/.test(prev.raw) || !ORPHAN_RE.test(cur.raw)) continue;
          prev.raw = `${prev.raw} ${cur.raw}`;
          prev.bg = prev.bg || cur.bg;
          segs.splice(k, 1);
        }
      }
    }
  }
  return segs;
}

/* ------------------------------------------------------------------ */
/* 분류                                                                */
/* ------------------------------------------------------------------ */

const NOUN_TASKS = [
  [/(코드|함수|스크립트|프로그램|쿼리|클래스|템플릿)/, 'obj', '작성해 줘'],
  [/(방법|법|팁|요령|노하우|해결책|대처법|순서|이유|원인|차이|차이점|장단점|비결|공식|과정|습관|주의사항|주의점|원리|꿀팁)/, 'obj', '알려 줘'],
  [/(예제|예문)/, 'obj', '보여 줘'],
  [/(그래프|도표)/, 'obj', '그려 줘'],
  [/(추천|정리|비교|요약|해석|번역|설명|풀이|계산|분석|검토|정리)/, 'verb', '해 줘'],
];
const josaObj = (w) => (hasBatchimCh(w.slice(-1)) ? '을' : '를');
function hasBatchimCh(ch) {
  const c = ch.charCodeAt(0) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 !== 0;
}

/**
 * 동사 없이 끝난 요청을 요청문으로 바꾼다.
 * "해결 방법 우선순위대로" → "해결 방법을 우선순위대로 알려 줘", "레이놀즈 수가 뭔지" → "… 뭔지 알려 줘"
 */
function implicitRequest(seg, hasTaskBefore) {
  const t = seg.text;
  if (seg.label || seg.bullet || seg.bg || seg.reason) return null;
  if (RE.request.test(t) || /\?\s*$/.test(t) || RE.role.test(t) || RE.example.test(t)) return null;
  // "어떻게 해야 될지 모르겠어" → "어떻게 해야 할지 알려 줘"
  if (/지 모르겠(?:어요|어|음|습니다|네|다)$/.test(t)) { seg.dunno = t; return t.replace(/모르겠(?:어요|어|음|습니다|네|다)$/, '알려 줘'); }
  // 간접 질문: "…층류인지 난류인지", "반어법이 뭔지도 같이"
  if (/(뭔지|무엇인지|[가-힣](?:인지|는지|은지|을지|할지|될지|일지|던지|ㄴ지))(도)?(\s?(?:같이|함께))?$/.test(t) && !/[가-힣]+지 (않|말|마)/.test(t)) return `${t} 알려 줘`;
  // 앞의 요청에 덧붙인 것: "고온 600K일때 효율도", "시방서 기준 있으면 같이"
  if (hasTaskBefore && t.length <= 40 && /(?:[가-힣](?<!정|온|각|속|강|밀|농|습|빈|이|태|제|용|한|위|경|고|지|진|척|조|채|명|선|확|족|요|여|성|뢰)도|있으면 (?:같이|함께)|(?:랑|과|와) (?:같이|함께))$/.test(t)) { seg.addon = true; return `${t} 알려 줘`; }
  if (/[가-힣](?:해|하고|하는|했|할|해서|돼|되는|써|짜|봐)\s/.test(`${t} `) && !/(방법|법|팁|이유|원인|차이|과정|코드)$/.test(t)) return null;
  if (/기준으로 표$/.test(t)) return `${t}로 정리해 줘`;
  const idea = t.match(/^(.*?)(아이디어|후보|방안|제목|이름|메뉴|문구|키워드|슬로건)\s?((?:\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s?(?:개|가지))(만)?$/);
  if (idea && !hasTaskBefore) return `${idea[1]}${idea[2]} ${idea[3]}${idea[4] ? '만' : '를'} 제안해 줘`;
  { const g = t.match(/^(.*?\S)\s?(기준|규정|조건|요건)((?:\s\S+){1,2}?\s?(?:기준|규정)(?:으로|에서|에 따라))$/); if (g && !hasTaskBefore) return `${g[1]} ${g[2]}${josaObj(g[2])}${g[3]} 알려 줘`; }
  // "번역이랑 해설" → "번역하고 해설해 줘"
  { const g = t.match(/^(.*?)(번역|요약|해석|분석|정리|설명)(?:과|와|이랑|랑|하고) (해설|설명|분석|요약|해석|감상|비평)$/); if (g && g[1].trim()) return `${g[1].trim()}${josaObj(g[1].trim())} ${g[2]}하고 ${g[3]}해 줘`; }
  for (const [re, mode, verb] of NOUN_TASKS) {
    const m = t.match(new RegExp(`^(.*?)${re.source}(\\s?(?:좀|만))?((?:(?:\\s\\S+){0,2}?\\s\\S+(?:대로|순으로|위주로|별로|으로|로|이하로|이내로))?)$`));
    if (!m) continue;
    const head = m[1];
    const noun = m[2];
    if (mode === 'obj' && !head.trim() && noun.length < 2) continue;
    if (mode === 'verb') {
      const h = head.trim();
      if (m[4] && h && /[가-힣]$/.test(h) && !/(을|를|은|는|이|가|에|로|과|와|도|만|게|히|고|서)$/.test(h)) return `${h}${josaObj(h)} ${m[4].trim()} ${noun}${verb}`;
      return `${head}${m[4] ? `${m[4].trim()} ` : ''}${noun}${verb}`;
    }
    return `${head}${noun}${josaObj(noun)}${m[4] || ''} ${verb}`;
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* 키워드만 나열한 요청 → 요청문                                         */
/* "팀장님께 배포 일정 하루 연기 요청 메일 초안" → "…메일 초안을 작성해 줘" */
/* ------------------------------------------------------------------ */

const TERSE_VERBS = [
  [/(퀴즈|문제|문항|예제|연습 ?문제|시험 ?문제)/g, '만들어 줘'],
  [/(초안|메일|이메일|답장|대본|스크립트|문구|카피|목차|개요|일정표|식단표|시간표|계획표|계획서|계획|일정|체크리스트|점검표|목록|리스트|수식|함수|코드|쿼리|매크로|보고서|레포트|리포트|초록|서론|결론|공지문?|안내문|자소서|자기소개서|제안서|기획서|포스터|축사|인사말|소개글|설명문|시나리오|질문지|설문지|설문 ?문항|인터뷰 ?질문|루틴|레시피|PPT|슬라이드|발표 ?자료|에세이|독후감|감상문|수필|가사|회의록|요약본|(?<![가-힣])표(?![가-힣]))/gi, '작성해 줘'],
  [/(아이디어|주제|후보|이름|메뉴|선물|방안|대안|키워드|슬로건|제목)/g, '제안해 줘'],
  [/(정의|뜻|의미|차이점?|원인|이유|근거|방법|예시|원리|개념|추이|통계|장단점|특징|종류|조건|기준|절차|순서|역사|배경|영향|효과|표현|용법|용어|규칙|증상|부작용|대표작|사례|출처|공식|요건|현황|전망|동향|해석|요약|비교|분석|설명|정리|번역|풀이|계산|추천)/g, '알려 줘'],
];
const josaRo = (w) => { const ch = w.slice(-1); const c = ch.charCodeAt(0) - 0xac00; if (c < 0 || c >= 11172) return /[13678LMNlmn]$/.test(ch) ? '으로' : '로'; const j = c % 28; return j === 0 || j === 8 ? '로' : '으로'; };

/** 동사 없이 명사로 끝난 한 조각을 요청문으로. 바꿀 수 없으면 null */
function terseRequest(text) {
  const bare = text.replace(/[.!\s]+$/, '');
  if (!bare || /\?$/.test(bare) || bare.length > 90 || !/[가-힣]/.test(bare)) return null;
  // 가장 뒤에 나온 핵심 명사가 동사를 정함
  let verb = ''; let at = -1;
  for (const [re, v] of TERSE_VERBS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(bare))) if (m.index > at) { at = m.index; verb = v; }
  }
  const asksWhat = /(?:^|\s)(?:몇|무슨|어느|어떤|얼마|언제|어디|누구|왜)(?=\s|$)|(?:^|\s)몇\s?[가-힣A-Za-z]{1,3}$/.test(bare);
  if (asksWhat && /[가-힣A-Za-z0-9]$/.test(bare) && !/(?:로|게|만|도)$/.test(bare)) return `${bare}인지 알려 줘`;
  if (!verb) verb = '알려 줘';
  if (/(?:으로|로|게|히|만|까지|같이|함께|부터|씩|해서|없이|이내|이하|정도|내외|대로|별로|마다)$/.test(bare)) return `${bare} ${verb}`;
  if (/(?:위주|중심|기준|대상|수준|형식|형태|버전|스타일|톤|말투)$/.test(bare)) return `${bare}${josaRo(bare)} ${verb}`;
  if (/(?:포함|사용|활용|참고|반영)$/.test(bare)) return `${bare}해서 ${verb}`;
  if (/제외$/.test(bare)) return `${bare}하고 ${verb}`;
  if (/\d\s?(?:문장|줄|장|쪽|페이지|자|글자|단어|문단|단락|분|초|주|일|개월|회|차시)$/.test(bare)) return `${bare}${josaRo(bare)} ${verb}`;
  if (verb === '알려 줘' && at < 0) return `${bare}에 대해 설명해 줘`;
  return `${bare}${josaObj(bare)} ${verb}`;
}

/** 영어로 쓴 짧은 명사구 요청: "gift ideas for my in-laws" → "Suggest gift ideas for my in-laws" */
function terseRequestEn(text) {
  let np = text.replace(/[.\s]+$/, '');
  if (!np || /\?$/.test(np) || /[가-힣]/.test(np) || np.split(/\s+/).length > 40) return null;
  let m = np.match(/^tl;?dr[:,]?\s+(.+)$/i);
  if (m) return `Summarize ${m[1]}`;
  m = np.match(/^eli5[:,]?\s+(.+)$/i);
  if (m) return `Explain ${m[1]} in simple terms`;
  m = np.match(/^(?:i\s+)?(?:need|want|am looking for|looking for|would like|'?d like)\s+(.+)$/i);
  if (m) np = m[1];
  m = np.match(/^email\s+(?:to|for)\s+(.+)$/i);
  if (m) return `Write an email to ${m[1]}`;
  if (/^(?:to|and|but|so|because|if|when|while|since|it|this|that|they|he|she|we|i|my|our|there)\b/i.test(np)) return null;
  const head = np.split(/\s+(?:for|to|that|about|on|in|with|of|from|which|who)\s+/i)[0];
  const verb = /\b(?:script|code|function|program|query|formula|regex|macro|email|essay|poem|story|letter|message|outline|draft|caption|speech|quiz|questions?|post|bio|summary|abstract|report|plan|schedule|checklist|table|template)\b/i.test(head) ? 'Write'
    : /\b(?:ideas?|topics?|options?|suggestions?|names?|titles?|recommendations?|tips?|examples?)\b/i.test(head) ? 'Suggest' : 'Provide';
  const needsArticle = verb === 'Write' && !/^(?:\d+|an?|the|some|my|our|your|this|that|these|those|any|few|several|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(np) && !/s$/i.test(head);
  return `${verb} ${needsArticle ? (/^[aeiou]/i.test(np) ? 'an ' : 'a ') : ''}${np}`;
}

function flagsOf(t) {
  // 따옴표 안의 말('주문은 키오스크에서 해주세요')은 요청으로 세지 않음
  const u = t.replace(/'[^']{2,80}'|"[^"]{2,80}"/g, 'Q');
  return {
    req: RE.request.test(u),
    verb: RE.taskVerb.test(u),
    weak: RE.weakVerb.test(t),
    fmt: RE.format.test(t),
    fmtAdv: RE.formatAdv.test(t),
    len: RE.length.test(t),
    count: RE.count.test(t),
    tone: RE.tone.test(t),
    lang: RE.langOut.test(t),
    neg: RE.negative.test(t),
    aud: RE.audience.test(t) || RE.audienceNoun.test(t),
    goal: RE.goal.test(t),
    q: /\?\s*$/.test(t),
    qWord: RE.question.test(t),
    ctx: RE.context.test(t),
  };
}

function classify(seg) {
  const t = seg.text;
  const f = flagsOf(t);
  seg.flags = f;
  if (seg.label) return seg.label;
  // 내용 없는 도움 요청: "도와줘", "부탁해"
  if (/^(?:안녕하세요|안녕하십니까|안녕|감사합니다|고맙습니다|미리 감사(?:합니다|드립니다|해요)|잘 부탁(?:드립니다|드려요|해요|해)|hi|hello|hey|thanks|thank you)(?:\s?(?:claude|gpt|chatgpt|gemini|제미나이|클로드|지피티))?[.!~]*$/i.test(t)) return 'drop';
  if (/^(?:좀\s)?(?:도와\s?(?:줘|주세요|줄래|주실래요|줘요)|도움이 필요(?:해|해요|합니다)|부탁(?:해|해요|드려요|드립니다|합니다)|help(?: me)?(?: please)?|please help)[.!]?$/i.test(t)) return 'drop';
  if (RE.role.test(t) && !f.verb) return 'role';
  if (RE.example.test(t)) return 'example';
  if (seg.reason) return 'context';
  if (f.qWord && !f.q && !/(뭐|뭘|뭔|무엇|어떻게|어떤|어떡|왜|언제|어디|누구|누가|몇|얼마|무슨|어느|what|how|why|when|where|who|which|is there|are there|can i|should i|do i|does|is it)/i.test(t)) f.qWord = false;
  if (seg.bg) return f.q ? 'question' : 'context';
  // "예산은 80만원 정도?", "8급 수준?" — 물음표가 붙었지만 묻는 말이 아니라 어림값
  if (f.q && !f.qWord && !f.req && /(정도|쯤|수준|가량|내외|안팎|이내|이하)\?$/.test(t)) {
    seg.text = t.replace(/\?$/, '');
    return (f.len || f.count || f.tone || /(예산|비용|가격|금액|분량|길이)/.test(t)) ? 'constraint' : 'context';
  }
  // "…어떻게 약해지는지 설명과 사례를 꼭 넣어야 돼" — 안긴 의문사가 있어도 "~야 돼"는 조건
  if (!f.req && !f.q && /[는은인을할될]지\s/.test(t) && /야\s?(?:돼|해|함|됨|합니다|됩니다|해요|돼요)[.!]?$/.test(t)) return 'constraint';
  // 진행 중인 상태: "레포트 쓰는중", "시험 공부중이야"
  if (!f.req && /(?<![집도와명적열공수궁])\s?중(?:이야|이에요|임|입니다|이다)?$/.test(t)) return 'context';
  // 물음표 없는 질문: "저녁 뭐 해먹지", "차단기 몇 A짜리 써야 돼", "왜그래"
  if (!f.req && f.qWord && /(까|나|니|냐|지|죠|야|래|돼|되나|어때|해|짜|써|봐|입어|먹어|어떡해|요|야\s?함|야\s?됨|거임|건가|문제임|원인임|이유임|차이임|뭐임)$/.test(t) && !/(설명|정리|요약|번역|작성|분석|추천|비교|제안|계산)해$/.test(t) && !/(뭔지|무엇인지|인지|는지|은지|을지|할지|될지|일지|던지)$/.test(t)) return 'question';
  if (!f.req && /(?:무슨 ?(?:뜻|의미)|뭔 ?(?:뜻|의미)|(?:뜻|의미)(?:이|가) 뭐)(?:이야|야|임|이지|지|인가|인가요|일까|냐)?$/.test(t)) return 'question';
  // "유의한거야 아닌거야" 처럼 둘 중 하나를 묻는 말 (splitSegments에서 한 덩어리로 묶어 둠)
  if (!f.req && /\u2060/.test(t)) return 'question';
  if (!f.req && /^왜\s?(?:그래|이래|저래|그럼|이럼|그런|이런|안 ?돼|안 ?되지|그럴까|이럴까)\S{0,3}$/.test(t)) return 'question';
  if (!f.req && /(?:야\s?(?:되나|하나|할까|될까|되나요|하나요|할까요)|[가-힣](?:을까|일까|ㄹ까|할까|갈까|볼까|될까|좋을까|괜찮을까|나을까)|괜찮아|괜찮나|맞나|맞아|되나|되나요|있나|있나요|없나|없나요|건가|인가)$/.test(t) && !/(지 모르겠|는지|인지)$/.test(t)) return 'question';
  if (!f.req && /^(?:how|what|why|when|where|who|which|is there|are there|can i|should i|do i|does|is it|what'?s|how'?s)\b/i.test(t) && (t.match(/[A-Za-z]/g) || []).length >= (t.match(/[가-힣]/g) || []).length) return 'question';
  if (seg.conn && /참고로|btw/i.test(seg.conn)) return 'context';
  if (!/[가-힣]/.test(t)) {
    const asks = /\b(can you|could you|would you|will you|please|pl[sz])\b/i.test(t);
    // "… but I need to make it for 10 people", "I have to write a close reading …" — 내 사정 설명이지 AI에게 하는 요청이 아님
    if (!asks && /\bi (?:need|have|got|want) to\b/i.test(t) && !/\bi need (?:you|help|a|an|the|some)\b/i.test(t) && !/^(?:write|create|draft|give|list|explain|summari[sz]e|translate|fix|make|help|tell|show)\b/i.test(t)) return 'goal';
    // "I've never worked on…", "I have 6 years of experience…" → 배경 / "I want to…", "I need…" → 목적
    if (!asks && /^(?:so |and |but |also )?(?:i'?m|i am|i have|i'?ve|i was|i work|i tend|i usually|we are|we'?re|we have|my |our |the (?:role|company|team|project|goal) is)\b/i.test(t)) {
      if (/\b(?:so|and)\s+(?:please\s+)?(?:point|tell|give|keep|make|focus|ask|show|let|don'?t|do not|avoid|stop|warn)\b/i.test(t)) return 'constraint'; // "I tend to ramble so point it out…"
      return /\b(?:i need|i want|i'd like|i would like|my goal|so that|in order to)\b/i.test(t) ? 'goal' : 'context';
    }
    // "At the end give me a score…", "Focus especially on…", "No code needed…"
    if (/^(?:please\s+)?(?:use|include|add|keep|limit|avoid|mention|start|end|stick|follow|ensure|make (?:it|that|them|sure|each|every)|be |put |each |every )\b/i.test(t) && !/^(?:put|make)\b.*\b(?:together|a list|a plan|a table)\b/i.test(t)) return RE.formatAdv.test(t) || /\b(?:markdown|json|table|bullet|heading)\b/i.test(t) ? 'format' : 'constraint';
    if (!asks && !/^(?:write|create|draft|give|list|explain|summari[sz]e|i want you|i need you|i'd like you)\b/i.test(t) && /,?\s+so\s+(?:please\s+)?(?:make|keep|include|use|ensure|be|avoid|focus|don'?t|do not)\b/i.test(t)) return 'constraint';
    if (!/^(?:can you|could you|would you|please|give me|show me|tell me|walk me|list)\b/i.test(t) && (EN_DIRECTIVE_RE.test(t) || /^(?:no|only)\s[\w\s]{2,30}\b(?:needed|required|necessary|please)\b/i.test(t)) && !/^(?:write|create|make|build|explain|summari[sz]e|translate|analy[sz]e|compare|generate|draft|design|plan|solve)\b/i.test(t)) {
      return /^(?:at the end|finally|lastly|afterwards?|then)\b[^.]*\b(?:give me|write|create|list|provide|summari[sz]e)\b/i.test(t) ? 'task' : 'constraint';
    }
  }
  const constrainty = f.fmtAdv || f.len || f.tone || f.lang || f.neg || f.aud || f.count;
  // 이야기 속의 부탁: "유인물을 찍어 달라고 부탁해" 는 요청이 아니라 상황 설명
  if (/(?:달라고|라고|다고|자고|냐고)\s?(?:부탁|요청|말|얘기|이야기)[가-힣]*[.!]?$/.test(t) && !/(줘|주세요)[.!]?$/.test(t)) return 'context';
  // 금지: "…는 쓰지 마", "…은 빼 줘"
  if (/(?:지\s?(?:마|마라|마세요|말아\s?(?:줘|주세요)|말 것|않도록 해\s?(?:줘|주세요))|금지|쓰지마|하지마)[.!]?$/.test(t)) return 'constraint';
  // 바람: "룸이 있는 식당이면 좋겠어", "한 군데는 넣고 싶어요" → 결과물에 대한 조건
  if (!f.req && /(?:면|으면)\s?(?:좋겠|좋을 것 같|해|합니다|해요|좋겠고)[가-힣]*[.!]?$|(?:넣|포함하|담|다루|강조하|살리)고 싶[가-힣]*[.!]?$|(?:결말|엔딩|문체|말투|톤|분위기|형식|구성|시점)[가-힣]*\s(?:으로|로)?\s?하고 싶[가-힣]*[.!]?$|(?:결말|엔딩|문체|말투|톤|분위기|형식|구성|시점)(?:으로|로) 하고 싶[가-힣]*[.!]?$/.test(t) && !/(?:알고|배우고|되고|가고) 싶/.test(t)) return 'constraint';
  if (!f.req && /(?:들어가|있어|포함돼|포함되어|나와|담겨|보여)야\s?(?:해|돼|함|합니다|해요|하고|되고|한다|됩니다|하며)[.!]?$/.test(t) && !/^(?:관리자|회원|로그인|서버|DB|데이터베이스)\s/.test(t)) return 'constraint';
  // 작업 동사와 같은 낱말이 든 서술문("주제가 … 설계입니다", "분석에서는 6.2년으로 나왔고요")은 요청이 아님
  if (!f.req && !f.q && f.verb && /(?:입니다|이에요|예요|습니다|이야|거든요?|더라고?요?|[가-힣]고요|나왔어요?|됐어요?|했어요?|였어요?|있어요?|없어요?)[.!]?$/.test(t) && !/야\s?(?:합니다|됩니다|해요|돼요)[.!]?$/.test(t) && !/(?:부탁|바랍니다|원합니다|필요합니다|싶습니다|겠습니다)[.!]?$/.test(t)) return f.goal ? 'goal' : 'context';
  if (!f.q && /면\s?안\s?(?:돼|됨|됩니다|돼요|된다)[.!]?$/.test(t)) return 'constraint';
  // "핵심만 3줄로 줄여 줘"는 분량 조정이 아니라 요약 요청
  if (/(?:줄여|간추려|압축해)\s?(?:줘|주세요|주라|줄래)[.!]?$/.test(t) && f.len) return 'task';
  if (f.req || f.verb) {
    if (f.goal && !f.req) return 'goal';
    if (f.q && !f.req) return 'question';
    // 요청이지만 사실상 조건인 문장: "너무 길지 않게 해줘", "표로 정리해줘"
    const steps = /(?:뽑아|골라|찾아|추려|나눠|분류해|정리해|요약해|비교해|읽고)서?\s/.test(t);
    const endAdjust = END_ADJUST_RE.test(t) && !steps;
    const produces = (PRODUCE_RE.test(t) && !endAdjust) || (steps && f.req) || COUNT_PRODUCE_RE.test(t);
    if (endAdjust && !f.fmtAdv && !/(요약|번역|분석|비교|설명|추천|검토|계획|코딩|구현|설계|해석|증명|계산|풀어)해/.test(t)) return f.aud && !f.len && !f.tone ? 'audience' : 'request';
    if (constrainty && !produces && (!f.verb || (f.weak && !/(요약|번역|분석|비교|설명|추천|검토|계획|코딩|구현|구해|구하|유도|설계|해석|증명|계산|풀어|풀이)/.test(t)))) {
      if (f.fmtAdv) return 'format';
      if (f.aud && !f.len && !f.tone) return 'audience';
      return 'constraint';
    }
    if (f.qWord && !f.req && f.q) return 'question';
    return f.verb ? 'task' : 'request';
  }
  if (f.q && constrainty && !f.qWord && t.replace(/\s/g, '').length <= 12) return f.fmtAdv ? 'format' : (f.aud && !f.len && !f.tone ? 'audience' : 'constraint');
  if (f.q || (f.qWord && /(까|요|야|니|냐|나|음|임)$/.test(t)) || /(궁금해|궁금합니다|궁금하다)$/.test(t)) return 'question';
  if (f.goal) return 'goal';
  if (f.aud && /^대상은\s/.test(t) && !PEOPLE_RE.test(t)) return 'context';
  if (f.aud) return /(?:읽을|볼|들을|보실|읽으실)\s?(?:거|것)(?:라|라서|니까|이라|이니)/.test(t) ? 'constraint' : 'audience';
  if (f.fmt || f.fmtAdv) return 'format';
  if (!f.tone && !f.lang && !f.neg && (t.match(UNIT_RE) || []).length >= 2) return 'context';
  if (f.count && !f.len && !f.tone && !f.lang && !f.neg && isStatement(t) && !/^(?:분량|길이|개수|인원|수량)(?:은|는)\s/.test(t)) return 'context';
  // "…부분 꼭 포함하고", "출처는 반드시 포함"
  if (MUST_INCLUDE_RE.test(t)) return 'constraint';
  if (f.len || f.tone || f.lang || f.neg || f.count) return 'constraint';
  if (/(게|도록|으로|로|만|없이|같이|함께|포함해서|포함|넣어서|붙여서|곁들여서?|위주|중심|제외|필수|사용|이내|이하|정도|분량|듯이|듯|처럼|식으로|그대로요?)[.]?$/.test(t) && t.length < 40) return 'constraint';
  if (/^\d[\d,.]*\s?(?:만|천|백)?\s?원(?:\s?(?:정도|이내|이하|안팎|내외|선))?$/.test(t)) return 'constraint';
  return 'context';
}

/* ------------------------------------------------------------------ */
/* 세부 정보 추출 (분석 탭 표시용)                                        */
/* ------------------------------------------------------------------ */

const EN_DIRECTIVE_RE = /\b(?:tell me|give me|point (?:it|them|that) out|focus (?:especially |mainly |mostly |only )?on|make sure|be sure to|ask me|show me|let me know|keep (?:it|each|your|the|them)|don'?t|do not|avoid|use only|only use|stick to|after i (?:answer|reply|respond)|wait for (?:me|my))\b/i;
const UNIT_RE = /\d\s?(?:mAh|mA|uA|µA|mV|kV|kHz|MHz|Hz|rpm|kW|mW|Ω|ohm|kg|mm|cm|km|ms|us|MB|GB|TB|bps|℃|°C|Pa|bar|psi|dB|nm|[AVWNK])(?![A-Za-z])/g;
const MUST_INCLUDE_RE = /(?:꼭|반드시|무조건)\s.*(?:포함|넣|들어가)[가-힣]*[.!]?$/;
// 끝 동사가 결과물을 "조정"하는 말: 넣어 줘, 빼 줘, 적어 줘 …
const END_ADJUST_RE = /(?:넣어|빼|적어|달아|포함해|포함시켜|붙여|유지해|지켜|맞춰|피해|곁들여|표시해|명시해|언급해|강조해|반영해|살려|남겨|줄여|늘려)\s?(?:줘|주세요|주고|주시고|줘요|주면 돼|주면 됩니다)[.!]?$/;
// 새 결과물을 요구하는 말: "제목도 세 개 제안해 줘", "예상 질문 5개랑 답변도 준비해 줘"
const PRODUCE_RE = /[가-힣A-Za-z0-9)]+(?:을|를|도)\s(?:(?:\S+\s){0,4})?(?:제안|작성|준비|추천|정리|계산|설계|만들어|써|짜|뽑아|골라|지어|알려|찾아)\S*\s?(?:줘|주세요|주고|주시고|줘요)[.!]?$/;

// 덧붙인 요청: "발음도 적어 줘", "특히 … 신경 써 주세요", "also tell me if …"
const ADDITIVE_RE = /(?:^|\s)[가-힣A-Za-z0-9)'"]+(?:도|까지)\s(?:\S+\s){0,4}\S*(?:줘|주세요|주시기 바랍니다|주시면 (?:좋겠|감사)\S*|부탁\S*)[.!]?$|^(?:그리고|또|또한|특히|추가로|마지막으로|마지막에|다 쓰고|끝나고|그럼|그러면|그것도|그거도)\s|(?:신경 써|유의해|주의해|참고해)\s?(?:줘|주세요|주시기)|^(?:also|and|then|finally|lastly|plus)\b|^tell me if\b|^explain simply\b/i;
const NEED_TASK_RE = /((?:써|작성해|만들어|제출해|준비해|짜|내|정리해|구성해))야\s?(?:합니다|해요|해|돼요?|됩니다|하는데|되는데|함|됨|한다|된다)[.]?$/;
const WANT_TASK_RE = /(?:만들|쓰|작성하|받|정리하|준비하|짜|구성하)고 싶(?:습니다|어요|어|음|다)[.]?$/;
const NEED_NOUN_RE = /(?:초안|보고서|계획서|제안서|기획서|메일|목차|개요|대본|자료|문구|답변|코드|매크로|스크립트|요약|번역|구성안|outline|draft|script|plan)\S{0,3}\s?(?:이|가)?\s?필요(?:합니다|해요|해|함)[.]?$|^(?:i\s)?need (?:a|an|the|some|to)\b/i;

const COUNT_PRODUCE_RE = /[가-힣A-Za-z)]\s?(?:\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s?(?:개|가지|문제|문항|편|곡|권|장|종류|명)(?:만|씩|정도|쯤)?\s(?:(?:\S+\s){0,2})?(?:만들어|써|작성해|짜|뽑아|추천해|제안해|알려|내|골라|지어|정리해|찾아)\s?(?:줘|주세요|줄래|주라|줘요)[.!]?$/;

const FORMAT_LABELS = [
  [/(표로|표 ?형식|표 ?형태|테이블로|테이블 ?형식|테이블 ?형태|\btable\b|(?:기준으로|로) 표$)/i, { ko: '표(table)', en: 'Table' }],
  [/(번호 ?매겨|번호로|numbered)/i, { ko: '번호 매긴 목록', en: 'Numbered list' }],
  [/(목록(?:으로|형식|형태)|리스트(?:로|형식|형태)|불릿|글머리|개조식|bullet(?:ed)? (?:list|points))/i, { ko: '글머리 기호 목록', en: 'Bulleted list' }],
  [/(단계별|step[- ]by[- ]step)/i, { ko: '단계별 구성', en: 'Step-by-step' }],
  [/(json\s?(?:으로|로|형식|형태|format)|(?:as|in|into|to) json\b)/i, { ko: 'JSON', en: 'JSON' }], [/(csv\s?(?:으로|로|형식|형태|format)|(?:as|in|into|to) csv\b)/i, { ko: 'CSV', en: 'CSV' }], [/(yaml\s?(?:으로|로|형식|형태|format)|(?:as|in|into|to) yaml\b)/i, { ko: 'YAML', en: 'YAML' }],
  [/(마크다운\s?(?:으로|로|형식|형태|문법)|(?:in|as) markdown|markdown format)/i, { ko: 'Markdown', en: 'Markdown' }], [/코드 ?블록/i, { ko: '코드 블록', en: 'Code block' }], [/html로/i, { ko: 'HTML', en: 'HTML' }],
];

// "대상은 …"이 사람(독자·청중)을 가리키는지: "대상은 1,650㎡ 규모의 하우스"는 독자가 아님
const PEOPLE_RE = /(학생|직장인|초보|입문자|전문가|전공자|고객|사람|분들|[0-9]\s?명|님|세대|[0-9]0대|아이|어린이|유아|어른|성인|청소년|노인|어르신|팀원|팀장|임원|상사|독자|청중|시청자|구독자|사용자|유저|소비자|주민|시민|환자|보호자|교사|선생|교수|부모|학부모|신입|사원|직원|일반인|대중|누구|친구|가족|남성|여성|개발자|디자이너|마케터|실무자|담당자|면접관|심사위원|투자자|관객|회원|참가자|수강생)/;

function extractSpec(segs, lang) {
  const spec = { tone: [], length: [], count: [], format: [], formatExplicit: [], language: [], audience: [], negative: [] };
  const add = (k, v) => { v = tidySpaces(v); if (v && !spec[k].includes(v)) spec[k].push(v); };
  for (const s of segs) {
    const t = s.text;
    const fileTalk = ['context', 'goal', 'lead'].includes(s.cat) && /(저장|파일|읽어|불러|내보내|업로드|다운로드|로그|연결|export|import|load|save)/i.test(t);
    for (const [re, label] of FORMAT_LABELS) {
      if (!re.test(t) || fileTalk) continue;
      add('format', label[lang] || label.ko);
      if (s.cat === 'format') spec.formatExplicit.push(label[lang] || label.ko);
    }
    const len = t.match(/\d+\s*(?:자|글자|단어|줄|문장|문단|단락|페이지|쪽|장|분|초)(?:\s*(?:이내|이하|이상|내외|정도|안팎|미만))?|\d+\s*(?:words?|sentences?|lines?|paragraphs?|pages?|characters?|minutes?)|짧게|간단히|간단하게|간략하게|간결하게|자세히|자세하게|상세하게|길게|길지 않게|한 ?줄로|한 ?문장으로|핵심만/i);
    if (len) add('length', len[0]);
    const cnt = t.match(RE.count);
    if (cnt) add('count', cnt[0]);
    const toneM = t.match(/((?:너무\s|조금\s|약간\s|더\s|살짝\s)?[가-힣]*(?:딱딱|친근|부드럽|정중|공손|격식|캐주얼|유머|재밌|재미있|재치|진지|전문적|감성|감동|웃기|담담|잔잔|서정|희망적|뻔하|감정적|따뜻|차분|자신감|유쾌|발랄)[가-힣]*(?:\s(?:않게|않도록|않은|있게))?)/);
    if (toneM) add('tone', toneM[1]);
    else if (/(스타일로|문체로|분위기 ?유지|느낌$)/.test(t)) add('tone', t)
    else if (/(존댓말|반말|해요체|합니다체)/.test(t)) add('tone', t.match(/(존댓말|반말|해요체|합니다체)/)[1]);
    else if (/\b(casual|formal|friendly|professional|humorous|witty)\b/i.test(t)) add('tone', t.match(/\b(casual|formal|friendly|professional|humorous|witty)\b/i)[1]);
    const l = t.match(RE.langOut);
    if (l) add('language', l[1].replace(/(으로|로)$/, '').replace(/^in /i, ''));
    const a1raw = t.match(/(?:대상은|대상:|청중은|독자는|타깃은|타겟은)\s*((?:[^,.]|(?<=\d)[,.](?=\d))+)/);
    const a1 = a1raw && (!/^대상/.test(a1raw[0]) || PEOPLE_RE.test(a1raw[1])) ? a1raw : null;
    const a2 = t.match(RE.audienceNoun);
    const a3 = t.match(/([가-힣A-Za-z]+)(?:도|들도|들이|이|가)?\s*(?:이해할 수 있게|이해하기 쉽게|알아들을 수)/);
    if (s.audienceLabel) add('audience', t);
    else if (a1) add('audience', a1[1].replace(/\s*(이고|이구|입니다|이에요|예요|임|이며|이야|야)$/, ''));
    else if (a2) add('audience', a2[1]);
    else if (a3) add('audience', a3[1]);
    if (s.cat === 'constraint' && RE.negative.test(t)) add('negative', t);
  }
  return spec;
}

const STRONG_CODING_RE = /(matlab|아두이노|arduino|erd|스키마|db 설계|펌웨어|임베디드|plc|verilog|vhdl|(?<![인디])코딩|프로그래밍|스크립트|버그|디버그|디버깅|\bapi\b|sql|쿼리|파이썬|python|자바스크립트|javascript|typescript|타입스크립트|react|리액트|\bvue\b|node\.?js|html|css|알고리즘|컴파일|깃허브|\bgit\b|정규식|regex|데이터베이스|백엔드|프론트엔드|크롤링|크롤러|매크로|엑셀 함수|vba|\bcode\b|\bbug\b|compile|자바|\bjava\b|c\+\+|c#|\brust\b|golang|kotlin|swift|pandas|numpy|docker|도커|쿠버네티스|kubernetes|리눅스|linux|터미널|서버|nginx|스프링|spring|django|flask|소스 ?코드|코드 ?(?:리뷰|작성|짜|수정|고쳐|봐|설명|최적화|블록)|함수 ?(?:작성|만들|짜|구현)|에러 ?(?:메시지|로그|코드)|오류 ?(?:메시지|로그|코드)|\b[A-Za-z]+Error\b|\.(?:py|js|ts|java|cpp|sql|csv|json|ipynb)\b|\bR(?:로|에서| 코드| 스크립트)|stata|spss|lavaan|ggplot)/i;
function detectType(fullText, mainTask, hasCode = false, leadText = '') {
  const scores = {};
  for (const [type, re, w = 1] of TYPE_RULES) {
    const n = (fullText.match(re) || []).length + 3 * ((mainTask || '').match(re) || []).length;
    scores[type] = (scores[type] || 0) + n * w;
  }
  // 코딩: "기타 코드", "인코딩·디코딩", "수요함수", "교육 프로그램", "배포 일정 메일"처럼 낱말만 겹치는 경우를 거름
  //       (코드 블록이 붙었거나, 프로그래밍 언어·도구 이름처럼 확실한 단서가 있을 때만 코딩으로 봄)
  if (scores.coding && !hasCode && !STRONG_CODING_RE.test(fullText)) scores.coding = 0;
  // 계획·일정을 부탁한 글은 기술 스택 이름이 나와도 코딩이 아님 ("Spring 신입 온보딩 계획")
  if (scores.coding && !hasCode && /(계획|일정|로드맵|커리큘럼|온보딩|스케줄|체크리스트)/.test(mainTask || leadText || '') && !/(코드|함수|스크립트|쿼리|구현|버그|에러|오류|디버그|리팩터)/.test(mainTask || leadText || '')) scores.coding = 0;
  // 글쓰기: "시에서 예를 하나 들어 설명해 줘", "서사 해석의 근거 정리"는 창작이 아니라 설명·분석
  const lead = mainTask || leadText || '';
  if (scores.writing && /(설명|해석|분석|근거|의미|뜻|차이|비교|왜|정리해|알려|explain|analy[sz]e|what does|\bmean\b|\bwhy\b|\bhow\b)/i.test(lead) && !/(써|작성|지어|창작|집필|\bwrite\b|compose|draft)/i.test(lead)) scores.writing = 0;
  let best = 'qa';
  let max = 0;
  for (const [type] of TYPE_RULES) if (scores[type] > max) { max = scores[type]; best = type; }
  return { type: best, scores };
}

const PRETTY_LANG = { python: 'Python', javascript: 'JavaScript', typescript: 'TypeScript', java: 'Java', cpp: 'C++', sql: 'SQL', html: 'HTML/CSS', js: 'JavaScript', ts: 'TypeScript', py: 'Python', go: 'Go', rust: 'Rust', kotlin: 'Kotlin', swift: 'Swift', php: 'PHP', ruby: 'Ruby', csharp: 'C#' };
function prettyLang(l) { return PRETTY_LANG[String(l || '').toLowerCase()] || ''; }

/** "너는 10년차 마케터야" → "당신은 10년차 마케터입니다." */
function polishRole(t, lang) {
  if (lang === 'en') return polish(t.replace(/^act as\s+/i, 'You are '), 'context', 'en');
  let r = t.trim().replace(/[.!]+$/, '');
  r = r.replace(/^(너는|넌)\s*/, '당신은 ');
  if (!/^당신은/.test(r) && /(처럼|입장에서|역할)/.test(r)) return polish(r, 'task', lang);
  if (!/^당신은/.test(r)) r = `당신은 ${r}`;
  if (!/(니다|세요)$/.test(r)) {
    if (/(이)?야$/.test(r)) r = r.replace(/(이)?야$/, '입니다');
    else if (/(이에요|예요)$/.test(r)) r = r.replace(/(이에요|예요)$/, '입니다');
    else if (/(이)?다$/.test(r)) r = r.replace(/(이)?다$/, '입니다');
    else r += '입니다';
  }
  return `${r}.`;
}

const SUBGENRES = [
  ['haiku', /(하이쿠|haiku)/i],
  ['sijo', /시조/],
  ['lyrics', /(가사|노랫말|lyrics)/i],
  ['poem', /(동시|시 ?한 ?편|시를|하이쿠|haiku|poem|stanzas?|\d+\s?연(?![가-힣]))/i],
  ['speech', /(축사|건배사|연설문|인사말|축하 ?말씀|toast speech)/i],
  ['message', /(카톡|문자|메시지|dm|디엠|text message)/i],
  ['plot', /(플롯|줄거리|시놉시스|plot|outline|synopsis)/i],
  ['story', /(소설|단편|동화|short story|fiction)/i],
];
function detectSubgenre(text) {
  for (const [k, re] of SUBGENRES) if (re.test(text)) return k;
  return '';
}

function detectCodeLang(text) {
  for (const [re, name] of CODE_LANGS) if (re.test(text)) return name;
  return '';
}

/* ------------------------------------------------------------------ */
/* 부족한 정보                                                          */
/* ------------------------------------------------------------------ */

const MISSING_TEXT = {
  audience: { ko: '대상 독자/청중', en: 'target audience' },
  length: { ko: '원하는 분량', en: 'desired length' },
  tone: { ko: '톤·말투', en: 'tone of voice' },
  codeLang: { ko: '사용할 프로그래밍 언어·환경', en: 'programming language / environment' },
  codeData: { ko: '문제가 되는 코드와 오류 메시지', en: 'the relevant code and error message' },
  targetLang: { ko: '번역할 목표 언어', en: 'target language' },
  source: { ko: '대상 원문(자료)', en: 'the source text' },
  period: { ko: '기간·일정 범위', en: 'time frame' },
  count: { ko: '원하는 개수', en: 'how many items' },
  data: { ko: '분석할 데이터나 자료', en: 'the data to analyze' },
  task: { ko: '구체적인 요청 내용', en: 'what exactly you want' },
  recipient: { ko: '받는 사람과 용건', en: 'recipient and purpose' },
};

function findMissing(type, spec, segs, blocks, fullText, tasks, questions) {
  const miss = [];
  const has = (k) => spec[k] && spec[k].length > 0;
  const hasData = blocks.length > 0;
  const shortForm = /(haiku|poem|stanza|시를|시 ?한|시조|동시|하이쿠|가사|lyrics|슬로건|캡션|caption|slogan|tagline|한 줄|한줄|카톡|문자|메시지|dm)/i.test(fullText);
  const knownAudience = /(면접|부모님|할머니|할아버지|선생님|님께|에게|한테|축사|건배사|카톡|문자|메시지|dm|여자친구|남자친구|친구한테|엄마|아빠|팀장님|교수님|쇼핑몰|고객센터|판매자|이어서|뒷부분|자기소개서|자소서|지원서|공채|입사|customers?|clients?|[이가] (?:읽을|볼|들을) (?:거|것)|소설|단편|동화|시나리오|수필|에세이|경영진|임원|대표님|사장님|상사|부장님|과장님|심사위원|면접관|학생들|독자층|구독자|팔로워|투자자|고객사)/i.test(fullText);
  if (['writing', 'presentation', 'email'].includes(type)) {
    if (!has('audience') && type !== 'email' && !shortForm && !knownAudience) miss.push('audience');
    if (!has('length') && !shortForm && !/(원고지|\d+\s?매(?![가-힣])|A4|분량은|\d+\s?(?:장|쪽|페이지|자|분)(?:\s?(?:이내|정도|내외|분량))?)/i.test(fullText)) miss.push('length');
    if (!has('tone') && !/(문체|말투|어조|보고서체|톤은|톤으로|느낌이 나|느낌으로|느낌은|느낌을|\bvoice\b|\btone\b|playful|sincere)/i.test(fullText) && !/(시조|동시|시 ?한|시를|poem|haiku|stanza|가사|lyrics|카톡|문자|메시지|dm)/i.test(fullText)) miss.push('tone');
    if (type === 'email' && !/(에게|한테|께|님|고객|팀장|교수|담당자|to\s)/i.test(fullText)) miss.push('recipient');
  }
  if (type === 'coding') {
    if (!detectCodeLang(fullText) && !blocks.some((b) => b.kind === 'code' && b.lang)) miss.push('codeLang');
    if (/(에러|오류|버그|안 ?돼|안 ?되|error|bug|doesn'?t work|not working)/i.test(fullText) && !hasData) miss.push('codeData');
  }
  if (type === 'translation') {
    const srcKo = blocks.some((b) => (b.text || '').match(/[가-힣]/g)?.length > 10);
    if (!has('language') && (srcKo || !hasData && !/(셰익스피어|소네트|영시|원서|영문|영어|일본어|중국어|외국)/.test(fullText))) miss.push('targetLang');
    if (!hasData && /(이 ?글|이거|이것|위 ?(?:글|내용)|아래|다음 ?(?:글|내용|문장)|첨부|붙여|내가 쓴|제가 쓴|본문|this text|below|attached)/i.test(fullText)) miss.push('source');
  }
  const refersToText = /(이 ?글|이거|이것|위 ?(?:글|내용)|아래|다음 ?(?:글|내용|문장)|첨부|붙여|내가 쓴|제가 쓴|본문|원문|this text|below|attached)/i.test(fullText);
  if ((type === 'summary' || type === 'review' || type === 'rewrite') && !hasData && (refersToText || fullText.length < 20)) miss.push('source');
  if (type === 'analysis' && /(데이터|자료|통계|data)/i.test(fullText) && !hasData) miss.push('data');
  if (type === 'planning' && !/(\d+\s*(?:일|주|개월|달|년|시간|박|분)|하루|일주일|한 ?달|주말|기간|day|week|month|year)/i.test(fullText)) miss.push('period');
  if (type === 'brainstorm' && !has('count')) miss.push('count');
  const mainLen = (tasks[0] || '').replace(/\s/g, '').length;
  if (!questions.length && (tasks.length === 0 || mainLen < 6)) miss.push('task');
  return miss;
}

/* ------------------------------------------------------------------ */
/* 메인                                                                */
/* ------------------------------------------------------------------ */

/**
 * @param {string} raw 사용자가 입력한 원문
 * @param {{removeFillers?: boolean}} opts
 */
/** 서술문인지: "…하고 있어", "…했어", "…이야", "…같아" (요청·질문이 아님) */
function isStatement(text) {
  const t = text.replace(/[.!\s]+$/, '');
  if (/\?$/.test(t)) return false;
  if (/(?:고 있(?:어|어요|습니다|음|다|고)|중(?:이야|이에요|입니다|임)|이야|이에요|예요|입니다|거야|거예요|같아|같아요|같습니다|거든|거든요|더라|더라고|[가-힣]는데|이고|있고|없고|였고|야 (?:해|돼|합니다|해요|됩니다|함|됨))$/.test(t)) return true;
  const ya = t.match(/([가-힣A-Za-z0-9.]+)야$/);
  if (ya && !VERB_YA.test(ya[1])) return true; // "…1.14야", "…남자야"
  const m = t.match(/([가-힣])(어|어요|습니다|음|고)$/);
  return !!m && jongOf(m[1]) === 20; // 했어·있어·달았어·만들었습니다·했고
}

export function analyze(raw, opts = {}) {
  const input = String(raw || '');
  const lang = detectLang(input);
  // 자료를 먼저 떼어 낸 뒤에 문장부호를 정리 (붙여 넣은 로그의 "../경로", 수식의 "~" 등이 바뀌지 않도록)
  const extracted = extractBlocks(normalizePunctuation(input, true));
  const blocks = extracted.blocks;
  const withMarkers = normalizePunctuation(extracted.text);

  let fillerCount = 0;
  const segs = splitSegments(withMarkers)
    .map((s) => {
      let text = s.raw;
      if (opts.removeFillers !== false) {
        const r = removeFillers(text);
        text = r.text;
        fillerCount += r.count;
      }
      return { ...s, text: text.replace(/^[,.\s]+|[,\s]+$/g, '') };
    })
    .filter((s) => s.text && s.text.replace(/[^\p{L}\p{N}]/gu, '').length > 0);

  // 자료 표식만 남은 조각 제거 ("[자료 1]")
  for (let i = segs.length - 1; i >= 0; i--) if (/^\[자료 \d+\]$/.test(segs[i].text.trim())) segs.splice(i, 1);

  // 1차 분류 (동사 없이 끝난 요청은 요청문으로 바꾼 뒤 분류)
  let taskSeen = false;
  for (const s of segs) {
    s.text = s.text
      .replace(/^(?:내가|제가|나는|저는)?\s*(?:원하는|바라는|필요한|부탁하고 싶은) (?:건|것은|거는|게)\s+(.+?)\s?주는 (?:거야|것이야|거예요|것입니다|거임|거|것)[.]?$/, '$1 줘')
      .replace(/^(?:내가|제가|나는|저는)?\s*(?:원하는|바라는|필요한) (?:건|것은|거는|게)\s+(.+?)하는 (?:거야|것이야|거예요|것입니다|거임|거|것)[.]?$/, '$1해 줘');
    s.text = s.text.replace(/([가-힣]지)(도)?\s?궁금(?:해요|해|합니다|하다|함|한데)[.]?$/, '$1$2 알려 줘');
    s.text = s.text.replace(/\s?주(?:시)?면\s?(?:좋음|좋겠음|좋겠어요?|좋겠다|좋을\s?듯(?:해|함|합니다)?|좋겠습니다|감사하겠습니다|고맙겠습니다|좋을 것 같아요?|좋을 것 같습니다)[.]?$/, ' 줘');
    if (/[가-힣]/.test(s.text) && (s.text.match(/\s\/\s/g) || []).length >= 2 && !RE.request.test(s.text) && !/\?\s*$/.test(s.text)) {
      const parts = s.text.split(/\s\/\s/).map((x) => x.trim()).filter(Boolean);
      const mod = /(으로|로|게|위주|중심)$/.test(parts[parts.length - 1]) ? parts.pop() : '';
      if (parts.length >= 2) {
        const items = parts.slice(1).join(', ');
        s.text = `${parts[0]}에 대해 ${items}${josaObj(items)}${mod ? ` ${mod}` : ''} 정리해 줘`;
        s.implicit = true;
      }
    }
    if (!/[가-힣]/.test(s.text)) s.text = s.text.replace(/^tl;?dr[:,]?\s+(?=\S)/i, 'Summarize ').replace(/^eli5[:,]?\s+(.+)$/i, 'Explain $1 in simple terms').replace(/^email\s+(?:to|for)\s+(?=\S)/i, 'Write an email to ');
    const pre = classify({ ...s });
    const bareTask = pre === 'task' && !RE.request.test(s.text) && !/[가-힣](?:해|해요|줘|줘요|함|하자|할래|해라|하기)$/.test(s.text);
    if (!['task', 'request', 'question'].includes(pre) || bareTask) {
      const conv = implicitRequest(s, taskSeen);
      if (conv) { s.text = conv; s.implicit = true; }
    }
    s.cat = classify(s);
    if (s.addon && ['task', 'request'].includes(s.cat)) s.cat = 'constraint';
    if (['task', 'request', 'question'].includes(s.cat)) taskSeen = true;
  }

  for (let i = segs.length - 1; i >= 0; i--) {
    if (segs[i].cat !== 'drop') continue;
    const prev = segs[i - 1];
    const m = prev && !prev.label && !prev.bullet && prev.text.match(/^(.*[가-힣])(?:고 싶(?:은데|어|어요|습니다|어서)|(?:으)?려(?:는데|고 하는데|고 해|고 합니다))[.]?$/);
    if (m) {
      const stem = m[1];
      const last = stem.slice(-1);
      const neun = jongOf(last) === 8 ? `${stem.slice(0, -1)}${String.fromCharCode(last.charCodeAt(0) - 8)}는` : `${stem}는`; // 만들 → 만드는
      prev.text = `${neun} 것을 도와줘`;
      prev.cat = 'task';
      prev.implicit = true;
      prev.bg = false;
    }
    segs.splice(i, 1);
  }
  // "온습도 로거를 만들고 있어", "프로젝트 만들었어" 같은 서술은, 따로 요청이 있을 때는 작업이 아니라 배경
  {
    const explicit = segs.some((x) => (['task', 'request'].includes(x.cat) && RE.request.test(x.text) && !isStatement(x.text)) || x.cat === 'question');
    if (explicit) for (const x of segs) {
      if (x.cat === 'task' && !x.implicit && !x.label && !RE.request.test(x.text) && isStatement(x.text)) x.cat = RE.goal.test(x.text) ? 'goal' : 'context';
    }
  }

  // 예시 안의 인용 표현과 덧붙인 조건 분리: "'함께 만드는 내일' 같은 느낌으로 짧고 임팩트 있게"
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s.cat !== 'example') continue;
    const body = s.text.replace(RE.example, '').trim();
    const m = body.match(/['"“‘]([^'"”’]+)['"”’]/);
    if (!m) continue;
    const rest = body.replace(m[0], '').replace(/^\s*(?:같은|처럼|같이)?\s*(?:느낌|스타일|분위기)?(?:으로|로)?\s*/, '').trim();
    s.text = m[1];
    s.exampleClean = true;
    if (rest.length > 1) segs.splice(i + 1, 0, { ...s, text: rest, cat: 'constraint', exampleClean: false });
  }

  // 쉼표로 나열된 조건 쪼개기: "짧게, 친근하게, 표로"
  const expanded = [];
  for (const s of segs) {
    if (s.cat === 'constraint' || s.cat === 'format') {
      const parts = s.text.replace(/\([^()]*\)/g, (m) => m.replace(/,/g, '\u2063')).split(/\s*(?:(?<!\d),|,(?!\d))\s*/).filter(Boolean).map((x) => x.replace(/\u2063/g, ','));
      if (parts.length > 1 && parts.every((p) => { const f = flagsOf(p); return f.fmt || f.len || f.tone || f.lang || f.neg || f.count || f.aud; })) {
        for (const p of parts) { const n = { ...s, text: p }; n.cat = classify(n); expanded.push(n); }
        continue;
      }
    }
    expanded.push(s);
  }

  // 붙어서 이어진 조건 쪼개기: "50만원 정도 실용적인 것으로 3개만", "대학교 동기 3분 정도 감동적이면서 웃기게"
  for (let i = 0; i < expanded.length; i++) {
    const s = expanded[i];
    if (!['constraint', 'format', 'context', 'audience'].includes(s.cat) || s.bullet || s.label || s.bg || s.reason) continue;
    const f = s.flags || flagsOf(s.text);
    if (f.req || f.verb || f.q) continue;
    {
      const bare = s.text.replace(/[.!]+$/, '');
      const elliptical = /(게|로|만|정도|이내|이하|내외|개|분|자|줄|쪽|원|것|걸)$/.test(bare);
      if (isStatement(bare) || (!elliptical && bare.split(/\s+/).length >= 5 && /[가-힣A-Za-z0-9](?:은|는|이|가)\s/.test(bare))) continue;
    }
    let marked = s.text
      .replace(CHAIN_SPLIT_RE, '$1\u0001')
      .replace(/((?:정도|이내|이하|내외|미만|것으로|걸로)|(?:않|없|있|하|되|롭|답|럽|스럽)게)\s+(?!(?:됩|돼|되[고는며]|입니다|이고|이며|인데|이에요|예요|걸[리려립]|듭니다|들어|소요|남았|남습|있습|없습|필요))(?!\S+\s?(?:포함|제외|대상|기준|위주|중심|한정|만)(?:\s|$|[.,]))(?=\S)/g, '$1\u0001')
      .replace(/(?<!예산|비용|가격|금액|한도|분량|길이|시간|기간|총|약|최대|최소|각각|인당|월|연|하루|일주일|데|는데)\s+(?=\d+\s?(?:분|초|자|글자|단어|줄|페이지|쪽|만\s?원|원|연|행)(?![가-힣]))/g, '\u0001')
      .replace(/\u0001(?=(?:이내|이하|내외|정도|미만|분량|이상|안팎|안에|안으로|내로|내에|만에)(?:로|으로|에)?요?(?:\s|$|[.,]))/g, ' ');
    const parts = marked.split('\u0001').map((x) => x.trim()).filter(Boolean);
    if (parts.length < 2 || parts.some((x) => x.replace(/\s/g, '').length < 2)) continue;
    const news = parts.map((x) => { const n = { ...s, text: x }; n.cat = classify(n); return n; });
    expanded.splice(i, 1, ...news);
    i += news.length - 1;
  }

  // 라벨 없는 글머리(-) 줄: 조건/형식이 아니면 "포함할 내용"
  for (const s of expanded) {
    if (s.bullet && ['context', 'constraint', 'goal', 'audience'].includes(s.cat)) {
      const f = s.flags || flagsOf(s.text);
      if (!(f.tone || f.len || f.neg || f.fmtAdv || f.lang)) s.cat = 'detail';
    }
  }
  // 라벨 "대상:"은 통째로 대상 정보
  for (const s of expanded) if (s.label === 'audience') s.audienceLabel = true;

  // "X 무슨 의미야" + "원문이랑 같이 해석" → "X 무슨 의미인지 원문과 함께 해석해 줘" (목적어 없는 작업은 앞 질문과 합침)
  for (let i = 1; i < expanded.length; i++) {
    const q = expanded[i - 1], t = expanded[i];
    if (q.cat !== 'question' || !['task', 'request'].includes(t.cat) || q.bullet || t.bullet) continue;
    if (/[을를]\s/.test(t.text) || t.text.split(/\s+/).length > 4) continue;
    if (!/^(?:\S+(?:과|와|랑|이랑)\s(?:같이|함께)|같이|함께|간단히|쉽게|자세히|예시와|예문과)\s/.test(t.text)) continue;
    const m = q.text.replace(/\?$/, '').match(/^(.*?)(무슨 의미|무슨 뜻|뭐|무엇|어떤 의미|어떤 뜻)(?:이야|야|임|인가요|인데|일까|일까요|인지)?$/);
    if (!m) continue;
    const head = m[2] === '뭐' ? '무엇' : m[2];
    t.text = `${m[1]}${head}인지 ${t.text}`;
    t.cat = 'task';
    expanded.splice(i - 1, 1);
    i--;
  }

  // 질문 뒤에 붙은 짧은 영어 지시("show formula")는 요구사항
  for (let i = 1; i < expanded.length; i++) {
    const t = expanded[i];
    if (lang === 'en' && ['task', 'request'].includes(t.cat) && expanded.slice(0, i).some((x) => x.cat === 'question')
      && t.text.split(/\s+/).length <= 4 && /^(?:please\s+)?(?:show|include|add|give|list|explain|with)\b/i.test(t.text)) t.cat = 'constraint';
  }

  // 가리키는 말로 시작하는 요청은 바로 앞 배경절과 묶는다: "…깨질 수 있는데, 이걸 방지하는 방법도 알려 줘"
  for (let i = 1; i < expanded.length; i++) {
    const t = expanded[i], prev = expanded[i - 1];
    if (!['task', 'request', 'question'].includes(t.cat) || prev.cat !== 'context' || !prev.bg || prev.bullet || prev.label || t.bullet) continue;
    if (!/^(?:이걸|이거|그걸|그거|이것을|이를|이게|이런 문제|이 문제)(?:\s|$)/.test(t.text)
      && !/^(?:초안|답장|답변|요약|번역|수정|검토|피드백|첨삭|정리)(?:\s?작성)?(?:을|를)?\s?(?:도와|부탁|해\s?(?:줘|주세요))[가-힣\s]*[.!]?$/.test(t.text)) continue;
    t.text = `${prev.text.replace(/[,.]+$/, '')}, ${t.text}`;
    expanded.splice(i - 1, 1);
    i--;
  }

  // 2차: 주 작업 정하기 → 나머지 "요청"은 요구사항으로
  let mainIdx = expanded.findIndex((s) => s.cat === 'task');
  if (mainIdx === -1) mainIdx = expanded.findIndex((s) => s.cat === 'request');
  expanded.forEach((s, i) => {
    if (s.cat === 'request') s.cat = i === mainIdx || /[가-힣A-Za-z0-9)]{2,}(?:도|을|를)\s(?:꼭\s)?부탁[가-힣]*[.!]?$/.test(s.text) ? 'task' : 'constraint';
  });

  // 요청이 아닌데 작업으로 분류된 조각 정리
  for (const s of expanded) {
    if (s.cat !== 'task' || s.label || s.bullet) continue;
    const f = s.flags || flagsOf(s.text);
    // "…피드백이 많았다고 해서", "…티가 나는 것 같고", "…이고" 처럼 말이 끝나지 않았거나 사정을 말한 문장
    if (!f.req && !s.implicit && !NEED_TASK_RE.test(s.text) && /(?:서요?|니까요?|[가-힣]고요?|이야|거든요?|같아요?|다고 합니다|다고 해요?|다고 함|다는데|라는데|래요?|던데|세금|부담)[.!]?$/.test(s.text) && s.text.replace(/\s/g, '').length > 12) s.cat = 'context';
  }
  // "틀 잡아줘 아니 그냥 초안을 써줘" — 말을 고친 경우 앞 요청은 버림
  for (let i = expanded.length - 1; i > 0; i--) {
    const s = expanded[i];
    if (s.cat === 'task' && /^아니(?:다)?,?\s(?:그냥\s|차라리\s)?\S/.test(s.text) && expanded[i - 1].cat === 'task' && !expanded[i - 1].label) {
      s.text = s.text.replace(/^아니(?:다)?,?\s(?:그냥\s|차라리\s)?/, '');
      expanded.splice(i - 1, 1);
    }
  }
  // "뭐라고 써야 할지 모르겠어"는 다른 요청이 있으면 푸념(배경)으로 둠
  {
    const real = expanded.filter((s) => s.cat === 'task' && !s.dunno);
    if (real.length) for (const s of expanded) if (s.cat === 'task' && s.dunno) { s.cat = 'context'; s.text = s.dunno; s.implicit = false; }
  }
  // 주 요청 찾기: 작업이 없거나 전부 "…도 알려 줘"처럼 덧붙인 요청뿐이면,
  // 본 요청(조건으로 밀린 요청문 · "…써야 합니다" · "…이 필요합니다" · 물음표 없는 질문)을 올림
  {
    const taskSegs = expanded.filter((s) => s.cat === 'task');
    const hasQ = expanded.some((s) => s.cat === 'question');
    if ((taskSegs.length && taskSegs.every((s) => ADDITIVE_RE.test(s.text))) || (!taskSegs.length && hasQ)) {
      const plain = (s) => !s.label && !s.bullet && !s.bg && !s.reason;
      const isReq = (s) => s.flags && (s.flags.req || (lang === 'en' && s.flags.verb));
      const cand = expanded.find((s) => plain(s) && ['constraint', 'format', 'audience'].includes(s.cat) && isReq(s) && (s.flags.verb || /[가-힣A-Za-z0-9)](?:을|를)\s/.test(s.text)) && !ADDITIVE_RE.test(s.text) && !END_ADJUST_RE.test(s.text) && s.text.replace(/\s/g, '').length >= 5 && (lang !== 'en' || s.text.split(/\s+/).length >= 5))
        || expanded.find((s) => plain(s) && ['context', 'goal'].includes(s.cat) && (NEED_TASK_RE.test(s.text) || WANT_TASK_RE.test(s.text) || NEED_NOUN_RE.test(s.text)));
      if (cand) {
        cand.cat = 'task';
        cand.text = cand.text.replace(NEED_TASK_RE, '$1 줘');
        cand.promoted = true;
      } else if (taskSegs.length && !hasQ && lang !== 'en') {
        // "…일본어로 어떻게 말해" — 물음표 없는 질문이 조건으로 밀린 경우
        const q = expanded.find((s) => plain(s) && ['constraint', 'format'].includes(s.cat) && s.flags && s.flags.qWord && !s.flags.req && /(해|야|지|까|나|돼|어|니|냐)$/.test(s.text));
        if (q) q.cat = 'question';
      }
    }
  }

  const pick = (cat) => expanded.filter((s) => s.cat === cat);
  for (const s of expanded) s.text = s.text.replace(/\u2060/g, ' ');
  const P = (s, kind) => polish(s.text, kind, lang);

  // 작업도 질문도 없으면 승격: ① 동사가 있는 요청형 형식/조건 ② "~써야 하는데" 배경 ③ 목표
  if (!pick('task').length && !pick('question').length) {
    const reqLike = expanded.find((s) => ['format', 'constraint'].includes(s.cat) && s.flags && s.flags.req && s.flags.verb)
      || expanded.find((s) => ['format', 'constraint', 'audience'].includes(s.cat) && s.flags && s.flags.req && !s.bullet && !s.label && !/^(?:[가-힣]{1,6}(?:게|히)|[가-힣]{1,8}(?:으로|로))\s?(?:해|써|적어|만들어)?\s?(?:줘|주세요)[.!]?$/.test(s.text));
    const needTo = expanded.find((s) => ['context', 'goal'].includes(s.cat) && RE.taskVerb.test(s.text) && /야\s?(?:되는데|하는데|돼|되|해|함|된다|한다)$/.test(s.text));
    const INTENT_RE = /(쓰|작성하|만들|짜|정리하|준비하|[가-힣]하)(?:으)?려(?:는데|고 하는데|고 해|고 함|고)$/;
    const intent = expanded.find((s) => ['context', 'goal'].includes(s.cat) && INTENT_RE.test(s.text) && RE.taskVerb.test(s.text));
    if (intent) {
      intent.cat = 'task';
      intent.text = intent.text.replace(INTENT_RE, (m, v) => ({ 쓰: '작성해', 작성하: '작성해', 만들: '만들어', 짜: '짜', 정리하: '정리해', 준비하: '준비해' }[v] || `${v.slice(0, -1)}해`) + ' 줘');
    } else if (needTo) { needTo.cat = 'task'; needTo.text = needTo.text.replace(/야\s?(?:되는데|하는데|돼|되|해|함|된다|한다)$/, ' 줘'); }
    else if (reqLike) reqLike.cat = 'task';
    else if (pick('goal').length) pick('goal')[0].cat = 'task';
    else {
      // 키워드만 나열한 요청: 요청문으로 바꿀 수 있는 첫 조각을 작업으로
      const usable = (s) => ['context', 'constraint', 'format'].includes(s.cat) && !s.bg && !s.reason && !s.label && !s.bullet && !isStatement(s.text);
      const hasKey = (s) => TERSE_VERBS.some(([re]) => { re.lastIndex = 0; return re.test(s.text); });
      const order = lang === 'en' ? expanded : [...expanded.filter((s) => usable(s) && hasKey(s)), ...expanded.filter((s) => usable(s) && !hasKey(s))];
      for (const s of order) {
        if (!usable(s)) continue;
        const f = s.flags || flagsOf(s.text);
        // 순수한 형식·분량 조각("표로", "3줄로")은 건너뜀
        if (s.cat !== 'context' && s.text.replace(/\s/g, '').length <= 8 && (f.fmtAdv || f.len || f.tone || f.lang)) continue;
        const conv = lang === 'en' ? terseRequestEn(s.text) : terseRequest(s.text);
        if (!conv) continue;
        s.text = conv; s.cat = 'task'; s.implicit = true;
        break;
      }
    }
  }
  // 고민만 털어놓은 글("이직할지 말지 고민이야"): 조언을 구하는 말로 봄
  if (lang !== 'en' && !blocks.length && !pick('task').length && !pick('question').length
    && expanded.some((s) => ['context', 'goal'].includes(s.cat) && /(고민|걱정|막막|답답|모르겠|힘들|어렵)/.test(s.text))) {
    expanded.push({ cat: 'task', text: '이 상황에서 어떻게 하면 좋을지 조언해 줘', implicit: true, flags: flagsOf('조언해 줘') });
  }
  // 목적어 없이 동사만 남은 작업("써줘", "봐줘"): 앞에서 말한 상황을 가리키도록 보완
  if (lang !== 'en' && (blocks.length || expanded.some((s) => ['context', 'goal'].includes(s.cat)))) {
    for (const s of pick('task')) {
      const bare = s.text.replace(/^(?:좀|한번|한 번|그냥|일단)\s/, '').replace(/[.!]+$/, '').replace(/\s/g, '');
      const m = bare.match(/^(써|작성해|만들어|짜|봐|확인해|검토해|고쳐|수정해|다듬어|알려|설명해|정리해|도와)(?:줘|주세요|줄래|주라|줘요|주실래요)$/);
      if (!m) continue;
      s.text = ({ 써: '설명한 상황에 맞는 글을 작성해 줘', 작성해: '설명한 상황에 맞는 글을 작성해 줘', 만들어: '설명한 내용에 맞게 만들어 줘', 짜: '설명한 내용에 맞게 짜 줘', 봐: '설명한 내용을 검토해 줘', 확인해: '설명한 내용을 확인해 줘', 검토해: '설명한 내용을 검토해 줘', 고쳐: '설명한 내용을 고쳐 줘', 수정해: '설명한 내용을 수정해 줘', 다듬어: '설명한 내용을 다듬어 줘', 알려: '설명한 상황에서 어떻게 하면 좋을지 알려 줘', 설명해: '설명한 내용에 대해 자세히 설명해 줘', 정리해: '설명한 내용을 정리해 줘', 도와: '설명한 상황을 해결할 수 있게 도와줘' })[m[1]];
      if (blocks.length && !['써', '작성해', '만들어', '짜', '알려', '도와'].includes(m[1])) {
        const b = blocks[0];
        const noun = b.kind === 'code' ? (b.lang === 'sql' ? '쿼리' : '코드') : b.kind === 'log' ? '로그' : '글';
        s.text = `아래 ${noun}${josaObj(noun)} ${{ 봐: '검토해', 확인해: '확인해', 검토해: '검토해', 고쳐: '고쳐', 수정해: '수정해', 다듬어: '다듬어', 설명해: '설명해', 정리해: '정리해' }[m[1]]} 줘`;
      }
      s.implicit = true;
    }
  }
  const tasks = pick('task').map((s) => P(s, 'task'));
  // "고치는 방법을 알려 주세요." → "이 문제를 고치는 방법을 알려 주세요." (배경이 있을 때만)
  if (tasks.length && lang === 'ko' && pick('context').length && /^(고치|해결하|개선하|줄이|없애|막)는 (방법|법)/.test(tasks[0])) tasks[0] = `이 문제를 ${tasks[0]}`;
  // "최적화해 주세요." 처럼 대상이 없는 작업 + 붙여 넣은 자료 → "아래 쿼리를 최적화해 주세요."
  if (tasks.length && blocks.length === 1 && lang === 'ko') {
    const bare = tasks[0].match(/^([가-힣]{2,5})(해 주세요\.?)$/);
    if (bare) {
      const b = blocks[0];
      const noun = b.kind === 'code' ? (b.lang === 'sql' ? '쿼리' : '코드') : b.kind === 'log' ? '로그' : '글';
      tasks[0] = `아래 ${noun}${josaObj(noun)} ${bare[1]}${bare[2]}`;
    }
  }
  const details = pick('detail').map((s) => P(s, 'constraint'));
  // "쇼츠도 해야 되나 고민이야" → 질문 뒤 "고민이야"는 군더더기
  for (let i = expanded.length - 1; i > 0; i--) {
    if (expanded[i - 1].cat === 'question' && /^(?:고민(?:이야|임|이에요|입니다|돼|됨|중이야|중|이네|이다)?|궁금(?:해|함|하네|합니다))$/.test(expanded[i].text)) expanded.splice(i, 1);
  }
  // 막연한 질문("왜 그런가요?")은 바로 앞의 증상 설명을 붙여서 묻는다
  for (let i = 1; i < expanded.length; i++) {
    const q = expanded[i], prev = expanded[i - 1];
    if (q.cat !== 'question' || prev.cat !== 'context' || prev.bullet || prev.label || q.bullet) continue;
    if (!/^(왜|어떡해|어떻게|왜 그래|왜그래|왜 이래|왜 이럼|왜 안 ?돼|어떻게 해|어떡하지|뭐가 문제|무슨 문제|원인이 뭐)[가-힣\s]{0,8}\??$/.test(q.text)) continue;
    if (pick('question').length > 1) continue;
    q.lead = prev;
    prev.cat = 'lead';
  }
  const questions = pick('question').map((s) => (s.lead ? `${P(s.lead, 'context')} ${P(s, 'question')}` : P(s, 'question')));
  const context = pick('context').map((s) => P(s, 'context'));
  const goals = pick('goal').map((s) => P(s, 'context'));
  const constraints = pick('constraint').map((s) => P(s, 'constraint'));
  const formats = pick('format').map((s) => P(s, 'constraint'));
  const audienceSegs = pick('audience').map((s) => P(s, 'constraint'));
  const examples = pick('example').map((s) => (s.exampleClean ? s.text : s.text.replace(RE.example, '').replace(/^[\s,:]+/, '').trim())).filter(Boolean);
  let userRole = pick('role').map((s) => polishRole(s.text, lang)).join(' ');
  if (!userRole && lang === 'en') {
    for (let i = 0; i < tasks.length; i++) {
      const m = tasks[i].match(/^(?:can you |could you |would you |please )?act as (an? |the |my )?([a-z][a-z \-]{2,40}?)(?:\s+and\s+|,\s*|\.\s*$)/i);
      if (!m) continue;
      const art = (m[1] || '').trim().toLowerCase();
      userRole = `You are ${art === 'my' ? 'my' : /^[aeiou]/i.test(m[2]) ? 'an' : 'a'} ${m[2].trim()}.`;
      const rest = tasks[i].slice(m[0].length).trim();
      if (rest) tasks[i] = rest.charAt(0).toUpperCase() + rest.slice(1); else tasks.splice(i, 1);
      break;
    }
  }

  const spec = extractSpec(expanded, lang);
  const fullText = expanded.map((s) => s.text).join(' ') + ' ' + blocks.map((b) => b.kind === 'code' ? 'code' : '').join(' ');
  const hasCode = blocks.some((b) => b.kind === 'code' || b.kind === 'log');
  const { type, scores } = detectType(expanded.map((s) => s.text).join(' ') + (hasCode ? ' code code' : ''), tasks[0], hasCode, questions[0] || '');
  const missing = findMissing(type, spec, expanded, blocks, fullText, tasks, questions);

  // 질문이 여러 개면 첫 질문 하나를 '목표'로 내세우지 않는다
  const vagueQ = questions.length === 1 && (/^(어떻게|왜|무엇을|뭘|어떡)[가-힣\s]{0,12}\?$/.test(questions[0]) || pick('question').some((s) => s.lead));
  // 요청이 전부 "…도 써 줘"처럼 덧붙인 말이면, 질문이 본론 → 질문을 앞에 둠
  const questionsFirst = questions.length > 0 && tasks.length > 0 && pick('task').every((s) => !s.promoted && ADDITIVE_RE.test(s.text));
  const objective = tasks[0] && !questionsFirst ? toTitle(tasks[0], lang) : (questions.length === 1 && !vagueQ ? questions[0].replace(/\?$/, '') : '');
  const subgenre = detectSubgenre(fullText);

  return {
    lang,
    type,
    typeScores: scores,
    codeLang: type === 'coding' ? (detectCodeLang(fullText) || prettyLang(blocks.find((b) => b.kind === 'code' && b.lang)?.lang)) : '',
    objective,
    questionsFirst,
    subgenre,
    tasks,
    details,
    questions,
    context,
    goals,
    audience: spec.audience,
    audienceSegs,
    constraints,
    formats,
    examples,
    userRole,
    data: blocks.map((b, i) => ({ ...b, id: i + 1 })),
    spec,
    missing: missing.map((k) => ({ key: k, label: MISSING_TEXT[k][lang] || MISSING_TEXT[k].ko, labels: MISSING_TEXT[k] })),
    segments: expanded.map((s) => ({ text: s.text, cat: s.cat })),
    stats: { fillers: fillerCount, segments: expanded.length, inputChars: input.length },
  };
}
