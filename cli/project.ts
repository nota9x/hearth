import path from 'node:path';

export const ansiEscape = '\u{1B}';
export const resetStyle = `${ansiEscape}[0m`;
export const hearthBadge = `${ansiEscape}[1;38;2;22;19;17;48;2;196;113;74m hearth ${resetStyle}`;
export const root = path.resolve(import.meta.dirname, '..');
export const projects = {
  web: 'apps/web',
  delivery: 'workers/delivery',
  maintenance: 'workers/maintenance',
} as const;
export const webWorkerEntry =
  '.cloudflare/output/v1/workers/default/bundle/index.js';
export type Component = keyof typeof projects;
export const components = Object.keys(projects) as Component[];
