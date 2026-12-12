import { build } from 'esbuild'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// The shared dialogue tests are in TypeScript. Keep support for Node 22.0.
const folder = await mkdtemp(join(tmpdir(), 'huiyi-test-'))
try {
  const outfile = join(folder, 'dialogue.mjs')
  await build({
    entryPoints: ['tests/dialogue.test.ts'],
    platform: 'node',
    format: 'esm',
    bundle: true,
    outfile,
  })
  await import(pathToFileURL(outfile).href)
} finally {
  await rm(folder, { recursive: true, force: true })
}
