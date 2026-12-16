// Days as the person at this computer counts them.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY = 86400000;
const day = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
// "Due Fri 18 Dec" or "due 18 Dec 2026" in a task. Without a year, the one nearest to today.
function due(text, now = new Date()) {
  const m = String(text).match(/\bdue\s+(?:by\s+)?(?:(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\s+)?(\d{1,2})\s+([a-z]{3})[a-z]*(?:\s+(20\d\d))?/i), month = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1;
  if (month < 0) return null;
  const at = year => Date.UTC(year, month, Number(m[1])), here = Date.parse(day(now));
  const year = Number(m[3]) || [-1, 0, 1].map(n => now.getFullYear() + n).sort((a, b) => Math.abs(at(a) - here) - Math.abs(at(b) - here))[0], d = new Date(at(year));
  return d.getUTCDate() === Number(m[1]) ? d.toISOString().slice(0, 10) : null;
}
function when(date, now = new Date()) {
  if (!date) return { state: 'none', text: '' };
  const days = Math.round((Date.parse(date) - Date.parse(day(now))) / DAY);
  if (days < 0) return { state: 'overdue', days, text: `${-days} day${days === -1 ? '' : 's'} overdue` };
  if (days === 0) return { state: 'today', days, text: 'Due today' };
  return { state: 'later', days, text: days === 1 ? 'Due tomorrow' : `Due ${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1].replace(/^./, c => c.toUpperCase())}` };
}
module.exports = { day, due, when };
