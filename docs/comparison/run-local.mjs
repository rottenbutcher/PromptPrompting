// 쓴 것 vs 안 쓴 것 비교 (로컬 모델): 같은 질문을 (raw) 원문 그대로 / (promptdown) 규칙 변환 결과로 보내 답변과 토큰 수를 기록합니다.
// 실행: Ollama를 켜고 모델을 받은 뒤  →  node docs/comparison/run-local.mjs [모델이름]
//   - t0: temperature 0 (한 번) · s1~s3: temperature 0.8, 시드 1~3 (hum-051은 답이 길어 t0만)
// 모든 통신은 이 PC 안(127.0.0.1)에서만 이뤄집니다.
import fs from 'node:fs';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { refine } from '../../src/engine/index.js';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const model = process.argv[2] || 'qwen2.5:7b';
const outDir = here(`./local-${model.replace(/^.*:/, '')}/`);
const cases = JSON.parse(fs.readFileSync(here('../../test/cases-big.json'), 'utf8'));
fs.mkdirSync(outDir, { recursive: true });

function chat(content, options) {
  const body = JSON.stringify({ model, stream: false, keep_alive: '15m', messages: [{ role: 'user', content }], options: { num_ctx: 8192, num_predict: 1500, ...options } });
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: 11434, path: '/api/chat', method: 'POST', headers: { 'content-type': 'application/json' } }, (r) => {
      let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => { try { resolve(JSON.parse(d)); } catch { reject(new Error(d.slice(0, 300))); } });
    });
    req.on('error', reject); req.setTimeout(3600000); req.end(body);
  });
}

const results = [];
for (const id of ['eng-002', 'sci-014', 'hum-051']) {
  const raw = cases.find((c) => c.id === id).text;
  const prompts = { raw, promptdown: refine(raw, 'generic').text };
  fs.writeFileSync(here(`./prompts/${id}.raw.txt`), prompts.raw);
  fs.writeFileSync(here(`./prompts/${id}.promptdown.md`), prompts.promptdown);
  const runs = [['t0', { temperature: 0, seed: 42 }], ...(id === 'hum-051' ? [] : [1, 2, 3].map((s) => [`s${s}`, { temperature: 0.8, seed: s }]))];
  for (const [tag, options] of runs) for (const cond of ['raw', 'promptdown']) {
    const r = await chat(prompts[cond], options);
    const row = { id, cond, model, ...options, prompt_tokens: r.prompt_eval_count, answer_tokens: r.eval_count, done_reason: r.done_reason };
    results.push(row);
    fs.writeFileSync(`${outDir}${id}.${cond}.${tag}.md`, r.message.content);
    fs.writeFileSync(`${outDir}results.json`, JSON.stringify(results, null, 1));
    console.log(JSON.stringify(row));
  }
}
