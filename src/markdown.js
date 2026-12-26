// PromptDown · 작은 Markdown 하이라이터 / 미리보기 렌더러
// 외부 라이브러리 없이 동작합니다. 모든 텍스트는 HTML 이스케이프 후에만 꾸밉니다(XSS 방지).

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

const TAG_RE = /&lt;\/?[a-zA-Z_][\w-]*(?:\s.*?)?&gt;/g;

/** 원문 보기용: 줄 번호 + 구문 강조 */
/** marks: Map<줄 번호(0부터), 'chg' | 'pending'> — 로컬 AI가 고친 줄/고치는 중인 줄 표시 */
export function highlightMarkdown(src, marks = null) {
  let inFence = false;
  let inQuote = false;
  const lines = String(src).replace(/\n$/, '').split('\n');
  return lines.map((line, i) => {
    const e = escapeHtml(line);
    let out;
    if (/^\s*```/.test(line)) { inFence = !inFence; out = `<span class="hl-fence">${e}</span>`; }
    else if (inFence) out = `<span class="hl-code">${e}</span>`;
    else if (/^\s*"""\s*$/.test(line)) { inQuote = !inQuote; out = `<span class="hl-fence">${e}</span>`; }
    else if (inQuote) out = `<span class="hl-quote">${e}</span>`;
    else if (/^#{1,6}\s/.test(line)) out = `<span class="hl-h">${e}</span>`;
    else {
      out = e
        .replace(/^(\s*)([-*]|\d+[.)])(\s)/, '$1<span class="hl-bullet">$2</span>$3')
        .replace(/^(&gt;\s?)/, '<span class="hl-bullet">$1</span>')
        .replace(/^(---)$/, '<span class="hl-fence">$1</span>')
        .replace(TAG_RE, (m) => `<span class="hl-tag">${m}</span>`)
        .replace(/\*\*([^*]+)\*\*/g, '<span class="hl-strong">**$1**</span>')
        .replace(/&quot;(?!&quot;)((?:(?!&quot;).){1,60})&quot;/g, '<span class="hl-key">&quot;$1&quot;</span>')
        .replace(/`([^`]+)`/g, '<span class="hl-ref">`$1`</span>')
        .replace(/\[(자료|Material) (\d+)\]/g, '<span class="hl-ref">[$1 $2]</span>');
    }
    const mark = marks && marks.has(i) ? ` ${marks.get(i)}` : '';
    return `<span class="ln${mark}">${out || ' '}</span>`;
  }).join('');
}

function inline(s) {
  // s는 이미 이스케이프된 문자열
  const codes = [];
  s = s.replace(/`([^`]+)`/g, (_m, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(TAG_RE, (m) => `<code>${m}</code>`);
  return s.replace(/\u0000(\d+)\u0000/g, (_m, i) => `<code>${codes[Number(i)]}</code>`);
}

/** 미리보기용 HTML */
export function renderMarkdown(src) {
  const lines = String(src).replace(/\r/g, '').split('\n');
  const out = [];
  let para = [];
  let list = null; // { type: 'ul'|'ol', items: [] }
  const flushPara = () => { if (para.length) { out.push(`<p>${para.map((l) => inline(escapeHtml(l))).join('<br>')}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`<${list.type}>${list.items.map((i) => `<li>${inline(escapeHtml(i))}</li>`).join('')}</${list.type}>`); list = null; } };
  const flush = () => { flushPara(); flushList(); };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let m;
    if ((m = line.match(/^\s*```\s*([\w#+.-]*)/)) || /^\s*"""\s*$/.test(line)) {
      flush();
      const closer = /^\s*"""\s*$/.test(line) ? /^\s*"""\s*$/ : /^\s*```\s*$/;
      const body = [];
      i++;
      while (i < lines.length && !closer.test(lines[i])) { body.push(lines[i]); i++; }
      out.push(`<pre><code>${escapeHtml(body.join('\n'))}</code></pre>`);
      continue;
    }
    if ((m = line.match(/^(#{1,6})\s+(.*)$/))) { flush(); const n = m[1].length; out.push(`<h${n}>${inline(escapeHtml(m[2]))}</h${n}>`); continue; }
    if ((m = line.match(/^\s*<(\/?)([a-zA-Z_][\w-]*)([^>]*)>\s*$/))) {
      flush();
      out.push(`<span class="xml${m[1] ? ' close' : ''}">${escapeHtml(line.trim())}</span>`);
      continue;
    }
    if (/^---+\s*$/.test(line)) { flush(); out.push('<hr>'); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { flush(); out.push(`<blockquote>${inline(escapeHtml(m[1]))}</blockquote>`); continue; }
    if ((m = line.match(/^\s*[-*]\s+(.*)$/))) { flushPara(); if (!list || list.type !== 'ul') { flushList(); list = { type: 'ul', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { flushPara(); if (!list || list.type !== 'ol') { flushList(); list = { type: 'ol', items: [] }; } list.items.push(m[1]); continue; }
    if (!line.trim()) { flush(); continue; }
    flushList();
    para.push(line);
  }
  flush();
  return out.join('\n');
}
