import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { withToolchainEnv } from './env.mjs'

const args = process.argv.slice(2)
const child = spawn('cargo', args, {
  cwd: resolve(import.meta.dirname, '..', 'src-tauri'),
  stdio: 'inherit',
  env: withToolchainEnv()
})
child.on('exit', (code) => process.exit(code ?? 1))
