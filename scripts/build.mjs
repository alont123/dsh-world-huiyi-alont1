import { build } from 'esbuild'
await build({
  entryPoints: ['src/index.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  charset: 'utf8',
  outfile: 'dist/index.js',
  external: ['@deepseek-ai/*'],
})
