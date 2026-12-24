# 恵迪寮 寮歌プレイヤー v1

Expo + TypeScript + expo-router で作る、iOS / Android / Web 対応アプリです。

- Web 版: https://ryoka-app.pages.dev
- Android 版（APK・いつでも最新）: https://github.com/hamankousa/ryoka-app/releases/latest/download/ryoka-app.apk

## 現在の状態（2026-12-17）

- Apple風デザイン（apple-design 準拠）に全面改修。共通部品は `src/ui/ios/`（Screen / GroupedSection / ListRow / SegmentedControl / SearchField / Chip / ActionSheet / Material）
- 曲の行を押すと再生、右端「…」でピアノ再生・歌詞・楽譜・詳細・プレイリスト追加・ダウンロード
- 下部はすりガラスのタブバー＋（再生中のみ）ミニプレイヤー。展開プレイヤーは下に払って閉じる
- 曲を押すと毎回「歌」「ピアノ」を選んで再生。再生画面は曲の色の背景で、開くとすぐ歌詞を大きく表示（「文字 小・中・大」「歌｜ピアノ」「次に再生」）。下の再生バーの歌詞ボタンからも開ける。テンポ等のピアノ設定は下にスクロール
- ホームは「今日の一曲」＋「最近再生した曲」＋時代ごとの横スクロールの棚。ライブラリにも最近再生した曲を表示
- 日本語フォントを同梱（BIZ UDPゴシック / BIZ UDP明朝 / Zen丸ゴシック、すべて SIL OFL）。設定でアプリ全体と歌詞を別々に選べる。「端末の標準」は iPhone=ヒラギノ / Windows=メイリオ UI / Android=Noto
- 再生画面の曲名の右の「歌詞｜楽譜」で、歌詞と楽譜をすぐ切り替えられる。楽譜は PDF を画像にしたもの（ryoka-content の `render-score-images.sh`）で、ピンチや −／＋ で拡大できる
- 設定の「文字の大きさ」（既定は自動：ブラウザでは少し小さめ）
- ブラウザのピアノ再生で、MIDI の太鼓のパート（10ch のとても低い音）を「太鼓の音」で鳴らす（「低い音のまま」「鳴らさない」も選べる。再生画面の下のピアノ設定）
- **歌詞スライド（ブラウザ版だけ）**: 曲の「…」→「スライドで映す」、歌詞画面やプレイリスト画面の右上のテレビの絵から、プロジェクターやテレビ向けに1番ずつ大きく映す（`/slides?songs=m45,m40`）。→ ・スペースで次へ、数字キーでその番へ、N ・ P で次の曲・前の曲、F で全画面、V で縦書き、R でふりがな、Esc で閉じる
- 文字は `src/ui/fonts/Text` の `Text` / `TextInput` を使う（react-native の Text を直接使うと設定フォントが当たらない。`node scripts/use-app-text.mjs <file>` で置き換え可）

## 以前の状態（2026-02-17）

- 4タブ構成: `ホーム / 検索 / 一覧 / ライブラリ`
- 全タブ共通の `GlobalMiniPlayer` を下部に常設
- 展開プレイヤーはドラッグ追従で閉じる（`Animated + PanResponder`）
- 検索タブは `キーワード + 元号 + 年代 + 年次` フィルタ
- 一覧/検索で曲単位DL、詳細画面で再試行/中止/削除
- 一覧/検索/ライブラリで一括DL（表示中 / 全曲、全中止、失敗再試行）
- オフライン保存済み曲は再生/歌詞/楽譜でローカルファイル優先
- MIDI再生は `Web: web-midi`（ブラウザで音を合成）/ `Android: native-midi`（端末の内蔵MIDI音源、`modules/ryoka-midi`）。iPhone と Expo Go は歌の音声に切り替わる
- Expo Go で MIDI(Piano) が非対応の場合は Vocal にフォールバック
- 耳コピ（楽譜を歌の録音に合わせて機械が作った旋律の MIDI）がある曲は、ピアノで再生中に「旋律: 楽譜｜耳コピ」を切り替えられる。まちがいを含む旨と確かさを表示し、端末には保存しない
- ピアノ（MIDI）で再生中は、再生画面の「歌詞｜楽譜｜音程」で「音程」を選ぶと、いま歌う行（歌った所から色が変わる）と、音の高さの棒（棒の上にかな）が再生に合わせて流れる。歌詞は楽譜の MIDI に入っている1番のかな。棒の下に音の名前（ドレミ・CDE・ハニホから選べる）、枠の上にコードも出る（伴奏の書かれた12曲は楽譜どおり、ほかは旋律からの推定で、どちらかを画面に書く）。推定は、年度の分かる曲では作られた時代の旋律の特徴（どの音をよく使い、どの音を避けたか）に合わせる。推定のコードは「コードを鳴らす」で伴奏として鳴らせる。下の設定の「コードの伴奏」で、鳴らす音（旋律と同じ音・アコギ・ピアノ・オルガン）を選べる

## クイックスタート

### 1. Webで確認

```bash
# 親フォルダ (260206寮歌アプリ)
npx serve . -l 8787 --cors

# ryoka-app
npm install
$env:EXPO_PUBLIC_MANIFEST_BASE_URL="http://localhost:8787/ryoka-content/"
npm run web
```

### 2. iOS Expo Goで確認

```bash
# LAN
npm run start:go

# LANが不安定な場合
npm run start:go:tunnel
```

## テスト

```bash
npm run test
```

## アイコン更新（Iconify / Framework7 Icons）

アイコンの一覧は `scripts/iconify-icons.json`。追加・変更したら次を実行すると `src/ui/icons/iconifyXml.ts` が作り直される（Windows / Linux / Mac 共通）。

```bash
npm run icons:pull
```

## ドキュメント

- 開発手順: `docs/development-guide.md`
- iOS（Expo Go）: `docs/ios-expo-go-guide.md`
- Androidビルド（EAS）: `docs/android-build-guide.md`
- Cloudflare Pages公開: `docs/deploy-cloudflare-pages.md`
- ローカル起動手順: `docs/local-run-manual.md`
- E2Eチェック: `docs/e2e-checklist.md`
- Figma UI設計手順: `docs/figma-ui-design-guide.md`
- UI/UXコンセプト: `docs/ui-ux-concept.md`
- 判断履歴: `docs/decision-log.md`
- セットアップ履歴: `docs/setup-log.md`
- Git運用: `docs/git-rules.md`
- プライバシーポリシー（ドラフト）: `docs/privacy-policy.md`
- 著作権・利用上の注意（ドラフト）: `docs/copyright-notice.md`

## 注意

- Expo SDK 58。音声再生は `expo-audio`（SDK 55 で `expo-av` から移行）。Node.js 22.13 以上が必要です。
- ピアノ（MIDI）は Android のアプリとブラウザで鳴ります。iPhone 用の実装はまだありません（歌の音声に切り替わります）。
