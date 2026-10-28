#!/usr/bin/env node
// Resolve the build relative to this launcher, never the caller's working directory.
try {
  await import('../dist/src/server.js');
} catch (error) {
  console.error('Cannot start chromatic-docs-mcp. Run npm ci and npm run build in its checkout.');
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
