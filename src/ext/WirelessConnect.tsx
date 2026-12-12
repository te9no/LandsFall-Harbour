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
      <p className="keymap-help" style={{ maxWidth: 520 }}>
        無線では、このコンピューターとペアリング済みで、いま接続中のキーボードを選びます。
        キーボードの出力先が無線で、このコンピューターのスロットになっている必要があります（USB ケーブルは抜いてください）。
        トラックパッドの操作感とデフォルトレイヤーは、接続中のスロットの分だけ変更できます。
        ファームウェアの書き込みと、ほかの接続先の設定には USB を使ってください。
      </p>
    </>
  );
}
