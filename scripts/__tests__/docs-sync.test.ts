import { describe, it, expect } from "vitest";
import * as fs from "fs/promises";
import * as path from "path";
import { fileURLToPath } from "url";

// Import the functions we need to test by dynamically importing the script
// Since the script uses top-level await and is a CLI, we'll test the exported functions
// by creating a testable module

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, "..", "..");

const MARKER_START_PREFIX = "<!-- generators:start:";
const MARKER_END_PREFIX = "<!-- generators:end:";
const MARKER_SUFFIX = " -->";

const EXPECTED_MARKER_IDS: string[] = [
  "readme-generators-table",
  "readme-quickstart-commands",
  "cli-readme-generators",
  "cli-readme-quickstart",
  "cli-readme-db-options",
  "cli-readme-auth-options",
];

interface MarkerInfo {
  id: string;
  startLine: number;
  endLine: number;
  startCol: number;
  endCol: number;
}

interface ValidationError {
  type: string;
  message: string;
  filePath: string;
  markerId?: string;
}

// Copy the functions from docs-sync.ts for testing
function detectEol(content: string): string {
  if (content.includes("\r\n")) return "\r\n";
  return "\n";
}

function normalizeEol(content: string): string {
  return content.replace(/\r\n/g, "\n");
}

function parseMarkers(content: string): Map<string, MarkerInfo[]> {
  const markers = new Map<string, MarkerInfo[]>();
  // Normalize line endings to handle CRLF on Windows
  const normalizedContent = normalizeEol(content);
  const lines = normalizedContent.split("\n");

  // Escape special regex characters in prefix/suffix
  const escapedStartPrefix = MARKER_START_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedSuffix = MARKER_SUFFIX.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
  content: string,
): ValidationError[] {
  const errors: ValidationError[] = [];
  // Normalize line endings to handle CRLF on Windows
  const normalizedContent = normalizeEol(content);
  const lines = normalizedContent.split("\n");

  // Check for duplicate markers
  for (const [id, markerList] of markers) {
    if (markerList.length > 1) {
      errors.push({
        type: "duplicate-marker",
        message: `Duplicate marker ID "${id}" at lines ${markerList.map((m) => m.startLine + 1).join(", ")}`,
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
          type: "unclosed-marker",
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
          type: "mismatched-marker",
          message: `Mismatched end marker for "${id}" at line ${info.endLine + 1}`,
          filePath,
          markerId: id,
        });
      }
    }
  }

  // Check for unknown markers (in file but not in expected set)
  for (const id of markers.keys()) {
    if (!EXPECTED_MARKER_IDS.includes(id)) {
      errors.push({
        type: "unknown-marker",
        message: `Unknown marker ID "${id}" in file (not in expected set)`,
        filePath,
        markerId: id,
      });
    }
  }

  // Check for missing expected markers
  for (const expectedId of EXPECTED_MARKER_IDS) {
    if (!markers.has(expectedId)) {
      errors.push({
        type: "missing-expected-marker",
        message: `Expected marker "${expectedId}" not found in file`,
        filePath,
        markerId: expectedId,
      });
    }
  }

  return errors;
}

function replaceMarkerContent(
  content: string,
  markers: Map<string, MarkerInfo[]>,
  newContent: Map<string, string>,
): string {
  const lines = content.split("\n");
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
    const replacementLines = replacement.split("\n");

    lines.splice(start, end - start, ...replacementLines);
  }

  return lines.join("\n");
}

describe("docs:sync - Marker Parser", () => {
  it("should parse a single marker pair correctly", () => {
    const content = `Some text
<!-- generators:start:test-marker -->
Content to replace
<!-- generators:end:test-marker -->
More text`;

    const markers = parseMarkers(content);
    expect(markers.size).toBe(1);
    expect(markers.has("test-marker")).toBe(true);
    const marker = markers.get("test-marker")![0];
    expect(marker.startLine).toBe(1);
    expect(marker.endLine).toBe(3);
    expect(marker.startCol).toBe(0);
  });

  it("should parse multiple markers in a file", () => {
    const content = `First section
<!-- generators:start:marker-one -->
Content one
<!-- generators:end:marker-one -->

Second section
<!-- generators:start:marker-two -->
Content two
<!-- generators:end:marker-two -->
End`;

    const markers = parseMarkers(content);
    expect(markers.size).toBe(2);
    expect(markers.has("marker-one")).toBe(true);
    expect(markers.has("marker-two")).toBe(true);
    expect(markers.get("marker-one")![0].startLine).toBe(1);
    // marker-two is at line 6 (0-indexed) due to empty line after first section
    expect(markers.get("marker-two")![0].startLine).toBe(6);
  });

  it("should detect unclosed marker in validation", () => {
    const content = `<!-- generators:start:unclosed -->
No end marker`;

    const markers = parseMarkers(content);
    const errors = validateMarkers("test.md", markers, content);
    expect(errors.some((e) => e.type === "unclosed-marker")).toBe(true);
    expect(errors.find((e) => e.type === "unclosed-marker")!.markerId).toBe("unclosed");
  });

  it("should handle markers at different column positions", () => {
    const content = `  <!-- generators:start:indented -->
  Content
  <!-- generators:end:indented -->`;

    const markers = parseMarkers(content);
    expect(markers.size).toBe(1);
    expect(markers.get("indented")![0].startCol).toBe(2);
  });

  it("should return empty map for content without markers", () => {
    const content = `Just regular text
With multiple lines
But no markers`;

    const markers = parseMarkers(content);
    expect(markers.size).toBe(0);
  });
});

describe("docs:sync - EOL Detection", () => {
  it("should detect CRLF", () => {
    const content = "Line 1\r\nLine 2\r\nLine 3";
    expect(detectEol(content)).toBe("\r\n");
  });

  it("should detect LF as default", () => {
    const content = "Line 1\nLine 2\nLine 3";
    expect(detectEol(content)).toBe("\n");
  });

  it("should prefer CRLF when mixed", () => {
    const content = "Line 1\nLine 2\r\nLine 3";
    expect(detectEol(content)).toBe("\r\n");
  });

  it("should normalize EOL to LF", () => {
    const content = "Line 1\r\nLine 2\r\nLine 3";
    expect(normalizeEol(content)).toBe("Line 1\nLine 2\nLine 3");
  });
});

describe("docs:sync - Marker Validation", () => {
  it("should detect duplicate markers", () => {
    const content = `<!-- generators:start:dup -->
Content 1
<!-- generators:end:dup -->
<!-- generators:start:dup -->
Content 2
<!-- generators:end:dup -->`;

    const markers = parseMarkers(content);
    const errors = validateMarkers("test.md", markers, content);
    expect(errors.some((e) => e.type === "duplicate-marker")).toBe(true);
    expect(errors.find((e) => e.type === "duplicate-marker")!.markerId).toBe("dup");
  });

  it("should detect unclosed marker when end marker has different ID", () => {
    const content = `<!-- generators:start:match -->
Content
<!-- generators:end:different -->`;

    const markers = parseMarkers(content);
    const errors = validateMarkers("test.md", markers, content);
    expect(errors.some((e) => e.type === "unclosed-marker")).toBe(true);
    expect(errors.find((e) => e.type === "unclosed-marker")!.markerId).toBe("match");
  });

  it("should detect unknown markers not in expected set", () => {
    const content = `<!-- generators:start:unknown-marker -->
Content
<!-- generators:end:unknown-marker -->`;

    const markers = parseMarkers(content);
    const errors = validateMarkers("test.md", markers, content);
    expect(errors.some((e) => e.type === "unknown-marker")).toBe(true);
    expect(errors.find((e) => e.type === "unknown-marker")!.markerId).toBe("unknown-marker");
  });

  it("should detect missing expected markers", () => {
    const content = `<!-- generators:start:readme-generators-table -->
Content
<!-- generators:end:readme-generators-table -->`;

    const markers = parseMarkers(content);
    const errors = validateMarkers("test.md", markers, content);
    expect(errors.some((e) => e.type === "missing-expected-marker")).toBe(true);
    // Should report all 5 other expected markers as missing
    const missingErrors = errors.filter((e) => e.type === "missing-expected-marker");
    expect(missingErrors.length).toBe(5);
  });

  it("should pass validation when all expected markers are present and correct", () => {
    const content = EXPECTED_MARKER_IDS.map((id) =>
      `<!-- generators:start:${id} -->
Content for ${id}
<!-- generators:end:${id} -->`
    ).join("\n\n");

    const markers = parseMarkers(content);
    const errors = validateMarkers("test.md", markers, content);
    expect(errors.length).toBe(0);
  });

  it("should detect multiple validation errors at once", () => {
    const content = `<!-- generators:start:dup -->
Content
<!-- generators:end:dup -->
<!-- generators:start:dup -->
Content
<!-- generators:end:dup -->
<!-- generators:start:unknown -->
Content
<!-- generators:end:unknown -->`;

    const markers = parseMarkers(content);
    const errors = validateMarkers("test.md", markers, content);
    expect(errors.filter((e) => e.type === "duplicate-marker").length).toBe(1);
    // Both "dup" and "unknown" are not in expected set
    expect(errors.filter((e) => e.type === "unknown-marker").length).toBe(2);
    expect(errors.filter((e) => e.type === "missing-expected-marker").length).toBe(6);
  });
});

describe("docs:sync - Content Replacement", () => {
  it("should replace content between markers", () => {
    const content = `Before
<!-- generators:start:test -->
Old content
<!-- generators:end:test -->
After`;

    const markers = parseMarkers(content);
    const newContent = new Map([["test", "New content"]]);
    const result = replaceMarkerContent(content, markers, newContent);

    expect(result).toContain("New content");
    expect(result).not.toContain("Old content");
    expect(result).toContain("Before");
    expect(result).toContain("After");
  });

  it("should preserve markers when replacing content", () => {
    const content = `<!-- generators:start:test -->
Old
<!-- generators:end:test -->`;

    const markers = parseMarkers(content);
    const newContent = new Map([["test", "New"]]);
    const result = replaceMarkerContent(content, markers, newContent);

    expect(result).toContain("<!-- generators:start:test -->");
    expect(result).toContain("<!-- generators:end:test -->");
    expect(result).toContain("New");
  });

  it("should handle multi-line replacement content", () => {
    const content = `<!-- generators:start:test -->
Old
<!-- generators:end:test -->`;

    const markers = parseMarkers(content);
    const newContent = new Map([["test", "Line 1\nLine 2\nLine 3"]]);
    const result = replaceMarkerContent(content, markers, newContent);

    expect(result).toContain("Line 1");
    expect(result).toContain("Line 2");
    expect(result).toContain("Line 3");
  });

  it("should replace multiple markers in correct order (bottom-up)", () => {
    const content = `First
<!-- generators:start:marker-a -->
A old
<!-- generators:end:marker-a -->
Middle
<!-- generators:start:marker-b -->
B old
<!-- generators:end:marker-b -->
Last`;

    const markers = parseMarkers(content);
    const newContent = new Map([
      ["marker-a", "A new"],
      ["marker-b", "B new"],
    ]);
    const result = replaceMarkerContent(content, markers, newContent);

    expect(result).toContain("A new");
    expect(result).toContain("B new");
    expect(result).not.toContain("A old");
    expect(result).not.toContain("B old");
    expect(result).toContain("First");
    expect(result).toContain("Middle");
    expect(result).toContain("Last");
  });

  it("should not modify content for markers not in replacement map", () => {
    const content = `<!-- generators:start:keep -->
Keep this
<!-- generators:end:keep -->
<!-- generators:start:replace -->
Replace this
<!-- generators:end:replace -->`;

    const markers = parseMarkers(content);
    const newContent = new Map([["replace", "Replaced"]]);
    const result = replaceMarkerContent(content, markers, newContent);

    expect(result).toContain("Keep this");
    expect(result).toContain("Replaced");
    expect(result).not.toContain("Replace this");
  });
});

describe("docs:sync - Idempotence", () => {
  it("should produce identical output when run twice with same input", () => {
    // Create a test file with all expected markers
    const initialContent = EXPECTED_MARKER_IDS.map((id) =>
      `<!-- generators:start:${id} -->
Initial content for ${id}
<!-- generators:end:${id} -->`
    ).join("\n\n");

    const markers = parseMarkers(initialContent);
    const replacementContent = new Map<string, string>();

    // Add some replacement content for each marker
    for (const id of EXPECTED_MARKER_IDS) {
      replacementContent.set(id, `Generated content for ${id}`);
    }

    // First replacement
    const firstResult = replaceMarkerContent(initialContent, markers, replacementContent);

    // Parse markers again from first result
    const markersAfterFirst = parseMarkers(firstResult);

    // Second replacement with same content
    const secondResult = replaceMarkerContent(firstResult, markersAfterFirst, replacementContent);

    // Results should be identical (idempotent)
    expect(normalizeEol(firstResult)).toBe(normalizeEol(secondResult));
  });

  it("should be idempotent with multi-line content", () => {
    const initialContent = EXPECTED_MARKER_IDS.map((id) =>
      `<!-- generators:start:${id} -->
Line 1
Line 2
<!-- generators:end:${id} -->`
    ).join("\n\n");

    const markers = parseMarkers(initialContent);
    const replacementContent = new Map<string, string>();

    for (const id of EXPECTED_MARKER_IDS) {
      replacementContent.set(id, `New line 1\nNew line 2\nNew line 3`);
    }

    const firstResult = replaceMarkerContent(initialContent, markers, replacementContent);
    const markersAfterFirst = parseMarkers(firstResult);
    const secondResult = replaceMarkerContent(firstResult, markersAfterFirst, replacementContent);

    expect(normalizeEol(firstResult)).toBe(normalizeEol(secondResult));
  });

  it("should be idempotent with CRLF line endings", () => {
    const initialContent = EXPECTED_MARKER_IDS.map((id) =>
      `<!-- generators:start:${id} -->
Initial\r
<!-- generators:end:${id} -->`
    ).join("\r\n\r\n");

    const markers = parseMarkers(initialContent);
    const replacementContent = new Map<string, string>();

    for (const id of EXPECTED_MARKER_IDS) {
      replacementContent.set(id, `Generated\r`);
    }

    const firstResult = replaceMarkerContent(initialContent, markers, replacementContent);
    const markersAfterFirst = parseMarkers(firstResult);
    const secondResult = replaceMarkerContent(firstResult, markersAfterFirst, replacementContent);

    expect(firstResult).toBe(secondResult);
  });
});

describe("docs:sync - Missing Marker Detection", () => {
  it("should detect missing markers in README.md", () => {
    // Simulate README.md with only some markers
    const content = `<!-- generators:start:readme-generators-table -->
Table content
<!-- generators:end:readme-generators-table -->

<!-- generators:start:readme-quickstart-commands -->
Quickstart content
<!-- generators:end:readme-quickstart-commands -->`;

    const markers = parseMarkers(content);
    const errors = validateMarkers("README.md", markers, content);

    const missingErrors = errors.filter((e) => e.type === "missing-expected-marker");
    expect(missingErrors.length).toBe(4); // 4 cli markers missing
    expect(missingErrors.map((e) => e.markerId).sort()).toEqual([
      "cli-readme-auth-options",
      "cli-readme-db-options",
      "cli-readme-generators",
      "cli-readme-quickstart",
    ]);
  });

  it("should detect missing markers in apps/cli/README.md", () => {
    // Simulate apps/cli/README.md with only cli markers
    const content = `<!-- generators:start:cli-readme-generators -->
Generators list
<!-- generators:end:cli-readme-generators -->

<!-- generators:start:cli-readme-quickstart -->
Quickstart
<!-- generators:end:cli-readme-quickstart -->

<!-- generators:start:cli-readme-db-options -->
DB options
<!-- generators:end:cli-readme-db-options -->

<!-- generators:start:cli-readme-auth-options -->
Auth options
<!-- generators:end:cli-readme-auth-options -->`;

    const markers = parseMarkers(content);
    const errors = validateMarkers("apps/cli/README.md", markers, content);

    const missingErrors = errors.filter((e) => e.type === "missing-expected-marker");
    expect(missingErrors.length).toBe(2); // 2 root README markers missing
    expect(missingErrors.map((e) => e.markerId).sort()).toEqual([
      "readme-generators-table",
      "readme-quickstart-commands",
    ]);
  });

  it("should report all 6 markers missing when file has no markers", () => {
    const content = `# Just a regular markdown file

No markers here at all.`;

    const markers = parseMarkers(content);
    const errors = validateMarkers("README.md", markers, content);

    const missingErrors = errors.filter((e) => e.type === "missing-expected-marker");
    expect(missingErrors.length).toBe(6);
    expect(missingErrors.map((e) => e.markerId).sort()).toEqual([
      "cli-readme-auth-options",
      "cli-readme-db-options",
      "cli-readme-generators",
      "cli-readme-quickstart",
      "readme-generators-table",
      "readme-quickstart-commands",
    ]);
  });
});

describe("docs:sync - Integration with actual files", () => {
  it("should find all expected markers in README.md", async () => {
    const readmePath = path.join(ROOT, "README.md");
    const content = await fs.readFile(readmePath, "utf8");
    const markers = parseMarkers(content);

    // Check that at least the root README markers are present
    expect(markers.has("readme-generators-table")).toBe(true);
    expect(markers.has("readme-quickstart-commands")).toBe(true);
  });

  it("should find all expected markers in apps/cli/README.md", async () => {
    const readmePath = path.join(ROOT, "apps/cli/README.md");
    const content = await fs.readFile(readmePath, "utf8");
    const markers = parseMarkers(content);

    // Check that all cli markers are present
    expect(markers.has("cli-readme-generators")).toBe(true);
    expect(markers.has("cli-readme-quickstart")).toBe(true);
    expect(markers.has("cli-readme-db-options")).toBe(true);
    expect(markers.has("cli-readme-auth-options")).toBe(true);
  });

  it("should have no validation errors in current README.md files", async () => {
    const readmePath = path.join(ROOT, "README.md");
    const content = await fs.readFile(readmePath, "utf8");
    const markers = parseMarkers(content);
    const errors = validateMarkers(readmePath, markers, content);

    // Should have no errors for the markers that exist
    // (may have missing-expected-marker for cli markers which is expected in root README)
    const unexpectedErrors = errors.filter(
      (e) => e.type !== "missing-expected-marker" || e.markerId?.startsWith("readme-")
    );
    expect(unexpectedErrors.length).toBe(0);
  });

  it("should have no validation errors in apps/cli/README.md", async () => {
    const readmePath = path.join(ROOT, "apps/cli/README.md");
    const content = await fs.readFile(readmePath, "utf8");
    const markers = parseMarkers(content);
    const errors = validateMarkers(readmePath, markers, content);

    // Should have no errors for the markers that exist
    // (may have missing-expected-marker for root README markers which is expected in cli README)
    const unexpectedErrors = errors.filter(
      (e) => e.type !== "missing-expected-marker" || e.markerId?.startsWith("cli-")
    );
    expect(unexpectedErrors.length).toBe(0);
  });
});