// Shared by Node and the renderer. Zero remains the legacy untagged value.
(function (scope) {
  const P0 = -1;
  const order = [P0, 1, 2, 3, 0];
  const label = (value) => value === P0 ? 'P0' : value ? `P${value}` : '';
  const rank = (value) => value === 0 ? 4 : value;
  const tag = (value) => value ? `(${label(value)}) ` : '';
  const parse = (digit) => digit === '0' ? P0 : Number(digit || 0);
  const next = (value) => order[(order.indexOf(value) + 1) % order.length];
  // Read hierarchy before sorting/filtering so children follow their outer parent.
  function roots(tasks) {
    const result = new Map(), stacks = new Map();
    for (const task of [...tasks].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)) {
      const stack = stacks.get(task.file) || [];
      while (stack.length && (stack.at(-1).indent >= task.indent || stack.at(-1).heading !== task.heading)) stack.pop();
      result.set(task, stack.length ? result.get(stack[0]) : task);
      stack.push(task);
      stacks.set(task.file, stack);
    }
    return result;
  }
  const api = { P0, order, label, rank, tag, parse, next, roots };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else scope.priorityTools = api;
})(globalThis);
