// PromptDown · Ollama 설치 도우미 (메인 프로세스 전용)
//
// 앱이 인터넷에 접속하는 유일한 곳입니다. 사용자가 [Ollama 설치하기]를 눌러 확인했을 때만 실행되며,
//  - 받는 곳: Ollama 공식 배포처(github.com/ollama/ollama 릴리스)와 그 파일 서버만 (ALLOWED_HOSTS)
//  - 보내는 것: 파일 요청(GET)뿐. 입력한 글·설정 등은 보내지 않습니다.
//  - 받은 파일: 같은 릴리스의 체크섬(SHA-256)과 맞는지 확인하고, Windows에서는 디지털 서명(Ollama Inc.)도 확인합니다.

import https from 'node:https';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';

export const RELEASE_BASE = 'https://github.com/ollama/ollama/releases';
export const DOWNLOAD_PAGE = 'https://ollama.com/download';
export const ALLOWED_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
const MAX_INSTALLER = 8 * 1024 ** 3; // 이보다 크면 잘못된 파일로 봄

export class SetupError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

/** 이 PC에 맞는 설치 파일. 자동 설치를 지원하지 않는 환경이면 null */
export function assetFor(platform, arch) {
  if (platform === 'win32' && (arch === 'x64' || arch === 'arm64')) return { file: 'OllamaSetup.exe', kind: 'exe' };
  if (platform === 'darwin') return { file: 'Ollama.dmg', kind: 'dmg' };
  return null; // Linux: 공식 설치는 관리자 권한 스크립트라 앱이 대신 실행하지 않음
}

export function isAllowedUrl(u) {
  try {
    const url = new URL(u);
    return url.protocol === 'https:' && !url.username && !url.password && (url.port === '' || url.port === '443') && ALLOWED_HOSTS.includes(url.hostname);
  } catch { return false; }
}

/** "해시  ./파일이름" 형식의 체크섬 목록 → Map(파일이름 → 해시) */
export function parseChecksums(text) {
  const map = new Map();
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^([0-9a-f]{64})\s+\*?(?:\.\/)?(\S+)\s*$/i);
    if (m) map.set(m[2], m[1].toLowerCase());
  }
  return map;
}

/** …/releases/download/v0.1.2/파일 → "v0.1.2" */
export function tagFromUrls(urls) {
  for (const u of urls) {
    const m = String(u).match(/\/releases\/download\/(v\d+(?:\.\d+){1,3}(?:-[\w.]+)?)\//);
    if (m) return m[1];
  }
  return '';
}

/** 리다이렉트를 한 단계씩 직접 따라가며, 매번 허용된 주소인지 확인 */
function openStream(url, { signal, allow, headers = {}, maxRedirects = 6 }) {
  return new Promise((resolve, reject) => {
    const chain = [];
    const step = (u, left) => {
      if (!allow(u)) return reject(new SetupError('blocked', `허용되지 않은 주소입니다: ${safeHost(u)}`));
      if (signal?.aborted) return reject(new SetupError('aborted', '취소했습니다.'));
      chain.push(u);
      const mod = u.startsWith('https:') ? https : http;
      const req = mod.get(u, { headers: { 'User-Agent': 'PromptDown', Accept: '*/*', ...headers }, timeout: 30_000 }, (res) => {
        const code = res.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(code) && res.headers.location) {
          res.resume();
          if (left <= 0) return reject(new SetupError('network', '주소 이동이 너무 많습니다.'));
          let next;
          try { next = new URL(res.headers.location, u).toString(); } catch { return reject(new SetupError('network', '잘못된 주소 이동입니다.')); }
          return step(next, left - 1);
        }
        if (code !== 200 && code !== 206) { res.resume(); return reject(new SetupError('network', `내려받기 실패 (HTTP ${code})`)); }
        resolve({ res, req, chain });
      });
      req.on('timeout', () => req.destroy(new SetupError('network', '서버 응답이 없습니다.')));
      req.on('error', (err) => reject(err instanceof SetupError ? err : new SetupError(signal?.aborted ? 'aborted' : 'network', signal?.aborted ? '취소했습니다.' : `인터넷 연결 실패: ${err.code || err.message}`)));
      signal?.addEventListener('abort', () => req.destroy(), { once: true });
    };
    step(url, maxRedirects);
  });
}

function safeHost(u) { try { return new URL(u).host; } catch { return '?'; } }

async function fetchText(url, opts, max = 200_000) {
  const { res, chain } = await openStream(url, opts);
  let buf = '';
  res.setEncoding('utf8');
  for await (const chunk of res) {
    buf += chunk;
    if (buf.length > max) { res.destroy(); throw new SetupError('network', '체크섬 파일이 비정상적으로 큽니다.'); }
  }
  return { text: buf, chain };
}

export function sha256File(file, signal) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(file);
    signal?.addEventListener('abort', () => rs.destroy(new SetupError('aborted', '취소했습니다.')), { once: true });
    rs.on('data', (d) => hash.update(d));
    rs.on('error', reject);
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * 설치 파일을 내려받고 체크섬을 확인합니다.
 * 반환: { file, version, sha256, size, reused }
 */
export async function downloadInstaller({ platform, arch, destDir, onProgress = () => {}, signal, base = RELEASE_BASE, allow = isAllowedUrl }) {
  const asset = assetFor(platform, arch);
  if (!asset) throw new SetupError('unsupported', '이 운영체제는 자동 설치를 지원하지 않습니다.');
  const net = { signal, allow };

  onProgress({ phase: 'checking' });
  const sums = await fetchText(`${base}/latest/download/sha256sum.txt`, net);
  const version = tagFromUrls(sums.chain);
  const expected = parseChecksums(sums.text).get(asset.file);
  if (!expected) throw new SetupError('checksum', '공식 체크섬 목록에서 설치 파일을 찾지 못했습니다.');
  // 체크섬과 같은 버전의 파일을 받음 (버전을 못 읽으면 latest — 어긋나면 체크섬 검사에서 걸러짐)
  const url = version ? `${base}/download/${version}/${asset.file}` : `${base}/latest/download/${asset.file}`;

  await fsp.mkdir(destDir, { recursive: true });
  const dest = path.join(destDir, asset.file);
  const part = `${dest}.part`;

  // 이미 받아 둔 온전한 파일이 있으면 다시 받지 않음
  if (await exists(dest)) {
    onProgress({ phase: 'verifying' });
    if ((await sha256File(dest, signal)) === expected) return { file: dest, kind: asset.kind, version, sha256: expected, size: (await fsp.stat(dest)).size, reused: true };
    await fsp.rm(dest, { force: true });
  }

  // 중간에 끊긴 파일이 있으면 이어받기
  let offset = 0;
  const hash = crypto.createHash('sha256');
  if (await exists(part)) {
    offset = (await fsp.stat(part)).size;
    if (offset > 0 && offset < MAX_INSTALLER) {
      await new Promise((resolve, reject) => {
        const rs = fs.createReadStream(part);
        rs.on('data', (d) => hash.update(d)); rs.on('error', reject); rs.on('end', resolve);
      });
    } else { offset = 0; await fsp.rm(part, { force: true }); }
  }

  let { res } = await openStream(url, { ...net, headers: offset ? { Range: `bytes=${offset}-` } : {} });
  let fresh = hash;
  if (offset && res.statusCode !== 206) { offset = 0; fresh = crypto.createHash('sha256'); } // 서버가 이어받기를 거절 → 처음부터
  const remaining = Number(res.headers['content-length']) || 0;
  const total = remaining ? offset + remaining : 0;
  if (total > MAX_INSTALLER) { res.destroy(); throw new SetupError('network', '설치 파일 크기가 비정상적입니다.'); }

  const out = fs.createWriteStream(part, { flags: offset ? 'a' : 'w' });
  let received = offset;
  let last = 0;
  onProgress({ phase: 'downloading', received, total, version });
  try {
    await new Promise((resolve, reject) => {
      const fail = (err) => { res.destroy(); out.destroy(); reject(err); };
      signal?.addEventListener('abort', () => fail(new SetupError('aborted', '취소했습니다.')), { once: true });
      res.on('data', (chunk) => {
        fresh.update(chunk);
        received += chunk.length;
        if (received > MAX_INSTALLER) return fail(new SetupError('network', '설치 파일 크기가 비정상적입니다.'));
        if (!out.write(chunk)) { res.pause(); out.once('drain', () => res.resume()); }
        const now = Date.now();
        if (now - last > 250) { last = now; onProgress({ phase: 'downloading', received, total, version }); }
      });
      let ended = false;
      const cut = () => fail(new SetupError(signal?.aborted ? 'aborted' : 'network', signal?.aborted ? '취소했습니다.' : '내려받기가 끊겼습니다. 다시 누르면 이어서 받습니다.'));
      res.on('error', cut);
      res.on('close', () => { if (!ended) cut(); });
      out.on('error', (err) => fail(new SetupError('disk', `파일을 저장하지 못했습니다: ${err.code || err.message}`)));
      res.on('end', () => { ended = true; out.end(resolve); });
    });
  } catch (err) {
    // 취소·끊김: 받은 부분은 남겨 두어 다음에 이어받음 (디스크 오류면 지움)
    if (err.code === 'disk') await fsp.rm(part, { force: true });
    throw err;
  }
  if (total && received !== total) throw new SetupError('network', '내려받기가 끝까지 되지 않았습니다. 다시 누르면 이어서 받습니다.');

  onProgress({ phase: 'verifying', received, total, version });
  const actual = fresh.digest('hex');
  if (actual !== expected) {
    await fsp.rm(part, { force: true });
    throw new SetupError('checksum', '받은 파일이 공식 체크섬과 다릅니다. 파일을 지웠습니다. 다시 시도해 주세요.');
  }
  await fsp.rename(part, dest);
  return { file: dest, kind: asset.kind, version, sha256: actual, size: received, reused: false };
}

async function exists(p) { try { await fsp.access(p); return true; } catch { return false; } }

/* ------------------------------------------------------------------ */
/* 디지털 서명 확인 (Windows)                                           */
/* ------------------------------------------------------------------ */

/** PowerShell 출력("상태|서명자")을 판정: 'valid' | 'invalid' | 'unknown' */
export function judgeSignature(output) {
  const m = String(output || '').trim().match(/^([A-Za-z]+)\|(.*)$/s);
  if (!m) return { status: 'unknown', signer: '' };
  const [, state, subject] = m;
  const signer = (subject.match(/(?:^|,\s*)O="?([^",]+)"?/) || [])[1] || '';
  if (state !== 'Valid') return { status: 'invalid', signer, detail: state };
  if (!/^Ollama Inc\.?$/i.test(signer.trim())) return { status: 'invalid', signer, detail: 'WrongSigner' };
  return { status: 'valid', signer };
}

/** Windows 설치 파일의 디지털 서명이 유효하고 서명자가 Ollama Inc.인지 확인 */
export function verifyAuthenticode(file, platform = process.platform) {
  if (platform !== 'win32') return Promise.resolve({ status: 'skipped', signer: '' });
  const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const script = "$s = Get-AuthenticodeSignature -LiteralPath $env:PROMPTDOWN_VERIFY_FILE; $n = ''; if ($s.SignerCertificate) { $n = $s.SignerCertificate.Subject }; [Console]::Out.Write($s.Status.ToString() + '|' + $n)";
  return new Promise((resolve) => {
    execFile(ps, ['-NoProfile', '-NonInteractive', '-Command', script], { env: { ...process.env, PROMPTDOWN_VERIFY_FILE: file }, timeout: 180_000, windowsHide: true }, (err, stdout) => {
      if (err && !stdout) return resolve({ status: 'unknown', signer: '', detail: err.code || err.message });
      resolve(judgeSignature(stdout));
    });
  });
}

/* ------------------------------------------------------------------ */
/* 설치 여부·실행                                                       */
/* ------------------------------------------------------------------ */

/** 이 PC에 깔린 Ollama 실행 파일 경로 (없으면 '') */
export async function findOllama(platform = process.platform, env = process.env) {
  const candidates = [];
  if (platform === 'win32') {
    if (env.LOCALAPPDATA) candidates.push(path.join(env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama app.exe'), path.join(env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe'));
  } else if (platform === 'darwin') {
    candidates.push('/Applications/Ollama.app', '/usr/local/bin/ollama', '/opt/homebrew/bin/ollama');
  } else {
    candidates.push('/usr/local/bin/ollama', '/usr/bin/ollama');
  }
  const exe = platform === 'win32' ? 'ollama.exe' : 'ollama';
  for (const dir of String(env.PATH || env.Path || '').split(path.delimiter)) if (dir) candidates.push(path.join(dir, exe));
  for (const c of candidates) if (await exists(c)) return c;
  return '';
}

/** 설치돼 있지만 꺼져 있는 Ollama를 켭니다 */
export async function startOllama(platform = process.platform, env = process.env) {
  const bin = await findOllama(platform, env);
  if (!bin) return { ok: false, error: 'Ollama가 설치돼 있지 않습니다.' };
  try {
    if (bin.endsWith('.app')) await run('/usr/bin/open', ['-a', bin]);
    else {
      const child = spawn(bin, /ollama app\.exe$/i.test(bin) ? [] : ['serve'], { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', () => { /* 실패하면 화면의 상태 확인에서 '꺼짐'으로 보임 */ });
      child.unref();
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `Ollama를 켜지 못했습니다: ${err.code || err.message}` };
  }
}

function run(cmd, args) {
  return new Promise((resolve, reject) => execFile(cmd, args, { timeout: 20_000 }, (err) => (err ? reject(err) : resolve())));
}
