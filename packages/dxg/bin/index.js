#!/usr/bin/env node

// Entry point for the unscoped `dxg` wrapper package
// This delegates execution to @dxgjs/cli main entry point
// which triggers CLI parsing at module load time
// eslint-env node
/* global console, process */

// A spawned bin is always a real execution, never a unit-test import:
// strip the Vitest marker a parent process (vitest workers, test tooling)
// may have leaked into this child's environment.
delete process.env.VITEST;

import("@dxgjs/cli").catch((err) => {
  console.error("Failed to start DXG CLI:", err.message);
  process.exit(1);
});