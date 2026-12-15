import fs from 'node:fs';

// Multiple plugin instances can share one SQLite directory. One teardown per
// test makes closing every handle before removing any directory deterministic.
const resources = new WeakMap();

export function stageCleanup(t) {
  if (resources.has(t)) return resources.get(t);
  const plugins = new Set();
  const databases = new Set();
  const directories = new Set();
  const cleanup = {
    directory(dir) { directories.add(dir); },
    plugin(api) {
      plugins.add(api);
      if (api._ownsDir) directories.add(api._dir);
    },
    database(db) { databases.add(db); return db; },
    async stop(api) {
      if (!plugins.has(api)) return;
      await api._hooks.get('gateway_stop')?.[0]?.handler?.();
      plugins.delete(api);
    },
  };
  resources.set(t, cleanup);
  t.after(async () => {
    const errors = [];
    for (const db of databases) {
      try { if (db.isOpen) db.close(); } catch (error) { errors.push(error); }
    }
    for (const api of [...plugins].reverse()) {
      try { await cleanup.stop(api); } catch (error) { errors.push(error); }
    }
    for (const dir of directories) {
      try {
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, 'ECHO test cleanup failed');
  });
  return cleanup;
}
