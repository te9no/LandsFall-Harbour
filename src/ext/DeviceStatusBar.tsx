// te9no extension: firmware build and battery line, and the update notice.
// Firmware: landsfall.trackpad Request.get_status (1000) -> Response.status (1000).
import { useEffect, useState } from "react";
import type { StudioRpcCall } from "../studioRpc";
import { TRACKPAD_SUBSYSTEM } from "../trackpadSettingsProtocol";
import { appendMessage, EXT_FIELD, num, readRecord, sint, sub } from "./proto";

type Battery = { valid: boolean; percent: number; millivolts: number; usb: boolean; ageMs: number; result: number; known: boolean };
type DeviceStatus = { commit: string; modified: boolean; centralSide: "left" | "right"; central: Battery | null; peripheral: Battery | null };

const REQUEST = appendMessage(new Uint8Array(), EXT_FIELD, new Uint8Array());
const STALE_MS = 180000;

function battery(bytes: Uint8Array | null): Battery | null {
  if (!bytes) return null;
  const m = readRecord(bytes);
  return { valid: num(m, 1) !== 0, percent: num(m, 2), millivolts: num(m, 3), usb: num(m, 4) !== 0,
    ageMs: num(m, 5), result: sint(m, 6), known: num(m, 7) !== 0 };
}

/** null when the firmware answered with something other than a status. */
export function decodeDeviceStatus(payload: Uint8Array): DeviceStatus | null {
  const status = sub(readRecord(payload), EXT_FIELD);
  if (!status) return null;
  const m = readRecord(status), commit = sub(m, 1);
  return { commit: commit ? new TextDecoder().decode(commit) : "", modified: num(m, 2) !== 0,
    centralSide: num(m, 3) === 1 ? "right" : "left", central: battery(sub(m, 4)), peripheral: battery(sub(m, 5)) };
}

async function bundledCommit(): Promise<string | null> {
  try {
    const response = await fetch(new URL("firmware/manifest.json", document.baseURI).href, { cache: "no-store" });
    const data = response.ok ? await response.json() : null;
    return typeof data?.source?.commit === "string" ? data.source.commit : null;
  } catch {
    return null;
  }
}

function batteryText(value: Battery | null): string {
  if (!value || !value.known || value.ageMs > STALE_MS) return "—";
  if (!value.valid) return value.result === -16 ? "測定待ち" : "測定不可";
  return `${value.percent}%${value.usb ? "（USB給電中）" : ""}`;
}

function low(value: Battery | null): boolean {
  return !!value && value.known && value.valid && !value.usb && value.ageMs <= STALE_MS && value.percent <= 20;
}

type State = { kind: "idle" } | { kind: "ready"; status: DeviceStatus };

export default function DeviceStatusBar({ callRpc }: { callRpc: StudioRpcCall | null }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [bundled, setBundled] = useState<string | null>(null);
  useEffect(() => { void bundledCommit().then(setBundled); }, []);
  useEffect(() => {
    if (!callRpc) { setState({ kind: "idle" }); return; }
    let live = true, timer: ReturnType<typeof setTimeout> | undefined, index: number | null = null, busy = false;
    const ask = async () => {
      if (!live || busy) return;
      busy = true;
      try {
        if (index === null) {
          const list = await callRpc({ custom: { listCustomSubsystems: {} } }, 6000, "状態の対応確認");
          const found = list.custom?.listCustomSubsystems?.subsystems.find((s) => s.identifier === TRACKPAD_SUBSYSTEM);
          if (!found) { live = false; return; }
          index = found.index;
        }
        const payload = (await callRpc({ custom: { call: { subsystemIndex: index, payload: REQUEST } } }, 6000, "状態の取得")).custom?.call?.payload;
        const status = payload ? decodeDeviceStatus(payload) : null;
        if (!live) return;
        // Firmware without the extension (upstream builds) answers with an error: show nothing.
        if (!status) { live = false; return; }
        setState({ kind: "ready", status });
      } catch {
        // Locked, busy or disconnected: keep the last state and try again later.
      } finally {
        busy = false;
      }
    };
    // Each request starts a measurement and returns the previous one, so the
    // first answers come in quick succession; afterwards once a minute.
    let count = 0;
    const loop = () => {
      if (!live) return;
      void ask().finally(() => { if (live) timer = setTimeout(loop, ++count < 3 ? 1500 : 60000); });
    };
    loop();
    return () => { live = false; clearTimeout(timer); };
  }, [callRpc]);
  if (state.kind === "idle") return null;
  const { status } = state;
  const sides = status.centralSide === "left" ? [status.central, status.peripheral] : [status.peripheral, status.central];
  const known = /^[0-9a-f]{7,}$/.test(status.commit);
  const differs = known && !!bundled && !bundled.startsWith(status.commit);
  const lowSides = sides.map(low);
  return (
    <>
      <p className="keymap-help" role="status" style={{ margin: "4px 0" }}>
        ファームウェア {known ? status.commit.slice(0, 7) : "版不明"}{status.modified ? "（開発ビルド）" : ""}
        {" ／ "}電池 左 {batteryText(sides[0])}・右 {batteryText(sides[1])}
      </p>
      {differs && <p className="notice" role="status">
        Harbour に同梱のファームウェア（{bundled.slice(0, 7)}）と版が異なります。接続を終了し、「ファームウェアを書き込む」から左右とも更新できます。
      </p>}
      {(lowSides[0] || lowSides[1]) && <p className="notice" role="status">
        {lowSides[0] && lowSides[1] ? "左右" : lowSides[0] ? "左" : "右"}の電池残量が少なくなっています。CR2032 を 2 個とも交換してください。
      </p>}
    </>
  );
}
