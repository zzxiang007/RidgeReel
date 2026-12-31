import { existsSync } from 'node:fs'

/** 注入本机 Rust / MinGW 工具链环境（与 GitGUI 构建环境保持一致） */
export function withToolchainEnv(base = process.env) {
  const env = { ...base }
  // Windows 环境变量键大小写不敏感，展开后需沿用原有 PATH 键名，否则会覆盖整条系统 PATH
  const pathKey = Object.keys(env).find((k) => k.toLowerCase() === 'path') ?? 'PATH'
  const prefix = ['D:\\msys\\mingw64\\bin', 'D:\\rust\\cargo\\bin'].filter((p) => existsSync(p))
  env[pathKey] = [...prefix, env[pathKey]].filter(Boolean).join(';')
  if (existsSync('D:\\rust\\cargo')) env.CARGO_HOME ||= 'D:\\rust\\cargo'
  if (existsSync('D:\\rust\\rustup')) env.RUSTUP_HOME ||= 'D:\\rust\\rustup'
  return env
}
