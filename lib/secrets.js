// Finds keys and passwords in text before it leaves this computer. Reports where and what kind, never the value.
const KINDS = [
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY/],
  ['OpenAI, Anthropic or OpenRouter key', /\bsk-[A-Za-z0-9_-]{20,}/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_\w{30,}/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['Google key or token', /\bAIza[\w-]{35}|\bGOCSPX-[\w-]{20,}|\bya29\.[\w-]{20,}/],
  ['Slack token', /\bx(?:ox[abeprs]|app)-[\w-]{10,}/],
  ['Telegram bot token', /\b\d{8,10}:AA[\w-]{33}/],
  ['Stripe key', /\b[sr]k_live_\w{10,}/],
  ['Razorpay key', /\brzp_live_\w{10,}/],
];
const MAX = 20;
// `data` is the file's bytes. Files with a zero byte near the start are pictures and other binaries: skipped.
function scan(data) {
  if (data.subarray(0, 8192).includes(0)) return [];
  const found = [];
  const lines = data.toString('utf8').split('\n');
  for (let i = 0; i < lines.length && found.length < MAX; i++)
    for (const [kind, re] of KINDS) if (re.test(lines[i])) found.push({ line: i + 1, kind });
  return found;
}
module.exports = { scan };
