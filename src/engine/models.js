/* ------------------------------------------------------------------ */
/* 로컬 AI 모델 고르기: 설치된 Ollama 모델 중 "가장 큰" 대화용 모델         */
/* (모델이 클수록 문장을 더 정확히 다듬지만 느립니다)                      */
/* ------------------------------------------------------------------ */

// 글을 쓰지 못하는 모델(검색용 임베딩·재순위 모델)은 제외
const NOT_CHAT = /(embed|bge-|bge_|minilm|rerank|nomic|e5-|gte-|arctic-embed|clip)/i;

/** "7.6B" → 7.6e9, "494.03M" → 4.94e8, 모르면 0 */
export function parseParams(v) {
  const m = String(v || '').match(/([\d.]+)\s*([KMBT])/i);
  if (!m) return 0;
  return Number(m[1]) * { K: 1e3, M: 1e6, B: 1e9, T: 1e12 }[m[2].toUpperCase()];
}

/** 모델 하나의 크기(매개변수 수). 정보가 없으면 이름의 ":7b"나 파일 크기로 어림 */
export function modelScale(info) {
  if (!info) return 0;
  const fromDetails = parseParams(info.params);
  if (fromDetails) return fromDetails;
  const tag = String(info.name || '').match(/[:\-_](\d+(?:\.\d+)?)\s*b(?![a-z])/i);
  if (tag) return Number(tag[1]) * 1e9;
  // 파일 크기(바이트)로 어림: 4비트 양자화 기준 1B ≈ 0.6GB
  return info.size ? (info.size / 0.6e9) * 1e9 : 0;
}

export const isChatModel = (info) => !!info && !!info.name && !NOT_CHAT.test(info.name) && !/bert/i.test(info.family || '');

/** 큰 모델부터 정렬한 대화용 모델 목록 */
export function rankModels(infos) {
  return (infos || []).filter(isChatModel).map((m) => ({ ...m, scale: modelScale(m) })).sort((a, b) => b.scale - a.scale || String(a.name).localeCompare(String(b.name)));
}

/** 가장 큰 대화용 모델 이름. 없으면 '' */
export function pickLargestModel(infos) {
  const r = rankModels(infos);
  return r.length ? r[0].name : '';
}

/** 화면에 보여 줄 크기 표시: 7.6e9 → "7.6B" */
export function scaleLabel(scale) {
  if (!scale) return '';
  if (scale >= 1e9) return `${(scale / 1e9).toFixed(scale >= 1e10 ? 0 : 1).replace(/\.0$/, '')}B`;
  return `${Math.round(scale / 1e6)}M`;
}

/* ------------------------------------------------------------------ */
/* 앱에서 바로 받을 수 있는 모델 목록과 PC 사양별 추천                     */
/* ------------------------------------------------------------------ */

// sizeGB: 내려받는 파일 크기(Ollama 저장소 기준, 2026-12 확인) · ramGB: 권장 메모리(7B=8GB, 13B=16GB, 33B=32GB — Ollama 안내 기준)
// measured: 이 앱의 문장 다듬기 또는 영어 번역으로 직접 실측한 모델 (docs/품질-검증-보고서.md)
export const MODEL_CATALOG = [
  { name: 'qwen2.5:3b', params: 3.1, sizeGB: 1.9, ramGB: 4, note: '가볍고 빠름', measured: true },
  { name: 'exaone3.5:2.4b', params: 2.4, sizeGB: 1.6, ramGB: 4, note: '한국어 특화 · 비상업용 라이선스', measured: true },
  { name: 'qwen2.5:7b', params: 7.6, sizeGB: 4.7, ramGB: 8, note: '실측에서 가장 잘 다듬음', measured: true },
  { name: 'exaone3.5:7.8b', params: 7.8, sizeGB: 4.8, ramGB: 8, note: '한국어 특화 · 비상업용 라이선스' },
  { name: 'gemma3:12b', params: 12.2, sizeGB: 8.2, ramGB: 16, note: '고사양 · GPU 없으면 느림' },
  { name: 'qwen2.5:14b', params: 14.8, sizeGB: 9.0, ramGB: 16, note: '고사양 · 영어 번역이 가장 자연스러움 · GPU 없으면 느림', measured: true },
  { name: 'qwen2.5:32b', params: 32.8, sizeGB: 19.9, ramGB: 32, note: '가장 큼 · 고성능 GPU 권장' },
];

// 자동 추천은 실측한 계열(qwen2.5)에서, 일반 PC에서 쓸 만한 크기(14B)까지만
const RECOMMEND_ORDER = ['qwen2.5:14b', 'qwen2.5:7b', 'qwen2.5:3b'];

/** 메모리가 권장량에 닿는지 (16GB PC가 15.x로 보고되는 것을 감안해 7% 여유) */
export const fitsRam = (ramGB, needGB) => !ramGB || ramGB >= needGB * 0.93;

/* ------------------------------------------------------------------ */
/* 이 PC의 그래픽 장치 → 어떤 크기의 모델이 "쾌적한지"                      */
/*  - 전용 GPU(NVIDIA·AMD·Intel Arc)·애플 실리콘: Ollama가 자동으로 사용   */
/*  - 내장 그래픽(Intel Iris/UHD, 라이젠 내장): Ollama가 기본으로는 쓰지   */
/*    않음(OLLAMA_IGPU_ENABLE=1일 때만) → CPU로 돈다고 보고 작은 모델 추천 */
/* ------------------------------------------------------------------ */

/** 그래픽 장치 이름 → { kind: 'dgpu' | 'apple' | 'igpu' | 'none' | 'unknown', vendor } */
export function classifyGpu(name) {
  const n = String(name || '').replace(/\((?:R|TM|C)\)/gi, '').replace(/\s+/g, ' ').trim();
  if (!n) return { kind: 'unknown', vendor: '' };
  if (/microsoft basic|swiftshader|llvmpipe|softpipe|virtual|vmware|virtualbox|parallels|remote display|hyper-v|qxl|citrix/i.test(n)) return { kind: 'none', vendor: '' };
  if (/apple (?:m\d|gpu|silicon)/i.test(n)) return { kind: 'apple', vendor: 'apple' };
  if (/nvidia|geforce|quadro|tesla|\b[rg]tx ?\d{3,4}/i.test(n)) return { kind: 'dgpu', vendor: 'nvidia' };
  // 라이젠 내장: "AMD Radeon Graphics", "Radeon Vega 8 Graphics", "Radeon 780M Graphics"
  if (/radeon/i.test(n) && (/vega ?\d{1,2}\b/i.test(n) || /radeon(?: rx)? graphics/i.test(n) || /radeon \d{3}m\b/i.test(n) || /\br[357] graphics/i.test(n))) return { kind: 'igpu', vendor: 'amd' };
  if (/radeon|firepro|\bamd\b/i.test(n)) return { kind: 'dgpu', vendor: 'amd' };
  // 인텔 외장: "Intel Arc A770 Graphics", "Arc B580" (모델 번호가 있음). "Intel Arc Graphics"는 내장
  if (/\barc\b.*\b(?:pro )?[ab]\d{3}/i.test(n)) return { kind: 'dgpu', vendor: 'intel' };
  if (/intel|iris|uhd graphics|hd graphics/i.test(n)) return { kind: 'igpu', vendor: 'intel' };
  return { kind: 'unknown', vendor: '' };
}

/**
 * 이 PC의 하드웨어 요약.
 * gpus: [{ name, vramGB? }] · platform/arch: process.platform/arch
 * → { kind: 'dgpu' | 'apple' | 'igpu' | 'cpu', gpuName, vramGB, accelerated }
 */
export function hardwareProfile({ gpus = [], platform = '', arch = '' } = {}) {
  if (platform === 'darwin' && arch === 'arm64') return { kind: 'apple', gpuName: 'Apple Silicon', vramGB: 0, accelerated: true };
  const list = (gpus || []).map((g) => ({ ...g, ...classifyGpu(g && g.name) }));
  const d = list.filter((g) => g.kind === 'dgpu').sort((a, b) => (b.vramGB || 0) - (a.vramGB || 0))[0];
  if (d) return { kind: 'dgpu', gpuName: d.name, vendor: d.vendor, vramGB: d.vramGB || 0, accelerated: true };
  const a = list.find((g) => g.kind === 'apple');
  if (a) return { kind: 'apple', gpuName: a.name, vramGB: 0, accelerated: true };
  const i = list.find((g) => g.kind === 'igpu');
  if (i) return { kind: 'igpu', gpuName: i.name, vendor: i.vendor, vramGB: 0, accelerated: false };
  return { kind: 'cpu', gpuName: '', vramGB: 0, accelerated: false };
}

/**
 * 장치 이름 + Ollama 로그(실제로 무엇을 쓰는지)를 합친 판단.
 * compute: lib/hardware.js의 parseOllamaLog 결과 { found, devices, dropped, cpuOnly }
 * → hardwareProfile 결과 + state:
 *    'gpu'        전용 GPU·애플 실리콘을 쓰는 중(또는 쓸 것으로 보임)
 *    'gpu-unused' 전용 GPU가 있는데 Ollama가 찾지 못함(드라이버 문제 등) → CPU로 계산
 *    'igpu-off'   내장 그래픽뿐이고 Ollama가 쓰지 않음(기본값) → CPU로 계산
 *    'igpu-on'    내장 그래픽 가속을 켜서 Ollama가 쓰는 중
 *    'cpu'        그래픽 가속 없음
 */
export function effectiveHardware({ gpus = [], platform = '', arch = '', compute = null, igpuEnabled = false } = {}) {
  const hw = hardwareProfile({ gpus, platform, arch });
  const c = compute && compute.found ? compute : null;
  const used = c ? c.devices || [] : [];
  const usedDiscrete = used.find((d) => !/igpu/i.test(d.type || ''));
  const usedIgpu = used.find((d) => /igpu/i.test(d.type || ''));
  if (hw.kind === 'apple') return { ...hw, state: 'gpu' };
  if (usedDiscrete) {
    // 이름으로는 못 알아봤어도 Ollama가 전용 GPU를 쓰고 있으면 그것을 믿음
    const vram = parseFloat(usedDiscrete.total) || 0;
    return { ...hw, kind: 'dgpu', gpuName: hw.kind === 'dgpu' ? hw.gpuName : usedDiscrete.name, vramGB: hw.vramGB || (/GiB/i.test(usedDiscrete.total || '') ? vram : 0), accelerated: true, state: 'gpu', library: usedDiscrete.library };
  }
  if (usedIgpu) return { ...hw, kind: 'igpu', gpuName: hw.gpuName || usedIgpu.name, accelerated: true, state: 'igpu-on', library: usedIgpu.library };
  if (hw.kind === 'dgpu') return c && c.cpuOnly ? { ...hw, kind: 'cpu', accelerated: false, state: 'gpu-unused' } : { ...hw, state: 'gpu' };
  if (hw.kind === 'igpu') return { ...hw, state: 'igpu-off', pending: !!igpuEnabled };
  return { ...hw, state: 'cpu' };
}

// 전용 GPU가 없는 PC에서 "쾌적한" 모델 크기 상한(매개변수 수, 단위 B). 그보다 크면 CPU로는 너무 느림
const CPU_PARAMS_CAP = 8.5;

/**
 * 이 PC에서 쾌적하게 돌 모델 파일 크기 상한(GB).
 *  - 기본: 메모리의 40% (16GB → 6.4GB: 7B는 되고 14B는 안 됨). 나머지는 윈도우·브라우저 몫
 *  - 애플 실리콘: 메모리의 50% (메모리를 GPU와 같이 씀)
 *  - 전용 GPU의 메모리(VRAM)를 알면: 그 90%에 통째로 올라가는 크기까지
 * 메모리를 모르면 제한 없음(Infinity)
 */
export function comfortBudget(ramGB, hw) {
  const kind = hw ? hw.kind : 'cpu';
  const base = ramGB ? ramGB * (kind === 'apple' ? 0.5 : 0.4) : Infinity;
  const gb = hw && hw.vramGB ? Math.max(base, hw.vramGB * 0.9) : base;
  return { gb, capParams: kind === 'cpu' || kind === 'igpu' ? CPU_PARAMS_CAP : 0 };
}

/** 모델(크기 GB·매개변수 B)이 이 PC에서 쾌적한지 */
export function fitsComfort({ sizeGB = 0, params = 0 }, ramGB, hw) {
  const b = comfortBudget(ramGB, hw);
  if (sizeGB && sizeGB > b.gb) return false;
  if (b.capParams && params && params > b.capParams) return false;
  return true;
}

/**
 * 이 PC에 맞는 가장 큰 추천 모델. tight: 가장 작은 모델도 빠듯함
 * hw를 주지 않으면 "전용 GPU 없음"으로 봅니다(느린 쪽보다 가벼운 쪽이 안전).
 */
export function recommendModel(ramGB, maxSizeGB = 0, hw = null) {
  for (const name of RECOMMEND_ORDER) {
    const m = MODEL_CATALOG.find((x) => x.name === name);
    // maxSizeGB: 사용자가 정한 모델 크기 한도(0이면 제한 없음)
    if (fitsRam(ramGB, m.ramGB) && fitsComfort(m, ramGB, hw) && (!maxSizeGB || m.sizeGB <= maxSizeGB)) return { name, tight: false };
  }
  return { name: 'qwen2.5:3b', tight: true };
}

/* ------------------------------------------------------------------ */
/* "자동" 모델 고르기: 받은 모델 중 이 PC에서 쾌적하게 도는 가장 큰 모델     */
/* (실제로 재 본 속도가 있으면 그것을 우선)                               */
/* ------------------------------------------------------------------ */

export const SLOW_TPS = 4; // 초당 4토큰 미만: 문장 몇 줄 다듬는 데 1분 가까이 걸림 → 느림
export const FAST_TPS = 8; // 초당 8토큰 이상: 크기와 상관없이 충분히 빠름

const sizeGBOf = (m) => (m && m.size ? m.size / 1e9 : ((MODEL_CATALOG.find((c) => c.name === (m && m.name)) || {}).sizeGB || 0));

/** 모델 하나의 판정: 'ok' | 'slow'(재 보니 느림) | 'heavy'(이 PC에 큼) */
export function modelVerdict(m, { ramGB = 0, hw = null, speeds = null } = {}) {
  const tps = Number(speeds && speeds[m.name]) || 0;
  if (tps >= FAST_TPS) return 'ok';
  if (tps && tps < SLOW_TPS) return 'slow';
  return fitsComfort({ sizeGB: sizeGBOf(m), params: (m.scale || modelScale(m)) / 1e9 }, ramGB, hw) ? 'ok' : 'heavy';
}

/**
 * 자동 선택. → { name, verdict, skipped: [{ name, verdict }] }
 * 쾌적한 모델이 하나도 없으면 가장 작은 모델(= 가장 빠른 모델)을 고릅니다.
 */
export function pickAutoModel(infos, ctx = {}) {
  const ranked = rankModels(infos);
  if (!ranked.length) return { name: '', verdict: '', skipped: [] };
  const judged = ranked.map((m) => ({ name: m.name, verdict: modelVerdict(m, ctx) }));
  const i = judged.findIndex((j) => j.verdict === 'ok');
  if (i >= 0) return { name: judged[i].name, verdict: 'ok', skipped: judged.slice(0, i) };
  const last = judged[judged.length - 1];
  return { name: last.name, verdict: last.verdict, skipped: judged.slice(0, -1) };
}

/** Ollama의 /api/ps 한 줄 → 화면 표시: "GPU 100%" · "CPU 100%" · "CPU 48% / GPU 52%" */
export function processorLabel(loaded) {
  if (!loaded || !loaded.size) return '';
  const gpu = Math.max(0, Math.min(100, Math.round(((loaded.sizeVram || 0) / loaded.size) * 100)));
  if (gpu >= 100) return 'GPU 100%';
  if (gpu <= 0) return 'CPU 100%';
  return `CPU ${100 - gpu}% / GPU ${gpu}%`;
}

/** 초당 토큰 수 표시: 5.23 → "5.2토큰/초" */
export const speedLabel = (tps) => (tps ? `${tps >= 10 ? Math.round(tps) : Math.round(tps * 10) / 10}토큰/초` : '');

/**
 * 속도 조언 한 줄. 문제가 없으면 null.
 * → { level: 'warn' | 'info', text, pull?: '받으면 좋은 모델 이름' }
 */
export function speedAdvice({ model = '', installed = [], ramGB = 0, hw = null, speeds = null, maxSizeGB = 0, loaded = null } = {}) {
  const cur = rankModels(installed).find((m) => m.name === model);
  if (!cur) return null;
  const ctx = { ramGB, hw, speeds };
  const v = modelVerdict(cur, ctx);
  if (v === 'ok') return null;
  const tps = Number(speeds && speeds[model]) || 0;
  const noGpu = !hw || hw.kind === 'cpu' || hw.kind === 'igpu';
  const why = v === 'slow'
    ? `${model} 모델이 이 PC에서 느립니다(${speedLabel(tps)}).`
    : `${model} 모델은 이 PC에 큽니다${ramGB ? `(메모리 ${Math.round(ramGB)}GB${noGpu ? ' · 전용 GPU 없음' : ''})` : ''}.`;
  // 받은 모델 중 더 맞는 것이 있으면 그것을, 없으면 추천 모델 받기를 권함
  const better = pickAutoModel(installed, ctx);
  if (better.name && better.name !== model && better.verdict === 'ok') return { level: 'warn', text: `${why} 모델을 "자동"으로 두면 ${better.name} 모델을 씁니다.`, use: better.name };
  const rec = recommendModel(ramGB, maxSizeGB, hw);
  const have = new Set((installed || []).map((m) => m.name));
  const recScale = ((MODEL_CATALOG.find((c) => c.name === rec.name) || {}).params || 0) * 1e9;
  if (!have.has(rec.name) && recScale < (cur.scale || 0)) return { level: 'warn', text: `${why} 더 가벼운 ${rec.name} 모델을 받으면 훨씬 빨라집니다.`, pull: rec.name };
  // 이미 가장 가벼운 추천 모델인데도 느린 경우
  const smaller = MODEL_CATALOG.filter((c) => c.measured && !have.has(c.name) && c.params * 1e9 < (cur.scale || 0) * 0.6).sort((a, b) => b.params - a.params)[0];
  if (smaller) return { level: 'warn', text: `${why} 더 가벼운 ${smaller.name} 모델을 받으면 빨라집니다.`, pull: smaller.name };
  return { level: 'info', text: `${why} 받은 모델 중에서는 가장 가볍습니다.${loaded && !loaded.sizeVram && noGpu ? ' 그래픽 가속 없이 CPU로 돌고 있습니다.' : ''}` };
}

/** 화면용 목록: 받은 모델(큰 순) + 아직 안 받은 추천 목록 */
export function modelMenu({ ramGB = 0, freeGB = null, installed = [], maxSizeGB = 0, hw = null, speeds = null } = {}) {
  const have = new Map((installed || []).map((m) => [m.name, m]));
  const rec = recommendModel(ramGB, maxSizeGB, hw);
  const ctx = { ramGB, hw, speeds };
  const auto = pickAutoModel(installed, ctx);
  const best = auto.name;
  // 쾌적하게 도는 모델을 이미 갖고 있으면 그 크기, 없으면 0 (→ 추천 모델을 권함)
  const bestScale = auto.verdict === 'ok' ? modelScale((installed || []).find((m) => m.name === best)) : 0;
  const recParams = (MODEL_CATALOG.find((m) => m.name === rec.name) || {}).params || 0;
  const rows = [];
  for (const m of rankModels(installed)) {
    const c = MODEL_CATALOG.find((x) => x.name === m.name);
    rows.push({ name: m.name, installed: true, sizeGB: m.size ? Math.round(m.size / 1e8) / 10 : (c ? c.sizeGB : 0), label: scaleLabel(m.scale), note: c ? c.note : '', measured: !!(c && c.measured), inUse: m.name === best, verdict: modelVerdict(m, ctx), tps: Number(speeds && speeds[m.name]) || 0 });
  }
  for (const m of (installed || []).filter((x) => !isChatModel(x))) rows.push({ name: m.name, installed: true, sizeGB: m.size ? Math.round(m.size / 1e8) / 10 : 0, label: '', note: '글쓰기용 모델이 아님', notChat: true });
  for (const c of MODEL_CATALOG) {
    if (have.has(c.name)) continue;
    rows.push({
      name: c.name, installed: false, sizeGB: c.sizeGB, ramGB: c.ramGB, label: `${c.params}B`, note: c.note, measured: !!c.measured,
      fits: fitsRam(ramGB, c.ramGB),
      heavy: fitsRam(ramGB, c.ramGB) && !fitsComfort(c, ramGB, hw),
      overBudget: !!maxSizeGB && c.sizeGB > maxSizeGB,
      noDisk: freeGB != null && freeGB < c.sizeGB + 1,
      // 이미 추천 모델 이상을 갖고 있으면 추천 표시를 하지 않음
      recommended: c.name === rec.name && bestScale < recParams * 1e9,
    });
  }
  return { rows, recommend: rec, best };
}

/** 사용자가 직접 입력한 모델 이름 다듬기: "ollama pull qwen2.5:7b" → "qwen2.5:7b". 잘못됐으면 '' */
export function cleanModelName(v) {
  const s = String(v || '').trim().replace(/^ollama\s+(?:pull|run)\s+/i, '').trim();
  return /^[A-Za-z0-9][\w.\-]*(?:\/[A-Za-z0-9][\w.\-]*){0,3}(?::[A-Za-z0-9][\w.\-]*)?$/.test(s) && s.length <= 160 ? s : '';
}

/** 바이트 → "1.2GB" / "512MB" */
export function sizeLabel(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)}GB`;
  return `${Math.round(n / 1e6)}MB`;
}
