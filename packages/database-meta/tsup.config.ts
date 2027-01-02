import { copy } from 'esbuild-plugin-copy';

export default {
  entry: ['src/index.ts'],
  splitting: false,
  sourcemap: true,
  clean: true,
  dts: true,
  format: ['esm'],
  external: ['@dxgjs/errors', '@dxgjs/fs'],
  esbuildPlugins: [
    copy({
      assets: {
        from: ['../generators/src/generators/database/templates/*.tmpl'],
        to: ['./templates'],
      },
      flatten: true,
    }),
  ],
};
