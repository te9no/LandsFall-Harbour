# LandsFall Harbour

LandsFall 専用のブラウザ設定アプリです。デスクトップ版 Chrome または Edge から USB で LandsFall に接続し、キーマップやトラックパッドを設定できます。機能によっては対応ファームウェアが必要です。

[Harbour を開く](https://te9no.github.io/LandsFall-Harbour/)

このフォークは本家に拡張機能を加えたものです。内容は [EXTENSION.md](EXTENSION.md) を参照してください。

## ローカル開発

Node.js 24 を使用します。

```sh
npm ci
npm run dev
```

デスクトップ版 Chrome または Edge でターミナルに表示された URL を開きます。LandsFall の左側を USB に接続し、必要に応じて Studio ロックを解除します。

## ビルドと配信

```sh
npm run build
npm run preview
```

GitHub Pages の公開パスは `/LandsFall-Harbour/` です。GitHub Actions は `main` からビルドし、`dist/` を公開します。
