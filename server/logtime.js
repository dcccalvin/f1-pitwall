// Puts the date and time in front of each line the server logs when its output goes to a
// file, not a window: start.cmd --background appends to logs\pitwall.log, and a log read
// after a race weekend is no use without knowing when each line was written.

const pad = (n) => String(n).padStart(2, '0');

/** "2026-12-06 17:27:02", local time. */
export function stamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Wrap console.log / info / warn / error (once) unless output is a terminal window. */
export function timestampLogs(out = process.stdout) {
  if (out.isTTY || console.timestamped) return;
  for (const k of ['log', 'info', 'warn', 'error']) {
    const write = console[k].bind(console);
    console[k] = (first, ...rest) => {
      if (typeof first !== 'string' || !first.trim()) return write(first, ...rest);
      const lead = /^\n*/.exec(first)[0];
      return write(`${lead}${stamp()} ${first.slice(lead.length)}`, ...rest);
    };
  }
  console.timestamped = true;
}
