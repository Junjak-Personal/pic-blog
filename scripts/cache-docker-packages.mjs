// The legacy Docker builder cannot mount a registry credential as a build secret.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const { dependencies } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const packages = Object.entries(dependencies)
  .filter(([name]) => name.startsWith('@junjak-personal/'))
  .map(([name, version]) => name + '@' + version)

execFileSync('pnpm', ['store', 'add', '--store-dir', '.docker-pnpm-store', ...packages], {
  cwd: root,
  // pnpm also reads registry metadata when verifying a frozen lockfile.
  env: { ...process.env, PNPM_CONFIG_CACHE_DIR: fileURLToPath(new URL('../.docker-pnpm-store/registry-cache', import.meta.url)) },
  stdio: 'inherit',
})
