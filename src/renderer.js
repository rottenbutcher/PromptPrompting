// PromptDown · 화면 로직
import { refine, PROFILES, PROFILE_MAP, TYPE_INFO, DEFAULT_OPTIONS, buildPolishMessages, applyPolish, cleanLLMOutput, rankModels, pickAutoModel, effectiveHardware, processorLabel, speedLabel, speedAdvice, modelVerdict, scaleLabel, modelMenu, cleanModelName, sizeLabel, startTranslation, translationMessages, absorbTranslation, translationRetry, translationText, rememberTranslation, translationProgress, TRANSLATE_BATCH } from './engine/index.js';
import { highlightMarkdown, renderMarkdown, escapeHtml } from './markdown.js';

const api = window.promptdown || createBrowserStub();
const $ = (sel) => document.querySelector(sel);
const store = {
  get: (k, d) => { try { const v = localStorage.getItem(`pd.${k}`); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(`pd.${k}`, JSON.stringify(v)); } catch { /* 저장 공간 없음 */ } },
};

const state = {
  model: PROFILE_MAP[store.get('model', 'claude')] ? store.get('model', 'claude') : 'claude',
  options: { ...DEFAULT_OPTIONS, ...store.get('options', {}) },
  tab: 'raw',
  theme: store.get('theme', 'system'),
  result: null,
  // 영어 번역(로컬 AI가 연결됐을 때만): 틀은 프로그램이 영어로 만들고 문장만 모델이 옮김
  tr: { on: store.get('translate', false), draft: '', job: null, jobDraft: '', running: false, reqId: null, buffer: '', idxs: null, phase: 'first', batchNo: 0, retryIdxs: [], auto: false, done: false, result: null, skipDraft: null, memo: new Map(), memoModel: '', startedAt: 0 },
  sizeBudget: store.get('sizeBudget', 10), // 모델 크기 한도(GB). 0 = 제한 없음
  // 속도: 모델별로 실제로 잰 초당 토큰 수, 지금 메모리에 올라온 모델, 진행 시간
  perf: { speeds: store.get('llmSpeeds', {}), loaded: [], startedAt: 0, firstAt: 0, warmed: '', bench: false, igpuBusy: false, tick: null },
  llm: { available: false, models: [], info: [], modelMode: store.get('llmModelMode', 'auto'), auto: store.get('llmAuto', true), autoFor: null, autoRun: false, model: store.get('llmModel', ''), port: store.get('llmPort', 11434), running: false, reqId: null, buffer: '', output: null, outputFor: null, error: '', picked: null, draft: '', result: null },
};

const els = {
  input: $('#input'), raw: $('#raw'), preview: $('#viewPreview'), analysis: $('#viewAnalysis'),
  viewRaw: $('#viewRaw'), empty: $('#empty'), emptySub: $('#emptySub'), models: $('#models'), styleBadge: $('#styleBadge'),
  inputMeta: $('#inputMeta'), outputMeta: $('#outputMeta'), btnLLM: $('#btnLLM'), btnLLMText: $('#btnLLMText'), llmBadge: $('#llmBadge'),
  btnEn: $('#btnEn'), statusLLM: $('#statusLLM'), statusLLMText: $('#statusLLMText'), options: $('#options'), toast: $('#toast'),
  gutterBadge: document.querySelector('.gutter-badge'), editorWrap: document.querySelector('.editor-wrap'),
};

const CAT_LABEL = { task: '작업', question: '질문', context: '배경', goal: '목적', constraint: '조건', format: '형식', audience: '대상', example: '예시', role: '역할', detail: '포함', request: '요청' };

const SAMPLES = [
  '음 그니까 내가 다음주에 회사에서 신제품 발표를 해야되는데 ppt 대본좀 써줘 ㅋㅋ 근데 너무 딱딱하지 않게 그리고 5분 정도 분량으로? 대상은 임원들이고 아 그리고 숫자 데이터는 내가 나중에 넣을거니까 빈칸으로 남겨줘',
  '파이썬으로 크롤링 하는 코드 짜줘 근데 자꾸 에러나 ㅠㅠ\n```\nimport requests\nr = requests.get(url)\nprint(r.json()["items"][0])\n```\nTypeError: \'NoneType\' object is not subscriptable 이거 왜 이래?',
  '주말에 친구들이랑 캠핑 가는데 준비물 리스트 만들어줘 그리고 요리 메뉴도 추천해줘 4명이고 1박2일 근데 다들 고기 좋아함 아 그리고 비 올수도 있음',
  '어 그 내가 유튜브 채널을 하나 하고 있는데 구독자가 한 천명 정도고 주제는 요리인데 요즘 조회수가 너무 안 나와서 썸네일이랑 제목 뽑는 법 좀 알려줘 그리고 쇼츠도 해야 되나 고민이야',
  '아래 기사 3줄로 요약해줘 쉬운 말로\n\n정부는 내년부터 전기차 구매 보조금 체계를 개편한다고 밝혔다. 배터리 효율과 재활용 가능성을 기준으로 보조금을 차등 지급하는 것이 핵심이다. 업계에서는 국내 배터리 업체에 유리한 구조라는 평가와 함께, 수입차 가격 경쟁력이 떨어질 수 있다는 우려도 나온다.',
];
let sampleIdx = store.get('sampleIdx', 0);

/* ------------------------------------------------------------------ */
/* 초기화                                                               */
/* ------------------------------------------------------------------ */

function init() {
  document.documentElement.classList.add(`platform-${api.platform}`);
  applyTheme(state.theme);
  buildModelChips();
  bindOptions();
  bindEvents();
  els.input.value = store.get('draft', '');
  update();
  checkLLM();
  els.input.focus();
}

/* ------------------------------------------------------------------ */
/* 모델 칩                                                              */
/* ------------------------------------------------------------------ */

function buildModelChips() {
  els.models.innerHTML = PROFILES.map((p, i) => `
    <button class="model" role="radio" data-id="${p.id}" aria-checked="${p.id === state.model}" title="${escapeHtml(p.vendor)} · ${escapeHtml(p.styleLabel.ko)} (Alt+${i + 1})">
      <span class="dot"></span>${escapeHtml(p.name)}<span class="num">${i + 1}</span>
    </button>`).join('');
  els.models.querySelectorAll('.model').forEach((b) => b.style.setProperty('--c', PROFILE_MAP[b.dataset.id].dot));
  els.models.addEventListener('click', (e) => {
    const b = e.target.closest('.model');
    if (b) setModel(b.dataset.id);
  });
}

function setModel(id) {
  if (!PROFILE_MAP[id] || id === state.model) return;
  state.model = id;
  store.set('model', id);
  els.models.querySelectorAll('.model').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.id === id)));
  discardLLM();
  update(true);
}

/* ------------------------------------------------------------------ */
/* 변환 & 그리기                                                        */
/* ------------------------------------------------------------------ */

let saveTimer = null;
function update(pulse = false) {
  const text = els.input.value;
  state.result = refine(text, state.model, state.options);
  syncTranslateDraft();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => store.set('draft', text), 300);
  render();
  scheduleAutoLLM();
  scheduleTranslate();
  warmUp();
  if (pulse && !state.result.empty) {
    els.gutterBadge.classList.add('pulse');
    setTimeout(() => els.gutterBadge.classList.remove('pulse'), 260);
  }
}

/** 스트리밍 중: 받은 줄까지만 초안에 반영해서 보여 준다 */
function livePolish() {
  const L = state.llm;
  const buf = cleanLLMOutput(L.buffer);
  return applyPolish(L.draft, L.picked, buf.slice(0, buf.lastIndexOf('\n') + 1));
}

function currentText() {
  if (trActive()) return trView().text;
  if (state.llm.running && state.llm.picked) return livePolish().text;
  return state.llm.output ?? state.result?.text ?? '';
}

/** 로컬 AI가 고친 줄(chg) / 아직 답을 기다리는 줄(pending) 표시 */
function currentMarks() {
  if (trActive()) {
    const v = trView();
    const marks = new Map();
    v.pendingLines.forEach((i) => marks.set(i, 'pending'));
    v.failedLines.forEach((i) => marks.set(i, 'warn'));
    return marks;
  }
  const L = state.llm;
  const r = L.running && L.picked ? livePolish() : L.output ? L.result : null;
  if (!r) return null;
  const marks = new Map();
  if (L.running) r.waitingLines.forEach((i) => marks.set(i, 'pending'));
  r.changedLines.forEach((i) => marks.set(i, 'chg'));
  return marks;
}

function render() {
  const r = state.result;
  const p = PROFILE_MAP[state.model];
  const lang = r?.analysis?.lang || 'ko';
  els.styleBadge.textContent = `${p.name} 맞춤 · ${p.styleLabel.ko}`;

  const chars = els.input.value.length;
  const segs = r?.analysis?.stats?.segments || 0;
  els.inputMeta.textContent = chars ? `${chars.toLocaleString()}자 · 문장 ${segs}개 인식` : '0자';

  const showing = currentText();
  const isEmpty = !showing.trim() && !state.llm.running;
  els.empty.hidden = !isEmpty;
  els.emptySub.textContent = r?.reason === 'noContent'
    ? '군더더기 말을 정리하고 나니 남은 내용이 없어요. 원하는 걸 조금만 더 적어 주세요.'
    : '선택한 AI에 맞춘 프롬프트가 입력하는 즉시 이곳에 만들어집니다.';

  els.raw.innerHTML = isEmpty ? '' : highlightMarkdown(showing || ' ', currentMarks());
  els.preview.innerHTML = isEmpty ? '' : renderMarkdown(showing);
  els.analysis.innerHTML = r && !r.empty ? renderAnalysis(r, lang) : '';
  showTab(state.tab, isEmpty);

  if (isEmpty) els.outputMeta.textContent = '';
  else {
    const fill = r?.stats?.fillers ? ` · 군더더기 ${r.stats.fillers}개 정리` : '';
    const who = trActive() ? `영어 번역(${state.llm.model})` : state.llm.output || state.llm.running ? `로컬 AI(${state.llm.model})` : '규칙 엔진';
    els.outputMeta.textContent = `${p.name} · ${showing.length.toLocaleString()}자${fill} · ${who}`;
    els.outputMeta.title = els.outputMeta.textContent;
  }
  renderLLMControls();
}

function showTab(tab, isEmpty = false) {
  state.tab = tab;
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('is-active', t.dataset.tab === tab));
  $('#viewRaw').hidden = isEmpty || tab !== 'raw';
  $('#viewPreview').hidden = isEmpty || tab !== 'preview';
  $('#viewAnalysis').hidden = isEmpty || tab !== 'analysis';
}

function pills(arr, cls = '') {
  if (!arr || !arr.length) return '<span class="none">—</span>';
  return arr.map((x) => `<span class="pill ${cls}">${escapeHtml(x)}</span>`).join('');
}

function renderAnalysis(r, lang) {
  const a = r.analysis;
  const p = r.profile;
  const info = TYPE_INFO[a.type] || TYPE_INFO.qa;
  const parts = r.parts || {};
  const spec = a.spec;
  const autoRole = !a.userRole && parts.role;
  const segItems = a.segments.map((s) => `<li><span class="seg-cat ${s.cat}">${CAT_LABEL[s.cat] || s.cat}</span><span>${escapeHtml(s.text)}</span></li>`).join('');
  const tips = (p.tips[lang] || p.tips.ko).map((t) => `<li>${escapeHtml(t)}</li>`).join('');
  const missing = a.missing.length
    ? `<div class="card warn"><h3>보완하면 더 정확해지는 정보 <span class="count">${a.missing.length}</span></h3><ul class="missing">${a.missing.map((m) => `<li>${escapeHtml(m.label)}</li>`).join('')}</ul><p class="stat note">왼쪽 입력에 한 줄만 덧붙여도 결과가 달라집니다.</p></div>`
    : '';
  return `<div class="an-grid">
    <div class="card"><div class="type-row">
      <span class="type-chip">${escapeHtml(info.label.ko)}</span>
      <span class="stat">문장 <b>${a.stats.segments}</b>개 인식 · 군더더기 <b>${a.stats.fillers}</b>개 정리 · 자료 <b>${a.data.length}</b>개 보존</span>
    </div></div>
    ${missing}
    ${trActive() ? renderTranslateCard() : renderPolishCard()}
    <div class="card"><h3>추출된 요구사항</h3><dl class="kv">
      <dt>역할</dt><dd>${parts.role ? `<span class="pill ${autoRole ? 'auto' : ''}">${escapeHtml(parts.role)}</span>` : '<span class="none">—</span>'}</dd>
      <dt>대상</dt><dd>${pills(spec.audience)}</dd>
      <dt>톤·말투</dt><dd>${pills(spec.tone)}</dd>
      <dt>분량·개수</dt><dd>${pills([...spec.length, ...spec.count])}</dd>
      <dt>출력 형식</dt><dd>${(parts.userFormats || []).length ? pills(parts.userFormats) : pills(parts.autoFormats, 'auto')}</dd>
      <dt>출력 언어</dt><dd>${pills(spec.language)}</dd>
    </dl><p class="stat note">점선 표시는 입력에 없어서 자동으로 채운 값입니다 (설정에서 끌 수 있음).</p></div>
    <div class="card"><h3>${escapeHtml(p.name)}에 맞춘 점</h3><ul class="tips">${tips}</ul></div>
    <div class="card"><h3>문장별 분류 <span class="count">${a.segments.length}</span></h3><ul class="seg-list">${segItems}</ul></div>
  </div>`;
}

/** 로컬 AI가 바꾼 문장(전 → 후)과 검사에서 뺀 제안 */
function renderPolishCard() {
  const R = state.llm.output ? state.llm.result : null;
  if (!R) return '';
  const changes = R.changes.map((c) => `<li><div class="before">${escapeHtml(c.before)}</div><div class="after">${escapeHtml(c.after)}</div></li>`).join('');
  const rejected = R.rejections.length
    ? `<details class="rejected"><summary>검사에서 뺀 제안 ${R.rejections.length}개</summary><ul class="diff-list">${R.rejections.map((c) => `<li><div class="before">${escapeHtml(c.before)}</div><div class="after dropped">${escapeHtml(c.proposed || '(응답 없음)')}</div><div class="why">${escapeHtml(c.reason)}</div></li>`).join('')}</ul></details>`
    : '';
  return `<div class="card"><h3>로컬 AI가 다듬은 문장 <span class="count">${R.changed}</span></h3><ul class="diff-list">${changes}</ul>${rejected}<p class="stat note">틀·자료·숫자는 프로그램이 고정하고, 뜻이 바뀌지 않은 제안만 반영했습니다.</p></div>`;
}

/** 영어 번역 결과(전 → 후)와 검사에 걸려 한국어로 둔 문장 */
function renderTranslateCard() {
  const T = state.tr;
  if (!T.job || T.jobDraft !== T.draft) return '';
  const R = trView();
  if (!R.changes.length && !R.rejections.length) return '';
  const changes = R.changes.map((c) => `<li><div class="before">${escapeHtml(c.before)}</div><div class="after">${escapeHtml(c.after)}</div></li>`).join('');
  const rejected = R.rejections.length
    ? `<details class="rejected" open><summary>검사에 걸려 한국어로 둔 문장 ${R.rejections.length}개</summary><ul class="diff-list">${R.rejections.map((c) => `<li><div class="before">${escapeHtml(c.before)}</div><div class="after dropped">${escapeHtml(c.proposed || '(응답 없음)')}</div><div class="why">${escapeHtml(c.reason)}</div></li>`).join('')}</ul></details>`
    : '';
  return `<div class="card"><h3>로컬 AI가 영어로 옮긴 문장 <span class="count">${R.changes.length}</span></h3><ul class="diff-list">${changes}</ul>${rejected}<p class="stat note">제목·틀·코드·붙여 넣은 자료는 프로그램이 고정하고, 숫자·영문 용어가 그대로인 번역만 반영했습니다. 번역은 이 PC의 로컬 AI가 했으므로, 중요한 글은 한 번 훑어보세요.</p></div>`;
}

/* ------------------------------------------------------------------ */
/* 로컬 AI (Ollama)                                                     */
/* ------------------------------------------------------------------ */

async function checkLLM() {
  els.statusLLM.className = 'status-llm';
  els.statusLLMText.textContent = '로컬 AI 확인 중…';
  const res = await api.llm.status(state.llm.port).catch((e) => ({ ok: false, error: String(e) }));
  state.llm.available = !!(res.ok && res.models.length);
  state.llm.reachable = !!res.ok; // Ollama가 켜져 있음(모델이 없어도)
  state.llm.all = res.ok ? (res.info && res.info.length ? res.info : res.models.map((name) => ({ name }))) : [];
  state.llm.models = res.ok ? res.models : [];
  state.llm.info = res.ok ? rankModels(res.info && res.info.length ? res.info : res.models.map((name) => ({ name }))) : [];
  state.llm.error = res.ok ? (res.models.length ? '' : '받아 둔 모델이 없습니다 — 설정에서 모델을 받아 주세요') : res.error;
  // PC 사양(메모리·그래픽)을 알아야 맞는 모델을 고를 수 있음 — 처음 한 번은 기다림(최대 4초)
  if (!setup.info) await Promise.race([refreshSetup(), new Promise((r) => setTimeout(r, 4000))]);
  pickModel();
  refreshLoaded();
  renderLLMOptions();
  syncTranslateDraft();
  render();
  scheduleAutoLLM();
  scheduleTranslate();
  refreshSetup();
}

/** 이 PC의 사양과 지금까지 잰 속도 (모델 고르기·조언의 근거) */
function hwCtx() {
  const info = setup.info || {};
  const hw = info.platform && info.platform !== 'browser'
    ? effectiveHardware({ gpus: info.gpus || [], platform: info.platform, arch: info.arch, compute: info.compute, igpuEnabled: !!(info.igpu && info.igpu.enabled) })
    : null;
  return { ramGB: info.ramGB || 0, hw, speeds: state.perf.speeds };
}

/** "자동": 받은 모델 중 이 PC에서 쾌적하게 도는 가장 큰 대화용 모델 */
function largestModel() {
  return pickAutoModel(state.llm.info, hwCtx()).name || pickDefaultModel(state.llm.models);
}

/** 자동 모드이거나 고른 모델이 없어졌으면 다시 고름. 작업 중에는 바꾸지 않음 */
function pickModel() {
  const L = state.llm;
  if (!L.available || L.running || state.tr.running) return;
  if (L.modelMode === 'auto' || !L.models.includes(L.model)) L.model = largestModel();
}

/** 지금 메모리에 올라와 있는 모델 */
async function refreshLoaded() {
  if (!state.llm.reachable) { state.perf.loaded = []; return; }
  const res = await api.llm.ps(state.llm.port).catch(() => null);
  state.perf.loaded = res && res.ok ? res.loaded : [];
  renderSpeed();
}

/** 글을 쓰기 시작하면 모델을 미리 메모리에 올려 둠 (자동 다듬기·번역이 켜져 있을 때만) */
function warmUp() {
  const L = state.llm;
  if (!L.available || !L.model || !(L.auto || state.tr.on) || L.running || state.tr.running) return;
  if (state.perf.warmed === L.model || !els.input.value.trim()) return;
  state.perf.warmed = L.model;
  api.llm.warm({ port: L.port, model: L.model }).then((r) => { if (!r || !r.ok) state.perf.warmed = ''; else refreshLoaded(); }).catch(() => { state.perf.warmed = ''; });
}

/** 한 번 돌 때마다 속도를 기록. 자동 모드에서 느린 것으로 드러나면 다음부터 더 가벼운 모델로 */
function recordSpeed(stats) {
  if (!stats || !stats.model || !stats.tps) return;
  const P = state.perf;
  const prev = Number(P.speeds[stats.model]) || 0;
  P.speeds = { ...P.speeds, [stats.model]: Math.round((prev ? prev * 0.5 + stats.tps * 0.5 : stats.tps) * 10) / 10 };
  store.set('llmSpeeds', P.speeds);
  refreshLoaded();
}

/** 작업이 끝난 뒤: 자동 모드에서 더 맞는 모델이 있으면 바꾸고 알림 */
function reconsiderModel() {
  const L = state.llm;
  if (L.modelMode !== 'auto' || L.running || state.tr.running) return;
  const next = largestModel();
  if (!next || next === L.model) return;
  const was = L.model;
  L.model = next;
  renderLLMOptions();
  render();
  toast(`${was} 모델이 이 PC에서 느려서(${speedLabel(state.perf.speeds[was])}) 다음부터 ${next} 모델로 다듬어요`);
}

/** 진행 시간 표시용 시계 */
function startClock() {
  const P = state.perf;
  P.startedAt = Date.now();
  P.firstAt = 0;
  clearInterval(P.tick);
  P.tick = setInterval(() => { if (state.llm.running || state.tr.running) renderLLMControls(); else stopClock(); }, 1000);
}
function stopClock() { clearInterval(state.perf.tick); state.perf.tick = null; }
function elapsedText() {
  const P = state.perf;
  if (!P.startedAt) return '';
  const sec = Math.round((Date.now() - P.startedAt) / 1000);
  if (sec < 3) return '';
  return !P.firstAt && sec >= 6 ? ` ${sec}초 · 모델 준비 중` : ` ${sec}초`;
}

/** 입력이 멈추면 로컬 AI 다듬기를 자동으로 실행(설정에서 끌 수 있음). 같은 초안은 한 번만. */
let autoTimer = null;
function scheduleAutoLLM() {
  clearTimeout(autoTimer);
  const L = state.llm;
  if (trActive()) return; // 영어 번역이 켜져 있으면 번역이 대신 돈다
  if (!L.auto || !L.available || !state.result || state.result.empty) return;
  if (L.running || L.output || L.autoFor === state.result.text) return;
  autoTimer = setTimeout(() => {
    if (trActive() || !L.auto || !L.available || L.running || L.output || !state.result || state.result.empty) return;
    if (L.autoFor === state.result.text) return;
    runLLM(true);
  }, 1200);
}

function pickDefaultModel(models) {
  const pref = [/qwen/i, /exaone/i, /gemma/i, /llama/i];
  for (const re of pref) { const m = models.find((x) => re.test(x) && !/embed/i.test(x)); if (m) return m; }
  return models.find((x) => !/embed/i.test(x)) || models[0];
}

function renderLLMOptions() {
  const sel = $('#llmModel');
  sel.innerHTML = state.llm.models.length
    ? [`<option value="__auto__" ${state.llm.modelMode === 'auto' ? 'selected' : ''}>자동 · 이 PC에 맞는 가장 큰 모델 (${escapeHtml(largestModel())})</option>`,
      // 큰 모델부터, 글을 쓰지 못하는 모델(임베딩 등)은 빼고 보여 줌
      ...(state.llm.info.length ? state.llm.info.map((x) => x.name) : state.llm.models).map((m) => {
        const inf = state.llm.info.find((x) => x.name === m);
        const sc = scaleLabel((inf || {}).scale);
        const v = inf ? modelVerdict(inf, hwCtx()) : 'ok';
        const tps = speedLabel(state.perf.speeds[m]);
        return `<option value="${escapeHtml(m)}" ${state.llm.modelMode !== 'auto' && m === state.llm.model ? 'selected' : ''}>${escapeHtml(m)}${sc ? ` · ${sc}` : ''}${tps ? ` · ${tps}` : ''}${v === 'slow' ? ' · 느림' : v === 'heavy' ? ' · 이 PC에 큼' : ''}</option>`;
      })].join('')
    : '<option value="">(사용 가능한 모델 없음)</option>';
  sel.disabled = !state.llm.models.length;
  $('#llmPort').value = state.llm.port;
  const st = $('#llmState');
  st.textContent = state.llm.available ? `연결됨 · 모델 ${state.llm.models.length}개` : (state.llm.error || '연결 안 됨');
  st.className = `llm-state ${state.llm.available ? 'ok' : 'err'}`;
}

function renderLLMControls() {
  const L = state.llm;
  els.btnLLM.classList.toggle('is-running', L.running);
  els.btnLLM.classList.toggle('is-off', !L.available && !L.running);
  const T = state.tr;
  const tOn = trActive();
  const prog = tOn && T.job ? translationProgress(T.job) : null;
  els.btnLLM.classList.toggle('is-running', L.running || (tOn && T.running));
  els.btnLLMText.textContent = tOn
    ? (T.running ? (T.phase === 'retry' ? `영어로 번역 중… 걸린 줄 다시 확인${elapsedText()} (중지)` : `영어로 번역 중… ${prog.done}/${prog.total}${elapsedText()} (중지)`) : '영어로 다시 번역')
    : L.running ? `문장 다듬는 중…${elapsedText()} (중지)` : L.output ? '로컬 AI로 다시 다듬기' : '로컬 AI로 문장 다듬기';
  els.btnEn.setAttribute('aria-pressed', String(!!T.on));
  els.btnEn.classList.toggle('is-on', !!T.on && L.available);
  els.btnEn.classList.toggle('is-off', !L.available);
  els.btnEn.title = !L.available ? '영어 번역은 로컬 AI(Ollama)가 연결돼 있을 때만 쓸 수 있습니다' : T.on ? '영어 번역 끄기 (한국어 결과로 돌아가기)' : '결과를 영어 프롬프트로 자동 번역 (이 PC의 로컬 AI 사용)';
  const optT = $('#optTranslate');
  if (optT) { optT.checked = !!T.on; optT.disabled = !L.available && !T.on; }
  els.statusLLM.className = `status-llm ${L.available ? 'ok' : 'err'}`;
  const busy = busyText();
  const tpsNow = speedLabel(state.perf.speeds[L.model]);
  els.statusLLMText.textContent = busy ? busy : L.available ? `로컬 AI 준비됨 · ${L.model}${L.modelMode === 'auto' ? ' (자동 선택)' : ''}${tpsNow ? ` · ${tpsNow}` : ''}${tOn ? ' · 영어 번역' : L.auto ? ' · 자동 다듬기' : ''}` : `로컬 AI 꺼짐${L.error ? ` · ${L.error}` : ''}`;
  if (tOn) {
    const R = T.job && T.jobDraft === T.draft && !T.running ? trView() : null;
    els.llmBadge.hidden = !R;
    if (R) {
      els.llmBadge.innerHTML = `영어로 번역됨${R.failed ? ` · ${R.failed}줄은 한국어로 둠` : ''}<button id="btnRevert" title="영어 번역을 끄고 한국어 결과 보기">한국어로 보기</button>`;
      $('#btnRevert').onclick = () => setTranslate(false);
    }
  } else if (L.output && !L.running) {
    els.llmBadge.hidden = false;
    const R = L.result;
    els.llmBadge.innerHTML = `로컬 AI가 ${R.changed}문장 다듬음${R.rejected ? ` · ${R.rejected}개 제외` : ''}<button id="btnRevert" title="규칙 엔진 결과로 되돌리기">되돌리기</button>`;
    $('#btnRevert').onclick = () => { discardLLM(); render(); toast('규칙 엔진 결과로 되돌렸어요'); };
  } else els.llmBadge.hidden = true;
}

function runLLM(auto = false) {
  clearTimeout(autoTimer);
  if (trActive()) return auto ? undefined : runTranslate(false);
  if (state.llm.running) return auto ? undefined : cancelLLM();
  if (!state.result || state.result.empty) return auto ? undefined : toast('먼저 왼쪽에 내용을 입력해 주세요');
  if (!state.llm.available) { if (auto) return undefined; openOptions(); return toast('로컬 AI(Ollama)가 연결되지 않았어요'); }
  const lang = state.result.analysis?.lang || 'ko';
  state.llm.autoFor = state.result.text; // 이 초안은 다시 자동 실행하지 않음
  state.llm.autoRun = auto;
  const msgs = buildPolishMessages(els.input.value, state.result.text, lang);
  if (!msgs) return auto ? undefined : toast('로컬 AI가 다듬을 문장이 없어요. 이미 정돈된 상태예요.');
  const { system, user } = msgs;
  const id = `r${Date.now()}`;
  Object.assign(state.llm, { running: true, reqId: id, buffer: '', output: null, result: null, error: '', picked: msgs.picked, draft: state.result.text });
  if (state.tab === 'analysis' && !auto) state.tab = 'raw';
  startClock();
  render();
  api.llm.refine({ id, port: state.llm.port, model: state.llm.model, system, user }).then((res) => {
    if (!res.ok) failLLM(res.error);
  });
}

function cancelLLM() {
  if (state.llm.reqId) api.llm.cancel(state.llm.reqId);
  Object.assign(state.llm, { running: false, reqId: null, buffer: '' });
  render();
  toast('로컬 AI 다듬기를 멈췄어요');
}

function discardLLM() {
  if (state.llm.running && state.llm.reqId) api.llm.cancel(state.llm.reqId);
  Object.assign(state.llm, { running: false, reqId: null, buffer: '', output: null, outputFor: null, result: null, picked: null, draft: '', autoRun: false });
}

function failLLM(msg) {
  const auto = state.llm.autoRun;
  Object.assign(state.llm, { running: false, reqId: null, buffer: '', autoRun: false });
  render();
  // 자동 실행 중의 오류는 조용히 넘기고 아래 상태 줄에만 표시
  if (auto) els.statusLLMText.textContent = `로컬 AI 자동 다듬기 실패 · ${msg || '오류'}`;
  else toast(msg || '로컬 AI 오류');
}

let rafPending = false;
api.llm.onChunk(({ id, text }) => {
  if (!state.perf.firstAt && (id === state.tr.reqId || id === state.llm.reqId)) state.perf.firstAt = Date.now();
  if (id === state.tr.reqId) {
    state.tr.buffer += text;
    if (!rafPending) { rafPending = true; requestAnimationFrame(() => { rafPending = false; render(); }); }
    return;
  }
  if (id !== state.llm.reqId) return;
  state.llm.buffer += text;
  if (!rafPending) { rafPending = true; requestAnimationFrame(() => { rafPending = false; render(); }); }
});
api.llm.onDone((stats) => {
  const { id, totalMs } = stats;
  if (id === state.tr.reqId || id === state.llm.reqId) recordSpeed(stats);
  if (id === state.tr.reqId) return onTranslateDone();
  if (id !== state.llm.reqId) return;
  setTimeout(reconsiderModel, 0);
  const L = state.llm;
  const raw = cleanLLMOutput(L.buffer).trim();
  const res = raw ? applyPolish(L.draft, L.picked, raw) : null;
  const auto = L.autoRun;
  if (!raw) return failLLM('로컬 AI가 빈 결과를 돌려줬어요. 다른 모델로 시도해 보세요.');
  Object.assign(L, { running: false, reqId: null, buffer: '', autoRun: false });
  const sec = totalMs ? ` · ${(totalMs / 1000).toFixed(1)}초` : '';
  if (!res.changed) {
    Object.assign(L, { picked: null, draft: '', result: null });
    render();
    if (auto) return undefined; // 자동 실행은 고친 게 없으면 조용히 끝냄
    return toast(res.rejected
      ? `로컬 AI 제안 ${res.rejected}개가 안전 검사를 통과하지 못해 규칙 엔진 결과를 그대로 둡니다${sec}`
      : `로컬 AI가 더 고칠 문장을 찾지 못했어요${sec}`);
  }
  Object.assign(L, { output: res.text.endsWith('\n') ? res.text : `${res.text}\n`, result: res });
  render();
  toast(`로컬 AI${auto ? `(${L.model})가 자동으로` : '가'} ${res.changed}문장을 다듬었어요${res.rejected ? ` (${res.rejected}개는 검사에서 제외)` : ''}${sec}`);
});
api.llm.onError(({ id, error }) => { if (id === state.tr.reqId) failTranslate(error); else if (id === state.llm.reqId) failLLM(error); });

/* ------------------------------------------------------------------ */
/* 영어 번역 (로컬 AI가 연결됐을 때만)                                   */
/* ------------------------------------------------------------------ */

/** 번역을 켰고, 한국어로 쓴 글이 있음 */
function trWanted() {
  return state.tr.on && !!state.result && !state.result.empty && state.result.analysis?.lang === 'ko';
}
/** 지금 영어 번역 화면을 보여 줄지 */
function trActive() {
  return trWanted() && state.llm.available;
}

/** 영어 틀로 만든 초안을 새로 계산. 글이 바뀌었으면 하던 번역은 버림(통과한 문장은 memo에 남음) */
function syncTranslateDraft() {
  const T = state.tr;
  T.draft = trWanted() ? refine(els.input.value, state.model, { ...state.options, outLang: 'en' }).text : '';
  if (T.job && T.jobDraft !== T.draft) cancelTranslate(true);
}

/** 화면에 보여 줄 번역 상태(스트리밍 중이면 받은 줄까지) */
function trView() {
  const T = state.tr;
  if (!T.job || T.jobDraft !== T.draft) {
    // 아직 번역 전: 영어 틀 + 한국어 문장(곧 번역될 줄로 표시)
    const pre = startTranslation(T.draft, '', { memo: T.memoModel === state.llm.model ? T.memo : null });
    return translationText(pre);
  }
  let live = null;
  if (T.running && T.idxs && T.buffer) {
    const buf = cleanLLMOutput(T.buffer);
    live = { idxs: T.idxs, modelText: buf.slice(0, buf.lastIndexOf('\n') + 1) };
  }
  return translationText(T.job, live);
}

let trTimer = null;
function scheduleTranslate(delay = 1200) {
  clearTimeout(trTimer);
  const T = state.tr;
  if (!trActive() || T.running) return;
  if ((T.job && T.jobDraft === T.draft) || T.skipDraft === T.draft) return;
  trTimer = setTimeout(() => {
    if (!trActive() || T.running || (T.job && T.jobDraft === T.draft) || T.skipDraft === T.draft) return;
    runTranslate(true);
  }, delay);
}

function runTranslate(auto = false) {
  clearTimeout(trTimer);
  const T = state.tr;
  if (T.running) return auto ? undefined : cancelTranslate(false);
  if (!trActive()) return undefined;
  if (T.memoModel !== state.llm.model || !auto) { T.memo = new Map(); T.memoModel = state.llm.model; } // 모델이 바뀌었거나 "다시 번역"이면 새로
  const job = startTranslation(T.draft, els.input.value, { memo: T.memo });
  Object.assign(T, { job, jobDraft: T.draft, phase: 'first', batchNo: 0, retryIdxs: [], auto, done: false, result: null, skipDraft: null, startedAt: Date.now(), buffer: '', idxs: null });
  if (!job.queue.length) return finishTranslate(true);
  T.running = true;
  if (state.tab === 'analysis' && !auto) state.tab = 'raw';
  startClock();
  sendTranslateBatch();
  render();
  return undefined;
}

function sendTranslateBatch() {
  const T = state.tr;
  const idxs = T.phase === 'retry' ? T.retryIdxs : T.job.queue[T.batchNo];
  const { system, user } = translationMessages(T.job, idxs, { retry: T.phase === 'retry' });
  const id = `t${Date.now()}-${T.batchNo}${T.phase === 'retry' ? 'r' : ''}`;
  Object.assign(T, { reqId: id, buffer: '', idxs });
  api.llm.refine({ id, port: state.llm.port, model: state.llm.model, system, user }).then((res) => {
    if (!res.ok && state.tr.reqId === id) failTranslate(res.error);
  });
}

function onTranslateDone() {
  const T = state.tr;
  absorbTranslation(T.job, T.idxs, cleanLLMOutput(T.buffer));
  Object.assign(T, { reqId: null, buffer: '', idxs: null });
  if (T.phase === 'first' && T.batchNo + 1 < T.job.queue.length) { T.batchNo++; sendTranslateBatch(); return render(); }
  if (T.phase === 'first') {
    const again = translationRetry(T.job).slice(0, TRANSLATE_BATCH);
    if (again.length) { T.phase = 'retry'; T.retryIdxs = again; sendTranslateBatch(); return render(); }
  }
  return finishTranslate(false);
}

function finishTranslate(fromMemo) {
  const T = state.tr;
  Object.assign(T, { running: false, reqId: null, buffer: '', idxs: null, done: true });
  rememberTranslation(T.job, T.memo);
  const r = translationText(T.job);
  T.result = r;
  render();
  if (fromMemo) return;
  const sec = ` · ${((Date.now() - T.startedAt) / 1000).toFixed(1)}초`;
  if (!r.total) return;
  toast(r.failed
    ? `영어로 번역했어요 · ${r.translated}줄 (${r.failed}줄은 숫자·용어 검사에 걸려 한국어로 뒀어요)${sec}`
    : `영어로 번역했어요 · ${r.translated}줄${sec}`);
}

function cancelTranslate(silent) {
  const T = state.tr;
  const was = T.running;
  if (T.reqId) api.llm.cancel(T.reqId);
  if (T.job) rememberTranslation(T.job, T.memo);
  if (!silent) T.skipDraft = T.draft; // 직접 멈춘 글은 자동으로 다시 시작하지 않음
  Object.assign(T, { running: false, reqId: null, buffer: '', idxs: null, job: null, jobDraft: '', done: false, result: null });
  if (!silent) { render(); if (was) toast('영어 번역을 멈췄어요'); }
}

function failTranslate(msg) {
  const T = state.tr;
  const auto = T.auto;
  if (T.job) rememberTranslation(T.job, T.memo);
  T.skipDraft = T.draft; // 같은 글로 자동 재시도를 되풀이하지 않음
  Object.assign(T, { running: false, reqId: null, buffer: '', idxs: null, job: null, jobDraft: '', done: false, result: null });
  render();
  if (auto) els.statusLLMText.textContent = `영어 번역 실패 · ${msg || '오류'}`;
  else toast(msg || '로컬 AI 오류');
}

function setTranslate(on) {
  if (on && !state.llm.available) { openOptions(); return toast('영어 번역은 로컬 AI(Ollama)가 연결돼 있어야 쓸 수 있어요'); }
  state.tr.on = !!on;
  store.set('translate', state.tr.on);
  state.tr.skipDraft = null;
  if (on && state.llm.running) discardLLM(); // 한국어 다듬기는 멈추고 번역으로
  if (!on) cancelTranslate(true);
  syncTranslateDraft();
  render();
  if (on && state.result && !state.result.empty && state.result.analysis?.lang !== 'ko') toast('이미 영어로 쓴 글이라 번역하지 않아요');
  if (on) scheduleTranslate(60); else scheduleAutoLLM();
}

/* ------------------------------------------------------------------ */
/* 설정                                                                 */
/* ------------------------------------------------------------------ */

function bindOptions() {
  const map = { optRole: 'addRole', optDefaults: 'typeDefaults', optAsk: 'askIfMissing', optStep: 'stepByStep', optFillers: 'removeFillers', optQuote: 'quoteKey' };
  for (const [elId, key] of Object.entries(map)) {
    const el = $(`#${elId}`);
    el.checked = state.options[key] !== false;
    el.addEventListener('change', () => { state.options[key] = el.checked; store.set('options', state.options); discardLLM(); update(); });
  }
  const seg = $('#optHeading');
  const paint = () => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.v === state.options.headingLang));
  paint();
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    e.preventDefault();
    state.options.headingLang = b.dataset.v;
    store.set('options', state.options);
    paint();
    discardLLM();
    update();
  });
  $('#llmModel').addEventListener('change', (e) => {
    const auto = e.target.value === '__auto__';
    state.llm.modelMode = auto ? 'auto' : 'manual';
    state.llm.model = auto ? largestModel() : e.target.value;
    store.set('llmModelMode', state.llm.modelMode);
    store.set('llmModel', state.llm.model);
    state.llm.autoFor = null; // 모델이 바뀌면 같은 초안도 다시 다듬어 볼 수 있음
    renderSpeed();
    discardLLM();
    cancelTranslate(true); // 번역도 새 모델로 다시
    state.tr.skipDraft = null;
    render();
    scheduleAutoLLM();
    scheduleTranslate();
  });
  const trBox = $('#optTranslate');
  trBox.checked = !!state.tr.on;
  trBox.addEventListener('change', () => { setTranslate(trBox.checked); trBox.checked = !!state.tr.on; });
  const ansSeg = $('#optAnswerLang');
  const paintAns = () => ansSeg.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.v === (state.options.answerLang || 'ko')));
  paintAns();
  ansSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    e.preventDefault();
    state.options.answerLang = b.dataset.v;
    store.set('options', state.options);
    paintAns();
    update();
  });
  const budget = $('#sizeBudget');
  budget.value = String(state.sizeBudget);
  budget.addEventListener('change', () => { state.sizeBudget = Number(budget.value) || 0; store.set('sizeBudget', state.sizeBudget); renderModels(); });
  const autoBox = $('#optLLMAuto');
  autoBox.checked = state.llm.auto !== false;
  autoBox.addEventListener('change', () => { state.llm.auto = autoBox.checked; store.set('llmAuto', state.llm.auto); if (state.llm.auto) scheduleAutoLLM(); else clearTimeout(autoTimer); });
  $('#llmPort').addEventListener('change', (e) => { const n = Number(e.target.value); if (Number.isInteger(n) && n > 0 && n < 65536) { state.llm.port = n; store.set('llmPort', n); checkLLM(); } });
  $('#btnLLMCheck').addEventListener('click', checkLLM);
  bindSetup();
}

function openOptions() {
  els.options.hidden = false;
  $('#btnOptions').classList.add('is-on');
  checkLLM();
}
function closeOptions() {
  els.options.hidden = true;
  $('#btnOptions').classList.remove('is-on');
}

/* ------------------------------------------------------------------ */
/* 테마                                                                 */
/* ------------------------------------------------------------------ */

const THEME_ICONS = {
  system: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  light: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  dark: '<svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9z"/></svg>',
};
const media = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme(mode) {
  state.theme = mode;
  store.set('theme', mode);
  Promise.resolve(api.setTheme(mode)).finally(() => {
    const dark = mode === 'dark' || (mode === 'system' && media.matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  });
  const btn = $('#btnTheme');
  btn.innerHTML = THEME_ICONS[mode];
  btn.title = `테마: ${{ system: '시스템 설정 따름', light: '밝게', dark: '어둡게' }[mode]} (클릭해서 전환)`;
}
media.addEventListener('change', () => { if (state.theme === 'system') applyTheme('system'); });

/* ------------------------------------------------------------------ */
/* 이벤트                                                               */
/* ------------------------------------------------------------------ */

function toast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => els.toast.classList.remove('show'), 1800);
}

async function copyResult() {
  const t = currentText();
  if (!t.trim()) return toast('복사할 결과가 없어요');
  await api.copy(t);
  if (trActive() && (state.tr.running || !state.tr.job)) return toast('아직 번역 중이에요 · 지금까지의 결과를 복사했어요');
  toast('결과를 복사했어요 · AI 채팅창에 붙여 넣으세요');
}

async function saveResult() {
  const t = currentText();
  if (!t.trim()) return toast('저장할 결과가 없어요');
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
  const res = await api.saveFile({ content: t, defaultName: `prompt-${state.model}-${stamp}.md` });
  if (res?.ok) toast('저장했어요');
}

async function openFile() {
  const res = await api.openFile();
  if (res?.ok) { setInput(res.content); toast(`${res.name} 불러옴`); } else if (res?.error) toast(res.error);
}

function setInput(text) {
  els.input.value = text;
  discardLLM();
  update(true);
  els.input.focus();
}

function bindEvents() {
  let inputTimer = null;
  els.input.addEventListener('input', () => {
    discardLLM();
    clearTimeout(inputTimer);
    inputTimer = setTimeout(() => update(), 90);
  });
  document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab, !currentText().trim())));
  $('#btnCopy').addEventListener('click', copyResult);
  $('#btnSave').addEventListener('click', saveResult);
  $('#btnOpen').addEventListener('click', openFile);
  $('#btnClear').addEventListener('click', () => { setInput(''); });
  $('#btnSample').addEventListener('click', () => { setInput(SAMPLES[sampleIdx % SAMPLES.length]); sampleIdx++; store.set('sampleIdx', sampleIdx); });
  $('#btnLLM').addEventListener('click', () => runLLM());
  els.btnEn.addEventListener('click', () => setTranslate(!state.tr.on));
  $('#statusLLM').addEventListener('click', () => (els.options.hidden ? openOptions() : closeOptions()));
  $('#btnOptions').addEventListener('click', () => (els.options.hidden ? openOptions() : closeOptions()));
  $('#btnTheme').addEventListener('click', () => applyTheme({ system: 'light', light: 'dark', dark: 'system' }[state.theme]));
  document.addEventListener('mousedown', (e) => {
    if (!els.options.hidden && !els.options.contains(e.target) && !e.target.closest('#btnOptions, #statusLLM')) closeOptions();
  });

  // 파일 끌어다 놓기
  const wrap = els.editorWrap;
  ['dragenter', 'dragover'].forEach((ev) => wrap.addEventListener(ev, (e) => { e.preventDefault(); wrap.classList.add('is-drag'); }));
  ['dragleave', 'dragend'].forEach((ev) => wrap.addEventListener(ev, (e) => { if (!wrap.contains(e.relatedTarget)) wrap.classList.remove('is-drag'); }));
  wrap.addEventListener('drop', (e) => {
    e.preventDefault();
    wrap.classList.remove('is-drag');
    const f = e.dataTransfer.files?.[0];
    if (!f) { const t = e.dataTransfer.getData('text/plain'); if (t) setInput(t); return; }
    if (f.size > 2 * 1024 * 1024) return toast('파일이 너무 큽니다 (최대 2MB)');
    if (!/\.(txt|md|markdown)$/i.test(f.name) && !/^text\//.test(f.type)) return toast('.txt 또는 .md 파일만 불러올 수 있어요');
    const reader = new FileReader();
    reader.onload = () => { setInput(String(reader.result)); toast(`${f.name} 불러옴`); };
    reader.readAsText(f, 'utf-8');
  });
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => e.preventDefault());

  // 너비 조절
  const gutter = $('#gutter');
  const panes = $('#panes');
  const savedLeft = store.get('left', null);
  if (savedLeft) panes.style.setProperty('--left', `${savedLeft}%`);
  gutter.addEventListener('pointerdown', (e) => {
    gutter.setPointerCapture(e.pointerId);
    const rect = panes.getBoundingClientRect();
    const move = (ev) => {
      const pct = Math.min(72, Math.max(28, ((ev.clientX - rect.left - 16) / (rect.width - 52)) * 100));
      panes.style.setProperty('--left', `${pct.toFixed(1)}%`);
      store.set('left', Number(pct.toFixed(1)));
    };
    const up = () => { gutter.removeEventListener('pointermove', move); gutter.removeEventListener('pointerup', up); };
    gutter.addEventListener('pointermove', move);
    gutter.addEventListener('pointerup', up);
  });
  gutter.addEventListener('dblclick', () => { panes.style.setProperty('--left', '50%'); store.set('left', 50); });

  // 단축키
  document.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    if (e.key === 'Escape' && !els.options.hidden) return closeOptions();
    if (e.altKey && !mod && /^[1-8]$/.test(e.key)) { e.preventDefault(); return setModel(PROFILES[Number(e.key) - 1].id); }
    if (!mod) return;
    if (e.key === 'Enter') { e.preventDefault(); runLLM(); }
    else if (e.shiftKey && e.key.toLowerCase() === 'c') { e.preventDefault(); copyResult(); }
    else if (e.key.toLowerCase() === 's') { e.preventDefault(); saveResult(); }
    else if (e.key.toLowerCase() === 'o') { e.preventDefault(); openFile(); }
    else if (e.key === ',') { e.preventDefault(); els.options.hidden ? openOptions() : closeOptions(); }
  });
}

/* ------------------------------------------------------------------ */
/* 로컬 AI 준비: Ollama 설치·실행, 모델 받기·삭제                        */
/* ------------------------------------------------------------------ */

const setup = { info: null, phase: '', text: '', err: false, pct: null, kind: '', poll: null };
const pull = { id: null, model: '', text: '', pct: null };

/** 상태 표시줄에 보여 줄 진행 상황 (없으면 '') */
function busyText() {
  if (pull.id) return `모델 받는 중 · ${pull.model}${pull.pct != null ? ` ${pull.pct}%` : ''}`;
  if (setup.phase === 'downloading') return `Ollama 설치 파일 받는 중${setup.pct != null ? ` ${setup.pct}%` : ''}`;
  if (['checking', 'verifying', 'launching', 'waiting', 'starting'].includes(setup.phase)) return 'Ollama 설치·실행 중…';
  return '';
}

async function refreshSetup() {
  setup.info = await api.setup.info().catch(() => null);
  const before = state.llm.model;
  pickModel(); // 사양을 알게 됐으니 자동 선택을 다시
  if (before !== state.llm.model) { renderLLMOptions(); render(); }
  renderSetup();
  renderModels();
  renderSpeed();
}

/* ---------- 속도: 이 PC의 그래픽 장치, Ollama가 쓰는 장치, 잰 속도, 조언 ---------- */

function hwSummary(info, hw) {
  const parts = [];
  if (info.ramGB) parts.push(`메모리 ${Math.round(info.ramGB)}GB`);
  if (info.cores) parts.push(`CPU ${info.cores}스레드`);
  const names = (info.gpus || []).map((g) => `${String(g.name).replace(/\((?:R|TM)\)/g, '')}${g.vramGB ? ` ${g.vramGB}GB` : ''}`);
  parts.push(names.length ? `그래픽 ${names.join(', ')}` : '그래픽 장치 확인 못 함');
  return parts.join(' · ');
}

function computeSummary(info, hw) {
  const c = info.compute || {};
  if (!hw) return '';
  if (hw.state === 'gpu') {
    if (hw.kind === 'apple') return 'Ollama 계산 장치: 애플 GPU(Metal) — 자동으로 사용합니다.';
    return c.found ? `Ollama 계산 장치: ${hw.gpuName}${hw.library ? ` (${hw.library})` : ''} — GPU를 쓰고 있습니다.` : `전용 GPU(${hw.gpuName})가 있습니다. Ollama가 자동으로 사용합니다.`;
  }
  if (hw.state === 'gpu-unused') return `전용 GPU(${hw.gpuName})가 있는데 Ollama가 찾지 못해 CPU로 계산하고 있습니다. 그래픽 드라이버를 최신으로 올린 뒤 Ollama를 다시 켜 보세요${/nvidia/i.test(hw.gpuName) ? ' (NVIDIA는 드라이버 550 이상 필요)' : ''}.`;
  if (hw.state === 'igpu-on') return `Ollama 계산 장치: ${hw.gpuName} (내장 그래픽 가속 켜짐${hw.library ? ` · ${hw.library}` : ''}).`;
  if (hw.state === 'igpu-off') {
    if (hw.pending) return '내장 그래픽 가속을 켜 두었지만 Ollama가 아직 쓰지 않고 있습니다(지원하지 않는 장치이거나 Ollama가 다시 켜지지 않음). CPU로 계산합니다.';
    return `전용 GPU가 없습니다. 내장 그래픽(${String(hw.gpuName).replace(/\((?:R|TM)\)/g, '')})은 Ollama가 기본으로 쓰지 않아 CPU로 계산합니다.`;
  }
  return c.found ? 'Ollama 계산 장치: CPU만 사용합니다(그래픽 가속 없음).' : '';
}

function renderSpeed() {
  const box = $('#speedBox');
  if (!box) return;
  const info = setup.info || {};
  const L = state.llm;
  box.hidden = !L.reachable || info.platform === 'browser' || !info.platform;
  if (box.hidden) return;
  const ctx = hwCtx();
  $('#hwLine').textContent = `이 PC: ${hwSummary(info, ctx.hw)}`;
  const comp = computeSummary(info, ctx.hw);
  $('#computeLine').textContent = comp;
  $('#computeLine').hidden = !comp;
  const loaded = state.perf.loaded.find((m) => m.name === L.model);
  const tps = Number(state.perf.speeds[L.model]) || 0;
  const cur = [];
  if (L.available && L.model) {
    cur.push(`지금 모델 ${L.model}`);
    cur.push(tps ? `${speedLabel(tps)}${tps < 4 ? ' (느림)' : tps >= 8 ? ' (빠름)' : ''}` : '속도 아직 안 잼');
    if (loaded) cur.push(`메모리 ${(loaded.size / 1e9).toFixed(1)}GB 사용 중`);
  }
  $('#speedLine').textContent = cur.join(' · ');
  const adv = L.available ? speedAdvice({ model: L.model, installed: L.all || [], ramGB: ctx.ramGB, hw: ctx.hw, speeds: ctx.speeds, maxSizeGB: state.sizeBudget, loaded }) : null;
  const advEl = $('#speedAdvice');
  advEl.hidden = !adv;
  if (adv) {
    advEl.className = `speed-advice ${adv.level}`;
    advEl.innerHTML = `<span>${escapeHtml(adv.text)}</span>${adv.pull ? `<button class="pd-btn small primary" data-advice-pull="${escapeHtml(adv.pull)}" ${pull.id ? 'disabled' : ''}>${escapeHtml(adv.pull)} 받기</button>` : adv.use ? '<button class="pd-btn small primary" data-advice-auto="1">자동으로 바꾸기</button>' : ''}`;
  }
  const bench = $('#btnBench');
  bench.disabled = !L.available || state.perf.bench || L.running || state.tr.running;
  bench.textContent = state.perf.bench ? '재는 중…' : '속도 재기';
  const ig = info.igpu || {};
  const showIgpu = !!ig.supported && !!ctx.hw && (ctx.hw.state === 'igpu-off' || ctx.hw.state === 'igpu-on' || ig.enabled);
  $('#igpuRow').hidden = !showIgpu;
  const igBox = $('#optIgpu');
  igBox.checked = !!ig.enabled;
  igBox.disabled = state.perf.igpuBusy;
  const hint = $('#igpuHint');
  // 앱에서 바꿀 수 없는 환경(Linux 등)에서 내장 그래픽뿐이면 방법만 안내
  hint.hidden = !(ctx.hw && ctx.hw.state === 'igpu-off' && !ig.supported);
}

async function runBench() {
  const L = state.llm;
  if (!L.available || state.perf.bench) return;
  state.perf.bench = true;
  renderSpeed();
  toast(`${L.model} 속도를 재고 있어요 (처음이면 모델을 불러오느라 오래 걸릴 수 있어요)`);
  const res = await api.llm.bench({ port: L.port, model: L.model }).catch((e) => ({ ok: false, error: String(e) }));
  state.perf.bench = false;
  if (!res.ok) { renderSpeed(); return toast(res.error || '속도를 재지 못했어요'); }
  if (res.tps) { state.perf.speeds = { ...state.perf.speeds, [res.model]: res.tps }; store.set('llmSpeeds', state.perf.speeds); }
  state.perf.loaded = res.loaded || [];
  renderLLMOptions();
  renderModels();
  renderSpeed();
  render();
  toast(res.tps ? `${res.model}: ${speedLabel(res.tps)}${res.loadMs > 3000 ? ` · 모델 불러오기 ${(res.loadMs / 1000).toFixed(0)}초` : ''}` : '답이 너무 짧아 속도를 재지 못했어요');
  reconsiderModel();
}

async function toggleIgpu(on) {
  if (state.perf.igpuBusy) return;
  state.perf.igpuBusy = true;
  renderSpeed();
  const res = await api.llm.setIgpu({ on, port: state.llm.port }).catch((e) => ({ ok: false, error: String(e) }));
  state.perf.igpuBusy = false;
  if (res.canceled) { renderSpeed(); return; }
  if (!res.ok) toast(res.error || '설정을 바꾸지 못했어요');
  else {
    // 장치가 바뀌었으니 예전에 잰 속도는 버림
    state.perf.speeds = {};
    store.set('llmSpeeds', {});
    state.perf.warmed = '';
    toast(on ? '내장 그래픽 가속을 켰어요 · [속도 재기]로 빨라졌는지 확인해 보세요' : '내장 그래픽 가속을 껐어요');
  }
  await checkLLM();
  await refreshSetup();
}

function renderSetup() {
  const box = $('#setupBox');
  if (!box) return;
  const info = setup.info || {};
  const up = !!state.llm.reachable;
  const active = ['checking', 'downloading', 'verifying', 'launching', 'waiting', 'starting'].includes(setup.phase);
  box.hidden = up && !active;
  if (box.hidden) return;
  const working = ['checking', 'downloading', 'verifying', 'launching'].includes(setup.phase);
  const waiting = setup.phase === 'waiting' || setup.phase === 'starting';
  const msg = $('#setupMsg');
  msg.className = `setup-msg${setup.phase === 'error' ? ' err' : ''}`;
  msg.textContent = setup.phase ? setup.text
    : info.installed ? 'Ollama가 설치돼 있지만 꺼져 있습니다.'
    : info.canAutoInstall ? 'Ollama가 설치돼 있지 않습니다. 로컬 AI를 쓰려면 Ollama(무료)가 필요합니다.'
    : '이 운영체제에서는 자동 설치를 지원하지 않습니다. 설치 페이지의 안내대로 Ollama를 설치해 주세요.';
  $('#setupProgress').hidden = !(working || waiting);
  const bar = $('#setupBar');
  bar.parentElement.classList.toggle('busy', (working || waiting) && setup.pct == null);
  bar.style.width = setup.pct != null ? `${setup.pct}%` : '';
  const idle = !working && !waiting;
  $('#btnSetupInstall').hidden = !(idle && info.canAutoInstall && !info.installed);
  $('#btnSetupInstall').textContent = setup.phase === 'error' ? '다시 시도' : 'Ollama 설치하기';
  $('#btnSetupStart').hidden = !(idle && info.installed);
  $('#btnSetupCancel').hidden = !working || setup.phase === 'launching';
  $('#btnSetupPage').hidden = working;
  $('#setupNote').hidden = !(idle && info.canAutoInstall && !info.installed);
}

function renderModels() {
  const box = $('#modelsBox');
  if (!box) return;
  box.hidden = !state.llm.reachable;
  if (box.hidden) return;
  const info = setup.info || {};
  $('#pcSpec').textContent = info.ramGB ? `이 PC: 메모리 ${Math.round(info.ramGB)}GB${info.freeGB != null ? ` · 남은 디스크 ${Math.round(info.freeGB)}GB` : ''}` : '';
  const hc = hwCtx();
  const menu = modelMenu({ ramGB: info.ramGB || 0, freeGB: info.freeGB ?? null, installed: state.llm.all || [], maxSizeGB: state.sizeBudget, hw: hc.hw, speeds: hc.speeds });
  const pulling = !!pull.id;
  $('#modelList').innerHTML = menu.rows.map((r) => {
    const name = escapeHtml(r.name);
    const tags = [
      r.installed ? '<span class="m-tag ok">받음</span>' : '',
      r.installed && r.name === state.llm.model && state.llm.available ? '<span class="m-tag">사용 중</span>' : '',
      r.recommended ? '<span class="m-tag">이 PC에 추천</span>' : '',
      r.installed && r.verdict === 'slow' ? '<span class="m-tag warn">느림</span>' : '',
      r.installed && r.verdict === 'heavy' ? '<span class="m-tag warn">이 PC에 큼</span>' : '',
      !r.installed && r.heavy ? '<span class="m-tag warn">이 PC에서는 느림</span>' : '',
      !r.installed && !r.fits ? '<span class="m-tag warn">메모리 부족</span>' : '',
      !r.installed && r.noDisk ? '<span class="m-tag warn">디스크 부족</span>' : '',
      !r.installed && r.overBudget && r.fits ? '<span class="m-tag warn">크기 한도 초과</span>' : '',
    ].join('');
    const meta = [r.sizeGB ? `${r.sizeGB}GB` : '', !r.installed && r.ramGB ? `메모리 ${r.ramGB}GB 이상` : '', r.installed && r.tps ? speedLabel(r.tps) : '', r.note || '', r.measured ? '실측함' : ''].filter(Boolean).join(' · ');
    const btn = r.installed
      ? `<button class="pd-btn small danger" data-del="${name}" ${pulling ? 'disabled' : ''}>삭제</button>`
      : `<button class="pd-btn small${r.recommended ? ' primary' : ''}" data-pull="${name}" ${pulling || r.noDisk ? 'disabled' : ''}>${pull.model === r.name && pulling ? '받는 중' : '받기'}</button>`;
    return `<li class="${r.recommended ? 'rec' : ''}${!r.installed && !r.fits ? ' dim' : ''}"><div><div class="m-name">${name}${tags}</div><div class="m-meta">${escapeHtml(meta)}</div></div>${btn}</li>`;
  }).join('');
  $('#btnPullCustom').disabled = pulling;
  $('#pullStatus').hidden = !pulling;
  if (pulling) {
    $('#pullText').textContent = pull.text;
    const bar = $('#pullBar');
    bar.parentElement.classList.toggle('busy', pull.pct == null);
    bar.style.width = pull.pct != null ? `${pull.pct}%` : '';
  }
}

async function startPull(name) {
  const model = cleanModelName(name);
  if (!model) return toast('모델 이름이 올바르지 않아요. 예: qwen2.5:7b');
  if (pull.id) return toast('다른 모델을 받는 중이에요');
  const id = `pull-${Date.now()}`;
  Object.assign(pull, { id, model, text: `${model} 준비 중…`, pct: null });
  renderModels(); renderLLMControls();
  const res = await api.llm.pull({ id, port: state.llm.port, model }).catch((e) => ({ ok: false, error: String(e) }));
  if (!res.ok) { endPull(); toast(res.error || '모델을 받지 못했어요'); }
  return undefined;
}

function endPull() {
  Object.assign(pull, { id: null, model: '', text: '', pct: null });
  renderModels(); renderLLMControls();
}

const PULL_STATUS = [[/manifest/i, '준비 중…'], [/verifying/i, '받은 파일 검증 중…'], [/writing|removing|success/i, '마무리 중…']];

api.llm.onPullProgress(({ id, model, status, total, completed }) => {
  if (id !== pull.id) return;
  const named = PULL_STATUS.find(([re]) => re.test(status));
  if (total > 0 && !named) {
    pull.pct = Math.min(100, Math.floor((completed / total) * 100));
    pull.text = `${model} 받는 중 · ${sizeLabel(completed)} / ${sizeLabel(total)} (${pull.pct}%)`;
  } else {
    pull.text = `${model} ${named ? named[1] : '받는 중…'}`;
    if (named && !/manifest/i.test(status)) pull.pct = null;
  }
  renderModels(); renderLLMControls();
});

api.llm.onPullDone(async ({ id, model }) => {
  if (id !== pull.id) return;
  endPull();
  $('#pullName').value = '';
  state.llm.autoFor = null; // 새 모델로 지금 글을 다시 다듬어 볼 수 있게
  await checkLLM();
  toast(state.llm.model === model ? `${model} 준비 완료 · 지금부터 이 모델로 다듬어요` : `${model} 준비 완료`);
});

api.llm.onPullError(({ id, error }) => {
  if (id !== pull.id) return;
  endPull();
  toast(error || '모델을 받지 못했어요');
});

async function removeModel(name) {
  const res = await api.llm.remove({ port: state.llm.port, model: name }).catch((e) => ({ ok: false, error: String(e) }));
  if (res.canceled) return;
  if (!res.ok) { toast(res.error || '삭제하지 못했어요'); return; }
  discardLLM();
  await checkLLM();
  toast(`${name} 삭제함`);
}

/** Ollama가 켜질 때까지 3초마다 확인 (설치·실행 직후) */
function waitForOllama(maxMs = 15 * 60_000) {
  clearInterval(setup.poll);
  const until = Date.now() + maxMs;
  setup.poll = setInterval(async () => {
    const res = await api.llm.status(state.llm.port).catch(() => ({ ok: false }));
    if (res.ok) {
      clearInterval(setup.poll);
      Object.assign(setup, { phase: '', text: '', pct: null });
      api.setup.cleanup(); // 다 쓴 설치 파일 치우기
      await checkLLM();
      toast(state.llm.available ? 'Ollama가 켜졌어요' : 'Ollama 준비 완료 · 이제 모델을 받아 주세요');
    } else if (Date.now() > until) {
      clearInterval(setup.poll);
      Object.assign(setup, { phase: 'error', text: 'Ollama가 켜지지 않았습니다. 설치를 마쳤다면 Ollama를 실행한 뒤 [다시 확인]을 눌러 주세요.', pct: null });
      renderSetup(); renderLLMControls();
    }
  }, 3000);
}

api.setup.onProgress((d) => {
  const ver = d.version ? ` (${d.version})` : '';
  if (d.phase === 'checking') Object.assign(setup, { phase: 'checking', text: '공식 배포처를 확인하는 중…', pct: null });
  else if (d.phase === 'downloading') {
    const pct = d.total ? Math.min(100, Math.floor((d.received / d.total) * 100)) : null;
    Object.assign(setup, { phase: 'downloading', pct, text: `Ollama 설치 파일${ver} 받는 중 · ${sizeLabel(d.received)}${d.total ? ` / ${sizeLabel(d.total)} (${pct}%)` : ''}` });
  } else if (d.phase === 'verifying') Object.assign(setup, { phase: 'verifying', text: '받은 파일을 검증하는 중 (체크섬·디지털 서명)…', pct: null });
  else if (d.phase === 'launching') Object.assign(setup, { phase: 'launching', text: '설치 파일을 실행하는 중…', pct: null });
  else if (d.phase === 'waiting') {
    Object.assign(setup, { phase: 'waiting', pct: null, text: d.kind === 'dmg'
      ? '설치 창이 열렸습니다. Ollama를 "응용 프로그램" 폴더로 옮긴 뒤 실행해 주세요. 실행되면 자동으로 이어집니다.'
      : '설치 창이 열렸습니다. 설치를 마치면 자동으로 이어집니다.' });
    waitForOllama();
  } else if (d.phase === 'error') {
    Object.assign(setup, { phase: 'error', pct: null, text: d.canceled ? '설치를 취소했습니다. 다시 누르면 이어서 받습니다.' : (d.error || '설치하지 못했습니다.') });
  }
  renderSetup(); renderLLMControls();
});

function bindSetup() {
  $('#btnSetupInstall').addEventListener('click', async () => {
    const res = await api.setup.install().catch((e) => ({ ok: false, error: String(e) }));
    if (!res.ok && !res.canceled) { Object.assign(setup, { phase: 'error', text: res.error || '설치를 시작하지 못했습니다.', pct: null }); renderSetup(); }
  });
  $('#btnSetupCancel').addEventListener('click', () => api.setup.cancel());
  $('#btnSetupPage').addEventListener('click', () => api.setup.openPage());
  $('#btnSetupStart').addEventListener('click', async () => {
    Object.assign(setup, { phase: 'starting', text: 'Ollama를 켜는 중…', pct: null });
    renderSetup(); renderLLMControls();
    const res = await api.setup.start().catch((e) => ({ ok: false, error: String(e) }));
    if (!res.ok) { Object.assign(setup, { phase: 'error', text: res.error || 'Ollama를 켜지 못했습니다.' }); renderSetup(); renderLLMControls(); return; }
    waitForOllama(60_000);
  });
  $('#modelList').addEventListener('click', (e) => {
    const p = e.target.closest('[data-pull]');
    if (p) return startPull(p.dataset.pull);
    const d = e.target.closest('[data-del]');
    if (d) return removeModel(d.dataset.del);
    return undefined;
  });
  $('#btnPullCustom').addEventListener('click', () => startPull($('#pullName').value));
  $('#pullName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); startPull($('#pullName').value); } });
  $('#btnPullCancel').addEventListener('click', () => { if (pull.id) api.llm.cancelPull(pull.id); });
  // 속도
  $('#btnBench').addEventListener('click', runBench);
  $('#optIgpu').addEventListener('change', (e) => { const on = e.target.checked; e.target.checked = !on; toggleIgpu(on); });
  $('#speedAdvice').addEventListener('click', (e) => {
    const p = e.target.closest('[data-advice-pull]');
    if (p) return startPull(p.dataset.advicePull);
    if (e.target.closest('[data-advice-auto]')) {
      state.llm.modelMode = 'auto';
      store.set('llmModelMode', 'auto');
      pickModel();
      store.set('llmModel', state.llm.model);
      state.llm.autoFor = null;
      renderLLMOptions(); renderModels(); renderSpeed(); render();
      toast(`지금부터 ${state.llm.model} 모델로 다듬어요`);
    }
    return undefined;
  });
}

/* 브라우저에서 화면만 열어 볼 때 쓰는 대체 구현 (실제 앱에서는 쓰이지 않음) */
function createBrowserStub() {
  const noop = () => () => {};
  return {
    platform: 'browser',
    saveFile: async () => ({ ok: false }),
    openFile: async () => ({ ok: false }),
    copy: async (t) => navigator.clipboard?.writeText(t),
    setTheme: async () => {},
    blockedRequests: async () => [],
    llm: { status: async () => ({ ok: false, error: '브라우저 미리보기 모드' }), refine: async () => ({ ok: false }), cancel: async () => {}, onChunk: noop, onDone: noop, onError: noop, pull: async () => ({ ok: false }), cancelPull: async () => {}, remove: async () => ({ ok: false }), onPullProgress: noop, onPullDone: noop, onPullError: noop, ps: async () => ({ ok: false, loaded: [] }), warm: async () => ({ ok: false }), bench: async () => ({ ok: false }), setIgpu: async () => ({ ok: false }) },
    setup: { info: async () => ({ platform: 'browser', ramGB: 0, freeGB: null, installed: false, canAutoInstall: false }), install: async () => ({ ok: false }), cancel: async () => {}, start: async () => ({ ok: false }), openPage: async () => {}, cleanup: async () => {}, onProgress: noop },
  };
}

init();
