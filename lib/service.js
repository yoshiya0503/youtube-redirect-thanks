'use strict'
const { ChatWatcher } = require('./chat')
const { extractRedirects } = require('./redirect')
const google = require('./google')
const { FILES, loadConfig, readJson, writeJson, appendLine } = require('./config')

const MAX_CHAT_LENGTH = 200
const KEEP_EVENTS = 50

function buildMessage(config, name, url) {
  const fill = (tpl, n) => tpl.replaceAll('{name}', n).replaceAll('{url}', url || '').replace(/\s+/g, ' ').trim()
  const tpl = url ? config.message : config.messageNoUrl
  let n = name
  let text = fill(tpl, n)
  // 200文字制限。長すぎる名前は末尾を削る。
  while ([...text].length > MAX_CHAT_LENGTH && [...n].length > 1) {
    n = [...n].slice(0, -2).join('') + '…'
    text = fill(tpl, n)
  }
  return text
}

// 検知→お礼投稿→演出用イベント、の本体。CLIとわんコメプラグインの両方から使う。
function createService({ log = console.log, api = google } = {}) {
  const watchers = new Map()
  const chatIds = new Map()
  const events = []
  let seq = Date.now()

  function pushEvent(ev) {
    events.push({ id: ++seq, at: new Date().toISOString(), ...ev })
    if (events.length > KEEP_EVENTS) events.shift()
    return events[events.length - 1]
  }

  async function handleRedirect(videoId, r, { test = false } = {}) {
    const config = loadConfig()
    if (!test) appendLine(FILES.redirectLog, { at: new Date().toISOString(), videoId, ...r })
    if (r.direction !== 'incoming') {
      log(`[${videoId}] 自分から送ったリダイレクト（${r.name}）なので何もしません`)
      return null
    }
    if (!r.name) {
      log(`[${videoId}] リダイレクトを検知しましたが名前を読めませんでした: ${r.text}`)
      return null
    }

    // 同じ配信で同じ人には1回だけ（再起動やバナー再送で二重に言わない）
    const key = `${videoId}|${r.name}`
    const state = readJson(FILES.state, { thanked: {} })
    if (!test && state.thanked[key]) return null
    if (!test) {
      state.thanked[key] = new Date().toISOString()
      writeJson(FILES.state, state)
    }

    let channel = null
    try {
      channel = await api.findChannel(r.name, r.photoUrl)
    } catch (e) {
      log(`[${videoId}] チャンネルURLを調べられませんでした: ${e.message}`)
    }
    const url = channel ? channel.url : null
    const message = buildMessage(config, r.name, url)

    let posted = false
    let error = null
    if (config.dryRun) {
      log(`[${videoId}] (dryRun) 投稿せず: ${message}`)
    } else {
      try {
        if (!chatIds.has(videoId)) chatIds.set(videoId, await api.liveChatId(videoId))
        await api.postMessage(chatIds.get(videoId), message)
        posted = true
        log(`[${videoId}] 投稿しました: ${message}`)
      } catch (e) {
        error = e.message
        chatIds.delete(videoId)
        log(`[${videoId}] 投稿に失敗: ${e.message}`)
      }
    }
    return pushEvent({ videoId, name: r.name, url, photoUrl: r.photoUrl, message, posted, error, test })
  }

  function watch(videoId) {
    if (watchers.has(videoId)) return
    const w = new ChatWatcher(videoId)
    w.on('status', (s) => log(`[${videoId}] ${s}`))
    w.on('error', (e) => log(`[${videoId}] 監視エラー: ${e.message}`))
    w.on('actions', (actions) => {
      for (const r of extractRedirects(actions)) {
        handleRedirect(videoId, r).catch((e) => log(`[${videoId}] 処理エラー: ${e.message}`))
      }
    })
    watchers.set(videoId, w)
    w.start()
  }

  function unwatch(videoId) {
    const w = watchers.get(videoId)
    if (!w) return
    w.stop()
    watchers.delete(videoId)
    chatIds.delete(videoId)
    log(`[${videoId}] 監視を終了`)
  }

  return {
    watch,
    unwatch,
    handleRedirect,
    // 演出だけを試す（投稿も記録もしない）
    testEffect: (name, photoUrl = null) =>
      pushEvent({ videoId: null, name, url: null, photoUrl, message: '', posted: false, error: null, test: true }),
    eventsAfter: (id) => events.filter((e) => e.id > id),
    lastEventId: () => (events.length ? events[events.length - 1].id : seq),
    watching: () => [...watchers.keys()],
    stopAll: () => [...watchers.keys()].forEach(unwatch),
  }
}

module.exports = { createService, buildMessage }
