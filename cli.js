#!/usr/bin/env node
'use strict'
const google = require('./lib/google')
const { createService } = require('./lib/service')
const { parseVideoId } = require('./lib/chat')
const { FILES, loadConfig } = require('./lib/config')

const USAGE = `使い方:
  node cli.js auth                      初回のGoogle認証（ブラウザが開く）
  node cli.js whoami                    認証されているチャンネルを表示
  node cli.js watch <配信URL>           わんコメを使わず単体で監視する
  node cli.js simulate <名前> <配信URL>  偽のリダイレクトで一連の処理を試す
                                        （dryRun が false なら実際にチャットへ投稿します）
設定: ${FILES.config}`

async function main() {
  const [cmd, ...args] = process.argv.slice(2)
  if (cmd === 'auth') {
    await google.authorize()
    const me = await google.whoami()
    console.log(me ? `認証しました: ${me.title} (${me.id})` : '認証しましたが、チャンネルが見つかりません')
  } else if (cmd === 'whoami') {
    console.log(await google.whoami())
  } else if (cmd === 'watch') {
    const id = parseVideoId(args[0])
    if (!id) throw new Error('配信URLを指定してください')
    loadConfig()
    createService().watch(id)
  } else if (cmd === 'simulate') {
    const id = parseVideoId(args[1])
    if (!args[0] || !id) throw new Error('名前と配信URLを指定してください')
    const ev = await createService().handleRedirect(
      id,
      { direction: 'incoming', name: args[0], text: '(simulate)', photoUrl: null },
      { test: true },
    )
    console.log(ev)
  } else {
    console.log(USAGE)
  }
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
