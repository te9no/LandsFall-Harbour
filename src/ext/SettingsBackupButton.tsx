// te9no extension: "全設定を書き出し" in the sidebar. See settingsBackup.ts.
import { useState } from "react";
import type { StudioRpcCall } from "../studioRpc";
import type { KeymapFile } from "./keymapFile";
import { collectSettingsBackup, downloadSettingsBackup } from "./settingsBackup";

type Props = {
  callRpc: StudioRpcCall | null;
  device: string | null;
  /** The loaded keymap as a file, or why there is none. */
  keymap: () => { file: KeymapFile | null; note: string | null };
};

export default function SettingsBackupButton({ callRpc, device, keymap }: Props) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const run = async () => {
    if (!callRpc) return;
    setBusy(true);
    setNote("設定を読み出しています…");
    try {
      const { file, note: keymapNote } = keymap();
      const backup = await collectSettingsBackup(callRpc, { device, keymap: file, keymapNote });
      downloadSettingsBackup(backup);
      setNote(backup.skipped.length
        ? `書き出しました。含まれない項目: ${backup.skipped.join(" ／ ")}`
        : "全ての設定を書き出しました。");
    } catch (cause) {
      setNote(cause instanceof Error ? cause.message : "書き出せませんでした。");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ margin: "14px 8px 0" }}>
      <button type="button" className="secondary-button" disabled={!callRpc || busy} onClick={() => void run()}
        title="キーマップ、全接続先のトラックパッド設定、ジェスチャーなど、保存済みの設定を1つの JSON ファイルに書き出します">
        全設定を書き出し
      </button>
      {note && <p className="keymap-help" role="status" style={{ margin: "6px 0 0", fontSize: 11 }}>{note}</p>}
    </div>
  );
}
