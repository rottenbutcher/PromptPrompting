// 속도·GPU: PC 사양에 맞는 모델 고르기, Ollama 로그 판독, 내장 그래픽 스위치
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  classifyGpu, hardwareProfile, effectiveHardware, comfortBudget, pickAutoModel, modelVerdict, speedAdvice, processorLabel, speedLabel, pickLargestModel,
} from '../src/engine/index.js';
import {
  parseGpuNames, parseNvidiaSmi, parseLspci, namesFromVendorIds, detectGpus, parseOllamaLog, readOllamaCompute, ollamaLogPath, igpuEnabled, setIgpu, stopOllama, igpuSupported, IGPU_VAR,
} from '../lib/hardware.js';

const INSTALLED = [
  { name: 'qwen2.5:14b', size: 8988124069, params: '14.8B' },
  { name: 'qwen2.5:7b', size: 4683087332, params: '7.6B' },
  { name: 'qwen2.5:3b', size: 1929912432, params: '3.1B' },
];
const IRIS = hardwareProfile({ gpus: [{ name: 'Intel(R) Iris(R) Xe Graphics' }], platform: 'win32', arch: 'x64' });

test('그래픽 장치 이름 분류: 전용·내장·가상', () => {
  const kind = (n) => classifyGpu(n).kind;
  assert.equal(kind('Intel(R) Iris(R) Xe Graphics'), 'igpu');
  assert.equal(kind('Intel(R) UHD Graphics 630'), 'igpu');
  assert.equal(kind('Intel(R) Arc(TM) Graphics'), 'igpu', '모델 번호 없는 Arc는 내장');
  assert.equal(kind('Intel(R) Arc(TM) A770 Graphics'), 'dgpu');
  assert.equal(kind('NVIDIA GeForce RTX 4060 Laptop GPU'), 'dgpu');
  assert.equal(kind('NVIDIA GeForce GTX 1650'), 'dgpu');
  assert.equal(kind('AMD Radeon RX 7800 XT'), 'dgpu');
  assert.equal(kind('AMD Radeon(TM) Graphics'), 'igpu');
  assert.equal(kind('AMD Radeon(TM) Vega 8 Graphics'), 'igpu');
  assert.equal(kind('AMD Radeon 780M Graphics'), 'igpu');
  assert.equal(kind('Microsoft Basic Display Adapter'), 'none');
  assert.equal(kind(''), 'unknown');
});

test('하드웨어 요약: 전용 GPU가 하나라도 있으면 그것을 기준으로', () => {
  assert.equal(IRIS.kind, 'igpu');
  assert.equal(IRIS.accelerated, false);
  const both = hardwareProfile({ gpus: [{ name: 'Intel(R) UHD Graphics' }, { name: 'NVIDIA GeForce RTX 4060', vramGB: 8 }], platform: 'win32', arch: 'x64' });
  assert.deepEqual([both.kind, both.vramGB, both.accelerated], ['dgpu', 8, true]);
  assert.equal(hardwareProfile({ gpus: [], platform: 'darwin', arch: 'arm64' }).kind, 'apple');
  assert.equal(hardwareProfile({ gpus: [], platform: 'linux', arch: 'x64' }).kind, 'cpu');
  assert.equal(hardwareProfile({ gpus: [{ name: 'Microsoft Basic Display Adapter' }], platform: 'win32' }).kind, 'cpu');
});

test('쾌적한 모델 크기: 메모리의 40%, 전용 GPU 메모리의 90%', () => {
  assert.ok(Math.abs(comfortBudget(16, IRIS).gb - 6.4) < 0.01);
  assert.ok(comfortBudget(16, IRIS).capParams > 0, '전용 GPU가 없으면 큰 모델 상한이 있음');
  assert.ok(Math.abs(comfortBudget(16, { kind: 'dgpu', vramGB: 12 }).gb - 10.8) < 0.01);
  assert.equal(comfortBudget(16, { kind: 'dgpu', vramGB: 12 }).capParams, 0);
  assert.equal(comfortBudget(0, null).gb, Infinity, '메모리를 모르면 제한하지 않음');
});

test('자동 모델: 16GB·내장 그래픽 PC에서는 14B를 건너뛰고 7B', () => {
  // 사용자 보고 사례: 메모리 15.7GB, Intel Iris Xe만 있는 노트북에서 14B가 자동 선택돼 느렸음
  const ctx = { ramGB: 15.7, hw: IRIS };
  assert.equal(pickLargestModel(INSTALLED), 'qwen2.5:14b', '예전 방식(무조건 가장 큰 모델)');
  const pick = pickAutoModel(INSTALLED, ctx);
  assert.equal(pick.name, 'qwen2.5:7b');
  assert.deepEqual(pick.skipped, [{ name: 'qwen2.5:14b', verdict: 'heavy' }]);
  // 14B만 받아 둔 경우: 그것을 쓰되 '큼'으로 표시
  assert.deepEqual(pickAutoModel(INSTALLED.slice(0, 1), ctx), { name: 'qwen2.5:14b', verdict: 'heavy', skipped: [] });
  // 전용 GPU 12GB면 14B
  assert.equal(pickAutoModel(INSTALLED, { ramGB: 15.7, hw: { kind: 'dgpu', vramGB: 12 } }).name, 'qwen2.5:14b');
  assert.equal(pickAutoModel([], ctx).name, '');
});

test('자동 모델: 실제로 잰 속도가 사양 추정보다 우선', () => {
  const ctx = (speeds) => ({ ramGB: 15.7, hw: IRIS, speeds });
  // 7B도 느리면(초당 4토큰 미만) 3B로
  assert.equal(pickAutoModel(INSTALLED, ctx({ 'qwen2.5:7b': 2.5 })).name, 'qwen2.5:3b');
  // 14B가 실제로 빠르면(예: 내장 그래픽 가속이 잘 먹힘) 14B
  assert.equal(pickAutoModel(INSTALLED, ctx({ 'qwen2.5:14b': 12 })).name, 'qwen2.5:14b');
  // 전부 느리면 가장 작은 모델
  assert.deepEqual(pickAutoModel(INSTALLED, ctx({ 'qwen2.5:7b': 2, 'qwen2.5:3b': 3 })).name, 'qwen2.5:3b');
  assert.equal(modelVerdict({ name: 'qwen2.5:7b', size: 4.7e9, params: '7.6B' }, ctx({ 'qwen2.5:7b': 5 })), 'ok', '4~8토큰/초는 크기로 판단');
});

test('속도 조언: 큰 모델만 있으면 가벼운 모델 받기를, 둘 다 있으면 자동을 권함', () => {
  const base = { ramGB: 15.7, hw: IRIS, maxSizeGB: 10 };
  const a = speedAdvice({ ...base, model: 'qwen2.5:14b', installed: INSTALLED.slice(0, 1) });
  assert.equal(a.pull, 'qwen2.5:7b');
  assert.match(a.text, /전용 GPU 없음/);
  const b = speedAdvice({ ...base, model: 'qwen2.5:14b', installed: INSTALLED });
  assert.equal(b.use, 'qwen2.5:7b');
  assert.equal(speedAdvice({ ...base, model: 'qwen2.5:7b', installed: INSTALLED }), null, '맞는 모델이면 조언 없음');
  const c = speedAdvice({ ...base, model: 'qwen2.5:7b', installed: INSTALLED.slice(1, 2), speeds: { 'qwen2.5:7b': 2.1 } });
  assert.equal(c.pull, 'qwen2.5:3b');
  assert.match(c.text, /2\.1토큰\/초/);
  const d = speedAdvice({ ...base, model: 'qwen2.5:3b', installed: INSTALLED.slice(2), speeds: { 'qwen2.5:3b': 2.1 }, loaded: { size: 3e9, sizeVram: 0 } });
  assert.equal(d.level, 'info');
  assert.equal(d.pull, undefined, '더 가벼운 추천이 없으면 받으라고 하지 않음');
});

test('표시: 초당 토큰 수와 CPU/GPU 비율', () => {
  assert.equal(speedLabel(5.23), '5.2토큰/초');
  assert.equal(speedLabel(23.7), '24토큰/초');
  assert.equal(speedLabel(0), '');
  assert.equal(processorLabel({ size: 10e9, sizeVram: 10e9 }), 'GPU 100%');
  assert.equal(processorLabel({ size: 10e9, sizeVram: 0 }), 'CPU 100%');
  assert.equal(processorLabel({ size: 10e9, sizeVram: 5.2e9 }), 'CPU 48% / GPU 52%');
});

test('장치 목록 읽기: Windows 장치 이름, nvidia-smi, lspci, 제조사 번호', async () => {
  assert.deepEqual(parseGpuNames('Intel(R) Iris(R) Xe Graphics\r\n\r\nIntel(R) Iris(R) Xe Graphics\r\n'), [{ name: 'Intel(R) Iris(R) Xe Graphics' }]);
  assert.deepEqual(parseNvidiaSmi('NVIDIA GeForce RTX 4060 Laptop GPU, 8188\n'), [{ name: 'NVIDIA GeForce RTX 4060 Laptop GPU', vramGB: 8 }]);
  assert.deepEqual(parseLspci('00:02.0 "VGA compatible controller" "Intel Corporation" "TigerLake-LP GT2 [Iris Xe Graphics]" -r01 "Lenovo" "Device 1234"\n00:1f.3 "Audio device" "Intel Corporation" "x" "y" "z"'), [{ name: 'Intel Corporation TigerLake-LP GT2 [Iris Xe Graphics]' }]);
  assert.deepEqual(namesFromVendorIds({ gpuDevice: [{ vendorId: 0x8086 }, { vendorId: 0x10de }] }), [{ name: 'Intel Graphics' }, { name: 'NVIDIA GPU' }]);
  // Windows: PowerShell 장치 목록 + nvidia-smi(메모리 크기) 합치기
  const calls = [];
  const exec = async (cmd, args) => {
    calls.push(path.basename(cmd.replace(/\\/g, '/')));
    if (/powershell/i.test(cmd)) return { ok: true, out: 'Intel(R) UHD Graphics\r\nNVIDIA GeForce RTX 4060 Laptop GPU\r\n' };
    if (cmd === 'nvidia-smi') return { ok: true, out: 'NVIDIA GeForce RTX 4060 Laptop GPU, 8188\n' };
    return { ok: false, out: '' };
  };
  const gpus = await detectGpus({ platform: 'win32', arch: 'x64', env: { SystemRoot: 'C:\\Windows' }, exec });
  assert.deepEqual(gpus, [{ name: 'NVIDIA GeForce RTX 4060 Laptop GPU', vramGB: 8 }, { name: 'Intel(R) UHD Graphics' }]);
  assert.deepEqual(calls, ['powershell.exe', 'nvidia-smi']);
  // 아무 도구도 없으면 제조사 번호로 어림
  const none = await detectGpus({ platform: 'linux', arch: 'x64', env: {}, exec: async () => ({ ok: false, out: '' }), gpuInfo: { gpuDevice: [{ vendorId: 0x8086 }] } });
  assert.deepEqual(none, [{ name: 'Intel Graphics' }]);
  assert.deepEqual(await detectGpus({ platform: 'darwin', arch: 'arm64' }), [{ name: 'Apple Silicon GPU' }]);
});

const LOG_CPU = `time=2026-12-21T06:52:41.205Z level=INFO source=routes.go:2521 msg="server config" env="map[CUDA_VISIBLE_DEVICES: OLLAMA_HOST:http://127.0.0.1:11434 OLLAMA_IGPU_ENABLE: OLLAMA_KEEP_ALIVE:5m0s OLLAMA_VULKAN:true]"
time=2026-12-21T06:52:41.579Z level=INFO source=runner.go:60 msg="discovering available GPUs..."
time=2026-12-21T06:52:45.900Z level=INFO source=runner.go:410 msg="dropping integrated GPU; to enable, set OLLAMA_IGPU_ENABLE=1" id=0 library=Vulkan compute="" name=Vulkan0 description="Intel(R) Iris(R) Xe Graphics" pci_id=0000:00:02.0
time=2026-12-21T06:52:45.941Z level=INFO source=types.go:50 msg="inference compute" id=cpu library=cpu compute="" name=cpu description=cpu libdirs=ollama driver="" pci_id="" type="" total="15.7 GiB" available="15.3 GiB"
time=2026-12-21T06:52:45.941Z level=INFO source=routes.go:2637 msg="vram-based default context" total_vram="0 B" default_num_ctx=4096`;

const LOG_GPU = `time=2026-12-20T01:00:00Z level=INFO source=runner.go:60 msg="discovering available GPUs..."
time=2026-12-20T01:00:01Z level=INFO source=types.go:50 msg="inference compute" id=cpu library=cpu compute="" name=cpu description=cpu libdirs=ollama driver="" pci_id="" type="" total="31.7 GiB" available="20 GiB"
time=2026-12-21T01:00:00Z level=INFO source=routes.go:2521 msg="server config" env="map[OLLAMA_HOST:http://127.0.0.1:11434 OLLAMA_IGPU_ENABLE:1 OLLAMA_VULKAN:true]"
time=2026-12-21T01:00:00Z level=INFO source=runner.go:60 msg="discovering available GPUs..."
time=2026-12-21T01:00:02Z level=INFO source=types.go:50 msg="inference compute" id=GPU-1 filter_id="" library=CUDA compute=8.9 name=CUDA0 description="NVIDIA GeForce RTX 4060 Laptop GPU" libdirs=ollama,cuda_v12 driver=12.6 pci_id=0000:01:00.0 type=discrete total="8.0 GiB" available="7.6 GiB"
time=2026-12-21T01:00:02Z level=INFO source=types.go:50 msg="inference compute" id=0 filter_id="" library=Vulkan compute="" name=Vulkan0 description="Intel(R) UHD Graphics" libdirs=ollama,vulkan driver="" pci_id=0000:00:02.0 type=iGPU total="15.8 GiB" available="12 GiB"`;

test('Ollama 로그 판독: 가장 최근 실행에서 찾은 계산 장치', async () => {
  const cpu = parseOllamaLog(LOG_CPU);
  assert.equal(cpu.found, true);
  assert.equal(cpu.cpuOnly, true);
  assert.equal(cpu.igpuFlag, false);
  assert.deepEqual(cpu.dropped, [{ name: 'Intel(R) Iris(R) Xe Graphics', library: 'Vulkan' }]);
  const gpu = parseOllamaLog(LOG_GPU);
  assert.equal(gpu.cpuOnly, false, '예전 실행(CPU만)이 아니라 마지막 실행을 읽음');
  assert.equal(gpu.igpuFlag, true);
  assert.deepEqual(gpu.devices.map((d) => [d.library, d.name, d.type, d.total]), [['CUDA', 'NVIDIA GeForce RTX 4060 Laptop GPU', 'discrete', '8.0 GiB'], ['Vulkan', 'Intel(R) UHD Graphics', 'iGPU', '15.8 GiB']]);
  assert.equal(parseOllamaLog('아무 내용').found, false);
  // 파일에서 읽기
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pd-log-'));
  try {
    const file = path.join(dir, 'server.log');
    await fs.writeFile(file, LOG_CPU);
    assert.equal((await readOllamaCompute({ file })).cpuOnly, true);
    assert.equal((await readOllamaCompute({ file: path.join(dir, 'none.log') })).found, false);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
  assert.match(ollamaLogPath('win32', { LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local' }), /Ollama.server\.log$/);
  assert.equal(ollamaLogPath('linux', {}), '');
});

test('실제 사용 판단: 장치 이름 + Ollama 로그', () => {
  const iris = [{ name: 'Intel(R) Iris(R) Xe Graphics' }];
  const off = effectiveHardware({ gpus: iris, platform: 'win32', arch: 'x64', compute: parseOllamaLog(LOG_CPU) });
  assert.deepEqual([off.kind, off.state, off.accelerated], ['igpu', 'igpu-off', false]);
  // 스위치를 켰는데 아직 Ollama가 쓰지 않음
  assert.equal(effectiveHardware({ gpus: iris, platform: 'win32', compute: parseOllamaLog(LOG_CPU), igpuEnabled: true }).pending, true);
  // 로그에 내장 그래픽이 계산 장치로 잡힘
  const igLog = { found: true, cpuOnly: false, dropped: [], devices: [{ library: 'Vulkan', name: 'Intel(R) Iris(R) Xe Graphics', type: 'iGPU', total: '7.8 GiB' }] };
  assert.equal(effectiveHardware({ gpus: iris, platform: 'win32', compute: igLog }).state, 'igpu-on');
  // 전용 GPU가 있고 Ollama도 씀
  const nv = [{ name: 'NVIDIA GeForce RTX 4060 Laptop GPU', vramGB: 8 }];
  const on = effectiveHardware({ gpus: nv, platform: 'win32', compute: parseOllamaLog(LOG_GPU) });
  assert.deepEqual([on.kind, on.state, on.vramGB, on.library], ['dgpu', 'gpu', 8, 'CUDA']);
  // 전용 GPU가 있는데 Ollama는 CPU만 → 모델 추천도 CPU 기준으로
  const unused = effectiveHardware({ gpus: nv, platform: 'win32', compute: parseOllamaLog(LOG_CPU) });
  assert.deepEqual([unused.kind, unused.state, unused.accelerated], ['cpu', 'gpu-unused', false]);
  // 로그가 없으면 장치 이름만으로 판단
  assert.equal(effectiveHardware({ gpus: nv, platform: 'win32', compute: null }).state, 'gpu');
  assert.equal(effectiveHardware({ gpus: [], platform: 'darwin', arch: 'arm64' }).state, 'gpu');
  assert.equal(effectiveHardware({ gpus: [], platform: 'linux', arch: 'x64', compute: { found: true, cpuOnly: true, devices: [] } }).state, 'cpu');
});

test('내장 그래픽 스위치(Windows): 환경 변수 저장·삭제와 Ollama 끄기 명령', async () => {
  assert.equal(igpuSupported('win32'), true);
  assert.equal(igpuSupported('linux'), false);
  const calls = [];
  let stored = false;
  const exec = async (cmd, args) => {
    const exe = cmd.replace(/\\/g, '/').split('/').pop();
    calls.push([exe, ...args].join(' '));
    if (exe === 'setx.exe') { stored = true; return { ok: true, out: '' }; }
    if (exe === 'reg.exe' && args[0] === 'delete') { const had = stored; stored = false; return { ok: had, out: '' }; }
    if (exe === 'reg.exe' && args[0] === 'query') return stored ? { ok: true, out: `\r\nHKEY_CURRENT_USER\\Environment\r\n    ${IGPU_VAR}    REG_SZ    1\r\n` } : { ok: false, out: '' };
    return { ok: true, out: '' };
  };
  const env = { SystemRoot: 'C:\\Windows' };
  const o = { platform: 'win32', env, exec };
  assert.equal(await igpuEnabled(o), false);
  assert.deepEqual(await setIgpu(true, o), { ok: true });
  assert.equal(env[IGPU_VAR], '1', '이 앱이 띄우는 Ollama에도 바로 적용');
  assert.equal(await igpuEnabled(o), true);
  assert.deepEqual(await setIgpu(false, o), { ok: true });
  assert.equal(IGPU_VAR in env, false);
  assert.equal(await igpuEnabled(o), false);
  assert.deepEqual(await setIgpu(false, o), { ok: true }, '이미 꺼져 있어도 오류가 아님');
  await stopOllama(o);
  assert.deepEqual(calls.filter((c) => /^(setx|taskkill)|reg\.exe delete/.test(c)), [
    `setx.exe ${IGPU_VAR} 1`,
    `reg.exe delete HKCU\\Environment /v ${IGPU_VAR} /f`,
    `reg.exe delete HKCU\\Environment /v ${IGPU_VAR} /f`,
    'taskkill.exe /F /T /IM ollama app.exe',
    'taskkill.exe /F /T /IM ollama.exe',
  ]);
  // 다른 운영체제에서는 아무것도 하지 않음
  assert.equal((await setIgpu(true, { platform: 'linux', env: {}, exec })).ok, false);
  assert.equal((await stopOllama({ platform: 'darwin', env: {}, exec })).ok, false);
});
