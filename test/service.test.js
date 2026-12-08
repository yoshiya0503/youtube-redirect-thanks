'use strict'
const fs = require('fs')
const os = require('os')
const path = require('path')
const test = require('node:test')
const assert = require('node:assert')

// 実際の設定フォルダを触らないよう、読み込み前に置き場を差し替える
process.env.YRT_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'yrt-test-'))
const { createService } = require('../lib/service')
const { FILES, writeJson, DEFAULTS } = require('../lib/config')

function fakeApi() {
  const posts = []
  return {
    posts,
    findChannel: async (name) => (name === '不明' ? null : { url: 'https://www.youtube.com/@sender' }),
    liveChatId: async () => 'CHAT1',
    postMessage: async (chatId, text) => posts.push({ chatId, text }),
  }
}

const incoming = (name) => ({ direction: 'incoming', name, text: `${name} joined`, photoUrl: 'https://yt3.ggpht.com/a=s32' })

test('受けたリダイレクトにお礼を投稿し、演出イベントを出す', async () => {
  const api = fakeApi()
  const s = createService({ log: () => {}, api })
  const before = s.lastEventId()
  const ev = await s.handleRedirect('VIDEO000001', incoming('送り主'))
  assert.deepEqual(api.posts, [{ chatId: 'CHAT1', text: '送り主さん https://www.youtube.com/@sender リダイレクトありがとうございます！' }])
  assert.equal(ev.posted, true)
  assert.equal(s.eventsAfter(before).length, 1)
  assert.equal(s.eventsAfter(ev.id).length, 0)
})

test('同じ配信で同じ人には二度言わない（別の配信なら言う）', async () => {
  const api = fakeApi()
  const s = createService({ log: () => {}, api })
  await s.handleRedirect('VIDEO000002', incoming('常連'))
  assert.equal(await s.handleRedirect('VIDEO000002', incoming('常連')), null)
  await s.handleRedirect('VIDEO000003', incoming('常連'))
  assert.equal(api.posts.length, 2)
})

test('自分が送ったリダイレクトには反応しない', async () => {
  const api = fakeApi()
  const s = createService({ log: () => {}, api })
  assert.equal(await s.handleRedirect('VIDEO000004', { ...incoming('送り先'), direction: 'outgoing' }), null)
  assert.equal(api.posts.length, 0)
})

test('URLが分からなければ名前だけでお礼を言う', async () => {
  const api = fakeApi()
  const s = createService({ log: () => {}, api })
  await s.handleRedirect('VIDEO000005', incoming('不明'))
  assert.equal(api.posts[0].text, '不明さん リダイレクトありがとうございます！')
})

test('dryRun 中は投稿しないが演出イベントは出す', async () => {
  writeJson(FILES.config, { ...DEFAULTS, dryRun: true })
  const api = fakeApi()
  const s = createService({ log: () => {}, api })
  const ev = await s.handleRedirect('VIDEO000006', incoming('お試し'))
  assert.equal(api.posts.length, 0)
  assert.equal(ev.posted, false)
  writeJson(FILES.config, DEFAULTS)
})

test('投稿に失敗しても演出イベントは出し、エラーを記録する', async () => {
  const api = fakeApi()
  api.postMessage = async () => {
    throw new Error('quotaExceeded')
  }
  const s = createService({ log: () => {}, api })
  const ev = await s.handleRedirect('VIDEO000007', incoming('不運'))
  assert.equal(ev.posted, false)
  assert.equal(ev.error, 'quotaExceeded')
})
