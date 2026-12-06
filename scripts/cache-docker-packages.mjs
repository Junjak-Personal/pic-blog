// The legacy Docker builder cannot mount a registry credential as a build secret.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const { dependencies } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const packages = Object.entries(dependencies)
  .filter(([name]) => name.startsWith('@junjak-personal/'))
  .map(([name, version]) => name + '@' + version)

const options = { cwd: root, stdio: 'inherit' }
const inputs = ['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']
const snapshot = mkdtempSync(join(tmpdir(), 'picblog-lock-'))
try {
  const checksums = inputs.map(name => {
    const content = readFileSync(join(root, name))
    writeFileSync(join(snapshot, name), content)
    return createHash('sha256').update(content).digest('hex') + '  ' + name
  })
  symlinkSync(join(root, '.npmrc'), join(snapshot, '.npmrc'))
  // Verify in a fresh workspace so a prior node_modules cannot short-circuit the check.
  execFileSync('pnpm', ['install', '--lockfile-only', '--frozen-lockfile', '--ignore-scripts', '--no-trust-lockfile'], {
    cwd: snapshot,
    stdio: 'inherit',
    env: { ...process.env, PNPM_CONFIG_CACHE_DIR: join(snapshot, 'metadata') },
  })
  execFileSync('pnpm', ['store', 'add', '--store-dir', '.docker-pnpm-store', ...packages], options)
  writeFileSync(join(root, '.docker-pnpm-store/verified-inputs.sha256'), checksums.join('\n') + '\n')
} finally {
  rmSync(snapshot, { recursive: true, force: true })
}
