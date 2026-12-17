# ryoka-midi（Android でピアノ = MIDI を鳴らす部品）

Android のアプリの中で、曲の MIDI ファイルを鳴らすための部品（Expo モジュール）。
`modules/` に置いてあるので、Android のビルド時に自動で組み込まれる（`expo-module.config.json`）。

- 部品の名前: `RyokaMidi`
- 入っている場所: Android 版のアプリだけ。iPhone・ブラウザ・Expo Go には入らない
  （ブラウザは `webMidiEngine` が鳴らす。iPhone と Expo Go は歌の音声に切り替わる）

## しくみ

1. アプリ側（`src/features/player/nativeMidiEngine.ts`）が曲の MIDI を読み込む
2. テンポ・音色・オクターブ・太鼓の設定を MIDI データに書き込む（`src/features/player/midiRender.ts`）
3. 書き換えた MIDI をこの部品に渡す
4. この部品が Android に最初から入っている MIDI 音源（`MediaPlayer`）で鳴らす

設定を変えたときは、2〜4 をやり直して同じ位置から続きを鳴らす。
外部の音源ファイル（サウンドフォント）は使わない。

## 部品が受け付ける命令

時間はすべて「渡したファイルの中での実際のミリ秒」（テンポは書き込み済みなので、2倍速なら半分の長さになる）。
どの命令も、いまの状態（`RyokaMidiStatus`）を返す。型は `index.ts` を参照。

| 命令 | 内容 |
| --- | --- |
| `load({ midiBase64, positionMs, loop, autoPlay })` | MIDI を読み込む。`autoPlay` なら `positionMs` から鳴らし始める |
| `pause()` / `resume()` | 一時停止 / 再開（終わったあとの `resume` は先頭から） |
| `stop()` | 止めて先頭に戻す（読み込んだままにする） |
| `seek(positionMs)` | 位置を動かす |
| `setLoop(loop)` | くり返しの入・切 |
| `unload()` | 片づける |
| `getStatus()` | いまの状態を返す |
| `setNowPlaying(title, artist)` | 通知とロック画面に出す曲名を渡す |

お知らせ `onStatus`: 曲が最後まで鳴ったとき（`ended`）、失敗したとき（`error`）、
Android 側の都合で止まった・再開したとき（電話、ほかのアプリの音、通知やイヤホンのボタン）に届く。

## 動き方の決まり

- アプリを裏に回しても、画面を消しても鳴り続ける（歌の音声と同じ）。そのあいだは常駐の仕組み
  `RyokaMidiPlaybackService` が通知（曲名、再生・一時停止、閉じる）を出し、ロック画面・イヤホンのボタンも受け付ける。
  通知は `stop()`・`unload()`・閉じる・アプリを最近使ったアプリから消したときに消える
- 音色は内蔵音源の楽器に置きかえ、再生画面にもその楽器の名前を出す（三角波→フルート、正弦波→オカリナ、矩形波・ノコギリ波→同じ名前のシンセ音。対応表は `src/features/player/nativeMidiVoices.ts`）。最初の音色はピアノ
- 太鼓: 「太鼓の音」は内蔵音源の大太鼓（バスドラム）、「低い音のまま」はメロディと同じ楽器の低い音、「鳴らさない」は太鼓のパートを消す

## 確かめ方

- MIDI の書き換えとアプリ側の動き: `npx jest midiRender nativeMidiEngine`
- 実際の全曲での書き換え: `RYOKA_CONTENT_DIR=../ryoka-content npx jest midiRender.songs`
- Kotlin のコンパイルと実機での動き: `docs/android-build-guide.md` の「手元でビルドして確かめる」
