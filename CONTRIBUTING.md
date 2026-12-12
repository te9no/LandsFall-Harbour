# LandsFall Harbour への貢献

LandsFall Harbour は LandsFall キーボード専用のブラウザ設定アプリです。GitHub アカウントがあれば、ご自身のフォークから変更を提案できます。

## フォークして作業ブランチを作る

[公開リポジトリ](https://github.com/Chalan-175/LandsFall-Harbour) の **Fork** を押し、ご自身のアカウントにフォークを作成します。以下の `YOUR-GITHUB-USERNAME` をご自身の GitHub ユーザー名に、`my-change` を作業ブランチ名に置き換えてください。

```sh
git clone https://github.com/YOUR-GITHUB-USERNAME/LandsFall-Harbour.git
cd LandsFall-Harbour
git remote add upstream https://github.com/Chalan-175/LandsFall-Harbour.git
git fetch upstream main
git switch -c my-change upstream/main
```

`origin` はご自身のフォーク、`upstream` は公開リポジトリです。次の変更に着手するときも、`git fetch upstream main` で最新の公開 `main` を取得してから、新しい作業ブランチを作成してください。

## ローカルで起動・ビルドする

Node.js 24 を使用します。リポジトリのルートで依存関係をインストールし、ビルドを確認してください。

```sh
npm ci
npm run build
```

`npm run build` は TypeScript をチェックし、Vite で `dist/` に本番用のファイルを生成します。開発中は `npm run dev`、ビルドした内容を確認するときは `npm run preview` を実行し、ターミナルに表示された URL を開いてください。

USB 接続を確認する場合は、デスクトップ版 Chrome または Edge でローカルのページを開き、LandsFall の左側を USB で接続します。必要に応じて Studio ロックを解除してください。ビルド確認と実機での動作確認は、PR にそれぞれ記載してください。

## PR を出す

1. 変更を作業ブランチにコミットし、`git push -u origin my-change` でご自身のフォークに push します。
2. GitHub で **Compare & pull request** を選びます。ボタンが表示されない場合は、公開リポジトリの **Pull requests** から **New pull request** → **compare across forks** を選びます。変更元にご自身のフォークの作業ブランチ、マージ先に `Chalan-175/LandsFall-Harbour` の `main` を指定します。
3. 変更の目的と確認した内容を PR に記載します。画面の変更にはスクリーンショット、実機で確認した変更にはファームウェアのバージョンと確認手順があると、レビュー時に再現しやすくなります。

修正が必要になったら、同じ作業ブランチにコミットして push すると PR が更新されます。[フォークから PR を作成する手順](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/creating-a-pull-request-from-a-fork)

## マージに必要な CI

`main` 宛ての PR では、[PR Build](.github/workflows/pr-build.yml) が Node.js 24 で `npm ci` と `npm run build` を実行します。**`Build Harbour` の成功がマージの必須条件**です。フォークからの PR では、GitHub の設定によりメンテナーが初回の実行を許可するまで待機する場合があります。[フォークからのワークフロー実行の承認](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/approve-runs-from-forks)

失敗したときは、PR の **Checks** タブから `Build Harbour` のログを確認し、修正を同じブランチに push してください。マージ後の GitHub Pages 配信は、公開 `main` への更新を受けて [配信ワークフロー](.github/workflows/deploy-pages.yml) が行います。
