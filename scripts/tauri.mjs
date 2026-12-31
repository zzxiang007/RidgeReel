import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { withToolchainEnv } from './env.mjs'

const root = resolve(import.meta.dirname, '..')
const cli = resolve(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js')
const child = spawn(process.execPath, [cli, ...process.argv.slice(2)], {
  cwd: root,
  stdio: 'inherit',
  env: withToolchainEnv()
})
child.on('exit', (code) => process.exit(code ?? 1))
