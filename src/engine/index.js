// PromptDown · 엔진 진입점
// refine(): 규칙 기반 다듬기 (항상 오프라인, 즉시)
// buildPolishMessages() / applyPolish(): 선택형 로컬 AI(Ollama) 문장 다듬기
//   — 틀은 그대로 두고 사용자 말에서 나온 문장만 보내며, 답은 한 줄씩 검사해서 반영합니다.
//   — 실제 호출은 메인 프로세스가 127.0.0.1로만 보냅니다.

import { analyze } from './analyze.js';
import { formatPrompt } from './format.js';
import { PROFILES, PROFILE_MAP, TYPE_INFO } from './profiles.js';

export { PROFILES, PROFILE_MAP, TYPE_INFO };
export { rankModels, pickLargestModel, modelScale, scaleLabel, MODEL_CATALOG, recommendModel, modelMenu, cleanModelName, sizeLabel, fitsRam, classifyGpu, hardwareProfile, effectiveHardware, comfortBudget, fitsComfort, modelVerdict, pickAutoModel, processorLabel, speedLabel, speedAdvice, SLOW_TPS, FAST_TPS } from './models.js';
export { pickTranslateLines, numberNotes, reviewTranslatedLine, startTranslation, translationMessages, absorbTranslation, translationRetry, translationText, rememberTranslation, translationProgress, TRANSLATE_BATCH } from './translate.js';
export { buildPolishMessages, applyPolish, pickPolishLines, reviewPolishedLine, checkPolishedLine, parseNumbered } from './llm.js';

export const DEFAULT_OPTIONS = {
  headingLang: 'auto', // 'auto' | 'ko' | 'en'
  addRole: true,
  typeDefaults: true,
  askIfMissing: true,
  stepByStep: true,
  removeFillers: true,
  quoteKey: true, // 핵심 표현을 굵은 글씨 대신 "큰따옴표"로 강조
  answerLang: 'ko', // 영어로 번역한 프롬프트의 답변 언어: 'ko'(한국어로 답하라고 덧붙임) | 'en'
};

export function refine(raw, modelId = 'claude', options = {}) {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const profile = PROFILE_MAP[modelId] || PROFILE_MAP.generic;
  const input = String(raw || '');
  if (!input.trim()) {
    return { empty: true, text: '', analysis: null, profile, stats: { inputChars: 0, outputChars: 0, fillers: 0, segments: 0 } };
  }
  const analysis = analyze(input, opts);
  if (!analysis.segments.length && !analysis.data.length) {
    return { empty: true, reason: 'noContent', text: '', analysis, profile, stats: { ...analysis.stats, outputChars: 0 } };
  }
  const { text, parts } = formatPrompt(analysis, profile, opts);
  return {
    empty: false,
    text,
    analysis,
    parts,
    profile,
    stats: { ...analysis.stats, outputChars: text.length },
  };
}

/** 로컬 AI 출력 정리: <think> 블록, 전체를 감싼 코드 펜스 제거 */
export function cleanLLMOutput(text) {
  let t = String(text || '');
  t = t.replace(/<think>[\s\S]*?<\/think>\s*/g, '');
  if (/^\s*<think>/.test(t)) return ''; // 아직 생각 중
  const m = t.match(/^\s*```(?:markdown|md|xml|text)?\s*\n([\s\S]*?)\n```\s*$/);
  if (m) t = m[1];
  return t.replace(/^\s+/, '');
}
