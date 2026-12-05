export const DICEBEAR_PREFIX = 'dicebear:';

export const DICEBEAR_STYLE_NAMES = Object.freeze([
  'adventurer',
  'avataaars',
  'bottts',
  'croodles',
  'lorelei',
  'micah',
  'notionists',
  'open-peeps',
  'personas',
  'pixel-art',
  'thumbs',
]);

const STYLE_SET = new Set(DICEBEAR_STYLE_NAMES);

export const DEFAULT_DICEBEAR_STYLE = DICEBEAR_STYLE_NAMES[0];

export function isDicebearAvatar(value) {
  return typeof value === 'string' && value.startsWith(DICEBEAR_PREFIX);
}

export function parseDicebearAvatar(value) {
  if (!isDicebearAvatar(value)) return null;
  const rest = value.slice(DICEBEAR_PREFIX.length);
  const sep = rest.indexOf(':');
  if (sep <= 0) return null;
  const style = rest.slice(0, sep);
  const seed = rest.slice(sep + 1);
  if (!STYLE_SET.has(style) || !seed) return null;
  return { style, seed };
}

export function buildDicebearAvatar(style, seed) {
  const safeStyle = STYLE_SET.has(style) ? style : DEFAULT_DICEBEAR_STYLE;
  const safeSeed = String(seed ?? '').trim() || DEFAULT_DICEBEAR_STYLE;
  return `${DICEBEAR_PREFIX}${safeStyle}:${safeSeed}`;
}