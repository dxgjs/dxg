---
"@dxgjs/cli": patch
---

Fix `dxg --help` and subcommand help rendering to match Commander's native output:

- Remove all colors/ANSI escape sequences from help text (plain text only, respects NO_COLOR/FORCE_COLOR)
- Format Examples sections as two aligned columns (like Commands section), no `$ ` prefix, no `# ` comments
- Use plural "Examples:" consistently for all commands
- Align Links section as two columns (Repository, Issues, Discussions)
- Add blank line before each section (Options, Commands, Examples, Links) — fixed missing blank line before Links
- Capitalize Commander-provided descriptions via Commander APIs:
  - `-h, --help` → "Display help for command" (was "display help for command")
  - `-v, --version` → "Output the version number" (was "output the version number")
  - `help [command]` → "Display help for command" (was "display help for command")
- Change `--provider` description from `|` separators to `, ` for proper line wrapping in 80-column terminals
- Update snapshots to match new output format
- Add test verifying no ANSI escape sequences in any `--help` output (including with FORCE_COLOR=1)