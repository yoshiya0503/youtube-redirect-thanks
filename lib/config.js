'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')

// 設定・トークン・ログの置き場。CLIとわんコメプラグインで共有する。
const HOME = process.env.YRT_HOME || path.join(os.homedir(), '.config', 'youtube-redirect-thanks')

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
