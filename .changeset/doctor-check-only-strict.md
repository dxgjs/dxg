---
"@dxgjs/doctor": minor
"@dxgjs/cli": minor
---

Update `dxg doctor` behavior for `--check-only` and `--category`:

## `--check-only` behavior change (BREAKING)
- **Before**: `--check-only` exited with code 1 on both errors AND warnings
- **After**: `--check-only` now exits with code 1 **only on errors** (warnings are ignored)
- **New `--strict` flag**: Use `--check-only --strict` to also exit with code 1 on warnings

Updated descriptions:
- `--check-only`: "Exit with code 1 if any check fails (for CI)"
- `--strict`: "With --check-only, also exit with code 1 on warnings"

## `--category` improvements
- Now accepts **case-insensitive** full names: `env`, `project`, `database`, `scripts`
- Now accepts **aliases** (displayed in output): `proj`, `db`, `scrpt`
- Mixed lists work: `--category env,proj,db,SCRPT`
- Invalid values show descriptive error listing all valid options with aliases

## Tests
- Added 23 new tests covering `--check-only`, `--strict`, `--category` with aliases, case-insensitivity, invalid values, and flag combinations
- Updated help text snapshots

## Documentation
- Updated `apps/cli/README.md` with new `--strict` option and updated `--check-only` behavior
- Updated `--category` description to mention aliases