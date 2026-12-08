'use strict'
const crypto = require('crypto')
const http = require('http')
const { execFile } = require('child_process')
const { FILES, readJson, writeJson } = require('./config')

// YouTube Data API（公式）での認証・投稿・チャンネル検索。

const SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl'
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const API = 'https://www.googleapis.com/youtube/v3'

function loadClient() {
  const json = readJson(FILES.clientSecret, null)
  const c = json && (json.installed || json.web)
  if (!c || !c.client_id) {
    throw new Error(`OAuthクライアントがありません。GCPで作成したJSONを ${FILES.clientSecret} に置いてください`)
  }
  return { id: c.client_id, secret: c.client_secret || '' }
}

async function tokenRequest(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(`トークン取得失敗: ${json.error || res.status} ${json.error_description || ''}`)
  return json
}

// ブラウザを開いて許可をもらい、リフレッシュトークンを保存する（初回だけ）。
function authorize({ open = true, log = console.log } = {}) {
  const client = loadClient()
  const verifier = crypto.randomBytes(48).toString('base64url')
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url')
  const state = crypto.randomBytes(16).toString('hex')

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1')
      if (url.pathname !== '/callback') {
        res.writeHead(404).end()
        return
      }
      const done = (code, html) => {
        res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8' }).end(html)
        server.close()
      }
      try {
        if (url.searchParams.get('state') !== state) throw new Error('stateが一致しません')
        if (url.searchParams.get('error')) throw new Error(`許可されませんでした: ${url.searchParams.get('error')}`)
        const tok = await tokenRequest({
          grant_type: 'authorization_code',
          code: url.searchParams.get('code'),
          client_id: client.id,
          client_secret: client.secret,
          redirect_uri: redirectUri,
          code_verifier: verifier,
        })
        if (!tok.refresh_token) throw new Error('リフレッシュトークンが返ってきませんでした')
        saveToken(tok)
        let channel = null
        try {
          channel = await whoami()
        } catch {}
        done(200, resultPage(true, channel ? channel.title : null))
        resolve()
      } catch (e) {
        done(400, resultPage(false, e.message))
        reject(e)
      }
    })
    let redirectUri
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      redirectUri = `http://127.0.0.1:${server.address().port}/callback`
      const url = `${AUTH_URL}?${new URLSearchParams({
        client_id: client.id,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: SCOPE,
        access_type: 'offline',
        prompt: 'consent',
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
      })}`
      log('ブラウザで配信チャンネルのアカウントを選んで許可してください:\n' + url)
      if (open) execFile('open', [url], () => {})
    })
  })
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

// 認証後にブラウザへ表示する完了/失敗ページ
function resultPage(ok, detail) {
  const title = ok ? '認証が完了しました' : '認証できませんでした'
  const lead = ok
    ? detail
      ? `<b>${esc(detail)}</b> として連携しました。`
      : 'YouTubeアカウントと連携しました。'
    : `理由: ${esc(detail)}`
  const next = ok
    ? 'このタブは閉じて大丈夫です。リダイレクトを受けると、このチャンネルの名前でお礼コメントが投稿されます。'
    : 'ターミナルで <code>node cli.js auth</code> をもう一度実行してください。'
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>${title} - redirect-thanks</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1c1e22;color:#f3f4f6;
    font-family:"Hiragino Sans","Noto Sans JP",system-ui,sans-serif}
  main{max-width:520px;margin:24px;padding:40px 44px;border-radius:24px;text-align:center;
    background:linear-gradient(135deg,#2a2d33,#3a3e46);border:1px solid rgba(255,255,255,.16);
    box-shadow:0 18px 60px rgba(0,0,0,.5)}
  .mark{width:72px;height:72px;margin:0 auto 20px;border-radius:50%;display:grid;place-items:center;
    font-size:38px;font-weight:700;color:#1c1e22;background:${ok ? '#7ee0c3' : '#ff9a9a'}}
  h1{font-size:26px;margin:0 0 14px} p{margin:0 0 12px;line-height:1.8;color:#c9ced6}
  p.lead{color:#f3f4f6;font-size:17px} code{background:rgba(255,255,255,.12);padding:2px 8px;border-radius:6px}
  small{display:block;margin-top:22px;color:#8b929c;letter-spacing:.2em}
</style></head><body><main>
  <div class="mark">${ok ? '✓' : '!'}</div>
  <h1>${title}</h1>
  <p class="lead">${lead}</p>
  <p>${next}</p>
  <small>REDIRECT-THANKS</small>
</main></body></html>`
}

function saveToken(tok, prev = {}) {
  writeJson(FILES.token, {
    refresh_token: tok.refresh_token || prev.refresh_token,
    access_token: tok.access_token,
    expires_at: Date.now() + (tok.expires_in || 3600) * 1000,
  })
}

async function accessToken() {
  const saved = readJson(FILES.token, null)
  if (!saved || !saved.refresh_token) throw new Error('未認証です。`node cli.js auth` を実行してください')
  if (saved.access_token && saved.expires_at - 60000 > Date.now()) return saved.access_token
  const client = loadClient()
  const tok = await tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: saved.refresh_token,
    client_id: client.id,
    client_secret: client.secret,
  })
  saveToken(tok, saved)
  return tok.access_token
}

async function api(method, path, { query = {}, body } = {}) {
  const token = await accessToken()
  const res = await fetch(`${API}${path}?${new URLSearchParams(query)}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) {
    const e = json.error || {}
    const reason = e.errors && e.errors[0] && e.errors[0].reason
    throw new Error(`YouTube API ${path} ${res.status}${reason ? ` (${reason})` : ''}: ${e.message || ''}`)
  }
  return json
}

async function whoami() {
  const r = await api('GET', '/channels', { query: { part: 'snippet', mine: 'true' } })
  const c = r.items && r.items[0]
  return c ? { id: c.id, title: c.snippet.title } : null
}

async function liveChatId(videoId) {
  // 自分の配信枠なら、枠の情報から直接引ける（作成直後や開始前でも取れる）
  try {
    const b = await api('GET', '/liveBroadcasts', { query: { part: 'snippet', id: videoId } })
    const id = b.items && b.items[0] && b.items[0].snippet.liveChatId
    if (id) return id
  } catch {}
  const r = await api('GET', '/videos', { query: { part: 'liveStreamingDetails', id: videoId } })
  const d = r.items && r.items[0] && r.items[0].liveStreamingDetails
  if (!d || !d.activeLiveChatId) throw new Error(`配信 ${videoId} に有効なチャットがありません`)
  return d.activeLiveChatId
}

async function postMessage(chatId, text) {
  return api('POST', '/liveChat/messages', {
    query: { part: 'snippet' },
    body: { snippet: { liveChatId: chatId, type: 'textMessageEvent', textMessageDetails: { messageText: text } } },
  })
}

const norm = (s) => String(s || '').normalize('NFKC').trim().toLowerCase()

// アイコンURLの「=s88-c-k…」より前（画像そのものを指す部分）
function photoKey(url) {
  if (!url) return null
  try {
    const u = new URL(url.startsWith('//') ? `https:${url}` : url)
    return u.pathname.split('=')[0] || null
  } catch {
    return null
  }
}

function channelUrl(id, customUrl) {
  if (customUrl && /^@[\w.-]+$/.test(customUrl)) return `https://www.youtube.com/${customUrl}`
  return `https://www.youtube.com/channel/${id}`
}

// バナーには名前とアイコンしか無いので、名前で検索して本人を特定する。
// 別人のURLを貼らないよう、アイコン一致 か 同名が1件だけ のときだけ採用する。
function pickChannel(items, name, photoUrl) {
  const key = photoKey(photoUrl)
  const cands = (items || []).map((it) => ({
    id: it.snippet.channelId,
    title: it.snippet.title,
    keys: Object.values(it.snippet.thumbnails || {}).map((t) => photoKey(t.url)),
  }))
  if (key) {
    const byPhoto = cands.find((c) => c.keys.includes(key))
    if (byPhoto) return { ...byPhoto, matchedBy: 'icon' }
  }
  const sameName = cands.filter((c) => norm(c.title) === norm(name))
  if (sameName.length === 1) return { ...sameName[0], matchedBy: 'name' }
  return null
}

async function findChannel(name, photoUrl) {
  if (!name) return null
  const r = await api('GET', '/search', { query: { part: 'snippet', type: 'channel', q: name, maxResults: '10' } })
  const hit = pickChannel(r.items, name, photoUrl)
  if (!hit) return null
  const c = await api('GET', '/channels', { query: { part: 'snippet', id: hit.id } })
  const customUrl = c.items && c.items[0] && c.items[0].snippet.customUrl
  return { id: hit.id, title: hit.title, matchedBy: hit.matchedBy, url: channelUrl(hit.id, customUrl) }
}

module.exports = { api, authorize, resultPage, whoami, liveChatId, postMessage, findChannel, pickChannel, photoKey, channelUrl }
