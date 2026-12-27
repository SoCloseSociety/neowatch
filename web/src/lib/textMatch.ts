// Text search over a list already in the page (movies, radios): case, accents and
// punctuation never matter, words match in any order, and "franceinter" finds
// "France Inter". Channels are searched on the server (server/src/search.js).
const fold = (s: string) =>
  s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** A test for `query`, or null when there is nothing to search. */
export function textMatcher(query: string): ((text: string) => boolean) | null {
  const words = fold(query).split(' ').filter(Boolean);
  if (!words.length) return null;
  const glued = words.join('');
  return (text) => {
    const hay = fold(text);
    return words.every((w) => hay.includes(w)) || (glued.length >= 4 && hay.replace(/ /g, '').includes(glued));
  };
}
