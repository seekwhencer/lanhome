import { writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * Schreibt eine Datei atomar: tmp-Datei im gleichen Verzeichnis + rename.
 * - JSON-Objekte werden als pretty-printed JSON serialisiert.
 * - Zeichenketten/Buffers werden unverändert geschrieben.
 * @param {string} target
 * @param {unknown} content
 */
export function atomicWriteFile(target, content) {
    mkdirSync(dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
    const body = typeof content === 'string' || Buffer.isBuffer(content) ? content : JSON.stringify(content, null, 4);
    writeFileSync(tmp, body, 'utf8');
    renameSync(tmp, target);
}

export { atomicWriteFile as default };
