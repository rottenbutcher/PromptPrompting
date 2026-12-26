// PromptDown · 이 PC의 그래픽 장치 확인과 Ollama GPU 진단 (메인 프로세스 전용)
//
// 전부 이 PC 안에서만 합니다. 네트워크는 쓰지 않습니다.
//  - 그래픽 장치 이름: Windows는 장치 목록(Win32_VideoController), NVIDIA는 nvidia-smi
//  - Ollama가 실제로 무엇을 쓰는지: Ollama가 남긴 로그 파일의 "inference compute" 줄만 읽음
//  - 내장 그래픽 가속: Ollama는 내장 그래픽(Intel Iris/UHD, 라이젠 내장)을 기본으로 제외합니다.
//    OLLAMA_IGPU_ENABLE=1 환경 변수를 주면 Vulkan으로 사용합니다(Ollama v0.40.24 소스·문서로 확인).
//    사용자가 스위치를 켜고 확인 창에 동의했을 때만 이 변수를 설정하고 Ollama를 다시 켭니다.

import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export const IGPU_VAR = 'OLLAMA_IGPU_ENABLE';

const defaultExec = (cmd, args, opts = {}) => new Promise((resolve) => {
  try {
    execFile(cmd, args, { timeout: 8000, windowsHide: true, ...opts }, (err, stdout) => resolve({ ok: !err, out: String(stdout || '') }));
  } catch { resolve({ ok: false, out: '' }); }
});

const sys32 = (env, ...p) => path.join(env.SystemRoot || env.windir || 'C:\\Windows', 'System32', ...p);

/** 줄 단위 장치 이름 목록 (빈 줄·중복 제거) */
export function parseGpuNames(text) {
  const seen = new Set();
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const name = line.trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name });
  }
  return out;
}

/** nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits → [{ name, vramGB }] */
export function parseNvidiaSmi(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const m = line.match(/^\s*(.+?)\s*,\s*(\d+)\s*$/);
    if (m) out.push({ name: /nvidia/i.test(m[1]) ? m[1] : `NVIDIA ${m[1]}`, vramGB: Math.round((Number(m[2]) / 1024) * 10) / 10 });
  }
  return out;
}

/** lspci -mm 출력에서 그래픽 장치 이름 */
export function parseLspci(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (!/"(?:VGA compatible controller|3D controller|Display controller)[^"]*"/i.test(line)) continue;
    const q = [...line.matchAll(/"([^"]*)"/g)].map((x) => x[1]);
    if (q.length >= 3) out.push({ name: `${q[1]} ${q[2]}`.replace(/\s+/g, ' ').trim() });
  }
  return out;
}

/** Electron의 GPU 정보(제조사 번호)로 어림한 이름 — 다른 방법이 모두 실패했을 때만 */
export function namesFromVendorIds(gpuInfo) {
  const out = [];
  for (const d of (gpuInfo && gpuInfo.gpuDevice) || []) {
    const v = Number(d.vendorId);
    if (v === 0x10de) out.push({ name: 'NVIDIA GPU' });
    else if (v === 0x1002) out.push({ name: 'AMD Radeon Graphics' }); // 내장인지 외장인지 알 수 없어 가벼운 쪽으로 가정
    else if (v === 0x8086) out.push({ name: 'Intel Graphics' });
  }
  return out;
}

/** 이 PC의 그래픽 장치 목록 [{ name, vramGB? }] */
export async function detectGpus({ platform = process.platform, arch = process.arch, env = process.env, exec = defaultExec, gpuInfo = null } = {}) {
  if (platform === 'darwin' && arch === 'arm64') return [{ name: 'Apple Silicon GPU' }];
  let list = [];
  if (platform === 'win32') {
    const ps = sys32(env, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const r = await exec(ps, ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }'], { timeout: 15_000 });
    if (r.ok) list = parseGpuNames(r.out);
  } else if (platform === 'linux') {
    const r = await exec('lspci', ['-mm']);
    if (r.ok) list = parseLspci(r.out);
  }
  if (platform !== 'darwin') {
    // NVIDIA는 메모리(VRAM) 크기까지 알 수 있음
    const r = await exec('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits']);
    const nv = r.ok ? parseNvidiaSmi(r.out) : [];
    if (nv.length) list = [...nv, ...list.filter((g) => !/nvidia|geforce|quadro|\brtx\b|\bgtx\b/i.test(g.name))];
  }
  if (!list.length) list = namesFromVendorIds(gpuInfo);
  return list;
}

/* ------------------------------------------------------------------ */
/* Ollama 로그: 실제로 어떤 장치로 계산하는지                             */
/* ------------------------------------------------------------------ */

/** Ollama 서버 로그 파일 위치 (Linux는 보통 시스템 로그라 파일이 없음 → '') */
export function ollamaLogPath(platform = process.platform, env = process.env) {
  if (platform === 'win32') return env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Ollama', 'server.log') : '';
  if (platform === 'darwin') return path.join(env.HOME || os.homedir(), '.ollama', 'logs', 'server.log');
  return '';
}

const field = (line, key) => {
  const m = line.match(new RegExp(`(?:^|\\s)${key}=(?:"((?:[^"\\\\]|\\\\.)*)"|(\\S*))`));
  return m ? (m[1] ?? m[2] ?? '') : '';
};

/**
 * 로그에서 "가장 최근에 켜졌을 때" Ollama가 찾은 계산 장치를 읽습니다.
 * → { found, devices: [{ library, name, type, total }], dropped: [{ name, library }], cpuOnly, igpuFlag }
 */
export function parseOllamaLog(text) {
  const lines = String(text || '').split(/\r?\n/);
  let start = -1;
  for (let i = lines.length - 1; i >= 0; i--) if (lines[i].includes('msg="discovering available GPUs')) { start = i; break; }
  const res = { found: false, devices: [], dropped: [], cpuOnly: false, igpuFlag: null };
  if (start < 0) return res;
  // 같은 실행의 설정 줄(바로 앞쪽)에서 내장 그래픽 스위치 상태
  for (let i = start; i >= Math.max(0, start - 40); i--) {
    if (lines[i].includes('msg="server config"')) {
      const m = lines[i].match(/OLLAMA_IGPU_ENABLE:(\S*?)[\s\]]/);
      if (m) res.igpuFlag = /^(1|true|yes|on)$/i.test(m[1]);
      break;
    }
  }
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (l.includes('msg="discovering available GPUs')) break;
    if (l.includes('msg="inference compute"')) {
      res.found = true;
      const library = field(l, 'library');
      if (library.toLowerCase() === 'cpu') { res.cpuOnly = true; continue; }
      res.devices.push({ library, name: field(l, 'description') || field(l, 'name'), type: field(l, 'type'), total: field(l, 'total') });
    } else if (l.includes('dropping integrated GPU')) {
      res.dropped.push({ name: field(l, 'description') || field(l, 'name'), library: field(l, 'library') });
    }
  }
  if (res.devices.length) res.cpuOnly = false;
  return res;
}

/** 로그 파일의 뒷부분(최대 2MB)만 읽어 판독. 파일이 없으면 found:false */
export async function readOllamaCompute({ platform = process.platform, env = process.env, file = '' } = {}) {
  const p = file || ollamaLogPath(platform, env);
  if (!p) return { found: false, devices: [], dropped: [], cpuOnly: false, igpuFlag: null, noLog: true };
  let fh;
  try {
    fh = await fsp.open(p, 'r');
    const { size } = await fh.stat();
    const len = Math.min(size, 2 * 1024 * 1024);
    const buf = Buffer.alloc(len);
    await fh.read(buf, 0, len, size - len);
    return parseOllamaLog(buf.toString('utf8'));
  } catch {
    return { found: false, devices: [], dropped: [], cpuOnly: false, igpuFlag: null, noLog: true };
  } finally { await fh?.close().catch(() => {}); }
}

/* ------------------------------------------------------------------ */
/* 내장 그래픽 가속 스위치 (Windows)                                     */
/* ------------------------------------------------------------------ */

const truthy = (v) => /^(1|true|yes|on)$/i.test(String(v || '').trim());

/** 스위치를 앱에서 바꿀 수 있는 환경인지 */
export const igpuSupported = (platform = process.platform) => platform === 'win32';

/** 지금 설정: 사용자 환경 변수(Windows 레지스트리) 또는 이 앱이 물려받은 환경 변수 */
export async function igpuEnabled({ platform = process.platform, env = process.env, exec = defaultExec } = {}) {
  if (platform === 'win32') {
    const r = await exec(sys32(env, 'reg.exe'), ['query', 'HKCU\\Environment', '/v', IGPU_VAR]);
    if (r.ok) {
      const m = r.out.match(new RegExp(`${IGPU_VAR}\\s+REG_\\w+\\s+(\\S+)`, 'i'));
      return !!m && truthy(m[1]);
    }
    return false;
  }
  return truthy(env[IGPU_VAR]);
}

/**
 * 스위치 저장 (Windows: 내 계정의 환경 변수). 다음에 Ollama가 켜질 때부터 적용됩니다.
 * 이 앱이 띄우는 Ollama에도 바로 적용되도록 env도 고칩니다.
 */
export async function setIgpu(on, { platform = process.platform, env = process.env, exec = defaultExec } = {}) {
  if (!igpuSupported(platform)) return { ok: false, error: '이 운영체제에서는 앱에서 바꿀 수 없습니다.' };
  const r = on
    ? await exec(sys32(env, 'setx.exe'), [IGPU_VAR, '1'])
    : await exec(sys32(env, 'reg.exe'), ['delete', 'HKCU\\Environment', '/v', IGPU_VAR, '/f']);
  // 끌 때 값이 원래 없으면 reg delete가 실패하지만 결과는 같음
  if (!r.ok && on) return { ok: false, error: '환경 변수를 저장하지 못했습니다.' };
  if (on) env[IGPU_VAR] = '1'; else delete env[IGPU_VAR];
  return { ok: true };
}

/**
 * Ollama 끄기 (Windows). 트레이 앱과 서버를 함께 끕니다.
 * 사용자가 확인 창에서 동의했을 때만 부릅니다.
 */
export async function stopOllama({ platform = process.platform, env = process.env, exec = defaultExec } = {}) {
  if (platform !== 'win32') return { ok: false, error: '이 운영체제에서는 지원하지 않습니다.' };
  const tk = sys32(env, 'taskkill.exe');
  await exec(tk, ['/F', '/T', '/IM', 'ollama app.exe']);
  await exec(tk, ['/F', '/T', '/IM', 'ollama.exe']);
  return { ok: true };
}
