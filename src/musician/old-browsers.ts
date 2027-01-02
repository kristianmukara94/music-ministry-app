// `at` is missing in Safari before 15.4, and the shared chord code uses it. Nothing else the page needs is newer than Safari 14.
function at(this: ArrayLike<unknown>, index: number) {
  const i = Math.trunc(index) || 0;
  return this[i < 0 ? this.length + i : i];
}
for (const proto of [Array.prototype, String.prototype] as object[]) {
  if (!('at' in proto)) Object.defineProperty(proto, 'at', { value: at, writable: true, configurable: true });
}

export {};
