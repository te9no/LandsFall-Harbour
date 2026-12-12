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
| 全設定の書き出し（JSON。キーマップ、全接続先のトラックパッド設定とベースレイヤー、ジェスチャー、有効レイヤー、座標補正） | `src/ext/settingsBackup.ts`、`src/ext/SettingsBackupButton.tsx` | `src/App.tsx` のサイドバー、キーマップ読み込み |
| トラックパッドの拡張設定（角タップ、カーソル慣性、打鍵ガード、精密ポインティング）と設定の書き出し・読み込み | `src/ext/trackpadExt.ts`、`src/ext/TrackpadExtPanel.tsx` | `src/trackpadSettingsProtocol.ts`、`src/TrackpadSettingsPanel.tsx` |

全設定のファイルは、キーマップの「読み込み」と、トラックパッド設定の「設定を読み込み」（表示中の接続先の分）でそのまま読み込めます。
書き出すのは各設定の保存済みの値で、キーマップだけは画面に表示中の内容です。読み出せなかった項目はファイルの `skipped` と画面に一覧します
（無線接続中は、接続中のスロット以外のトラックパッド設定を読めないことがあります）。

拡張の項目は、対応するファームウェアに接続したときだけ表示されます。本家のファームウェアでは本家の Harbour と同じ表示になります。
端をなぞる操作は本家の辺ジェスチャー（ジェスチャータブ）で割り当てます。以前の独自の端なぞりは削除しました。

## 無線で接続するときの注意

1. USB ケーブルを抜き、キーボードをこのコンピューターのスロットにする。ファームウェアは、キー入力の送り先（出力先）の経路でしか
   設定の要求に応答しない。USB が挿さっている間や、別のスロットを選んでいる間は、無線では応答しない。
2. キーボードの Studio ロック解除キー（`&studio_unlock`、既定のキーマップではレイヤー3の4段目、左手の内側端と右手の外側端）を押す。
   接続中のキーボードはアドバタイズを止めるため、ブラウザーの選択画面に出ない。ロック解除中だけアドバタイズするので、その間は一覧に出る。
   操作がないまま 10 分たつとロックされ、一覧から消える。
3. 「無線で接続」を押し、一覧からキーボードを選ぶ。

無線では、トラックパッドの操作感とデフォルトレイヤーは接続中のスロットの分だけ変更できる。ファームウェアの書き込みと、
ほかの接続先の設定は USB で行う。同梱のファームウェアより古い版では、無線の接続が途中で切れると再起動まで応答しなくなることがある。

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
