// te9no extension: ZMK Studio over the wireless link (GATT), next to the
// upstream USB serial transport. The firmware's wireless Studio transport needs an
// encrypted link, so the keyboard must already be paired with this computer.
import { connect as connectGatt } from "@zmkfirmware/zmk-studio-ts-client/transport/gatt";
import { UserCancelledError } from "@zmkfirmware/zmk-studio-ts-client/transport/errors";
import type { HarbourSerialTransport } from "../serialTransport";

export function wirelessAvailable(): boolean {
  // The property name is the browser API's.
  return typeof navigator !== "undefined" && "bluetooth" in navigator;
}

function explain(cause: unknown): Error {
  const detail = cause instanceof Error ? cause.message : String(cause);
  if (cause instanceof DOMException && (cause.name === "SecurityError" || cause.name === "NotAllowedError")) {
    return new Error(`無線接続の利用が許可されませんでした。（${detail}）`);
  }
  return new Error("無線で接続できませんでした。キーボードがこのコンピューターとペアリング済みで、" +
    `この接続先に切り替わっていることを確認してください。（${detail}）`);
}

export async function connectWireless(): Promise<HarbourSerialTransport> {
  let transport: Awaited<ReturnType<typeof connectGatt>>;
  try {
    transport = await connectGatt();
  } catch (cause) {
    // The app treats a dismissed chooser like a dismissed serial port picker.
    if (cause instanceof UserCancelledError) throw new DOMException("無線接続の選択を取り消しました。", "NotFoundError");
    throw explain(cause);
  }
  let closed = false;
  return {
    ...transport,
    label: `無線: ${transport.label}`,
    // Aborting disconnects GATT; there is no port to wait for.
    close: async () => {
      if (closed) return;
      closed = true;
      transport.abortController.abort();
    },
  };
}
