# youtube-redirect-thanks

YouTubeのライブリダイレクトを受けたら、お礼コメントを自動投稿して配信画面に演出を出す。
わんコメ用のプラグイン（検知・投稿）とテンプレート（演出）の組。

```
YouTubeチャット ──(バナーを監視)──▶ プラグイン（わんコメ内で常駐）
                                      ├─▶ YouTube Data APIでお礼コメントを投稿
                                      └─▶ 演出イベントを保持 ◀── テンプレート（OBS）が2秒おきに取得
```

## 初回セットアップ

1. GCPコンソールでOAuthクライアント（種類: デスクトップアプリ）を作り、JSONを
   `~/.config/youtube-redirect-thanks/client_secret.json` に置く。
   - YouTube Data API v3 を有効にしたプロジェクトで作る
   - OAuth同意画面の公開ステータスは「本番環境」にする（「テスト」のままだと7日で認証が切れる）
2. `node cli.js auth` を実行し、ブラウザで**配信チャンネルのアカウント**を選んで許可する
3. `./deploy.sh` で配置し、わんコメを再起動してプラグイン「リダイレクトお礼」を有効にする
4. OBSにブラウザソースを追加: `http://localhost:11180/templates/custom/redirect-thanks/`（1920x1080）

## 試し方

- 演出だけ（投稿しない）:
  `curl -X POST -H 'Content-Type: application/json' -d '{"action":"test","name":"テストさん"}' http://localhost:11180/api/plugins/local.youtube-redirect-thanks`
- 演出の見た目だけ: `http://localhost:11180/templates/custom/redirect-thanks/?test`
- 検知以外の一連（URL検索→投稿）: `node cli.js simulate <名前> <配信URL>`
  ※ `dryRun` が false なら配信中のチャットに実際に投稿される

## 設定

`~/.config/youtube-redirect-thanks/config.json`

| キー | 既定値 | 意味 |
| --- | --- | --- |
| `message` | `{name}さん {url} リダイレクトありがとうございます！` | お礼文 |
| `messageNoUrl` | `{name}さん リダイレクトありがとうございます！` | URLを特定できなかったときの文面 |
| `dryRun` | `false` | true の間は投稿せずログに出すだけ |

## 仕様メモ

- 監視対象は、わんコメで**有効になっているYouTube枠**（15秒おきに追従）。
- 公式のData APIにはリダイレクト通知が無いため、検知はチャット画面と同じ内部APIをログインなしで読んでいる。YouTube側の変更で止まる可能性がある。
- バナーにはリダイレクト元の名前とアイコンしか入っていない。URLは名前でチャンネル検索し、
  アイコンが一致するか同名が1件だけのときだけ付ける（別人のURLを貼らないため）。
- 同じ配信で同じ人へのお礼は1回だけ。自分が送ったリダイレクトには反応しない。
- 受け取ったバナーの生データは `~/.config/youtube-redirect-thanks/redirects.jsonl` に残る。
- APIクォータ: 1回のお礼で約150ユニット（検索100＋投稿50）。

## 開発

`npm test` / 変更後は `./deploy.sh` → わんコメでプラグインをオフ→オン
