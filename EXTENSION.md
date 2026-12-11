# te9no 拡張

このフォークは本家（[Chalan-175/LandsFall-Harbour](https://github.com/Chalan-175/LandsFall-Harbour)）の `main` に、
本家にない機能を拡張として載せたものです。拡張のコードは `src/ext/` にあり、本家のファイルへの変更は差し込み口だけです。

## 拡張の機能

| 機能 | 場所 | 本家ファイルの差し込み口 |
| --- | --- | --- |
| Android 版 Chrome から USB で接続（WebUSB） | `src/ext/androidUsb.ts` | `src/main.tsx` の先頭の import、`src/App.tsx` のお知らせ文 |
| 無線で接続（ペアリング済みで接続中のキーボードが対象） | `src/ext/wirelessTransport.ts`、`src/ext/WirelessConnect.tsx` | `src/App.tsx` の接続処理と接続画面 |
| ファームウェアの書き込み（自動・ドライブ選択） | `src/ext/FirmwarePanel.tsx`、`public/firmware/` | `src/App.tsx` の接続画面 |
| 版・電池残量の表示 | `src/ext/DeviceStatusBar.tsx` | `src/App.tsx` のメッセージ欄 |
| キーマップの書き出し・読み込み（JSON） | `src/ext/keymapFile.ts` | `src/App.tsx` のキーマップ操作欄 |
| トラックパッドの拡張設定（角タップ、カーソル慣性、打鍵ガード、精密ポインティング、端なぞり）と設定の書き出し・読み込み | `src/ext/trackpadExt.ts`、`src/ext/TrackpadExtPanel.tsx` | `src/trackpadSettingsProtocol.ts`、`src/TrackpadSettingsPanel.tsx` |

拡張の項目は、対応するファームウェアに接続したときだけ表示されます。本家のファームウェアでは本家の Harbour と同じ表示になります。
端なぞりのスイッチは、端なぞりを有効にしてビルドしたファームウェアでだけ操作できます（既定のビルドでは本家の辺ジェスチャーを使います）。

## 通信

拡張の設定は `landsfall.trackpad` の各メッセージの番号 1000 にまとめています（`Settings.ext`、`Capabilities.ext`、
`Request.get_status`、`Response.status`）。本家の番号とは独立です。

## 同梱ファームウェアを更新する

4 種類の UF2 と、あれば `settings_reset-xiao-ble-zmk.uf2` があるフォルダーを指定します。

```sh
node scripts/update-firmware.mjs <UF2 のフォルダー> <ブランチ> <コミットの完全な SHA>
```

`public/firmware/` の UF2 と `manifest.json` を入れ替えます。

このリポジトリに置けるのはビルド済みの UF2 と一覧だけです。ファームウェアのソースは置きません
（`scripts/check-no-firmware-source.mjs` が CI で確認します）。

## 本家の更新を取り込む

```sh
git fetch upstream
git merge upstream/main
npm ci && npm run build
```

旧方式（ビルド済みバンドルへのパッチ）は `legacy-bundle-patches` ブランチに残しています。
