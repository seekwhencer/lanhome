import { randomBytes } from 'node:crypto';

/** 16-Zeichen-Hex-Hash (8 Bytes), stabil für Dateinamen. */
export function generateHash() {
    return randomBytes(8).toString('hex');
}

/** Dateiname für einen Hash (`<hash>.json`). */
export function fileNameFor(hash) {
    return `${hash}.json`;
}

export default generateHash;
