'use strict'
const fs = require('fs')
const path = require('path')

// 鍵・設定・ログの置き場。プロジェクト直下の secrets/ にまとめる（gitの対象外）。
// わんコメへ配置したプラグインは別の場所で動くので、deploy.sh が書く home.txt で
// プロジェクト側の secrets/ を指す。CLIとプラグインが同じファイルを使う。
function resolveHome() {
  if (process.env.YRT_HOME) return process.env.YRT_HOME
  try {
    const pointed = fs.readFileSync(path.join(__dirname, '..', 'home.txt'), 'utf8').trim()
    if (pointed) return pointed
  } catch {}
  return path.join(__dirname, '..', 'secrets')
}
const HOME = resolveHome()

const FILES = {
  home: HOME,
  config: path.join(HOME, 'config.json'),
  clientSecret: path.join(HOME, 'client_secret.json'),
  token: path.join(HOME, 'token.json'),
  state: path.join(HOME, 'state.json'),
  redirectLog: path.join(HOME, 'redirects.jsonl'),
}

const DEFAULTS = {
  // {name} = リダイレクト元の名前, {url} = チャンネルURL
  message: '{name}さん {url} リダイレクトありがとうございます！',
  // URLを特定できなかったときの文面
  messageNoUrl: '{name}さん リダイレクトありがとうございます！',
  // true の間は投稿せずログに出すだけ
  dryRun: false,
  onecommePort: 11180,
}

function ensureHome() {
  fs.mkdirSync(HOME, { recursive: true, mode: 0o700 })
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (e) {
    if (e.code === 'ENOENT') return fallback
    throw new Error(`${file} を読めません: ${e.message}`)
  }
}

function writeJson(file, data, mode = 0o600) {
  ensureHome()
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode })
  fs.renameSync(tmp, file)
}

function loadConfig() {
  ensureHome()
  if (!fs.existsSync(FILES.config)) writeJson(FILES.config, DEFAULTS, 0o644)
  return { ...DEFAULTS, ...readJson(FILES.config, {}) }
}

function appendLine(file, obj) {
  ensureHome()
  fs.appendFileSync(file, JSON.stringify(obj) + '\n', { mode: 0o600 })
}

module.exports = { FILES, DEFAULTS, ensureHome, readJson, writeJson, loadConfig, appendLine }
