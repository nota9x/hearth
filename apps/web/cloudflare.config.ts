import { readFileSync } from 'node:fs';

import ts from 'typescript';
import type { Unstable_Config } from 'wrangler';

// Use the same local resources and session-specific ports as the other Workers.
const path = process.env.HEARTH_LOCAL_CONFIG ?? 'wrangler.jsonc';
const parsed = ts.parseConfigFileTextToJson(path, readFileSync(path, 'utf8'));
if (parsed.error) throw new Error(`Invalid JSONC in ${path}`);
const config = parsed.config as Unstable_Config;
const [database] = config.d1_databases;
const [bucket] = config.r2_buckets;
const [maintenance] = config.durable_objects.bindings;

export default {
  worker: {
    name: config.name,
    compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags,
    env: {
      ...(process.env.TURNSTILE_SECRET_KEY && {
        TURNSTILE_SECRET_KEY: { type: 'secret' },
      }),
      ...Object.fromEntries(
        Object.entries(config.vars).map(([name, value]) => [
          name,
          { type: 'text', value },
        ]),
      ),
      DB: {
        type: 'd1',
        id: database.database_id,
        name: database.database_name,
      },
      BUCKET: { type: 'r2', name: bucket.bucket_name },
      MAINTENANCE: {
        type: 'durable-object',
        worker: maintenance.script_name,
        exportName: maintenance.class_name,
      },
      ...Object.fromEntries(
        config.ratelimits.map(({ name, namespace_id, simple }) => [
          name,
          { type: 'rate-limit', namespace: namespace_id, simple },
        ]),
      ),
    },
  },
};
