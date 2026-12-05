import { Style, Avatar } from '@dicebear/core';
import adventurer from '@dicebear/styles/adventurer.json' with { type: 'json' };
import avataaars from '@dicebear/styles/avataaars.json' with { type: 'json' };
import bottts from '@dicebear/styles/bottts.json' with { type: 'json' };
import croodles from '@dicebear/styles/croodles.json' with { type: 'json' };
import lorelei from '@dicebear/styles/lorelei.json' with { type: 'json' };
import micah from '@dicebear/styles/micah.json' with { type: 'json' };
import notionists from '@dicebear/styles/notionists.json' with { type: 'json' };
import openPeeps from '@dicebear/styles/open-peeps.json' with { type: 'json' };
import personas from '@dicebear/styles/personas.json' with { type: 'json' };
import pixelArt from '@dicebear/styles/pixel-art.json' with { type: 'json' };
import thumbs from '@dicebear/styles/thumbs.json' with { type: 'json' };

const DEFINITIONS = {
  adventurer,
  avataaars,
  bottts,
  croodles,
  lorelei,
  micah,
  notionists,
  'open-peeps': openPeeps,
  personas,
  'pixel-art': pixelArt,
  thumbs,
};

const STYLES = new Map(
  Object.entries(DEFINITIONS).map(([name, definition]) => [name, new Style(definition)]),
);

const cache = new Map();

export function generateDicebearDataUri(style, seed, size = 128) {
  const key = `${style}|${seed}|${size}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const styleDef = STYLES.get(style) ?? STYLES.get('adventurer');
  const uri = new Avatar(styleDef, {
    seed: String(seed ?? ''),
    size,
  }).toDataUri();
  cache.set(key, uri);
  return uri;
}