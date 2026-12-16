// Dialogs, keyboard shortcuts, and vault notifications.
function openNew() {
  const select = $('note-folder');
  select.replaceChildren();
  const dirs = folders(data.tree);
  if (!dirs.includes('checklists')) dirs.unshift('checklists');
  for (const d of dirs) {
    const o = el('option', '', d);
    o.value = d;
    select.append(o);
  }
  select.value = 'checklists';
  $('note-name').value = '';
  $('new-error').textContent = '';
  $('new-dialog').showModal();
  $('note-name').focus();
}
async function search(q) {
  searchResults = await api.search(q);
  searchIndex = 0;
  renderResults();
}
function renderResults() {
  const box = $('search-results');
  box.replaceChildren();
  if (!searchResults.length) {
    box.append(el('p', 'empty', 'No matching files.'));
    return;
  }
  searchResults.forEach((r, i) => {
    const b = el('button', 'search-result' + (searchIndex === i ? ' selected' : ''));
    b.append(el('strong', '', r.file), el('small', '', r.snippet));
    b.onclick = () => {
      $('search-dialog').close();
      openFile(r.file);
    };
    box.append(b);
  });
}
function openSearch() {
  $('search-dialog').showModal();
  $('search-input').value = '';
  search('');
  $('search-input').focus();
}
