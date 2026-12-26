// PromptDown · Electron 메인 프로세스
//
// 개인정보 원칙: 입력한 글은 이 PC 밖으로 나가지 않습니다.
//  1) 앱 화면(렌더러)에서 나가는 외부 네트워크 요청을 모두 차단합니다 (webRequest).
//  2) Chromium의 호스트 이름 조회(DNS)를 localhost 외에는 막습니다 (host-resolver-rules).
//  3) 맞춤법 사전 자동 다운로드를 끕니다 (spellcheck: false).
//  4) 선택형 "로컬 AI"는 이 PC의 Ollama(127.0.0.1)에만 연결합니다. 주소는 바꿀 수 없고 포트만 설정할 수 있습니다.
//  5) 인터넷 예외는 하나: 사용자가 [Ollama 설치하기]를 누르고 확인 창에서 동의했을 때, Ollama 공식 배포처에서
//     설치 파일을 내려받습니다(lib/ollama-setup.js). 이때도 입력한 글은 전송하지 않습니다.
//     모델 파일은 앱이 아니라 Ollama가 받습니다(앱은 127.0.0.1의 Ollama에 "받아 줘"라고만 요청).
//  6) 속도 진단(lib/hardware.js)은 이 PC의 장치 이름과 Ollama 로그의 장치 줄만 읽습니다. 네트워크를 쓰지 않습니다.

import { app, BrowserWindow, ipcMain, dialog, clipboard, session, nativeTheme, Menu, protocol, net, shell } from 'electron';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { assetFor, downloadInstaller, verifyAuthenticode, findOllama, startOllama, isAllowedUrl, DOWNLOAD_PAGE, RELEASE_BASE } from './lib/ollama-setup.js';
import { detectGpus, readOllamaCompute, igpuSupported, igpuEnabled, setIgpu, stopOllama } from './lib/hardware.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.join(__dirname, 'src');
const isMac = process.platform === 'darwin';
const LLM_HOST = '127.0.0.1';
// 모델을 메모리에 붙들어 두는 시간: 요청 사이에 다시 불러오느라(수십 초) 기다리지 않게. 앱을 닫으면 바로 내립니다.
const KEEP_ALIVE = '15m';
const NUM_CTX = 8192; // 요청마다 같아야 모델을 다시 불러오지 않음 (4096과의 차이는 7B 기준 메모리 0.4GB, 속도는 같음 — 실측)
const usedModels = new Map(); // 이 앱이 메모리에 올린 모델 → 포트
const MAX_FILE = 2 * 1024 * 1024;

// (2) localhost 말고는 이름 조회 자체를 막음
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE localhost');

// 앱 내부 파일 전용 스킴: app://promptdown/…  (ES 모듈·CSP 'self'를 안정적으로 쓰기 위함)
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: false, corsEnabled: false } },
]);

const COLORS = {
  light: { bg: '#f6f6f4', symbol: '#3f3f46' },
  dark: { bg: '#121316', symbol: '#d4d4d8' },
};

let mainWindow = null;

function themeColors() {
  return nativeTheme.shouldUseDarkColors ? COLORS.dark : COLORS.light;
}

function createWindow() {
  const c = themeColors();
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 820,
    minWidth: 920,
    minHeight: 580,
    title: 'PromptDown',
    backgroundColor: c.bg,
    show: false,
    icon: path.join(SRC_DIR, 'assets', 'icon.png'),
    titleBarStyle: 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 16, y: 16 } }
      : { titleBarOverlay: { color: c.bg, symbolColor: c.symbol, height: 48 } }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false, // (3)
      webSecurity: true,
      devTools: !app.isPackaged || process.env.PROMPTDOWN_DEVTOOLS === '1',
    },
  });
  mainWindow.loadURL('app://promptdown/index.html');
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });
}

function applyTitleBarColors() {
  if (!mainWindow || isMac) return;
  const c = themeColors();
  try { mainWindow.setTitleBarOverlay({ color: c.bg, symbolColor: c.symbol, height: 48 }); } catch { /* 일부 리눅스 창 관리자에서는 미지원 */ }
  mainWindow.setBackgroundColor(c.bg);
}

function buildMenu() {
  // macOS에서 복사/붙여넣기 단축키가 동작하려면 Edit 메뉴가 필요합니다.
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    { role: 'editMenu' },
    { label: '보기', submenu: [{ role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }, ...(!app.isPackaged ? [{ role: 'toggleDevTools' }] : [])] },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ------------------------------------------------------------------ */
/* 보안 잠금                                                            */
/* ------------------------------------------------------------------ */

const ALLOWED_SCHEMES = ['app:', 'file:', 'devtools:', 'data:', 'blob:', 'chrome-extension:'];
const blockedLog = [];

function lockDownSession(ses) {
  // (1) 렌더러의 외부 요청 차단
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, cb) => {
    let scheme = '';
    try { scheme = new URL(details.url).protocol; } catch { /* 잘못된 URL */ }
    const allowed = ALLOWED_SCHEMES.includes(scheme);
    if (!allowed) {
      blockedLog.push(details.url);
      if (blockedLog.length > 50) blockedLog.shift();
      console.warn('[PromptDown] 외부 요청 차단:', details.url);
    }
    cb({ cancel: !allowed });
  });
  ses.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setSpellCheckerEnabled?.(false);
}

app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (e) => e.preventDefault()); // 링크·파일 드롭으로 다른 페이지가 열리지 않게
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-attach-webview', (e) => e.preventDefault());
});

/* ------------------------------------------------------------------ */
/* IPC                                                                 */
/* ------------------------------------------------------------------ */

function registerIpc() {
  ipcMain.handle('file:save', async (_e, { content, defaultName } = {}) => {
    const name = String(defaultName || 'prompt.md').replace(/[\\/:*?"<>|]/g, '_');
    const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
      title: '프롬프트 저장',
      defaultPath: name,
      filters: [{ name: 'Markdown', extensions: ['md'] }, { name: '텍스트', extensions: ['txt'] }],
    });
    if (canceled || !filePath) return { ok: false, canceled: true };
    await fs.writeFile(filePath, String(content ?? ''), 'utf8');
    return { ok: true, path: filePath };
  });

  ipcMain.handle('file:open', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
      title: '텍스트 파일 열기',
      properties: ['openFile'],
      filters: [{ name: '텍스트', extensions: ['txt', 'md', 'markdown'] }],
    });
    if (canceled || !filePaths?.[0]) return { ok: false, canceled: true };
    const stat = await fs.stat(filePaths[0]);
    if (stat.size > MAX_FILE) return { ok: false, error: '파일이 너무 큽니다 (최대 2MB).' };
    return { ok: true, name: path.basename(filePaths[0]), content: await fs.readFile(filePaths[0], 'utf8') };
  });

  ipcMain.handle('clipboard:write', (_e, text) => { clipboard.writeText(String(text ?? '')); return true; });

  ipcMain.handle('theme:set', (_e, mode) => {
    nativeTheme.themeSource = ['light', 'dark'].includes(mode) ? mode : 'system';
    applyTitleBarColors();
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  });

  ipcMain.handle('privacy:blocked', () => [...blockedLog]);

  /* ---------- 선택형 로컬 AI (Ollama, 127.0.0.1 전용) ---------- */

  ipcMain.handle('llm:status', async (_e, { port } = {}) => {
    const p = validPort(port);
    if (!p) return { ok: false, error: '포트 번호가 올바르지 않습니다.' };
    try {
      const body = await httpJson('GET', p, '/api/tags', null, 2000);
      const list = (body.models || []).filter((m) => m && typeof m.name === 'string' && m.name);
      const models = list.map((m) => m.name);
      // 크기 정보(가장 큰 모델 자동 선택용): 이름·파일 크기·매개변수 수만 전달
      const info = list.map((m) => ({ name: m.name, size: Number(m.size) || 0, params: String(m.details?.parameter_size || ''), family: String(m.details?.family || '') }));
      return { ok: true, models, info };
    } catch (err) {
      return { ok: false, error: friendlyError(err) };
    }
  });

  const running = new Map();

  ipcMain.handle('llm:refine', (e, { id, port, model, system, user } = {}) => {
    const p = validPort(port);
    if (!p) return { ok: false, error: '포트 번호가 올바르지 않습니다.' };
    if (typeof model !== 'string' || !/^[\w.:\-/]{1,200}$/.test(model)) return { ok: false, error: '모델 이름이 올바르지 않습니다.' };
    if (typeof system !== 'string' || typeof user !== 'string' || system.length + user.length > 400_000) return { ok: false, error: '입력이 너무 깁니다.' };
    const sender = e.sender;
    const send = (ch, data) => { if (!sender.isDestroyed()) sender.send(ch, { id, ...data }); };

    const payload = JSON.stringify({
      model,
      stream: true,
      keep_alive: KEEP_ALIVE,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      // num_predict: 작은 모델이 같은 말을 끝없이 반복하는 경우를 막기 위한 최대 생성 길이
      options: { temperature: 0.2, num_ctx: NUM_CTX, num_predict: 1600, repeat_penalty: 1.1 },
    });
    usedModels.set(model, p);
    const req = http.request({
      host: LLM_HOST, port: p, path: '/api/chat', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
      timeout: 300_000, // 큰 모델(14B 등)을 처음 불러올 때를 감안
    }, (res) => {
      res.setEncoding('utf8');
      if (res.statusCode !== 200) {
        let err = '';
        res.on('data', (d) => { err += d; });
        res.on('end', () => {
          let msg = err;
          try { msg = JSON.parse(err).error || err; } catch { /* 그대로 */ }
          send('llm:error', { error: `로컬 AI 오류 (${res.statusCode}): ${String(msg).slice(0, 300)}` });
          running.delete(id);
        });
        return;
      }
      let buf = '';
      res.on('data', (chunk) => {
        buf += chunk;
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          try {
            const obj = JSON.parse(line);
            if (obj.error) { send('llm:error', { error: String(obj.error) }); continue; }
            if (obj.message?.content) send('llm:chunk', { text: obj.message.content });
            if (obj.done) send('llm:done', { ...runStats(obj), model });
          } catch { /* 깨진 줄 무시 */ }
        }
      });
      res.on('end', () => running.delete(id));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (err) => {
      if (err.message === 'aborted-by-user') return;
      send('llm:error', { error: friendlyError(err) });
      running.delete(id);
    });
    req.end(payload);
    running.set(id, req);
    return { ok: true };
  });

  ipcMain.handle('llm:cancel', (_e, id) => {
    const req = running.get(id);
    if (req) { req.destroy(new Error('aborted-by-user')); running.delete(id); }
    return true;
  });

  /* ---------- 속도: 메모리에 올라온 모델, 미리 불러오기, 속도 재기 ---------- */

  // 지금 메모리에 올라와 있는 모델 (Ollama의 /api/ps)
  ipcMain.handle('llm:ps', async (_e, { port } = {}) => {
    const p = validPort(port);
    if (!p) return { ok: false, loaded: [] };
    try { return { ok: true, loaded: await loadedModels(p) }; } catch (err) { return { ok: false, loaded: [], error: friendlyError(err) }; }
  });

  // 미리 불러오기: 글을 보내지 않고 모델만 메모리에 올림 (첫 요청이 수십 초 기다리지 않게)
  const warming = new Set();
  ipcMain.handle('llm:warm', async (_e, { port, model } = {}) => {
    const p = validPort(port);
    if (!p || !validModel(model)) return { ok: false };
    const key = `${p}/${model}`;
    if (warming.has(key)) return { ok: true, busy: true };
    warming.add(key);
    try {
      const t0 = Date.now();
      await httpJson('POST', p, '/api/generate', { model, keep_alive: KEEP_ALIVE, options: { num_ctx: NUM_CTX } }, 300_000);
      usedModels.set(model, p);
      return { ok: true, ms: Date.now() - t0 };
    } catch (err) {
      return { ok: false, error: friendlyError(err) };
    } finally { warming.delete(key); }
  });

  // 속도 재기: 정해진 짧은 문장(사용자 글 아님)을 쓰게 해서 초당 토큰 수를 잼
  ipcMain.handle('llm:bench', async (_e, { port, model } = {}) => {
    const p = validPort(port);
    if (!p || !validModel(model)) return { ok: false, error: '모델 이름이 올바르지 않습니다.' };
    try {
      const body = await httpJson('POST', p, '/api/chat', {
        model, stream: false, keep_alive: KEEP_ALIVE,
        messages: [{ role: 'user', content: '1부터 40까지 숫자를 쉼표로 구분해서 한 줄로 써 주세요.' }],
        options: { temperature: 0, num_ctx: NUM_CTX, num_predict: 96 },
      }, 300_000);
      usedModels.set(model, p);
      const loaded = await loadedModels(p).catch(() => []);
      return { ok: true, ...runStats(body), model, loaded };
    } catch (err) {
      return { ok: false, error: friendlyError(err) };
    }
  });

  registerGpuIpc();

  registerModelIpc();
  registerSetupIpc();
}

/* ------------------------------------------------------------------ */
/* 모델 받기·삭제 — 이 PC의 Ollama(127.0.0.1)에 요청만 합니다            */
/* ------------------------------------------------------------------ */

const MODEL_NAME = /^[A-Za-z0-9][\w.\-]*(?:\/[A-Za-z0-9][\w.\-]*){0,3}(?::[A-Za-z0-9][\w.\-]*)?$/;

function registerModelIpc() {
  let pull = null; // 한 번에 하나만

  ipcMain.handle('llm:pull', (e, { id, port, model } = {}) => {
    const p = validPort(port);
    if (!p) return { ok: false, error: '포트 번호가 올바르지 않습니다.' };
    if (typeof model !== 'string' || model.length > 160 || !MODEL_NAME.test(model)) return { ok: false, error: '모델 이름이 올바르지 않습니다. 예: qwen2.5:7b' };
    if (pull) return { ok: false, error: '다른 모델을 받는 중입니다.' };
    const sender = e.sender;
    const send = (ch, data) => { if (!sender.isDestroyed()) sender.send(ch, { id, model, ...data }); };
    const layers = new Map();
    let last = 0;
    let finished = false;
    const finish = (ch, data) => { if (finished) return; finished = true; pull = null; send(ch, data); };

    const payload = JSON.stringify({ model, name: model, stream: true });
    const req = http.request({
      host: LLM_HOST, port: p, path: '/api/pull', method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) },
    }, (res) => {
      res.setEncoding('utf8');
      let buf = '';
      const handle = (line) => {
        let obj;
        try { obj = JSON.parse(line); } catch { return; }
        if (obj.error) return finish('llm:pull-error', { error: pullError(obj.error) });
        if (obj.status === 'success') return finish('llm:pull-done', {});
        if (obj.digest && obj.total) layers.set(obj.digest, { total: Number(obj.total) || 0, completed: Number(obj.completed) || 0 });
        const now = Date.now();
        if (now - last < 200) return;
        last = now;
        let total = 0; let completed = 0;
        for (const l of layers.values()) { total += l.total; completed += Math.min(l.completed, l.total); }
        send('llm:pull-progress', { status: String(obj.status || ''), total, completed });
      };
      res.on('data', (chunk) => {
        buf += chunk;
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1); if (line) handle(line); }
      });
      res.on('end', () => {
        if (buf.trim()) handle(buf.trim());
        finish('llm:pull-error', { error: res.statusCode === 200 ? '모델 받기가 중간에 끊겼습니다. 다시 누르면 이어서 받습니다.' : `모델 받기 실패 (HTTP ${res.statusCode})` });
      });
    });
    req.on('error', (err) => finish('llm:pull-error', err.message === 'aborted-by-user' ? { canceled: true, error: '취소했습니다. 다시 누르면 이어서 받습니다.' } : { error: friendlyError(err) }));
    req.end(payload);
    pull = { id, req };
    return { ok: true };
  });

  ipcMain.handle('llm:pull-cancel', (_e, id) => {
    if (pull && pull.id === id) pull.req.destroy(new Error('aborted-by-user'));
    return true;
  });

  ipcMain.handle('llm:delete', async (_e, { port, model } = {}) => {
    const p = validPort(port);
    if (!p) return { ok: false, error: '포트 번호가 올바르지 않습니다.' };
    if (typeof model !== 'string' || model.length > 160 || !MODEL_NAME.test(model)) return { ok: false, error: '모델 이름이 올바르지 않습니다.' };
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'warning', buttons: ['삭제', '취소'], defaultId: 1, cancelId: 1, title: '모델 삭제',
      message: `모델 "${model}"을(를) 이 PC에서 삭제할까요?`,
      detail: '모델 파일이 지워져 디스크 공간이 돌아옵니다. 필요하면 나중에 다시 받을 수 있습니다.',
    });
    if (response !== 0) return { ok: false, canceled: true };
    try {
      const code = await httpStatus('DELETE', p, '/api/delete', { model, name: model }, 20_000);
      if (code === 200) return { ok: true };
      return { ok: false, error: code === 404 ? '이미 없는 모델입니다.' : `삭제 실패 (HTTP ${code})` };
    } catch (err) {
      return { ok: false, error: friendlyError(err) };
    }
  });
}

function pullError(msg) {
  const m = String(msg);
  if (/not found|does not exist|manifest unknown|file does not exist/i.test(m)) return '그런 이름의 모델을 찾지 못했습니다. 이름과 태그(예: qwen2.5:7b)를 확인해 주세요.';
  if (/no space left|disk/i.test(m)) return '디스크 공간이 부족합니다.';
  if (/dial tcp|no such host|timeout|connection|network|EOF/i.test(m)) return 'Ollama가 모델 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.';
  return `모델 받기 실패: ${m.slice(0, 200)}`;
}

/* ------------------------------------------------------------------ */
/* Ollama 설치 — 사용자가 확인 창에서 동의했을 때만 인터넷에 접속         */
/* ------------------------------------------------------------------ */

/** 개발 중 시험용: 패키지된 앱에서는 무시되고, 127.0.0.1 주소만 받습니다. */
function devSetup() {
  if (app.isPackaged || !process.env.PROMPTDOWN_DEV_SETUP) return null;
  try {
    const d = JSON.parse(process.env.PROMPTDOWN_DEV_SETUP);
    const u = new URL(d.base);
    if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1') return null;
    const origin = u.origin;
    return { base: String(d.base), platform: d.platform || process.platform, allow: (x) => { try { return new URL(x).origin === origin; } catch { return false; } } };
  } catch { return null; }
}

function registerSetupIpc() {
  let job = null;
  const downloadDir = () => path.join(app.getPath('userData'), 'downloads');

  ipcMain.handle('setup:info', async () => {
    const dev = devSetup();
    const platform = dev?.platform || process.platform;
    const asset = assetFor(platform, process.arch);
    let freeGB = null;
    try { const st = await fs.statfs(os.homedir()); freeGB = Math.round((st.bavail * st.bsize) / 1e8) / 10; } catch { /* 일부 환경 미지원 */ }
    const hw = await hardwareInfo();
    return {
      platform,
      arch: hw.arch,
      ramGB: hw.ramGB ?? Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
      cores: os.cpus().length,
      gpus: hw.gpus,
      compute: hw.compute,
      igpu: hw.igpu,
      freeGB,
      installed: !!(await findOllama()),
      canAutoInstall: !!asset,
      busy: !!job,
    };
  });

  ipcMain.handle('setup:open-page', async () => { await shell.openExternal(DOWNLOAD_PAGE); return true; });

  ipcMain.handle('setup:start', () => startOllama());

  ipcMain.handle('setup:install', async (e) => {
    if (job) return { ok: false, error: '이미 설치를 진행하고 있습니다.' };
    const dev = devSetup();
    const platform = dev?.platform || process.platform;
    const asset = assetFor(platform, process.arch);
    if (!asset) return { ok: false, unsupported: true, error: '이 운영체제는 자동 설치를 지원하지 않습니다.' };

    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'question', buttons: ['내려받아 설치', '취소'], defaultId: 0, cancelId: 1, title: 'Ollama 설치',
      message: 'Ollama 설치 파일을 내려받아 실행할까요?',
      detail: [
        '· 받는 곳: github.com/ollama/ollama (Ollama 공식 배포처)',
        '· 크기: 약 2GB — 인터넷 속도에 따라 몇 분 이상 걸립니다.',
        '· 이때만 PromptDown이 인터넷에 접속합니다. 입력한 글은 전송하지 않습니다.',
        '· 받은 파일은 공식 체크섬(SHA-256)' + (platform === 'win32' ? '과 디지털 서명(Ollama Inc.)' : '') + '을 확인한 뒤에만 실행합니다.',
      ].join('\n'),
    });
    if (response !== 0) return { ok: false, canceled: true };

    const sender = e.sender;
    const send = (data) => { if (!sender.isDestroyed()) sender.send('setup:progress', data); };
    const ctrl = new AbortController();
    job = { ctrl };
    (async () => {
      try {
        const got = await downloadInstaller({
          platform, arch: process.arch, destDir: downloadDir(), signal: ctrl.signal, onProgress: send,
          base: dev?.base || RELEASE_BASE, allow: dev?.allow || isAllowedUrl,
        });
        send({ phase: 'verifying', version: got.version });
        const sig = await verifyAuthenticode(got.file); // Windows가 아니면 건너뜀
        if (sig.status === 'invalid') {
          await fs.rm(got.file, { force: true });
          throw Object.assign(new Error(`설치 파일의 디지털 서명이 올바르지 않아 실행하지 않았습니다 (${sig.detail || '확인 실패'}${sig.signer ? ` · 서명자: ${sig.signer}` : ''}). 파일을 지웠습니다.`), { code: 'signature' });
        }
        if (sig.status === 'unknown') {
          const ask = await dialog.showMessageBox(mainWindow, {
            type: 'warning', buttons: ['실행하지 않음', '그래도 실행'], defaultId: 0, cancelId: 0, title: 'Ollama 설치',
            message: '디지털 서명을 확인하지 못했습니다.',
            detail: '체크섬(SHA-256)은 공식 목록과 일치합니다. 다만 이 PC에서 서명 확인 도구(PowerShell)를 실행하지 못했습니다. 그래도 설치 파일을 실행할까요?',
          });
          if (ask.response !== 1) throw Object.assign(new Error('서명을 확인하지 못해 실행하지 않았습니다.'), { code: 'signature' });
        }
        send({ phase: 'launching', version: got.version });
        await launchInstaller(got);
        send({ phase: 'waiting', version: got.version, kind: got.kind });
      } catch (err) {
        send({ phase: 'error', code: err.code || 'error', canceled: err.code === 'aborted', error: err.code ? err.message : `설치 실패: ${err.message}` });
      } finally {
        job = null;
      }
    })();
    return { ok: true };
  });

  ipcMain.handle('setup:cancel', () => { job?.ctrl.abort(); return true; });

  // Ollama가 이미 돌아가고 있으면, 다 쓴 설치 파일(약 2GB)을 치움
  ipcMain.handle('setup:cleanup', async () => {
    if (job) return false;
    await fs.rm(downloadDir(), { recursive: true, force: true }).catch(() => {});
    return true;
  });
}

/* ------------------------------------------------------------------ */
/* 그래픽 장치·GPU 진단, 내장 그래픽 가속 스위치                          */
/* ------------------------------------------------------------------ */

/** 개발 중 시험용 하드웨어 값: 패키지된 앱에서는 무시 */
function devHardware() {
  if (app.isPackaged || !process.env.PROMPTDOWN_DEV_HW) return null;
  try { return JSON.parse(process.env.PROMPTDOWN_DEV_HW); } catch { return null; }
}

let gpuScan = null; // 장치 이름 확인은 한 번만 (Windows에서 1~3초 걸림)
async function hardwareInfo() {
  const dev = devHardware();
  if (dev) {
    return {
      arch: dev.arch || process.arch, ramGB: dev.ramGB, gpus: dev.gpus || [],
      compute: dev.compute || { found: false, devices: [], dropped: [], cpuOnly: false },
      igpu: { supported: dev.igpuSupported !== false, enabled: !!devState.igpu },
    };
  }
  if (!gpuScan) gpuScan = (async () => detectGpus({ gpuInfo: await app.getGPUInfo('basic').catch(() => null) }))().catch(() => []);
  const [gpus, compute, enabled] = await Promise.all([gpuScan, readOllamaCompute(), igpuEnabled().catch(() => false)]);
  return { arch: process.arch, gpus, compute, igpu: { supported: igpuSupported(), enabled } };
}
const devState = { igpu: false };

function registerGpuIpc() {
  let busy = false;
  // 내장 그래픽 가속 켜기/끄기: 확인 창 → 환경 변수 저장 → Ollama 다시 켜기
  ipcMain.handle('gpu:igpu-set', async (_e, { on, port } = {}) => {
    const p = validPort(port);
    if (!p) return { ok: false, error: '포트 번호가 올바르지 않습니다.' };
    if (busy) return { ok: false, error: '이미 진행 중입니다.' };
    const dev = devHardware();
    if (!dev && !igpuSupported()) return { ok: false, error: '이 운영체제에서는 앱에서 바꿀 수 없습니다.' };
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: 'question', buttons: [on ? '켜고 Ollama 다시 시작' : '끄고 Ollama 다시 시작', '취소'], defaultId: 0, cancelId: 1, title: '내장 그래픽 가속',
      message: on ? '내장 그래픽 가속(실험 기능)을 켤까요?' : '내장 그래픽 가속을 끌까요?',
      detail: (on ? [
        '· Ollama는 내장 그래픽(Intel Iris/UHD, 라이젠 내장)을 기본으로 쓰지 않습니다. 이 스위치는 Ollama의 설정(OLLAMA_IGPU_ENABLE=1)을 내 계정의 환경 변수에 저장합니다.',
        '· 적용하려면 Ollama를 껐다 켜야 합니다. 지금 다른 프로그램이 Ollama를 쓰고 있다면 그 작업이 끊깁니다.',
        '· 내장 그래픽은 메모리를 PC와 나눠 쓰기 때문에 빨라지지 않거나 오히려 불안정할 수 있습니다. 켠 뒤에 [속도 재기]로 비교해 보고, 느려지면 다시 끄세요.',
      ] : [
        '· 저장해 둔 설정(OLLAMA_IGPU_ENABLE)을 지우고 Ollama를 껐다 켭니다.',
        '· 지금 다른 프로그램이 Ollama를 쓰고 있다면 그 작업이 끊깁니다.',
      ]).join('\n'),
    });
    if (response !== 0) return { ok: false, canceled: true };
    busy = true;
    try {
      if (dev) { devState.igpu = !!on; return { ok: true, enabled: !!on, dev: true }; }
      const saved = await setIgpu(!!on);
      if (!saved.ok) return saved;
      usedModels.clear();
      await stopOllama();
      await waitFor(async () => !(await pingOllama(p)), 8000);
      const started = await startOllama(); // process.env에 방금 바꾼 값이 들어 있음
      if (!started.ok) return { ok: false, error: started.error };
      const up = await waitFor(() => pingOllama(p), 45_000);
      if (!up) return { ok: false, restarted: false, error: 'Ollama가 다시 켜지지 않았습니다. 시작 메뉴에서 Ollama를 직접 실행해 주세요. 설정은 저장됐습니다.' };
      return { ok: true, enabled: !!on };
    } finally { busy = false; }
  });
}

const pingOllama = (port) => httpJson('GET', port, '/api/version', null, 1200).then(() => true, () => false);

async function waitFor(check, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return true;
    await new Promise((r) => setTimeout(r, 500));
  }
  return false;
}

async function launchInstaller(got) {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    const err = await shell.openPath(got.file); // Windows: 설치 창 실행 · macOS: 설치 디스크 열기
    if (err) throw Object.assign(new Error(`설치 파일을 실행하지 못했습니다: ${err}`), { code: 'launch' });
    return;
  }
  // 개발 중 시험(리눅스)에서만 오는 경로
  await fs.chmod(got.file, 0o755);
  const child = spawn(got.file, [], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

const validModel = (model) => typeof model === 'string' && /^[\w.:\-/]{1,200}$/.test(model);

/** Ollama 응답의 시간 통계 → 초당 토큰 수 등 */
function runStats(obj) {
  const evalCount = Number(obj.eval_count) || 0;
  const evalMs = Math.round((Number(obj.eval_duration) || 0) / 1e6);
  return {
    evalCount, evalMs,
    promptCount: Number(obj.prompt_eval_count) || 0,
    promptMs: Math.round((Number(obj.prompt_eval_duration) || 0) / 1e6),
    loadMs: Math.round((Number(obj.load_duration) || 0) / 1e6),
    totalMs: Math.round((Number(obj.total_duration) || 0) / 1e6),
    // 너무 짧은 답은 속도가 들쭉날쭉해서 재지 않음
    tps: evalCount >= 16 && evalMs > 0 ? Math.round((evalCount / evalMs) * 10000) / 10 : 0,
  };
}

async function loadedModels(port) {
  const body = await httpJson('GET', port, '/api/ps', null, 2500);
  return (body.models || []).filter((m) => m && typeof m.name === 'string').map((m) => ({ name: m.name, size: Number(m.size) || 0, sizeVram: Number(m.size_vram) || 0, ctx: Number(m.context_length) || 0 }));
}

/** 앱을 닫을 때: 이 앱이 올린 모델을 메모리에서 내림 (다른 프로그램이 올린 모델은 건드리지 않음) */
function unloadUsedModels() {
  const jobs = [...usedModels].map(([model, port]) => httpJson('POST', port, '/api/generate', { model, keep_alive: 0 }, 1500).catch(() => {}));
  usedModels.clear();
  return Promise.all(jobs);
}

function validPort(port) {
  const n = Number(port ?? 11434);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : null;
}

function friendlyError(err) {
  const code = err?.code || err?.message || '';
  if (code === 'ECONNREFUSED') return 'Ollama가 실행 중이 아닙니다.';
  if (code === 'timeout' || code === 'ETIMEDOUT') return '로컬 AI 응답 시간이 초과됐습니다.';
  return `연결 실패: ${code}`;
}

/** 응답 본문이 없는 요청(삭제 등): 상태 코드만 돌려줌 */
function httpStatus(method, port, urlPath, body, timeout) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const req = http.request({ host: LLM_HOST, port, path: urlPath, method, timeout, headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'timeout' })));
    req.on('error', reject);
    req.end(data);
  });
}

function httpJson(method, port, urlPath, body, timeout) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ host: LLM_HOST, port, path: urlPath, method, timeout, headers: data ? { 'Content-Type': 'application/json' } : {} }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { buf += d; });
      res.on('end', () => {
        if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
        try { resolve(JSON.parse(buf)); } catch (e) { reject(e); }
      });
    });
    req.on('timeout', () => req.destroy(Object.assign(new Error('timeout'), { code: 'timeout' })));
    req.on('error', reject);
    req.end(data);
  });
}

/* ------------------------------------------------------------------ */
/* 시작                                                                */
/* ------------------------------------------------------------------ */

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });

app.whenReady().then(() => {
  protocol.handle('app', (req) => {
    const { pathname } = new URL(req.url);
    const filePath = path.normalize(path.join(SRC_DIR, decodeURIComponent(pathname)));
    if (!filePath.startsWith(SRC_DIR + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(filePath).toString());
  });
  lockDownSession(session.defaultSession);
  nativeTheme.on('updated', applyTitleBarColors);
  buildMenu();
  registerIpc();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (!isMac) app.quit(); });

// 앱을 닫을 때 이 앱이 올린 모델을 메모리에서 내림 (최대 1.5초만 기다림)
let unloading = false;
app.on('will-quit', (e) => {
  if (unloading || !usedModels.size) return;
  unloading = true;
  e.preventDefault();
  Promise.race([unloadUsedModels(), new Promise((r) => setTimeout(r, 1500))]).finally(() => app.quit());
});
