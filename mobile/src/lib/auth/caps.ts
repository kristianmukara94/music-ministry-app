/**
 * Best effort: React Native exposes no Caps Lock state. Three capital letters in a row from a keyboard most likely means Caps Lock is on, so the
 * password field shows a CAPS hint. It can be wrong (a password typed in capitals on purpose); it is only a hint and never blocks anything.
 */
export function capsLikely(recentKeys: readonly string[]): boolean {
  const letters = recentKeys.filter((k) => /^\p{L}$/u.test(k)).slice(-3);
  return letters.length === 3 && letters.every((k) => k === k.toUpperCase() && k !== k.toLowerCase());
}
