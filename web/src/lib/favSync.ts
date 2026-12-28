// Favorites of an account, on several devices. A plain union cannot tell "added there" from
// "removed here": a favorite removed on one device came back from the next one, and a device
// left open wrote its old list over what another had just added. Each device therefore keeps
// `base`, the addresses it and the account both held at the last exchange. Pure, tested.

export interface FavMerge {
  /** Addresses of this device to drop: removed on another device. */
  drop: string[];
  /** Addresses of the account this device does not have yet. */
  fetch: string[];
  /** The list the account should hold. */
  want: string[];
  /** The account must be written. */
  write: boolean;
}

/** `base` null = never exchanged with this account (or no memory of it): keep everything. */
export function mergeFavorites(base: readonly string[] | null, local: readonly string[], server: readonly string[]): FavMerge {
  const b = new Set(base || []), l = new Set(local), s = new Set(server);
  const drop = [...l].filter((u) => b.has(u) && !s.has(u));
  const gone = new Set(drop);
  const kept = [...l].filter((u) => !gone.has(u));
  const fetch = [...s].filter((u) => !l.has(u) && !b.has(u));
  const want = [...kept, ...fetch];
  return { drop, fetch, want, write: want.length !== s.size || want.some((u) => !s.has(u)) };
}
