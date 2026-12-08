'use strict'
const test = require('node:test')
const assert = require('node:assert')
const { extractRedirects } = require('../lib/redirect')
const { parseVideoId } = require('../lib/chat')
const { pickChannel, photoKey, channelUrl } = require('../lib/google')
const { buildMessage } = require('../lib/service')
const { DEFAULTS } = require('../lib/config')

// YouTube.js PR #799 に載っている実データと同じ形
const banner = (renderer) => ({
  addBannerToLiveChatCommand: {
    bannerRenderer: {
      liveChatBannerRenderer: { actionId: 'a1', contents: { liveChatBannerRedirectRenderer: renderer } },
    },
  },
})

const incoming = banner({
  bannerMessage: {
    runs: [{ text: '月下香幽芳YuFang', bold: true }, { text: ' and their viewers just joined. Say hello!' }],
  },
  authorPhoto: { thumbnails: [{ url: 'https://yt3.ggpht.com/abcDEF=s32-c-k-c0x00ffffff-no-rj' }] },
  inlineActionButton: {
    buttonRenderer: {
      text: { runs: [{ text: 'Learn more' }] },
      command: { urlEndpoint: { url: 'https://support.google.com/youtube/answer/10359590?hl=en' } },
    },
  },
})

const outgoing = banner({
  bannerMessage: {
    runs: [
      { text: "Don't miss out! People are going to watch something from " },
      { text: '洛可洛斯特Loco Lost', bold: true },
    ],
  },
  authorPhoto: { thumbnails: [{ url: 'https://yt3.ggpht.com/xyz=s32' }] },
  inlineActionButton: {
    buttonRenderer: { text: { runs: [{ text: 'Go now' }] }, command: { watchEndpoint: { videoId: 'U9xhA27lySE' } } },
  },
})

test('受けたリダイレクトから名前とアイコンを読む', () => {
  const [r] = extractRedirects([{ addChatItemAction: {} }, incoming])
  assert.equal(r.direction, 'incoming')
  assert.equal(r.name, '月下香幽芳YuFang')
  assert.equal(r.photoUrl, 'https://yt3.ggpht.com/abcDEF=s32-c-k-c0x00ffffff-no-rj')
  assert.equal(r.actionId, 'a1')
})

test('自分が送ったリダイレクトは outgoing と判定する', () => {
  const [r] = extractRedirects([outgoing])
  assert.equal(r.direction, 'outgoing')
  assert.equal(r.targetVideoId, 'U9xhA27lySE')
})

test('リダイレクト以外のバナーは無視する', () => {
  const poll = { addBannerToLiveChatCommand: { bannerRenderer: { liveChatBannerRenderer: { contents: { pollRenderer: {} } } } } }
  assert.deepEqual(extractRedirects([poll, {}, null]), [])
})

test('配信URLから動画IDを取り出す', () => {
  assert.equal(parseVideoId('https://www.youtube.com/watch?v=iXv1FDWe_RA'), 'iXv1FDWe_RA')
  assert.equal(parseVideoId('https://youtube.com/live/U8hLCFW3mME?feature=share'), 'U8hLCFW3mME')
  assert.equal(parseVideoId('https://youtu.be/U8hLCFW3mME'), 'U8hLCFW3mME')
  assert.equal(parseVideoId('https://www.youtube.com/@someone/live'), null)
  assert.equal(parseVideoId('https://twitch.tv/someone'), null)
})

const item = (id, title, url) => ({ snippet: { channelId: id, title, thumbnails: { default: { url } } } })

test('チャンネル特定: アイコン一致を最優先', () => {
  const items = [item('UC1', 'るき', 'https://yt3.ggpht.com/other=s88'), item('UC2', '別名', 'https://yt3.ggpht.com/abcDEF=s88-c-k')]
  const hit = pickChannel(items, 'るき', 'https://yt3.ggpht.com/abcDEF=s32-c-k')
  assert.equal(hit.id, 'UC2')
  assert.equal(hit.matchedBy, 'icon')
})

test('チャンネル特定: 同名が1件だけなら採用、複数なら採用しない', () => {
  const one = [item('UC1', 'るき', 'https://yt3.ggpht.com/a=s88'), item('UC2', 'るきるき', 'https://yt3.ggpht.com/b=s88')]
  assert.equal(pickChannel(one, 'るき', 'https://yt3.ggpht.com/zzz=s32').id, 'UC1')
  const two = [item('UC1', 'るき', 'https://yt3.ggpht.com/a=s88'), item('UC2', 'るき', 'https://yt3.ggpht.com/b=s88')]
  assert.equal(pickChannel(two, 'るき', 'https://yt3.ggpht.com/zzz=s32'), null)
})

test('photoKey / channelUrl', () => {
  assert.equal(photoKey('//yt3.ggpht.com/ytc/AAA=s88-c'), '/ytc/AAA')
  assert.equal(channelUrl('UC1', '@ruki_ch'), 'https://www.youtube.com/@ruki_ch')
  assert.equal(channelUrl('UC1', '@るき'), 'https://www.youtube.com/channel/UC1')
  assert.equal(channelUrl('UC1', undefined), 'https://www.youtube.com/channel/UC1')
})

test('お礼文: URLあり・なし・200文字制限', () => {
  assert.equal(buildMessage(DEFAULTS, 'A', 'https://www.youtube.com/@a'), 'Aさん https://www.youtube.com/@a リダイレクトありがとうございます！')
  assert.equal(buildMessage(DEFAULTS, 'A', null), 'Aさん リダイレクトありがとうございます！')
  const long = buildMessage(DEFAULTS, 'あ'.repeat(300), 'https://www.youtube.com/@a')
  assert.ok([...long].length <= 200)
  assert.ok(long.includes('https://www.youtube.com/@a'))
})
