# Androidビルド手順（EAS）

最終更新: 2026-12-16

対象: `ryoka-app` を Android 向けにビルドして配布する。

## 1. 前提

1. `ryoka-app` が最新であること
2. `ryoka-content` が公開済みであること（`https://ryoka-content.pages.dev/`）
3. Expo アカウントを用意していること

## 2. 初回セットアップ

```bash
npm install
npx eas login
npx eas build:configure
```

## 3. APK（配布テスト用）

```bash
npm run build:android:preview
```

- `eas.json` の `preview` プロファイルを利用
- 出力形式は `apk`

## 4. AAB（ストア提出用）

```bash
npm run build:android:production
```

- `eas.json` の `production` プロファイルを利用
- 出力形式は `aab`

## 5. Google Play 提出

```bash
npm run submit:android:production
```

## 6. GitHub Actions で APK を自動生成

ワークフロー: `.github/workflows/build-android-apk.yml`

- `master` への push で自動実行（`workflow_dispatch` で手動実行も可能）
- APK は **GitHub の実行機の中で組み立てる**（`eas build --local`）。EAS のクラウドは使わないので、EAS の無料枠（月ごとのビルド回数）は関係ない
  - `EXPO_TOKEN` は、プロジェクトの確認と versionCode の番号を取るために使う
  - `eas.json` の `node`・`ndk`・`image` の指定は効かない。JDK と Android SDK は実行機（`ubuntu-24.04`）に入っているものを使う
- できた APK を **GitHub のリリース**に `ryoka-app.apk` として載せる
  - 載せる前に、前のリリースと同じ鍵で署名されていて versionCode が上がっていることを確かめる（違えば止まる）
  - タグ名: `android-<日付>-<コミット>`、いちばん新しいものが「最新」になる
  - いつでも最新版をダウンロードできるリンク:
    https://github.com/hamankousa/ryoka-app/releases/latest/download/ryoka-app.apk
  - 手動実行で「publish_release」を外すと、組み立てと確認だけしてリリースは作らない
- `ci-apk` は versionCode を毎回自動で上げる（上から入れ直して更新できるように）

必要シークレット:

- `EXPO_TOKEN`
- `ANDROID_UPLOAD_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

`ANDROID_UPLOAD_KEYSTORE_BASE64` 作成例（PowerShell）:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes(".\credentials\android-upload-key.jks"))
```

## 7. このプロジェクトの設定値

- Android package: `com.hamankousa.ryokaapp`
- manifest配信先（ビルド時）:
  - `EXPO_PUBLIC_MANIFEST_BASE_URL=https://ryoka-content.pages.dev/`

## 8. よくある詰まり

1. EASログインエラー
- `npx eas login` を再実行

2. 曲一覧が空
- `https://ryoka-content.pages.dev/manifest.v2.json`（アプリが読む曲一覧。ないときは `manifest.json`）が開けるか確認
- `eas.json` / 環境変数の `EXPO_PUBLIC_MANIFEST_BASE_URL` を確認

3. MIDI(Piano)が端末で不安定
- Dev Clientなしだと native-midi 非対応の環境あり
- その場合は Vocal フォールバック挙動になる

## 9. 手元でビルドして確かめる（Docker）

端末側の部品（`modules/ryoka-midi` の Kotlin）を変えたときは、GitHub に送る前に手元でビルドできるか確かめる。
Android のビルド道具一式が入った Docker イメージを使う（初回は道具のダウンロードで時間がかかる）。

```bash
# プロジェクトのコピーを作る（ビルドで android/ などが増えるため、元の場所は汚さない）
rsync -a --delete --exclude /.git --exclude /.expo --exclude /dist --exclude /android --exclude /ios ./ ~/build/ryoka-android/

# ビルド用のコンテナを起動（エミュレーターを使うなら --device /dev/kvm を付ける）
docker run -d --name ryoka-android --device /dev/kvm -v ~/build/ryoka-android:/app -w /app \
  reactnativecommunity/react-native-android sleep infinity

# android/ を生成してビルド（エミュレーター用に x86_64 だけ作ると速い）
docker exec -e EXPO_PUBLIC_MANIFEST_BASE_URL=https://ryoka-content.pages.dev/ -e CI=1 ryoka-android bash -c \
  'npx expo prebuild --platform android --no-install && cd android && ./gradlew assembleRelease -PreactNativeArchitectures=x86_64'
```

- できた APK: `~/build/ryoka-android/android/app/build/outputs/apk/release/app-release.apk`
- コンテナの中のファイルは root の持ち物になる。片づけるときは `docker exec ryoka-android rm -rf /app/android` のようにコンテナの中から消す
