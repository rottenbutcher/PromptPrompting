// 긴 프롬프트(500자 안팎, 여러 요청·조건·자료가 섞인 입력) 사례
export const LONG_CASES = [
{ id: 'ramble-app', text: `음 그니까 내가 지금 대학교 동아리에서 쓸 출석체크 앱을 만들려고 하는데 일단 우리 동아리가 한 60명 정도 되고 매주 화요일 목요일에 모임이 있어 근데 지금은 구글 폼으로 출석을 받고 있는데 이게 너무 불편하거든 매번 링크 공유해야 되고 누가 왔는지 정리하는 것도 수작업이라서 그래서 QR코드 찍으면 바로 출석되는 걸 만들고 싶어 나는 파이썬은 좀 할 줄 아는데 웹은 거의 처음이야 플라스크는 한번 써봤어 그래서 일단 어떤 기술 스택으로 하면 좋을지 추천해주고 그리고 DB 구조도 어떻게 잡아야 될지 알려줘 회원 테이블이랑 출석 테이블이 있어야 될 것 같긴 한데 그리고 QR코드는 매번 바뀌어야 대리출석을 막을 수 있을 것 같은데 이걸 어떻게 구현하는지도 궁금해 아 그리고 관리자 페이지도 있어야 돼 임원진이 출석 현황을 엑셀로 뽑을 수 있게 서버 비용은 최대한 안 들었으면 좋겠고 한 달에 만원 이하로 학기 시작이 3월 2일이라 그 전에는 완성해야 돼 지금 한 6주 정도 남았어 그래서 주차별로 뭘 해야 되는지 계획도 짜줘 너무 어려운 용어는 쓰지 말고 초보자도 따라할 수 있게 단계별로 설명해줘 코드 예시도 꼭 넣어주고` },
{ id: 'multi-para-report', text: `다음 주 금요일에 경영진 보고가 있어서 3분기 마케팅 성과 보고서를 써야 해.

배경부터 말하면 우리 회사는 B2B SaaS 스타트업이고 직원은 40명 정도야. 이번 분기에 처음으로 유료 광고를 집행했어. 구글 애즈에 1200만원, 링크드인에 800만원 썼고 콘텐츠 마케팅은 블로그 글 12개랑 웨비나 2번 했어.

결과는 리드가 지난 분기 320건에서 이번 분기 510건으로 늘었고 그 중에 유료 전환은 23건에서 31건이 됐어. 근데 CAC는 85만원에서 112만원으로 올랐어. 웨비나 참석자는 1회차 140명 2회차 95명이었고.

내가 원하는 건 이 숫자들을 가지고 경영진이 이해하기 쉬운 보고서 초안을 써주는 거야. 특히 CAC가 오른 게 문제인지 아닌지에 대한 해석이 들어가야 하고 4분기에 예산을 어디에 더 써야 할지 제안도 있어야 해. 대표님이 숫자에 민감하신 분이라 근거 없는 주장은 빼줘.

형식은 A4 2장 이내로 하고 맨 위에 3줄 요약 넣어줘. 표는 꼭 하나 이상 들어가야 하고 말투는 보고서체로 해줘. 그리고 마지막에 예상 질문 5개랑 답변도 준비해줘.` },
{ id: 'paste-article', text: `아래 글을 읽고 핵심 주장 3개를 뽑아서 각각 반론을 하나씩 달아줘. 그리고 전체를 300자로 요약해줘. 고등학생이 읽을 거라 쉬운 말로.

기본소득은 모든 시민에게 조건 없이 일정 금액을 정기적으로 지급하는 제도다. 찬성하는 사람들은 기본소득이 복지 사각지대를 없애고 행정 비용을 줄인다고 말한다. 기존 복지 제도는 자격 심사에 많은 비용이 들고, 심사에서 탈락한 사람은 도움을 받지 못한다. 반면 기본소득은 심사 자체가 없으므로 누구도 배제되지 않는다.

또한 인공지능과 자동화로 일자리가 줄어드는 시대에 기본소득이 최소한의 안전망이 된다는 주장도 있다. 일자리를 잃더라도 기본적인 생활은 유지할 수 있으므로 사람들은 새로운 기술을 배우거나 창업에 도전할 여유를 얻는다. 핀란드의 2017년 실험에서는 기본소득을 받은 실업자들의 스트레스가 줄고 구직 활동이 줄지 않았다는 결과가 나왔다.

마지막으로 기본소득은 돌봄이나 봉사처럼 시장에서 값이 매겨지지 않는 노동의 가치를 인정하는 방법이기도 하다. 가사 노동을 하는 사람도 사회에 기여하고 있으며 이에 대한 최소한의 보상이 필요하다는 것이다.` },
{ id: 'eng-spec', text: `STM32F103으로 온습도 로거를 만들고 있어. 센서는 SHT31이고 I2C로 연결했고 주소는 0x44야. 1분마다 측정해서 SD카드에 CSV로 저장하고 싶어. SD카드는 SPI1에 연결돼 있고 FatFs 쓰려고 해. RTC는 내장 RTC 쓰고 LSE 32.768kHz 크리스탈 달았어. 전원은 18650 배터리 하나라서 저전력이 중요해. 측정 사이에는 STOP 모드로 들어갔다가 RTC 알람으로 깨어나게 하고 싶은데 STOP 모드에서 깨어난 다음에 클럭이 HSI로 바뀌는 문제 때문에 SD카드 쓰기가 실패하는 것 같아. HAL 라이브러리 쓰고 있고 CubeMX로 프로젝트 만들었어. 개발환경은 STM32CubeIDE 1.14야. 일단 전체 펌웨어 구조를 어떻게 잡을지 설명해주고 STOP 모드 진입 복귀 코드를 써줘. 복귀 후 클럭 재설정하는 부분 꼭 포함하고. 그리고 SD카드 쓰다가 전원 꺼지면 파일이 깨질 수 있는데 이걸 방지하는 방법도 알려줘. f_sync를 매번 불러야 되나? 배터리 수명도 계산해줘 배터리 용량은 3000mAh고 STOP 모드 전류는 20uA 측정할 때는 15mA가 2초 정도 흘러. 코드는 주석 한글로 달아주고 HAL 함수만 써줘 LL은 쓰지마.` },
{ id: 'literary-brief', text: `단편소설을 하나 쓰고 싶은데 도와줘. 배경은 1987년 6월 서울이고 주인공은 명동성당 근처에서 인쇄소를 하는 50대 남자야. 이름은 박만석. 아내는 3년 전에 병으로 죽었고 대학생 딸이 하나 있어. 딸은 요즘 집에 늦게 들어오는데 만석은 딸이 시위에 나가는 걸 눈치채고 있지만 모른 척하고 있어. 어느 날 밤 딸의 친구들이 인쇄소에 찾아와서 유인물을 찍어 달라고 부탁해. 만석은 거절하려고 하는데 그 중 한 명이 딸의 이름을 말해. 소설은 이 밤부터 다음 날 아침까지의 이야기야. 만석이 결국 유인물을 찍는지 안 찍는지는 열어둔 결말로 하고 싶어. 문체는 건조하고 짧은 문장으로 김훈 느낌이 나면 좋겠어. 대화는 적게 쓰고 인쇄기 소리나 잉크 냄새 같은 감각 묘사를 많이 넣어줘. 분량은 원고지 30매 정도. 회상 장면은 한 번만 넣고 아내 얘기는 직접 말하지 말고 사물로 암시해줘. 그리고 6월 항쟁 같은 단어는 직접 쓰지 마. 제목도 세 개 정도 제안해줘. 쓰기 전에 먼저 장면 구성을 5개 정도로 나눠서 보여주고 내가 확인하면 본문을 써줘.` },
{ id: 'en-long', text: `so I'm preparing for a system design interview next week at a mid size fintech company and I need help practicing. the role is senior backend engineer. I have about 6 years of experience mostly with Java and Spring Boot, some Kafka, and PostgreSQL. I've never worked on anything with more than about 2000 requests per second though so I'm worried about questions on scale. can you act as the interviewer and give me a realistic design question, something like designing a payment ledger or a rate limiter, and then walk me through it step by step. don't give me the full answer right away, ask me clarifying questions first like a real interviewer would. after I answer each part tell me what was good and what I missed. focus especially on consistency and idempotency since those matter a lot for payments. also I tend to ramble so point it out when my answers get too long. at the end give me a score out of 10 and three things to study before the interview. keep each of your turns under 150 words. no code needed just diagrams described in text if necessary.` },
{ id: 'daily-long', text: `부모님 결혼 30주년이라 가족여행을 계획하고 있어요. 인원은 부모님 두 분이랑 저랑 동생 부부랑 조카 한 명(5살)해서 총 6명이에요. 날짜는 10월 둘째 주 금토일 2박 3일이고 제주도로 가려고 해요. 아버지가 허리가 안 좋으셔서 오래 걷는 건 힘들고 어머니는 해산물을 좋아하시는데 동생 와이프는 갑각류 알레르기가 있어요. 조카가 있어서 아이가 놀 수 있는 곳도 하루에 한 군데는 넣고 싶어요. 숙소는 독채 펜션으로 방 3개 이상이면 좋겠고 예산은 숙소 빼고 전체 150만원 정도 생각하고 있어요. 렌터카는 카니발로 빌릴 거고 운전은 저랑 동생이 번갈아 할 거예요. 공항 도착은 금요일 오전 10시 반이고 돌아오는 비행기는 일요일 오후 5시예요. 둘째 날 저녁에는 30주년 기념 식사를 좀 좋은 데서 하고 싶은데 룸이 있는 식당이면 좋겠어요. 일정을 시간대별로 짜주시고 이동 시간도 같이 적어주세요. 비 올 때 대체 일정도 하루에 하나씩 넣어주세요. 식당은 실제로 있는지 확실하지 않으면 종류만 추천해 주세요. 마지막에 준비물 체크리스트도 부탁드려요.` },
];
