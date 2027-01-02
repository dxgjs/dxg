---
"@dxgjs/templates": patch
---

fix(templates): add cross-platform path traversal detection in compileFile

- Normalize backslashes to forward slashes before path resolution
- Check for path traversal before realpath (which fails on non-existent files)
- Add tests for Unix-style, Windows-style, and mixed separator traversal attempts
