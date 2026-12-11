// @ts-nocheck -- ported unchanged from the patched bundle (hardware-facing logic kept byte for byte).
import * as B from "react";
import * as h from "react/jsx-runtime";
// LandsFall Harbour firmware flashing (te9no extension).
// The keyboard must be in
// its UF2 bootloader, where it appears as a USB drive; the user picks that drive
// and the bundled UF2 is written to it.
const lfhFirmware = {
  UF2_FAMILY_NRF52840: 0xada52840,
  APP_START: 0x27000, // XIAO nRF52840 with SoftDevice S140 v7.
  url(name) {
    return new URL(`firmware/${name}`, document.baseURI).href;
  },
  async manifest() {
    const response = await fetch(lfhFirmware.url("manifest.json"), { cache: "no-store" });
    if (!response.ok) throw new Error("ファームウェアの一覧を取得できませんでした。");
    const data = await response.json();
    if (data?.format !== "landsfall-harbour-firmware" || data.version !== 1 || !Array.isArray(data.files))
      throw new Error("ファームウェアの一覧の形式が正しくありません。");
    return data;
  },
  // Structure, target family and start address of a UF2 image.
  check(bytes) {
    if (!bytes.length || bytes.length % 512) return "UF2 のサイズが正しくありません。";
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const total = bytes.length / 512;
    let lowest = Infinity;
    for (let i = 0; i < total; i++) {
      const at = i * 512;
      if (view.getUint32(at, true) !== 0x0a324655 || view.getUint32(at + 4, true) !== 0x9e5d5157 ||
          view.getUint32(at + 508, true) !== 0x0ab16f30 || view.getUint32(at + 20, true) !== i ||
          view.getUint32(at + 24, true) !== total)
        return "UF2 の構造が正しくありません。";
      if (!(view.getUint32(at + 8, true) & 0x2000) || view.getUint32(at + 28, true) !== lfhFirmware.UF2_FAMILY_NRF52840)
        return "nRF52840 用の UF2 ではありません。";
      lowest = Math.min(lowest, view.getUint32(at + 12, true));
    }
    return lowest === lfhFirmware.APP_START ? null : "XIAO（S140 v7）用の UF2 ではありません。";
  },
  async download(file) {
    const response = await fetch(lfhFirmware.url(file.name), { cache: "no-store" });
    if (!response.ok) throw new Error("ファームウェアをダウンロードできませんでした。");
    const bytes = new Uint8Array(await response.arrayBuffer());
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const hex = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
    if (bytes.length !== file.size || hex !== file.sha256)
      throw new Error("ダウンロードしたファームウェアが一覧と一致しません。再読み込みしてからやり直してください。");
    const problem = lfhFirmware.check(bytes);
    if (problem) throw new Error(problem);
    return bytes;
  },
  // The bootloader drive carries INFO_UF2.TXT. Returns its model line.
  async inspect(drive) {
    let text;
    try {
      text = await (await (await drive.getFileHandle("INFO_UF2.TXT")).getFile()).text();
    } catch {
      throw new Error("選んだフォルダーは UF2 ブートローダーのドライブではありません（INFO_UF2.TXT がありません）。");
    }
    const line = (key) => text.split(/\r?\n/).find((l) => l.startsWith(key))?.slice(key.length).trim() ?? "";
    const model = line("Model:"), board = line("Board-ID:"), softdevice = line("SoftDevice:");
    if (!/nRF52840/i.test(`${model} ${board}`))
      throw new Error(`nRF52840 のブートローダーではありません（${model || board || "機種不明"}）。`);
    if (softdevice && !/S140\D+7\./.test(softdevice))
      throw new Error(`SoftDevice が S140 v7 ではありません（${softdevice}）。このファームウェアは書き込めません。`);
    return model || board;
  },
  // Returns true when the write was confirmed, false when the drive went away
  // at the end, which is what a bootloader does once the last block arrives.
  async write(drive, bytes) {
    const handle = await drive.getFileHandle("firmware.uf2", { create: true });
    const writable = await handle.createWritable();
    let written = false;
    try {
      await writable.write(bytes);
      written = true;
      await writable.close();
      return true;
    } catch (error) {
      if (written) return false;
      throw error;
    }
  },
};
// Serial firmware update without the reset button or a drive picker: a 1200 bps
// touch restarts the keyboard into its bootloader, whose USB serial port takes
// the image with the Nordic HCI/SLIP DFU protocol (as adafruit-nrfutil does).
const lfhDfu = {
  APP: { usbVendorId: 0x1d50, usbProductId: 0x615e }, // LandsFall application.
  BOOT_VENDORS: [0x2886, 0x239a],                    // Seeed and Adafruit bootloaders.
  PACKET: 512, PAGE: 4096, PAGE_ERASE_MS: 89.7, PAGE_WRITE_MS: 102.4, ACK_MS: 1000,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  supported: () => typeof navigator !== "undefined" && !!navigator.serial,
  isApp: (port) => { const i = port.getInfo(); return i.usbVendorId === lfhDfu.APP.usbVendorId && i.usbProductId === lfhDfu.APP.usbProductId; },
  isBoot: (port) => lfhDfu.BOOT_VENDORS.includes(port.getInfo().usbVendorId),
  crc16(bytes, crc = 0xffff) {
    for (const b of bytes) {
      crc = ((crc >> 8) & 0xff) | ((crc << 8) & 0xff00);
      crc ^= b;
      crc ^= (crc & 0xff) >> 4;
      crc ^= (crc << 12) & 0xffff;
      crc ^= ((crc & 0xff) << 5) & 0xffff;
    }
    return crc & 0xffff;
  },
  // The application image of a checked UF2, from its start address.
  uf2ToBin(uf2) {
    const view = new DataView(uf2.buffer, uf2.byteOffset, uf2.byteLength);
    let end = 0;
    for (let at = 0; at < uf2.length; at += 512) end = Math.max(end, view.getUint32(at + 12, true) + view.getUint32(at + 16, true));
    const bin = new Uint8Array(end - lfhFirmware.APP_START).fill(0xff);
    for (let at = 0; at < uf2.length; at += 512)
      bin.set(uf2.subarray(at + 32, at + 32 + view.getUint32(at + 16, true)), view.getUint32(at + 12, true) - lfhFirmware.APP_START);
    return bin;
  },
  int32: (...values) => values.flatMap((v) => [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff]),
  // Init packet of DFU 0.5: device type and revision, application version,
  // any SoftDevice, CRC16 of the image.
  initPacket(bin) {
    const crc = lfhDfu.crc16(bin);
    return [0x52, 0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01, 0x00, 0xfe, 0xff, crc & 0xff, crc >> 8];
  },
  // One reliable HCI packet (type 14) with header checksum and CRC16, SLIP framed.
  frame(seq, payload) {
    const length = payload.length;
    const header = [seq | (((seq + 1) % 8) << 3) | 0x40 | 0x80, 14 | ((length & 0x0f) << 4), (length & 0xff0) >> 4];
    header.push((~(header[0] + header[1] + header[2]) + 1) & 0xff);
    const body = [...header, ...payload], crc = lfhDfu.crc16(body);
    body.push(crc & 0xff, crc >> 8);
    const out = [0xc0];
    for (const b of body) b === 0xc0 ? out.push(0xdb, 0xdc) : b === 0xdb ? out.push(0xdb, 0xdd) : out.push(b);
    out.push(0xc0);
    return Uint8Array.from(out);
  },
  async touch(port) {
    await port.open({ baudRate: 1200 });
    await lfhDfu.sleep(100);
    try { await port.close(); } catch { /* The keyboard may already be restarting. */ }
  },
  // A bootloader port this page may already use, once it has enumerated.
  async findBoot(waitMs) {
    for (const until = Date.now() + waitMs; ; ) {
      const port = (await navigator.serial.getPorts()).find(lfhDfu.isBoot);
      if (port || Date.now() >= until) return port ?? null;
      await lfhDfu.sleep(250);
    }
  },
  async appReturned(waitMs) {
    for (const until = Date.now() + waitMs; Date.now() < until; await lfhDfu.sleep(500))
      if ((await navigator.serial.getPorts()).some(lfhDfu.isApp)) return true;
    return false;
  },
  async send(port, bin, progress) {
    await port.open({ baudRate: 115200 });
    const received = [];
    let wake = null, reading = true;
    const reader = port.readable.getReader(), writer = port.writable.getWriter();
    const pump = (async () => {
      try {
        while (reading) {
          const { value, done } = await reader.read();
          if (done) break;
          received.push(...value);
          wake?.();
        }
      } catch { /* Closed or unplugged; the next acknowledgement times out. */ }
    })();
    // Removes one SLIP frame from the input; false when none arrived in time.
    const acknowledged = async () => {
      const until = Date.now() + lfhDfu.ACK_MS;
      for (;;) {
        const first = received.indexOf(0xc0), second = first < 0 ? -1 : received.indexOf(0xc0, first + 1);
        if (second >= 0) { received.splice(0, second + 1); return true; }
        const left = until - Date.now();
        if (left <= 0) return false;
        await Promise.race([new Promise((resolve) => { wake = resolve; }), lfhDfu.sleep(left)]);
      }
    };
    let seq = 0, silent = 0;
    const packet = async (payload, what) => {
      seq = (seq + 1) % 8;
      await writer.write(lfhDfu.frame(seq, payload));
      if (await acknowledged()) { silent = 0; return; }
      // The reference tool carries on after a missed acknowledgement; a run of
      // them means nothing is listening.
      if (what !== "data" || ++silent >= 3) throw new Error(`ブートローダーが応答しません（${what}）。書き込みを中止しました。`);
    };
    try {
      try { await port.setSignals({ dataTerminalReady: true }); } catch { /* Not every platform has it. */ }
      await lfhDfu.sleep(100);
      const pages = Math.floor(bin.length / lfhDfu.PAGE) + 1;
      progress("消去中…");
      await packet(lfhDfu.int32(3, 4, 0, 0, bin.length), "start");
      await lfhDfu.sleep(Math.max(500, pages * lfhDfu.PAGE_ERASE_MS));
      await packet([...lfhDfu.int32(1), ...lfhDfu.initPacket(bin), 0, 0], "init");
      for (let at = 0, count = 0; at < bin.length; at += lfhDfu.PACKET, count++) {
        await packet([...lfhDfu.int32(4), ...bin.subarray(at, at + lfhDfu.PACKET)], "data");
        if (count % 8 === 0) {
          progress(`書き込み中 ${Math.floor((at * 100) / bin.length)}%`);
          await lfhDfu.sleep(lfhDfu.PAGE_WRITE_MS);
        }
      }
      await lfhDfu.sleep(lfhDfu.PAGE_WRITE_MS);
      await packet(lfhDfu.int32(5), "stop");
      progress("書き込み中 100%");
    } finally {
      reading = false;
      try { await reader.cancel(); } catch { /* Already gone. */ }
      await pump;
      try { reader.releaseLock(); writer.releaseLock(); await port.close(); } catch { /* The bootloader restarts on its own. */ }
    }
  },
};
function LfhFirmwarePanel() {
  const [data, setData] = B.useState(null),
    [central, setCentral] = B.useState("left"),
    [side, setSide] = B.useState("left"),
    [kind, setKind] = B.useState("firmware"),
    [done, setDone] = B.useState({ left: false, right: false }),
    [busy, setBusy] = B.useState(false),
    [message, setMessage] = B.useState(null),
    [failed, setFailed] = B.useState(false),
    [waiting, setWaiting] = B.useState(null); // Image waiting for a bootloader port.
  const supported = typeof window !== "undefined" && typeof window.showDirectoryPicker === "function";
  const load = (event) => {
    if (!event.currentTarget.open || data) return;
    lfhFirmware.manifest().then(setData).catch((error) => {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "ファームウェアの一覧を取得できませんでした。");
    });
  };
  const reset = kind === "reset";
  const file = (reset ? data?.reset : data?.files.find((f) => f.central === central && f.side === side)) ?? null;
  const sideName = (id) => (id === "left" ? "左" : "右");
  const other = side === "left" ? "right" : "left";
  const flash = async () => {
    if (!file) return;
    setBusy(true);
    setFailed(false);
    setMessage("書き込み先のドライブを選んでください。");
    try {
      let drive;
      try {
        drive = await window.showDirectoryPicker({ id: "lfh-uf2", mode: "readwrite" });
      } catch (error) {
        if (error?.name === "AbortError") {
          setMessage(null);
          return;
        }
        throw error;
      }
      const model = await lfhFirmware.inspect(drive);
      setMessage(`${model} へ書き込む準備をしています…`);
      const bytes = await lfhFirmware.download(file);
      setMessage(`${model} へ書き込んでいます。ケーブルを抜かないでください…`);
      const confirmed = await lfhFirmware.write(drive, bytes);
      const result = confirmed ? "書き込みました。" : "書き込みを送りました。ドライブが切断されたため完了は確認できていません。";
      if (reset) {
        setKind("firmware");
        setMessage(`${result}${sideName(side)}側の設定とペアリングを消去するイメージです。ドライブが消えたら、もう一度リセットボタンを 2 回押し、続けて通常のファームウェアを書き込んでください。`);
      } else {
        const both = done[other];
        setDone({ ...done, [side]: true });
        setMessage(`${result}キーボードが再起動してドライブが消えれば成功です。` +
          (both ? "左右とも書き込みました。「USB で接続」から接続してください。" : `続けて${sideName(other)}側も同じ構成で書き込んでください。`));
      }
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "書き込めませんでした。");
    } finally {
      setBusy(false);
    }
  };
  const finished = (result) => {
    if (reset) {
      setKind("firmware");
      setMessage(`${result}${sideName(side)}側の設定とペアリングを消去するイメージです。続けて通常のファームウェアを書き込んでください。`);
    } else {
      const both = done[other];
      setDone({ ...done, [side]: true });
      setMessage(result + (both ? "左右とも書き込みました。「USB で接続」から接続してください。" : `続けて${sideName(other)}側も同じ構成で書き込んでください。`));
    }
  };
  // Second half of the serial update, once a bootloader port is at hand.
  const sendTo = async (port, bin) => {
    setWaiting(null);
    await lfhDfu.send(port, bin, (text) => setMessage(`${text} ケーブルを抜かないでください。`));
    setMessage("書き込みを送りました。キーボードの再起動を待っています…");
    const back = reset || (await lfhDfu.appReturned(25000));
    finished(back ? "書き込みました。" : "書き込みを送りましたが、再起動は確認できませんでした。キーボードが動作するか確認してください。");
  };
  const guarded = async (work) => {
    setBusy(true);
    setFailed(false);
    try {
      await work();
    } catch (error) {
      if (error?.name === "NotFoundError") { setMessage(null); return; } // Picker dismissed.
      setFailed(true);
      setMessage(error instanceof Error ? error.message : "書き込めませんでした。");
    } finally {
      setBusy(false);
    }
  };
  const serial = () => guarded(async () => {
    if (!file) return;
    setWaiting(null);
    setMessage(`${sideName(side)}側のポートを選んでください。`);
    const port = await navigator.serial.requestPort({
      filters: [lfhDfu.APP, ...lfhDfu.BOOT_VENDORS.map((usbVendorId) => ({ usbVendorId }))] });
    setMessage("ファームウェアを準備しています…");
    const bin = lfhDfu.uf2ToBin(await lfhFirmware.download(file));
    if (lfhDfu.isBoot(port)) return sendTo(port, bin); // Already in the bootloader.
    setMessage("ブートローダーへ切り替えています…");
    await lfhDfu.touch(port);
    const boot = await lfhDfu.findBoot(8000);
    if (boot) return sendTo(boot, bin);
    // First use, or firmware without the 1200 bps touch: the browser needs a
    // click to offer the bootloader's port.
    setWaiting(bin);
    setMessage("ブートローダーのポートを使う許可が必要です。「ブートローダーのポートを選んで続ける」を押してください。一覧に出ない場合は、リセットボタンをすばやく 2 回押してからもう一度押してください。");
  });
  const resume = () => guarded(async () => {
    const bin = waiting;
    const port = (await lfhDfu.findBoot(0)) ??
      (await navigator.serial.requestPort({ filters: lfhDfu.BOOT_VENDORS.map((usbVendorId) => ({ usbVendorId })) }));
    await sendTo(port, bin);
  });
  const choice = (label, value, set, options) =>
    h.jsxs("label", {
      style: { display: "flex", flexDirection: "column", gap: 4, fontSize: 12, textAlign: "left" },
      children: [
        label,
        h.jsx("select", {
          value,
          disabled: busy,
          onChange: (event) => { set(event.target.value); setMessage(null); setFailed(false); if (set === setCentral) setDone({ left: false, right: false }); },
          children: options.map(([id, text]) => h.jsx("option", { value: id, children: text }, id)),
        }),
      ],
    });
  return h.jsxs("details", {
    className: "lfh-firmware",
    style: { marginTop: 28, maxWidth: 520, width: "100%" },
    onToggle: load,
    children: [
      h.jsx("summary", { style: { cursor: "pointer", fontSize: 13 }, children: "ファームウェアを書き込む" }),
      !supported &&
        h.jsx("p", { className: "notice", role: "status", children: "このブラウザではドライブへ書き込めません。デスクトップ版の Chrome または Edge で開いてください。" }),
      h.jsxs("ol", {
        className: "keymap-help",
        style: { textAlign: "left", paddingLeft: 18 },
        children: [
          h.jsx("li", { children: "書き込む側だけを USB でつなぎ、下で構成と左右を選びます。" }),
          h.jsx("li", { children: "「自動で書き込む」を押してポートを選びます。対応ファームウェアなら、そのままブートローダーへ切り替わって書き込まれます。" }),
          h.jsx("li", { children: "自動で進まない場合は、リセットボタンをすばやく 2 回押して USB ドライブ（XIAO-SENSE など）を出し、「ドライブを選んで書き込む」で現れたドライブを選びます。" }),
          h.jsx("li", { children: "左右とも同じ構成で書き込みます。片方だけ更新すると左右の通信ができません。" }),
        ],
      }),
      data &&
        h.jsxs("div", {
          style: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, margin: "12px 0" },
          children: [
            choice("構成", central, setCentral, [["left", "左がセントラル（標準）"], ["right", "右がセントラル"]]),
            choice("書き込む側", side, setSide, [["left", `左${done.left ? "（書き込み済み）" : ""}`], ["right", `右${done.right ? "（書き込み済み）" : ""}`]]),
            data.reset && choice("書き込む内容", kind, setKind, [["firmware", "ファームウェア"], ["reset", "設定の消去（settings reset）"]]),
          ],
        }),
      data &&
        h.jsx("p", {
          className: "keymap-help",
          style: { textAlign: "left", wordBreak: "break-all" },
          children: !file
            ? "この組み合わせのファームウェアはありません。"
            : reset
              ? `${file.name}（${Math.round(file.size / 1024)} KB）。保存済みの設定とペアリングをすべて消去します。左右どちらにも使えます。消去後は通常のファームウェアを書き込み直してください。`
              : `${file.name}（${file.role === "central" ? "セントラル" : "ペリフェラル"}・${Math.round(file.size / 1024)} KB）／ ${data.source?.branch ?? ""} ${String(data.source?.commit ?? "").slice(0, 7)} ／ ${data.builtAt ?? ""}`,
        }),
      h.jsxs("div", {
        style: { display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center" },
        children: [
          lfhDfu.supported() && h.jsx("button", {
            className: "primary-button",
            type: "button",
            title: "リセットボタンを押さずに、USB シリアル経由で書き込みます",
            disabled: !file || busy,
            onClick: () => { serial(); },
            children: busy ? "書き込み中…" : "自動で書き込む",
          }),
          waiting && h.jsx("button", {
            className: "primary-button",
            type: "button",
            disabled: busy,
            onClick: () => { resume(); },
            children: "ブートローダーのポートを選んで続ける",
          }),
          h.jsx("button", {
            className: "secondary-button",
            type: "button",
            disabled: !supported || !file || busy,
            onClick: () => { flash(); },
            children: busy ? "書き込み中…" : "ドライブを選んで書き込む",
          }),
        ],
      }),
      message && h.jsx("p", { className: failed ? "error" : "keymap-help", role: failed ? "alert" : "status", children: message }),
      !busy && !failed && !reset && done[side] && !done[other] &&
        h.jsx("button", {
          className: "secondary-button",
          type: "button",
          onClick: () => { setSide(other); setMessage(`${sideName(other)}側を USB でつなぎ、リセットボタンを 2 回押してから「ドライブを選んで書き込む」を押してください。`); },
          children: `次は${sideName(other)}側を書き込む`,
        }),
    ],
  });
}
export { lfhDfu, lfhFirmware };
export default LfhFirmwarePanel;
