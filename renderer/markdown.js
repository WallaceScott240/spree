// Deliberately small markdown subset. Input is escaped before adding our own tags.
(function (scope) {
  const escape = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  function inline(s) { return escape(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_, a, b) => `<strong>${a || b}</strong>`).replace(/\*\*|__|`/g, ''); }
  function render(text) {
    let list = '', out = '';
    const close = () => { if (list) out += `</${list}>`; list = ''; };
    for (const raw of String(text).split('\n')) {
      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(raw)) { close(); continue; }
      const h = raw.match(/^\s*#{1,6}\s*(.*)$/), li = raw.match(/^\s*(?:([-*•])\s+|\d+[.)]\s+)(.*)$/);
      if (li) { const kind = li[1] ? 'ul' : 'ol'; if (list !== kind) { close(); list = kind; out += `<${kind}>`; } out += `<li>${inline(li[2])}</li>`; }
      else { close(); if (h) out += `<h4>${inline(h[1])}</h4>`; else if (raw.trim()) out += `<div>${inline(raw)}</div>`; }
    }
    close(); return out;
  }
  const api = { render, inline }; if (typeof module !== 'undefined') module.exports = api; else scope.SpreeMarkdown = api;
})(globalThis);
