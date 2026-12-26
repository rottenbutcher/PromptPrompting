// 분야별(일상 · 문학 · 공학) "막 쓴 질문" 모음 — 어떤 분야의 질문이든 AI가 알아듣는 프롬프트로 정확히 바뀌는지 시험합니다.
// expect: 기대 작업 유형(여러 개 허용), must: 결과에 꼭 남아야 할 핵심 표현, data: 원문 그대로 보존돼야 할 자료

const STORY = '그날 밤, 비는 그치지 않았다. 민준은 낡은 우산을 접으며 골목 끝 불 꺼진 서점 앞에 멈춰 섰다. 문틈으로 희미한 빛이 새어 나오고 있었다.';
const MY_POEM = '새벽이 오면\n너의 이름을 부른다\n대답 없는 창가에\n바람만 머문다';
const ABSTRACT = '본 연구에서는 딥러닝 기반의 균열 검출 모델을 제안한다. 제안한 모델은 기존 방법 대비 검출 정확도를 12% 향상시켰다.';
const ARDUINO = 'void setup() {\n  Serial.begin(9600);\n}\nvoid loop() {\n  Serial.println("hello");\n  delay(1000);\n}';

export const DOMAIN_CASES = [
  /* ---------------- 일상 ---------------- */
  { id: 'd-cook', domain: '일상', expect: ['advice', 'brainstorm', 'qa'], input: '냉장고에 계란이랑 양파 김치밖에 없는데 저녁 뭐 해먹지 ㅋㅋ 20분 안에 되는걸로', must: ['계란', '양파', '김치', '20분'] },
  { id: 'd-health', domain: '일상', expect: ['advice', 'qa'], input: '요즘 아침마다 두통이 있는데 커피를 끊어야 하나? 하루에 3잔 마심 병원 가봐야 될까', must: ['두통', '커피', '3잔', '병원'] },
  { id: 'd-travel', domain: '일상', expect: ['planning'], input: '다음달에 부모님 모시고 제주도 2박3일 가는데 아빠가 무릎이 안좋으셔서 많이 안걷는 코스로 일정 짜줘 렌트카 있음', must: ['제주도', '2박3일', '무릎', '렌트카'] },
  { id: 'd-parenting', domain: '일상', expect: ['advice'], input: '7살 아들이 밥을 너무 안먹어요 어떻게 해야되나요 간식은 좋아함', must: ['7살', '밥', '간식'] },
  { id: 'd-apology', domain: '일상', expect: ['writing', 'advice'], input: '여자친구랑 싸웠는데 내가 약속 시간에 늦어서 화났거든 어떻게 사과하면 좋을까 카톡으로 보낼 메시지 써줘', must: ['약속', '카톡', '사과'] },
  { id: 'd-laptop', domain: '일상', expect: ['advice', 'analysis'], input: '노트북 사려는데 예산 150만원이고 주로 문서작업이랑 가끔 영상편집 맥북이랑 그램 중에 뭐가 나음?', must: ['150만원', '맥북', '그램', '영상편집'] },
  { id: 'd-moving', domain: '일상', expect: ['explanation', 'advice'], input: '이사 처음 해보는데 전입신고랑 확정일자 이런거 뭐 해야되는지 순서대로 알려줘', must: ['전입신고', '확정일자', '순서'] },
  { id: 'd-pet', domain: '일상', expect: ['advice', 'qa'], input: '강아지가 초콜릿을 조금 먹었어요 어떡해요 말티즈 3kg', must: ['초콜릿', '말티즈', '3kg'] },
  { id: 'd-money', domain: '일상', expect: ['advice'], input: '월급 250 받는데 적금이랑 주식 비율 어떻게 나누는게 좋을까 사회초년생임 목돈 모으고 싶어', must: ['250', '적금', '주식', '사회초년생', '목돈'] },
  { id: 'd-clothes', domain: '일상', expect: ['advice', 'qa'], input: '내일 서울 영하 5도래 출근할때 뭐 입지', must: ['영하 5도', '출근'] },
  { id: 'd-gift', domain: '일상', expect: ['brainstorm', 'advice'], input: '엄마 환갑 선물 추천해줘 50만원 정도 실용적인걸로 3개만', must: ['환갑', '50만원', '실용적', '3개'] },
  { id: 'd-sleep', domain: '일상', expect: ['advice'], input: '밤에 잠이 안와요 폰 보다가 새벽 3시에 자는데 고치는 방법', must: ['새벽 3시', '폰'] },
  { id: 'd-mold', domain: '일상', expect: ['explanation', 'advice', 'qa'], input: '화장실 곰팡이 락스 말고 없애는 법 있음?', must: ['곰팡이', '락스'] },
  { id: 'd-speech', domain: '일상', expect: ['writing'], input: '결혼식 축사 써줘 친구 결혼식이고 대학교 동기 3분 정도 감동적이면서 웃기게', must: ['축사', '대학교 동기', '3분'] },
  { id: 'd-complaint', domain: '일상', expect: ['writing', 'email'], input: '택배가 일주일째 안와서 쇼핑몰에 항의 글 쓰려는데 너무 감정적이지 않게 써줘 주문번호는 나중에 넣을게', must: ['택배', '일주일', '감정적', '주문번호'] },
  { id: 'd-diet', domain: '일상', expect: ['planning', 'advice'], input: '키 170 몸무게 80인데 3개월에 10키로 빼려면 식단 어떻게 짜?', must: ['170', '80', '3개월', '식단'] },

  /* ---------------- 문학 ---------------- */
  { id: 'l-poem', domain: '문학', expect: ['writing'], input: '가을 낙엽 주제로 시 한편 써줘 너무 뻔하지 않게 4연 정도 그리고 마지막은 희망적으로', must: ['낙엽', '4연', '희망'] },
  { id: 'l-azalea', domain: '문학', expect: ['explanation'], input: '김소월 진달래꽃 해석해줘 반어법이 뭔지도 같이 시험 공부중이야', must: ['진달래꽃', '반어법', '시험'] },
  { id: 'l-kafka', domain: '문학', expect: ['explanation', 'analysis', 'qa'], input: '카프카 변신에서 그레고르가 벌레로 변한게 뭘 상징하는거야? 레포트 쓰는중', must: ['변신', '그레고르', '상징', '레포트'] },
  { id: 'l-snape', domain: '문학', expect: ['analysis'], input: '해리포터에서 스네이프 교수 캐릭터가 입체적인 이유 분석해줘 근거는 책 내용으로', must: ['스네이프', '입체적', '근거'] },
  { id: 'l-continue', domain: '문학', expect: ['writing'], input: `이 소설 뒷부분 이어서 써줘 분위기 유지하면서\n${STORY}`, must: ['분위기'], data: [STORY] },
  { id: 'l-hemingway', domain: '문학', expect: ['writing'], input: '헤밍웨이 스타일로 바다에 관한 짧은 단편 써줘 문장 짧게 1000자 이내', must: ['헤밍웨이', '바다', '1000자'] },
  { id: 'l-report', domain: '문학', expect: ['writing'], input: '어린왕자 독후감 써야 되는데 중학생 수준으로 800자 내 생각 위주로', must: ['어린왕자', '독후감', '중학생', '800자'] },
  { id: 'l-metaphor', domain: '문학', expect: ['explanation'], input: '은유랑 직유 차이 예문이랑 같이 설명해줘 쉽게', must: ['은유', '직유', '예문', '쉽게'] },
  { id: 'l-sijo', domain: '문학', expect: ['writing'], input: '시조 형식으로 봄 풍경 하나 지어줘 3장 6구 맞춰서', must: ['시조', '봄', '3장 6구'] },
  { id: 'l-hamlet', domain: '문학', expect: ['explanation', 'qa'], input: '햄릿 to be or not to be 독백 무슨 의미야 원문이랑 같이 해석', must: ['햄릿', 'to be or not to be', '원문'] },
  { id: 'l-lyrics', domain: '문학', expect: ['writing'], input: '잔잔한 발라드 가사 써줘 이별 후에 혼자 남은 방 느낌 후렴구 반복되게', must: ['발라드', '이별', '후렴'] },
  { id: 'l-scifi', domain: '문학', expect: ['writing', 'brainstorm', 'planning'], input: 'SF 단편 소설 플롯 짜줘 배경은 2150년 화성 주인공은 기억을 잃은 로봇 반전 있게', must: ['플롯', '2150년', '화성', '로봇', '반전'] },
  { id: 'l-feedback', domain: '문학', expect: ['review'], input: `내가 쓴 시인데 피드백 좀 해줘\n${MY_POEM}`, must: ['피드백'], data: [MY_POEM] },
  { id: 'l-chunhyang', domain: '문학', expect: ['summary', 'brainstorm'], input: '춘향전 내용 요약해주고 현대적으로 각색하면 어떤 이야기가 될지 아이디어 3개', must: ['춘향전', '요약', '각색', '3개'] },
  { id: 'l-names', domain: '문학', expect: ['brainstorm'], input: '판타지 소설 주인공 이름 지어줘 북유럽 느낌 여자 이름 10개', must: ['판타지', '북유럽', '10개'] },
  { id: 'l-essay', domain: '문학', expect: ['writing'], input: '수필 써줘 주제는 할머니 손맛 담담한 문체로', must: ['수필', '할머니', '담담'] },

  /* ---------------- 공학 ---------------- */
  { id: 'e-led', domain: '공학', expect: ['math', 'qa', 'explanation'], input: 'LED 3개 직렬로 연결하는데 전원 12V면 저항 몇옴 써야돼? LED 순방향 전압 2V 전류 20mA', must: ['LED', '직렬', '12V', '2V', '20mA', '저항'] },
  { id: 'e-beam', domain: '공학', expect: ['math'], input: '길이 4m 단순지지보 중앙에 집중하중 10kN 걸릴때 최대 굽힘모멘트 구하는 과정 보여줘', must: ['4m', '단순지지보', '10kN', '굽힘모멘트'] },
  { id: 'e-pid', domain: '공학', expect: ['advice', 'explanation', 'coding'], input: '모터 속도 제어하는데 PID 튜닝을 어떻게 해야 될지 모르겠어 오버슈트가 너무 큼 지금 Kp 2 Ki 0.5 Kd 0', must: ['PID', '오버슈트', 'Kp 2', 'Ki 0.5', 'Kd 0'] },
  { id: 'e-carnot', domain: '공학', expect: ['math', 'explanation'], input: '카르노 사이클 효율 공식 유도해줘 고온 600K 저온 300K일때 효율도', must: ['카르노', '600K', '300K'] },
  { id: 'e-fft', domain: '공학', expect: ['coding'], input: '파이썬으로 센서 데이터 FFT 해서 주파수 성분 그래프 그리는 코드 짜줘 샘플링 1kHz', must: ['FFT', '1kHz', '그래프'] },
  { id: 'e-db', domain: '공학', expect: ['coding'], input: '쇼핑몰 DB 설계해줘 회원 상품 주문 테이블 필요하고 ERD 형태로 MySQL 기준', must: ['MySQL', '회원', '상품', '주문', 'ERD'] },
  { id: 'e-tcp', domain: '공학', expect: ['explanation', 'analysis'], input: 'TCP랑 UDP 차이 표로 정리해줘 면접 준비중', must: ['TCP', 'UDP', '표', '면접'] },
  { id: 'e-arduino', domain: '공학', expect: ['coding'], input: `아두이노에서 이 코드 돌리면 시리얼 모니터에 이상한 글자만 나와 왜그래\n\`\`\`\n${ARDUINO}\n\`\`\``, must: ['시리얼 모니터', '왜'], data: ['Serial.begin(9600);', 'delay(1000);'] },
  { id: 'e-overfit', domain: '공학', expect: ['advice', 'explanation', 'coding'], input: '모델 학습하는데 train 정확도 99% val 정확도 70%야 과적합인거지? 해결 방법 우선순위대로', must: ['99%', '70%', '과적합', '우선순위'] },
  { id: 'e-material', domain: '공학', expect: ['analysis'], input: '자전거 프레임 소재로 알루미늄 카본 티타늄 비교해줘 무게 강성 가격 기준으로 표', must: ['알루미늄', '카본', '티타늄', '강성', '표'] },
  { id: 'e-reynolds', domain: '공학', expect: ['math', 'explanation'], input: '레이놀즈 수가 뭔지 그리고 관 지름 5cm 유속 2m/s 물일때 층류인지 난류인지', must: ['레이놀즈', '5cm', '2m/s', '층류', '난류'] },
  { id: 'e-concrete', domain: '공학', expect: ['qa', 'research', 'explanation'], input: '콘크리트 양생 기간 겨울에는 얼마나 해야돼? 시방서 기준 있으면 같이', must: ['콘크리트', '양생', '겨울', '시방서'] },
  { id: 'e-matlab', domain: '공학', expect: ['coding'], input: 'MATLAB으로 2차 시스템 계단응답 그리는 코드 감쇠비 0.5 고유진동수 10rad/s', must: ['MATLAB', '계단응답', '0.5', '10rad/s'] },
  { id: 'e-heater', domain: '공학', expect: ['math', 'qa'], input: '단상 220V에 2kW 히터 쓰면 전류 몇 A야? 차단기 몇 A짜리 써야 돼', must: ['220V', '2kW', '차단기'] },
  { id: 'e-sql', domain: '공학', expect: ['coding'], input: "이 쿼리 너무 느린데 최적화 해줘 SELECT * FROM orders WHERE YEAR(created_at) = 2024 AND status = 'paid' 인덱스는 created_at에 있음", must: ['최적화', '인덱스'], data: ["SELECT * FROM orders WHERE YEAR(created_at) = 2024 AND status = 'paid'"] },
  { id: 'e-git', domain: '공학', expect: ['explanation', 'coding'], input: 'git에서 실수로 커밋한 비밀번호 파일 히스토리에서 완전히 지우는 법', must: ['git', '비밀번호', '히스토리'] },
  { id: 'e-solidworks', domain: '공학', expect: ['explanation', 'qa'], input: '솔리드웍스에서 스윕이랑 로프트 차이가 뭐야', must: ['솔리드웍스', '스윕', '로프트'] },
  { id: 'e-abstract', domain: '공학', expect: ['translation'], input: `논문 초록 영어로 번역해줘 공학 논문이라 용어 정확하게\n${ABSTRACT}`, must: ['영어', '용어'], data: [ABSTRACT] },

  /* ---------------- 영어 입력 ---------------- */
  { id: 'x-torque', domain: '공학', lang: 'en', expect: ['math', 'explanation'], input: 'how do i calculate the torque needed for a robot arm joint, arm length 0.5m payload 2kg, show formula', must: ['torque', '0.5m', '2kg', 'formula'] },
  { id: 'x-dickinson', domain: '문학', lang: 'en', expect: ['writing'], input: 'write a short poem about rain in the style of emily dickinson, 3 stanzas', must: ['rain', 'dickinson', '3 stanzas'] },
];
