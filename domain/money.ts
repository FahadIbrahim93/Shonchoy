// Money is stored and compared in whole poisha (1/100 of a taka).
// Convert with Math.round(taka * 100) so float noise never drifts a cent.

export function toPoisha(taka: number): number {
  return Math.round(Number(taka) * 100);
}

export function fromPoisha(poisha: number): number {
  return Number(poisha) / 100;
}

/** Round a taka amount to the nearest poisha as a taka float (two decimals). */
export function roundTaka(taka: number): number {
  return fromPoisha(toPoisha(taka));
}

export function addPoisha(...parts: number[]): number {
  return parts.reduce((sum, part) => sum + Math.trunc(part), 0);
}

export function poishaEqual(a: number, b: number): boolean {
  return Math.trunc(a) === Math.trunc(b);
}
