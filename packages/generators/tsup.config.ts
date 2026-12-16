import { copy } from "esbuild-plugin-copy";

export default {
  entry: ["src/index.ts", "src/generators/auth/index.ts", "src/generators/database/index.ts"],
  splitting: false,
  sourcemap: true,
  clean: true,
  dts: true,
  format: ["esm"],
  external: ["@dxgjs/database-meta"],
  esbuildPlugins: [
    copy({
      assets: {
        from: ["./src/**/*.tmpl"],
        to: ["./"],
      },
      // Preserve directory structure so templates end up in dist/generators/auth/templates/
      // This matches tsup's expectations for clean: true
      flatten: false,
    }),
  ],
};
