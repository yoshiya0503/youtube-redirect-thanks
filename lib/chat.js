'use strict'
const { EventEmitter } = require('events')

// ログインなしでYouTubeライブチャットを読むだけの監視。
// 公式のData APIにはリダイレクト通知が無いので、チャット画面と同じ内部APIを読む。

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function parseVideoId(input) {
  if (!input) return null
  const s = String(input).trim()
  if (/^[\w-]{11}$/.test(s)) return s
  let u
  try {
    u = new URL(s)
  } catch {
    return null
  }
  const host = u.hostname.replace(/^(www|m)\./, '')
  if (host === 'youtu.be') return pick(u.pathname.slice(1))
  if (host !== 'youtube.com') return null
  if (u.pathname === '/watch' || u.pathname === '/live_chat') return pick(u.searchParams.get('v'))
  const m = u.pathname.match(/^\/(?:live|embed|shorts)\/([\w-]{11})/)
  return m ? m[1] : null
}

function pick(id) {
  return id && /^[\w-]{11}$/.test(id) ? id : null
}

function continuationOf(list) {
  for (const c of list || []) {
    const d = c.invalidationContinuationData || c.timedContinuationData || c.reloadContinuationData
    if (d && d.continuation) return { token: d.continuation, timeoutMs: d.timeoutMs }
  }
  return null
}

function extractJson(html, marker) {
  const at = html.indexOf(marker)
  if (at < 0) return null
  const start = html.indexOf('{', at)
  if (start < 0) return null
  let depth = 0
  let inStr = false
  let esc = false
  for (let i = start; i < html.length; i++) {
    const ch = html[i]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
    } else if (ch === '"') inStr = true
    else if (ch === '{') depth++
    else if (ch === '}' && --depth === 0) return JSON.parse(html.slice(start, i + 1))
  }
  return null
}

async function fetchInitial(videoId) {
  const res = await fetch(`https://www.youtube.com/live_chat?v=${videoId}&hl=en`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'en' },
  })
  if (!res.ok) throw new Error(`live_chat HTTP ${res.status}`)
  const html = await res.text()
  const key = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1]
  const clientVersion = (html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/) || [])[1]
  const data = extractJson(html, 'ytInitialData')
  if (!key || !clientVersion || !data) throw new Error('チャットページを解析できません')
  const chat = data.contents && data.contents.liveChatRenderer
  if (!chat) {
    const msg = data.contents && data.contents.messageRenderer
    const why = msg && msg.text && (msg.text.runs || []).map((r) => r.text).join('')
    const err = new Error(why || 'チャットがありません')
    err.noChat = true
    throw err
  }
  return { key, clientVersion, actions: chat.actions || [], continuation: continuationOf(chat.continuations) }
}

async function fetchNext(session, token) {
  const res = await fetch(
    `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${session.key}&prettyPrint=false`,
    {
      method: 'POST',
      headers: { 'User-Agent': UA, 'Content-Type': 'application/json', 'Accept-Language': 'en' },
      body: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: session.clientVersion, hl: 'en', gl: 'JP' } },
        continuation: token,
      }),
    },
  )
  if (!res.ok) throw new Error(`get_live_chat HTTP ${res.status}`)
  const json = await res.json()
  const cont = json.continuationContents && json.continuationContents.liveChatContinuation
  if (!cont) return { ended: true, actions: [], continuation: null }
  return { ended: false, actions: cont.actions || [], continuation: continuationOf(cont.continuations) }
}

// イベント: 'actions'(actions[]), 'status'(文字列), 'error'(Error)
class ChatWatcher extends EventEmitter {
  constructor(videoId, { pollMs = 5000, retryMs = 60000 } = {}) {
    super()
    this.videoId = videoId
    this.pollMs = pollMs
    this.retryMs = retryMs
    this.running = false
  }

  start() {
    if (this.running) return
    this.running = true
    this.#run().catch((e) => this.emit('error', e))
  }

  stop() {
    this.running = false
  }

  async #wait(ms) {
    const until = Date.now() + ms
    while (this.running && Date.now() < until) await sleep(Math.min(500, until - Date.now()))
  }

  async #run() {
    let lastStatus = ''
    const status = (s) => {
      if (s !== lastStatus) this.emit('status', (lastStatus = s))
    }
    while (this.running) {
      let session
      try {
        session = await fetchInitial(this.videoId)
      } catch (e) {
        status(e.noChat ? `待機中（${e.message}）` : `接続失敗（${e.message}）`)
        await this.#wait(this.retryMs)
        continue
      }
      status('監視中')
      if (session.actions.length) this.emit('actions', session.actions)
      let cont = session.continuation
      let failures = 0
      while (this.running && cont) {
        const wait = Math.min(Math.max(Number(cont.timeoutMs) || this.pollMs, 2000), this.pollMs)
        await this.#wait(wait)
        if (!this.running) break
        try {
          const next = await fetchNext(session, cont.token)
          failures = 0
          if (next.actions.length) this.emit('actions', next.actions)
          if (next.ended) break
          cont = next.continuation
        } catch (e) {
          if (++failures >= 5) {
            status(`再接続（${e.message}）`)
            break
          }
          await this.#wait(2000 * failures)
        }
      }
      if (!this.running) break
      // チャット終了または切断。配信が続いていれば入り直す。
      status('チャット終了・再確認待ち')
      await this.#wait(this.retryMs)
    }
  }
}

module.exports = { ChatWatcher, parseVideoId, fetchInitial, fetchNext }
