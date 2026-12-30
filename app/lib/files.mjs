// The files about the candidate that can be edited in the app.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { loadYaml } from '../../lib/yaml-document.mjs';
import { writeFileAtomic } from '../../tracker-utils.mjs';

export const FILES = { cv: 'cv.md', profile: 'config/profile.yml', notes: 'modes/_profile.md' };

export class FileProblem extends Error {}

const version = (text) => createHash('sha256').update(text).digest('hex');

export function readUserFile(root, key) {
  const file = path.join(root, FILES[key]);
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  return { text, version: version(text) };
}

/** Save, unless the file changed since it was opened or would be left unusable. */
export function saveUserFile(root, key, text, from) {
  if (typeof text !== 'string' || !text.trim()) throw new FileProblem('The file would be empty, so it was not saved.');
  if (readUserFile(root, key).version !== from) throw new FileProblem('This file was changed elsewhere. Copy your text, close this and open it again.');
  const next = `${text.replace(/\r\n/g, '\n').trimEnd()}\n`;
  if (key === 'profile') {
    let parsed;
    try { parsed = loadYaml(next); } catch (e) { throw new FileProblem(`Not saved. The settings cannot be read: ${e.message.split('\n')[0]}`); }
    if (!parsed || typeof parsed !== 'object') throw new FileProblem('Not saved. These are no longer settings.');
  }
  const file = path.join(root, FILES[key]);
  mkdirSync(path.dirname(file), { recursive: true });
  // On the server the file is a link into the private repo: write what it points to.
  writeFileAtomic(existsSync(file) ? realpathSync(file) : file, next);
  return { version: version(next) };
}
