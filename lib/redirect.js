'use strict'

// YouTubeライブチャットの actions から「ライブリダイレクト」のバナーを取り出す。
//
// バナーは addBannerToLiveChatCommand > liveChatBannerRenderer > contents >
// liveChatBannerRedirectRenderer として届く。同じレンダラーが2通りの場面で使われる:
//   incoming: 誰かが自分の配信へ視聴者を送ってくれた
//             「<名前> and their viewers just joined. Say hello!」ボタンはヘルプページ
//   outgoing: 自分が配信終了時に他の配信へ視聴者を送った
//             「Don't miss out! People are going to watch something from <名前>」
//             ボタンは送り先の配信(watchEndpoint)
// お礼を言うのは incoming だけ。

function textOf(text) {
  if (!text) return ''
  if (typeof text.simpleText === 'string') return text.simpleText
  return (text.runs || []).map((r) => r.text || '').join('')
}

function buttonEndpoint(button) {
  const b = button && button.buttonRenderer
  if (!b) return null
  return b.command || b.navigationEndpoint || b.serviceEndpoint || null
}

function parseRedirectBanner(banner) {
  const r = banner && banner.contents && banner.contents.liveChatBannerRedirectRenderer
  if (!r) return null

  const runs = (r.bannerMessage && r.bannerMessage.runs) || []
  const text = textOf(r.bannerMessage)
  const bold = runs.filter((x) => x.bold && x.text && x.text.trim())
  const name = bold.length ? bold[0].text.trim() : ''

  const ep = buttonEndpoint(r.inlineActionButton)
  const targetVideoId = (ep && ep.watchEndpoint && ep.watchEndpoint.videoId) || null
  const outgoing = Boolean(targetVideoId) || /don.t miss out/i.test(text)

  const thumbs = (r.authorPhoto && r.authorPhoto.thumbnails) || []
  const photoUrl = thumbs.length ? thumbs[thumbs.length - 1].url : null

  return {
    actionId: banner.actionId || null,
    direction: outgoing ? 'outgoing' : 'incoming',
    name,
    text,
    photoUrl,
    targetVideoId,
  }
}

function extractRedirects(actions) {
  const out = []
  for (const action of actions || []) {
    const cmd = action && action.addBannerToLiveChatCommand
    const banner = cmd && cmd.bannerRenderer && cmd.bannerRenderer.liveChatBannerRenderer
    const parsed = parseRedirectBanner(banner)
    if (parsed) out.push({ ...parsed, raw: action })
  }
  return out
}

module.exports = { extractRedirects, parseRedirectBanner, textOf }
