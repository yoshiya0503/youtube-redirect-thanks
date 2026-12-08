'use strict'
// わんコメ用プラグイン。わんコメに登録して有効になっているYouTube枠のチャットを監視し、
// リダイレクトを受けたらお礼を投稿して、演出テンプレート向けにイベントを出す。
const { createService } = require('./lib/service')
const { parseVideoId } = require('./lib/chat')
const { loadConfig } = require('./lib/config')

const SYNC_MS = 15000

let service = null
let timer = null
let logger = console

const log = (msg) => (logger.info ? logger.info(msg) : logger.log(msg))

async function syncServices() {
  const { onecommePort } = loadConfig()
  let list
  try {
    const res = await fetch(`http://127.0.0.1:${onecommePort}/api/services`)
    list = await res.json()
  } catch (e) {
    log(`わんコメの枠一覧を取得できません: ${e.message}`)
    return
  }
  const want = new Set()
  for (const s of Array.isArray(list) ? list : []) {
    if (!s.enabled) continue
    const id = parseVideoId(s.url)
    if (id) want.add(id)
  }
  for (const id of service.watching()) if (!want.has(id)) service.unwatch(id)
  for (const id of want) service.watch(id)
}

module.exports = {
  name: 'リダイレクトお礼',
  uid: 'local.youtube-redirect-thanks',
  version: '0.1.0',
  author: 'ruki',
  permissions: [],
  defaultState: {},

  init(api) {
    if (api && api.log) logger = api.log
    service = createService({ log })
    syncServices()
    timer = setInterval(syncServices, SYNC_MS)
    log('リダイレクトお礼プラグインを開始しました')
  },

  destroy() {
    clearInterval(timer)
    if (service) service.stopAll()
    service = null
  },

  // GET  /api/plugins/local.youtube-redirect-thanks?after=<id>  新しい演出イベント
  // POST /api/plugins/local.youtube-redirect-thanks  {action:'test', name}  演出テスト
  async request(req) {
    if (!service) return { code: 503, response: { error: 'not ready' } }
    if (req.method === 'GET') {
      const after = Number((req.params && req.params.after) || NaN)
      if (Number.isNaN(after)) return { code: 200, response: { lastId: service.lastEventId(), events: [] } }
      const events = service.eventsAfter(after)
      return { code: 200, response: { lastId: service.lastEventId(), events, watching: service.watching() } }
    }
    if (req.method === 'POST') {
      const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {}
      if (body.action === 'test') {
        const ev = service.testEffect(String(body.name || 'テストさん'), body.photoUrl || null)
        return { code: 200, response: ev }
      }
    }
    return { code: 404, response: {} }
  },
}
