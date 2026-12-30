import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadYaml } from '../../lib/yaml-document.mjs';

/** config/profile.yml as an object; empty if there is none or it cannot be read. */
export function loadProfile(root) {
  const file = path.join(root, 'config', 'profile.yml');
  if (!existsSync(file)) return {};
  try { return loadYaml(readFileSync(file, 'utf8')) || {}; } catch { return {}; }
}
