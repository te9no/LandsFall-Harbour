// te9no extension: the wireless entry on the connection screen.
import { wirelessAvailable } from "./wirelessTransport";

export default function WirelessConnect({ disabled, busy, onConnect }: { disabled: boolean; busy: boolean; onConnect: () => void }) {
  if (!wirelessAvailable()) {
    return <p className="keymap-help">このブラウザでは無線での接続を利用できません（Chrome / Edge が必要です）。</p>;
  }
  return (
    <>
      <button className="secondary-button connect-button" type="button" style={{ marginTop: 12 }} disabled={disabled} onClick={onConnect}>
        {busy ? "接続中…" : "無線で接続"}
      </button>
      <div className="notice" role="note" style={{ maxWidth: 520, textAlign: "left" }}>
        <strong>無線で接続するときの注意</strong>
        <ol style={{ margin: "4px 0 0", paddingLeft: "1.4em" }}>
          <li>USB ケーブルを抜き、キーボードをこのコンピューターのスロットにします（キー入力が無線で届く状態）。USB が挿さっている間や、別のスロットを選んでいる間は応答しません。</li>
          <li>キーボードの Studio ロック解除キー（<code>&amp;studio_unlock</code>）を押します。接続中のキーボードは、解除している間だけ一覧に出ます（10 分操作がないと自動でロックされ、一覧から消えます）。</li>
          <li>「無線で接続」を押し、一覧からキーボードを選びます。</li>
        </ol>
        トラックパッドの操作感とデフォルトレイヤーは、接続中のスロットの分だけ変更できます。
        ファームウェアの書き込みと、ほかの接続先の設定には USB を使ってください。
      </div>
    </>
  );
}
