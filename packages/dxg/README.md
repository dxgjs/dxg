# dxg

Unscoped wrapper package for [`@dxgjs/cli`](https://www.npmjs.com/package/@dxgjs/cli).

## Overview

This package provides the `dxg` command without the `@dxgjs` scope. It delegates all functionality to `@dxgjs/cli`.

## Installation

```bash
# Using npx (recommended)
npx dxg@latest

# Or install globally
npm install -g dxg
```

## Usage

```bash
# Add Better Auth with React Email
dxg add auth

# Add Prisma ORM with database provider
dxg add db

# Diagnose project configuration
dxg doctor

# Show help
dxg --help
```

## Documentation

See the [@dxgjs/cli documentation](https://github.com/dxgjs/dxg/tree/main/apps/cli#readme) for full documentation, examples, and configuration options.

## License

MIT © [DXG Contributors](https://github.com/dxgjs/dxg/graphs/contributors)