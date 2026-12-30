// A CSS time token in milliseconds. The build rewrites 110ms as .11s, so the
// unit has to be read along with the number. Zero, negative or unreadable
// values fall back.
export function cssMs(value: string, fallback: number): number {
  const m = /^\s*(\d*\.?\d+)(ms|s)\s*$/i.exec(value);
  if (!m) return fallback;
  const ms = Number(m[1]) * (m[2].toLowerCase() === 's' ? 1000 : 1);
  return ms > 0 ? ms : fallback;
}
