// Ollama 설치 도우미·모델 추천 검사 (가짜 배포 서버 사용 — 실제 인터넷에 접속하지 않음)
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { assetFor, isAllowedUrl, parseChecksums, tagFromUrls, judgeSignature, downloadInstaller, findOllama } from '../lib/ollama-setup.js';
import { recommendModel, modelMenu, cleanModelName, fitsRam, sizeLabel, MODEL_CATALOG } from '../src/engine/models.js';

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const BODY = crypto.randomBytes(300_000);

/** 가짜 릴리스 서버: latest → 버전 주소 → 파일 서버 주소로 이동(실제 GitHub과 같은 2단계) */
async function fakeRelease({ body = BODY, sum = sha(body), cutAt = 0, noRange = false, evil = false, slow = false } = {}) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push(`${req.method} ${req.url}${req.headers.range ? ` [${req.headers.range}]` : ''}`);
    const m = req.url.match(/^\/releases\/latest\/download\/(.+)$/);
    if (m) { res.writeHead(302, { Location: `/releases/download/v9.8.7/${m[1]}` }); return res.end(); }
    const v = req.url.match(/^\/releases\/download\/v9\.8\.7\/(.+)$/);
    if (v) { res.writeHead(302, { Location: evil && v[1] !== 'sha256sum.txt' ? 'http://evil.example.com/x.exe' : `/files/${v[1]}` }); return res.end(); }
    if (req.url === '/files/sha256sum.txt') return res.end(`${sum}  ./OllamaSetup.exe\n${'0'.repeat(64)}  ./Ollama.dmg\n`);
    if (req.url === '/files/OllamaSetup.exe') {
      const r = !noRange && req.headers.range && req.headers.range.match(/bytes=(\d+)-/);
      const from = r ? Number(r[1]) : 0;
      const data = body.subarray(from);
      res.writeHead(r ? 206 : 200, { 'Content-Length': data.length });
      if (cutAt && !r) { res.write(data.subarray(0, cutAt)); return setTimeout(() => res.destroy(), 30); }
      if (slow) { res.write(data.subarray(0, 1000)); return undefined; } // 끝내지 않음(취소 시험용)
      return res.end(data);
    }
    res.statusCode = 404; return res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return { base: `${origin}/releases`, hits, allow: (u) => new URL(u).origin === origin, close: () => new Promise((r) => { server.closeAllConnections(); server.close(r); }) };
}
const tmp = () => fs.mkdtemp(path.join(os.tmpdir(), 'pd-setup-'));

test('설치 파일: 운영체제별 선택', () => {
  assert.deepEqual(assetFor('win32', 'x64'), { file: 'OllamaSetup.exe', kind: 'exe' });
  assert.equal(assetFor('darwin', 'arm64').file, 'Ollama.dmg');
  assert.equal(assetFor('linux', 'x64'), null);
});

test('허용 주소: Ollama 공식 배포처(https)만', () => {
  assert.ok(isAllowedUrl('https://github.com/ollama/ollama/releases/latest/download/OllamaSetup.exe'));
  assert.ok(isAllowedUrl('https://release-assets.githubusercontent.com/x?sig=1'));
  for (const bad of ['http://github.com/x', 'https://github.com.evil.com/x', 'https://evil.com/github.com', 'https://user:pw@github.com/x', 'https://github.com:8443/x', 'https://ollama.com.evil.io/', 'file:///etc/passwd', 'not a url']) assert.equal(isAllowedUrl(bad), false, bad);
});

test('체크섬 목록·버전 읽기', () => {
  const map = parseChecksums(`${'a'.repeat(64)}  ./OllamaSetup.exe\n${'B'.repeat(64)} *Ollama.dmg\n잘못된 줄\n`);
  assert.equal(map.get('OllamaSetup.exe'), 'a'.repeat(64));
  assert.equal(map.get('Ollama.dmg'), 'b'.repeat(64));
  assert.equal(tagFromUrls(['https://github.com/ollama/ollama/releases/latest/download/x', 'https://github.com/ollama/ollama/releases/download/v0.40.24/x']), 'v0.40.24');
  assert.equal(tagFromUrls(['https://github.com/a/b']), '');
});

test('디지털 서명 판정: 유효 + 서명자가 Ollama Inc.일 때만 통과', () => {
  assert.equal(judgeSignature('Valid|CN=Ollama Inc., O=Ollama Inc., L=Toronto, S=Ontario, C=CA, SERIALNUMBER=2713355').status, 'valid');
  assert.equal(judgeSignature('Valid|CN=Evil Corp, O=Evil Corp, C=US').status, 'invalid');
  assert.equal(judgeSignature('Valid|CN=Ollama Inc. Fake, O="Not Ollama Inc.", C=US').status, 'invalid');
  assert.equal(judgeSignature('NotSigned|').status, 'invalid');
  assert.equal(judgeSignature('HashMismatch|CN=Ollama Inc., O=Ollama Inc.').status, 'invalid');
  assert.equal(judgeSignature('').status, 'unknown');
  assert.equal(judgeSignature('오류가 발생했습니다').status, 'unknown');
});

test('내려받기: 버전 고정 → 체크섬 일치 → 저장, 두 번째는 재사용', async () => {
  const srv = await fakeRelease(); const dir = await tmp();
  try {
    const phases = [];
    const got = await downloadInstaller({ platform: 'win32', arch: 'x64', destDir: dir, base: srv.base, allow: srv.allow, onProgress: (p) => phases.push(p.phase) });
    assert.equal(got.version, 'v9.8.7');
    assert.equal(got.sha256, sha(BODY));
    assert.equal(got.size, BODY.length);
    assert.deepEqual(await fs.readFile(got.file), BODY);
    assert.ok(phases.includes('checking') && phases.includes('downloading') && phases.includes('verifying'));
    assert.ok(srv.hits.includes('GET /releases/download/v9.8.7/OllamaSetup.exe'), '체크섬과 같은 버전의 파일을 받아야 함');
    const again = await downloadInstaller({ platform: 'win32', arch: 'x64', destDir: dir, base: srv.base, allow: srv.allow });
    assert.equal(again.reused, true);
  } finally { await srv.close(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('내려받기: 체크섬이 다르면 파일을 지우고 실패', async () => {
  const srv = await fakeRelease({ sum: 'f'.repeat(64) }); const dir = await tmp();
  try {
    await assert.rejects(downloadInstaller({ platform: 'win32', arch: 'x64', destDir: dir, base: srv.base, allow: srv.allow }), (e) => e.code === 'checksum');
    assert.deepEqual(await fs.readdir(dir), []);
  } finally { await srv.close(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('내려받기: 허용되지 않은 주소로 넘기면 따라가지 않음', async () => {
  const srv = await fakeRelease({ evil: true }); const dir = await tmp();
  try {
    await assert.rejects(downloadInstaller({ platform: 'win32', arch: 'x64', destDir: dir, base: srv.base, allow: srv.allow }), (e) => e.code === 'blocked');
    await assert.rejects(downloadInstaller({ platform: 'win32', arch: 'x64', destDir: dir, base: srv.base }), (e) => e.code === 'blocked', '기본 설정에서는 공식 주소가 아니면 아예 요청하지 않음');
  } finally { await srv.close(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('내려받기: 중간에 끊기면 남겨 두고, 다시 하면 이어받아 체크섬 통과', async () => {
  const srv = await fakeRelease({ cutAt: 100_000 }); const dir = await tmp();
  try {
    await assert.rejects(downloadInstaller({ platform: 'win32', arch: 'x64', destDir: dir, base: srv.base, allow: srv.allow }), (e) => e.code === 'network');
    const part = (await fs.stat(path.join(dir, 'OllamaSetup.exe.part'))).size;
    assert.ok(part > 0 && part < BODY.length, `일부만 저장돼 있어야 함 (${part})`);
    const got = await downloadInstaller({ platform: 'win32', arch: 'x64', destDir: dir, base: srv.base, allow: srv.allow });
    assert.ok(srv.hits.some((h) => h.includes(`[bytes=${part}-]`)), '이어받기 요청');
    assert.deepEqual(await fs.readFile(got.file), BODY);
  } finally { await srv.close(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('내려받기: 서버가 이어받기를 거절하면 처음부터 다시 받음', async () => {
  const srv = await fakeRelease({ noRange: true }); const dir = await tmp();
  try {
    await fs.writeFile(path.join(dir, 'OllamaSetup.exe.part'), Buffer.from('엉뚱한 앞부분'));
    const got = await downloadInstaller({ platform: 'win32', arch: 'x64', destDir: dir, base: srv.base, allow: srv.allow });
    assert.deepEqual(await fs.readFile(got.file), BODY);
  } finally { await srv.close(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('내려받기: 취소', async () => {
  const srv = await fakeRelease({ slow: true }); const dir = await tmp();
  try {
    const ctrl = new AbortController();
    const p = downloadInstaller({ platform: 'win32', arch: 'x64', destDir: dir, base: srv.base, allow: srv.allow, signal: ctrl.signal, onProgress: (x) => { if (x.phase === 'downloading') setTimeout(() => ctrl.abort(), 50); } });
    await assert.rejects(p, (e) => e.code === 'aborted');
  } finally { await srv.close(); await fs.rm(dir, { recursive: true, force: true }); }
});

test('내려받기: 자동 설치를 지원하지 않는 운영체제', async () => {
  await assert.rejects(downloadInstaller({ platform: 'linux', arch: 'x64', destDir: os.tmpdir() }), (e) => e.code === 'unsupported');
});

test('설치 여부: PATH에서 ollama 찾기', async () => {
  const dir = await tmp();
  try {
    assert.equal(await findOllama('linux', { PATH: dir }), '');
    await fs.writeFile(path.join(dir, 'ollama'), '#!/bin/sh\n');
    assert.equal(await findOllama('linux', { PATH: `/nonexistent${path.delimiter}${dir}` }), path.join(dir, 'ollama'));
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test('모델 추천: 메모리·그래픽 장치에 맞는 가장 큰 모델', () => {
  const gpu = { kind: 'dgpu', vramGB: 12 };
  // 전용 GPU가 없으면(기본 가정) 가벼운 쪽으로: 16GB → 7B, 8GB → 3B, 메모리가 많아도 7B까지
  assert.equal(recommendModel(3.8).name, 'qwen2.5:3b');
  assert.equal(recommendModel(2).tight, true);
  assert.equal(recommendModel(7.7).name, 'qwen2.5:3b'); // "8GB" PC는 7.x로 보고됨
  assert.equal(recommendModel(15.4).name, 'qwen2.5:7b');
  assert.equal(recommendModel(64).name, 'qwen2.5:7b', 'CPU만으로는 14B가 너무 느림');
  // 전용 GPU에 통째로 올라가면 14B까지
  assert.equal(recommendModel(15.4, 0, gpu).name, 'qwen2.5:14b');
  assert.equal(recommendModel(15.4, 0, { kind: 'dgpu', vramGB: 8 }).name, 'qwen2.5:7b', '8GB GPU에는 9GB 모델이 다 안 올라감');
  assert.equal(recommendModel(64, 0, gpu).name, 'qwen2.5:14b', '32B는 자동 추천하지 않음');
  assert.ok(fitsRam(15.6, 16) && !fitsRam(12, 16));
});

test('모델 목록: 받은 모델·추천·부족 표시', () => {
  const gpu = { kind: 'dgpu', vramGB: 12 };
  const installed = [{ name: 'qwen2.5:3b', size: 1.9e9, params: '3.1B' }, { name: 'nomic-embed-text', size: 3e8, params: '137M', family: 'nomic-bert' }];
  const menu = modelMenu({ ramGB: 15.8, freeGB: 6, installed, hw: gpu });
  const row = (n) => menu.rows.find((r) => r.name === n);
  assert.equal(row('qwen2.5:3b').installed, true);
  assert.equal(row('nomic-embed-text').notChat, true);
  assert.equal(row('qwen2.5:14b').recommended, true);
  assert.equal(row('qwen2.5:14b').noDisk, true, '9GB 모델인데 남은 디스크 6GB');
  assert.equal(row('qwen2.5:7b').noDisk, false);
  assert.equal(row('qwen2.5:32b').fits, false);
  assert.equal(menu.rows.filter((r) => r.recommended).length, 1);
  // 전용 GPU가 없는 같은 PC: 7B를 추천하고 14B에는 "이 PC에서는 느림" 표시
  const cpu = modelMenu({ ramGB: 15.8, freeGB: 60, installed });
  const crow = (n) => cpu.rows.find((r) => r.name === n);
  assert.equal(crow('qwen2.5:7b').recommended, true);
  assert.equal(crow('qwen2.5:14b').heavy, true);
  // 이미 추천 모델 이상을 쾌적하게 쓰고 있으면 추천 표시 없음
  const big = modelMenu({ ramGB: 16, installed: [{ name: 'qwen2.5:7b', size: 4.7e9, params: '7.6B' }] });
  assert.equal(big.rows.filter((r) => r.recommended).length, 0);
  assert.equal(MODEL_CATALOG.every((m) => /^[\w.\-]+:[\w.\-]+$/.test(m.name) && m.sizeGB > 0 && m.ramGB > 0), true);
});
