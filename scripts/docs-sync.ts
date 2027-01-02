#!/usr/bin/env tsx
/**
 * docs:sync - Synchronize generator documentation in README files.
 *
 * This script reads the generators registry from @dxgjs/generators and updates
 * marked sections in README.md and apps/cli/README.md.
 *
 * Usage:
 *   pnpm docs:sync           # Write changes in-place (idempotent)
 *   pnpm docs:sync --check   # Exit 1 if any diff or validation error (CI gate)
 *   pnpm docs:sync --dry-run # Print unified diff, no write
 */

import { generators } from '@dxgjs/generators';
import { writeFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import { dirname, join, resolve } from 'path';
import { createRequire } from 'module';
import { format } from 'prettier';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const require = createRequire(import.meta.url);

interface MarkerInfo {
  id: string;
  startLine: number;
  endLine: number;
  startCol: number;
  endCol: number;
}

interface FileMarkers {
  filePath: string;
  content: string;
  markers: Map<string, MarkerInfo[]>;
  eol: string;
}

interface ValidationError_ {
  type: string;
  message: string;
  filePath: string;
  markerId?: string;
}

const MARKER_START_PREFIX = '<!-- generators:start:';
const MARKER_END_PREFIX = '<!-- generators:end:';
const MARKER_SUFFIX = ' -->';

// Per-file expected markers - each file only validates against its own markers
const FILE_EXPECTED_MARKERS: Record<string, string[]> = {
  'README.md': ['readme-generators-table', 'readme-quickstart-commands'],
  'apps/cli/README.md': [
    'cli-readme-generators',
    'cli-readme-quickstart',
    'cli-readme-db-options',
    'cli-readme-auth-options',
  ],
};

function parseArgs(): { check: boolean; dryRun: boolean } {
  const args = process.argv.slice(2);
  return {
    check: args.includes('--check'),
    dryRun: args.includes('--dry-run'),
  };
}

function detectEol(content: string): string {
  if (content.includes('\r\n')) return '\r\n';
  return '\n';
}

function normalizeEol(content: string): string {
  return content.replace(/\r\n/g, '\n');
}

function parseMarkers(content: string): Map<string, MarkerInfo[]> {
  const markers = new Map<string, MarkerInfo[]>();
  // Normalize line endings to handle CRLF on Windows
  const normalizedContent = normalizeEol(content);
  const lines = normalizedContent.split('\n');

  // Escape special regex characters in prefix/suffix
  const escapedStartPrefix = MARKER_START_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const escapedSuffix = MARKER_SUFFIX.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Allow leading whitespace before marker
  const startRegex = new RegExp(`^\\s*${escapedStartPrefix}(.+?)${escapedSuffix}$`);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const startMatch = line.match(startRegex);
    if (startMatch) {
      const id = startMatch[1];
      const endPrefix = `${MARKER_END_PREFIX}${id}${MARKER_SUFFIX}`;
      let endLine = -1;
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j].includes(endPrefix)) {
          endLine = j;
          break;
        }
      }
      // Don't throw on unclosed - let validation handle it
      const marker: MarkerInfo = {
        id,
        startLine: i,
        endLine,
        startCol: line.indexOf(MARKER_START_PREFIX),
        endCol: endLine >= 0 ? lines[endLine].indexOf(endPrefix) + endPrefix.length : -1,
      };
      if (!markers.has(id)) markers.set(id, []);
      markers.get(id)!.push(marker);
    }
  }

  return markers;
}

function validateMarkers(
  filePath: string,
  markers: Map<string, MarkerInfo[]>,
  content: string
): ValidationError_[] {
  const errors: ValidationError_[] = [];
  // Normalize line endings to handle CRLF on Windows
  const normalizedContent = normalizeEol(content);
  const lines = normalizedContent.split('\n');

  // Get expected markers for this specific file
  // Use relative path from ROOT to match FILE_EXPECTED_MARKERS keys
  // Normalize path separators to forward slash for cross-platform matching
  const relativePath = filePath
    .replace(ROOT + '/', '')
    .replace(ROOT + '\\', '')
    .replace(/\\/g, '/');
  const expectedMarkers = FILE_EXPECTED_MARKERS[relativePath] || [];

  // Check for duplicate markers
  for (const [id, markerList] of markers) {
    if (markerList.length > 1) {
      errors.push({
        type: 'duplicate-marker',
        message: `Duplicate marker ID "${id}" at lines ${markerList.map(m => m.startLine + 1).join(', ')}`,
        filePath,
        markerId: id,
      });
    }
  }

  // Check for mismatched IDs (start/end) and unclosed markers
  for (const [id, markerList] of markers) {
    for (const info of markerList) {
      if (info.endLine === -1) {
        errors.push({
          type: 'unclosed-marker',
          message: `Unclosed marker: ${id} (start at line ${info.startLine + 1})`,
          filePath,
          markerId: id,
        });
        continue;
      }
      const endLineContent = lines[info.endLine];
      const expectedEnd = `${MARKER_END_PREFIX}${id}${MARKER_SUFFIX}`;
      if (!endLineContent.includes(expectedEnd)) {
        errors.push({
          type: 'mismatched-marker',
          message: `Mismatched end marker for "${id}" at line ${info.endLine + 1}`,
          filePath,
          markerId: id,
        });
      }
    }
  }

  // Check for unknown markers (in file but not in expected set for this file)
  for (const id of markers.keys()) {
    if (!expectedMarkers.includes(id)) {
      errors.push({
        type: 'unknown-marker',
        message: `Unknown marker ID "${id}" in file (not in expected set for this file)`,
        filePath,
        markerId: id,
      });
    }
  }

  // Check for missing expected markers (only those expected for this file)
  for (const expectedId of expectedMarkers) {
    if (!markers.has(expectedId)) {
      errors.push({
        type: 'missing-expected-marker',
        message: `Expected marker "${expectedId}" not found in file`,
        filePath,
        markerId: expectedId,
      });
    }
  }

  return errors;
}

function readFileWithMarkers(filePath: string): FileMarkers {
  const content = require('fs').readFileSync(filePath, 'utf8');
  const eol = detectEol(content);
  const markers = parseMarkers(content);
  return { filePath, content, markers, eol };
}

function replaceMarkerContent(
  content: string,
  markers: Map<string, MarkerInfo[]>,
  newContent: Map<string, string>
): string {
  const lines = content.split('\n');
  // Flatten all markers and sort by startLine descending (bottom-up replacement)
  const allMarkers: MarkerInfo[] = [];
  for (const markerList of markers.values()) {
    allMarkers.push(...markerList);
  }
  const sortedMarkers = allMarkers.sort((a, b) => b.startLine - a.startLine);

  for (const marker of sortedMarkers) {
    const replacement = newContent.get(marker.id);
    if (!replacement) continue;

    // Replace lines between startLine+1 and endLine-1 (exclusive)
    const start = marker.startLine + 1;
    const end = marker.endLine;
    const replacementLines = replacement.split('\n');

    lines.splice(start, end - start, ...replacementLines);
  }

  return lines.join('\n');
}

// ============================================================================
// RENDERERS
// ============================================================================

function renderGeneratorsTable(): string {
  const rows = generators.map(g => {
    const name = `**${g.name.charAt(0).toUpperCase() + g.name.slice(1)}**`;
    const command = `\`dxg add ${g.command}\``;
    const description = g.description;
    return `| ${name} | ${command} | ${description} |`;
  });
  const header = '| Generator | Command | Description |';
  const separator = '|-----------|---------|-------------|';
  return [header, separator, ...rows].join('\n');
}

function renderQuickstartCommands(): string {
  const commands = generators.map(g => {
    if (g.command === 'db') {
      return `# Add database (SQLite - zero config)\nnpx @dxgjs/cli add ${g.command} --provider sqlite`;
    }
    if (g.command === 'auth') {
      return `# Add authentication (Better Auth + React Email)\nnpx @dxgjs/cli add ${g.command}`;
    }
    return `# Add ${g.name}\nnpx @dxgjs/cli add ${g.command}`;
  });
  return commands.join('\n\n');
}

function renderCliGeneratorsList(): string {
  return generators.map(g => `- \`${g.command}\` – ${g.description}`).join('\n');
}

function renderCliQuickstart(): string {
  const commands = generators.map(g => {
    if (g.command === 'db') {
      return `# Add SQLite (local file database, zero-config)\ndxg add ${g.command} --provider sqlite\n\n# Add PostgreSQL (requires running server)\ndxg add ${g.command} --provider postgresql --database-url "postgresql://user:password@localhost:5432/mydb" --non-interactive`;
    }
    if (g.command === 'auth') {
      return `# Add Better Auth with email/password (default)\ndxg add ${g.command}\n\n# Add Better Auth with social providers\ndxg add ${g.command} --social-providers github,google --non-interactive`;
    }
    return `dxg add ${g.command}`;
  });
  return commands.join('\n\n');
}

function renderOptionsForGenerator(command: string): string {
  const generator = generators.find(g => g.command === command);
  if (!generator) return '';

  const prompts = generator.prompts;
  const rows = prompts.map(p => {
    const flag = `--${p.name.replace(/([A-Z])/g, '-$1').toLowerCase()}`;
    let defaultStr = '';
    if (p.default !== undefined) {
      const def = typeof p.default === 'function' ? p.default() : p.default;
      defaultStr = ` (default: ${JSON.stringify(def)})`;
    }
    const help = p.helpDescription ?? p.message;
    return `| ${flag} | ${help}${defaultStr} |`;
  });

  const header = '| Option | Description |';
  const separator = '|--------|-------------|';
  return [header, separator, ...rows].join('\n');
}

async function main() {
  const { check, dryRun } = parseArgs();
  let hasValidationError = false;
  const allDiffs: string[] = [];

  // Files to process
  const files = [
    {
      path: join(ROOT, 'README.md'),
      markers: {
        'readme-generators-table': renderGeneratorsTable(),
        'readme-quickstart-commands': renderQuickstartCommands(),
      },
    },
    {
      path: join(ROOT, 'apps/cli/README.md'),
      markers: {
        'cli-readme-generators': renderCliGeneratorsList(),
        'cli-readme-quickstart': renderCliQuickstart(),
        'cli-readme-db-options': renderOptionsForGenerator('db'),
        'cli-readme-auth-options': renderOptionsForGenerator('auth'),
      },
    },
  ];

  for (const file of files) {
    const fileMarkers = readFileWithMarkers(file.path);
    const validationErrors = validateMarkers(file.path, fileMarkers.markers, fileMarkers.content);

    if (validationErrors.length > 0) {
      hasValidationError = true;
      for (const err of validationErrors) {
        console.error(`[ERROR] ${err.filePath}: ${err.message}`);
      }
      continue;
    }

    const newContent = replaceMarkerContent(
      fileMarkers.content,
      fileMarkers.markers,
      new Map(Object.entries(file.markers))
    );

    // Format the new content with prettier to ensure consistent formatting
    let formattedNewContent: string;
    try {
      formattedNewContent = await format(newContent, {
        parser: 'markdown',
        filepath: file.path,
      });
    } catch (err) {
      console.error(`[ERROR] Failed to format ${file.path} with prettier:`, err);
      formattedNewContent = newContent;
    }

    const normalizedOriginal = normalizeEol(fileMarkers.content);
    const normalizedNew = normalizeEol(formattedNewContent);

    if (normalizedOriginal !== normalizedNew) {
      // Generate unified diff
      const originalLines = normalizedOriginal.split('\n');
      const newLines = normalizedNew.split('\n');
      const diff = generateUnifiedDiff(file.path, originalLines, newLines);
      allDiffs.push(diff);

      if (!dryRun && !check) {
        // Write with original EOL
        await writeFile(file.path, formattedNewContent, 'utf8');
        console.log(`Updated ${file.path}`);
      }
    }
  }

  if (hasValidationError) {
    process.exit(1);
  }

  if (dryRun || check) {
    if (allDiffs.length > 0) {
      console.log(allDiffs.join('\n'));
      if (check) {
        console.error("\n[ERROR] Documentation is out of sync. Run 'pnpm docs:sync' to update.");
        process.exit(1);
      }
    } else {
      console.log('Documentation is in sync.');
    }
  }
}

function generateUnifiedDiff(
  filePath: string,
  originalLines: string[],
  newLines: string[]
): string {
  const relPath = filePath.replace(ROOT + '/', '');
  let diff = `diff --git a/${relPath} b/${relPath}\n`;
  diff += `--- a/${relPath}\n`;
  diff += `+++ b/${relPath}\n`;

  // Simple diff algorithm - find first and last difference
  let start = 0;
  while (
    start < originalLines.length &&
    start < newLines.length &&
    originalLines[start] === newLines[start]
  ) {
    start++;
  }

  let endOriginal = originalLines.length;
  let endNew = newLines.length;
  while (
    endOriginal > start &&
    endNew > start &&
    originalLines[endOriginal - 1] === newLines[endNew - 1]
  ) {
    endOriginal--;
    endNew--;
  }

  const context = 3;
  const hunkStart = Math.max(0, start - context);
  const hunkEndOriginal = Math.min(originalLines.length, endOriginal + context);
  const hunkEndNew = Math.min(newLines.length, endNew + context);

  diff += `@@ -${hunkStart + 1},${hunkEndOriginal - hunkStart} +${hunkStart + 1},${hunkEndNew - hunkStart} @@\n`;

  for (let i = hunkStart; i < hunkEndOriginal; i++) {
    diff += `-${originalLines[i]}\n`;
  }
  for (let i = hunkStart; i < hunkEndNew; i++) {
    diff += `+${newLines[i]}\n`;
  }

  return diff;
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
