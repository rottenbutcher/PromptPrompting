// PromptDown · 프리로드 — 화면(렌더러)에 꼭 필요한 기능만 좁게 열어 줍니다.
const { contextBridge, ipcRenderer } = require('electron');

function on(channel, cb) {
  const handler = (_e, data) => cb(data);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('promptdown', {
  platform: process.platform,
  saveFile: (payload) => ipcRenderer.invoke('file:save', payload),
  openFile: () => ipcRenderer.invoke('file:open'),
  copy: (text) => ipcRenderer.invoke('clipboard:write', text),
  setTheme: (mode) => ipcRenderer.invoke('theme:set', mode),
  blockedRequests: () => ipcRenderer.invoke('privacy:blocked'),
  llm: {
    status: (port) => ipcRenderer.invoke('llm:status', { port }),
    refine: (payload) => ipcRenderer.invoke('llm:refine', payload),
    cancel: (id) => ipcRenderer.invoke('llm:cancel', id),
    onChunk: (cb) => on('llm:chunk', cb),
    onDone: (cb) => on('llm:done', cb),
    onError: (cb) => on('llm:error', cb),
    pull: (payload) => ipcRenderer.invoke('llm:pull', payload),
    cancelPull: (id) => ipcRenderer.invoke('llm:pull-cancel', id),
    remove: (payload) => ipcRenderer.invoke('llm:delete', payload),
    onPullProgress: (cb) => on('llm:pull-progress', cb),
    onPullDone: (cb) => on('llm:pull-done', cb),
    onPullError: (cb) => on('llm:pull-error', cb),
    ps: (port) => ipcRenderer.invoke('llm:ps', { port }),
    warm: (payload) => ipcRenderer.invoke('llm:warm', payload),
    bench: (payload) => ipcRenderer.invoke('llm:bench', payload),
    setIgpu: (payload) => ipcRenderer.invoke('gpu:igpu-set', payload),
  },
  setup: {
    info: () => ipcRenderer.invoke('setup:info'),
    install: () => ipcRenderer.invoke('setup:install'),
    cancel: () => ipcRenderer.invoke('setup:cancel'),
    start: () => ipcRenderer.invoke('setup:start'),
    openPage: () => ipcRenderer.invoke('setup:open-page'),
    cleanup: () => ipcRenderer.invoke('setup:cleanup'),
    onProgress: (cb) => on('setup:progress', cb),
  },
});
