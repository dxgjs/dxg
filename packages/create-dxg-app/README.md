## create-dxg-app

> **⚠️ Under Development** — This package is currently being prepared for its first release.

Project scaffolding for DXG: Next.js + Database + Auth in one command.

### Installation

```bash
# Not yet published — coming soon
# pnpm create dxg-app my-app
# npm create dxg-app@latest my-app
# npx create-dxg-app my-app
```

### What it will do

`create-dxg-app` will scaffold a complete Next.js App Router project with:

- **Database**: Prisma ORM with your choice of provider (PostgreSQL, SQLite, MySQL, etc.)
- **Authentication**: Better Auth with React Email templates
- **Developer Experience**: ESLint, Prettier, TypeScript, Tailwind CSS pre-configured
- **Quality Gates**: `dxg doctor` for project health checks

### Current Status

- Package reserved on npm as `create-dxg-app@0.0.0`
- OIDC trusted publishing validation in progress
- Full implementation planned in `docs/plans/CREATE_DXG_APP_PLAN.md`

### Related

- [DXG Monorepo](https://github.com/dxgjs/dxg)
- [DXG CLI](https://github.com/dxgjs/dxg/tree/main/apps/cli) — `dxg add db`, `dxg add auth`, `dxg doctor`

### License

MIT © [DXG Contributors](https://github.com/dxgjs/dxg/graphs/contributors)
