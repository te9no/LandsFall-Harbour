// @ts-nocheck -- ported unchanged from the patched bundle (hardware-facing logic kept byte for byte).
// LandsFall Harbour: USB serial over WebUSB (te9no extension).
// Chrome on Android has WebUSB, but its Web Serial lists no USB ports on most
// devices (only Bluetooth ones, or nothing). There, navigator.serial is replaced
// by a small Web Serial work-alike that drives the keyboard's USB CDC-ACM
// interfaces through WebUSB, so connecting and serial flashing work unchanged.
// Desktop browsers keep their own Web Serial.
const lfhUsbSerial = (() => {
  const CDC_COMM = 2, CDC_DATA = 10;
  const SET_LINE_CODING = 0x20, SET_CONTROL_LINE_STATE = 0x22;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const wanted = () => {
    if (typeof navigator === "undefined" || !navigator.usb) return false;
    if (/[?&]webusb=1\b/.test(location.search)) return true;
    const platform = navigator.userAgentData?.platform ?? "";
    return /Android/i.test(platform) || /Android/i.test(navigator.userAgent ?? "");
  };
  // The CDC-ACM functions of a configuration, in interface order: each data
  // interface (bulk endpoints) with the communication interface before it
  // (line coding, DTR). A ZMK keyboard can have several, e.g. a log/shell port
  // and the Studio port.
  const findAll = (device) => {
    const config = device.configuration ?? device.configurations?.[0];
    if (!config) return [];
    const out = [];
    let comm = null;
    for (const iface of config.interfaces) {
      const alt = iface.alternate ?? iface.alternates?.[0];
      if (!alt) continue;
      if (alt.interfaceClass === CDC_COMM) comm = iface;
      if (alt.interfaceClass === CDC_DATA) {
        const eps = alt.endpoints ?? [];
        const input = eps.find((e) => e.direction === "in" && e.type === "bulk");
        const output = eps.find((e) => e.direction === "out" && e.type === "bulk");
        if (input && output) out.push({ config, comm, data: { iface, input, output } });
        comm = null;
      }
    }
    return out;
  };
  const findCdc = (device) => findAll(device)[0] ?? null;
  // ZMK Studio: core.get_device_info with request ID 0, framed. Only the
  // Studio port answers it with a frame of its own.
  const PROBE = Uint8Array.from([0xab, 0x1a, 0x02, 0x08, 0x01, 0xad]);
  const withTimeout = (promise, ms) => Promise.race([promise, sleep(ms).then(() => null)]);
  class Port extends EventTarget {
    constructor(device) {
      super();
      this.device = device;
      this.streams = { readable: null, writable: null };
      this.cdc = null;
      // At most one IN transfer per endpoint: one left waiting by a timed-out
      // probe is handed to the next reader instead of racing it for data.
      this.pendingIn = new Map();
      this.opened = false;
      this.signals = { dataTerminalReady: true, requestToSend: true };
    }
    // As in Web Serial: while open, a cancelled or closed stream is replaced by
    // a fresh one, so the page can release its reader and still close the port.
    get readable() {
      if (!this.opened) return null;
      return this.streams.readable ??= this.makeReadable();
    }
    get writable() {
      if (!this.opened) return null;
      return this.streams.writable ??= this.makeWritable();
    }
    getInfo() { return { usbVendorId: this.device.vendorId, usbProductId: this.device.productId }; }
    async control(request, value, data) {
      if (!this.cdc.comm) return;
      await this.device.controlTransferOut({ requestType: "class", recipient: "interface", request, value,
        index: this.cdc.comm.interfaceNumber }, data);
    }
    async lineState() {
      await this.control(SET_CONTROL_LINE_STATE,
        (this.signals.dataTerminalReady ? 1 : 0) | (this.signals.requestToSend ? 2 : 0));
    }
    async open(options = {}) {
      if (this.opened) throw new DOMException("The port is already open.", "InvalidStateError");
      const baudRate = options.baudRate;
      if (!Number.isInteger(baudRate) || baudRate <= 0) throw new TypeError("baudRate is required.");
      const device = this.device;
      // Android can refuse the first attempt right after the permission prompt
      // or while it releases the interfaces; retry a few times before failing.
      let cdc = null, failure = null;
      for (let attempt = 0; attempt < 4 && !cdc; attempt++) {
        if (attempt) await sleep(250 * attempt);
        let stage = "open";
        try {
          if (!device.opened) await device.open();
          opened.add(device);
          stage = "configuration";
          if (!device.configuration) await device.selectConfiguration(device.configurations[0].configurationValue);
          const all = findAll(device);
          if (!all.length) throw new DOMException("このUSB機器にはシリアル（CDC）の入出力がありません。別の機器を選んでいないか確認してください。", "NotFoundError");
          stage = "claim";
          cdc = all.length === 1 || baudRate === 1200 ? await this.claim(all[0], true)
                                                       : await this.pick(all, baudRate);
        } catch (error) {
          if (error?.name === "NotFoundError") throw error;
          failure = { stage, error };
          // Permission refused, or the device held by another tab: retrying does not help.
          if (error?.name === "SecurityError") break;
          try { await device.close(); } catch { /* Nothing to release. */ }
        }
      }
      if (!cdc) {
        const { stage, error } = failure;
        if (error?.name === "SecurityError")
          throw new DOMException(`USB 機器を開く許可がありません（${error.message}）。Harbour を開いているほかのタブを閉じ、ケーブルを挿し直してから、もう一度押してください。Android の確認画面が出たら「許可」を選んでください。`, "SecurityError");
        const what = { open: "USB 機器を開けませんでした", configuration: "USB の構成を選べませんでした", claim: "USB の入出力を確保できませんでした" }[stage];
        throw new DOMException(`${what}（${error?.name ?? "Error"}: ${error?.message ?? error}）。ケーブルを挿し直し、ほかのアプリがキーボードを使っていないか確認してから、もう一度押してください。`, "NetworkError");
      }
      this.cdc = cdc;
      this.opened = true;
      try {
        await this.configure(cdc, baudRate);
      } catch {
        // A device that restarts on this line coding (1200 bps touch) may not answer.
      }
    }
    // 8 data bits, 1 stop bit, no parity; then raise DTR and RTS as Web Serial does.
    async configure(cdc, baudRate) {
      if (!cdc.comm) return;
      const coding = new Uint8Array([baudRate & 0xff, (baudRate >> 8) & 0xff, (baudRate >> 16) & 0xff, (baudRate >>> 24) & 0xff, 0, 0, 8]);
      const index = cdc.comm.interfaceNumber;
      await this.device.controlTransferOut({ requestType: "class", recipient: "interface", request: SET_LINE_CODING, value: 0, index }, coding);
      await this.device.controlTransferOut({ requestType: "class", recipient: "interface", request: SET_CONTROL_LINE_STATE,
        value: (this.signals.dataTerminalReady ? 1 : 0) | (this.signals.requestToSend ? 2 : 0), index });
    }
    // Claims a function. Without its communication interface the line coding
    // cannot be set, but the data interface alone still carries the bytes.
    async claim(cdc, required) {
      const out = { ...cdc };
      if (out.comm) {
        try { await this.device.claimInterface(out.comm.interfaceNumber); } catch { out.comm = null; }
      }
      try {
        await this.device.claimInterface(out.data.iface.interfaceNumber);
      } catch (error) {
        if (out.comm) try { await this.device.releaseInterface(out.comm.interfaceNumber); } catch { /* Not claimed. */ }
        if (required) throw error;
        return null;
      }
      return out;
    }
    takeIn(endpoint, size) {
      let promise = this.pendingIn.get(endpoint);
      if (promise) this.pendingIn.delete(endpoint);
      else promise = this.device.transferIn(endpoint, size);
      return promise;
    }
    // Waits up to ms for IN data; on timeout the transfer stays pending for the next reader.
    async readFor(cdc, ms) {
      const endpoint = cdc.data.input.endpointNumber, size = Math.max(64, cdc.data.input.packetSize || 64);
      const promise = this.takeIn(endpoint, size);
      promise.catch(() => {});
      const result = await withTimeout(promise, ms);
      if (result === null) this.pendingIn.set(endpoint, promise);
      return result;
    }
    async release(cdc) {
      this.pendingIn.delete(cdc.data.input.endpointNumber);
      for (const iface of [cdc.data.iface, cdc.comm])
        if (iface) try { await this.device.releaseInterface(iface.interfaceNumber); } catch { /* Not claimed. */ }
    }
    // Several serial functions: use the one that answers a Studio request,
    // trying the last first (ZMK adds the Studio port after the log port).
    // When none answers, keep the last one that could be claimed.
    async pick(all, baudRate) {
      const device = this.device;
      let fallback = null, failure = null;
      for (const candidate of [...all].reverse()) {
        let cdc;
        try { cdc = await this.claim(candidate, true); } catch (error) { failure = error; continue; }
        let answered = false;
        try {
          try { await this.configure(cdc, baudRate); } catch { /* Answers without it too. */ }
          const sent = device.transferOut(cdc.data.output.endpointNumber, PROBE);
          sent.catch(() => {});
          await withTimeout(sent, 300);
          let started = false;
          for (const until = Date.now() + 500; Date.now() < until && !answered; ) {
            const result = await this.readFor(cdc, until - Date.now());
            if (!result) break;
            const bytes = result.data ? new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength) : new Uint8Array();
            for (const b of bytes) {
              if (b === 0xab) started = true;
              else if (b === 0xad && started) answered = true;
            }
          }
        } catch { /* Not this one. */ }
        if (answered) {
          if (fallback) await this.release(fallback);
          // Let the rest of the answer arrive and drop it, so the page starts clean.
          await this.drain(cdc);
          return cdc;
        }
        if (!fallback) fallback = cdc;
        else await this.release(cdc);
      }
      if (fallback) return fallback;
      throw failure ?? new DOMException("No serial function could be claimed.", "NetworkError");
    }
    async drain(cdc) {
      while (await this.readFor(cdc, 60)) { /* Dropped. */ }
    }
    makeReadable() {
      const device = this.device, input = this.cdc.data.input;
      const size = Math.max(64, input.packetSize || 64);
      let stream = null, failures = 0;
      stream = new ReadableStream({
        start: (controller) => { this.readController = controller; },
        pull: async (controller) => {
          for (;;) {
            let result;
            try {
              result = await this.takeIn(input.endpointNumber, size);
              failures = 0;
            } catch (error) {
              // A transfer error on a device that is still there is retried;
              // closing or unplugging ends the stream quietly.
              if (!this.closing && this.opened && device.opened && ++failures <= 3) {
                await sleep(50 * failures);
                try { await device.clearHalt("in", input.endpointNumber); } catch { /* Retry anyway. */ }
                continue;
              }
              if (this.streams.readable === stream) this.streams.readable = null;
              if (this.closing || !this.opened || !device.opened) {
                try { controller.close(); } catch { /* Already cancelled. */ }
              } else {
                this.lost(error);
                try { controller.error(this.describe("USB からの受信に失敗しました", error)); } catch { /* Already cancelled. */ }
              }
              return;
            }
            if (result.status === "stall") {
              try { await device.clearHalt("in", input.endpointNumber); } catch { /* Next read retries. */ }
              continue;
            }
            if (result.data && result.data.byteLength) {
              const bytes = new Uint8Array(result.data.buffer, result.data.byteOffset, result.data.byteLength).slice();
              try { controller.enqueue(bytes); } catch { /* Cancelled meanwhile: dropped. */ }
              return;
            }
          }
        },
        cancel: () => { if (this.streams.readable === stream) this.streams.readable = null; },
      });
      return stream;
    }
    makeWritable() {
      const device = this.device, output = this.cdc.data.output;
      let stream = null;
      const done = () => { if (this.streams.writable === stream) this.streams.writable = null; };
      stream = new WritableStream({
        write: async (chunk) => {
          const bytes = chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
          for (let at = 0, failures = 0; at < bytes.length; ) {
            const piece = bytes.subarray(at, at + 4096);
            let result;
            try {
              result = await device.transferOut(output.endpointNumber, piece);
            } catch (error) {
              if (!this.closing && device.opened && ++failures <= 3) {
                await sleep(50 * failures);
                try { await device.clearHalt("out", output.endpointNumber); } catch { /* Retry anyway. */ }
                continue;
              }
              const reason = this.describe("USB への送信に失敗しました", error);
              // The page waits on the readable side: let it see why.
              try { this.readController?.error(reason); } catch { /* Already closed. */ }
              throw reason;
            }
            if (result.status === "stall") { await device.clearHalt("out", output.endpointNumber); continue; }
            at += result.bytesWritten || piece.length;
          }
        },
        close: done,
        abort: done,
      });
      return stream;
    }
    async setSignals(signals = {}) {
      if (!this.opened) throw new DOMException("The port is closed.", "InvalidStateError");
      for (const key of ["dataTerminalReady", "requestToSend"]) if (key in signals) this.signals[key] = !!signals[key];
      await this.lineState();
    }
    async getSignals() {
      return { dataCarrierDetect: false, clearToSend: false, ringIndicator: false, dataSetReady: false };
    }
    async close() {
      if (!this.opened) throw new DOMException("The port is already closed.", "InvalidStateError");
      if (this.streams.readable?.locked || this.streams.writable?.locked)
        throw new DOMException("The port has a locked stream.", "InvalidStateError");
      this.closing = true;
      try {
        try { await this.streams.readable?.cancel(); } catch { /* Already gone. */ }
        try { await this.streams.writable?.abort(); } catch { /* Already gone. */ }
        if (this.device.opened) {
          try { this.signals.dataTerminalReady = false; await this.lineState(); } catch { /* Unplugged or restarting. */ }
          if (this.cdc) await this.release(this.cdc);
          try { await this.device.close(); } catch { /* Unplugged. */ }
          opened.delete(this.device);
        }
      } finally {
        this.streams = { readable: null, writable: null };
        this.pendingIn.clear();
        this.opened = this.closing = false;
        this.signals = { dataTerminalReady: true, requestToSend: true };
      }
    }
    describe(what, error) {
      return new DOMException(`${what}（${error?.name ?? "Error"}: ${error?.message ?? error}）。ケーブルを挿し直してから、もう一度接続してください。`, "NetworkError");
    }
    lost() {
      this.opened = false;
      this.streams = { readable: null, writable: null };
    }
    async forget() {
      if (this.opened) try { await this.close(); } catch { /* Best effort. */ }
      await this.device.forget?.();
    }
  }
  const ports = new WeakMap();
  const opened = new Set(); // Devices this page has open, closed when it is hidden for good.
  const portOf = (device) => {
    let port = ports.get(device);
    if (!port) { port = new Port(device); ports.set(device, port); }
    return port;
  };
  const isSerial = (device) => !!findCdc(device);
  class Serial extends EventTarget {
    async requestPort(options = {}) {
      const filters = (options.filters ?? []).map((f) => {
        const out = {};
        if (f.usbVendorId !== undefined) out.vendorId = f.usbVendorId;
        if (f.usbProductId !== undefined) out.productId = f.usbProductId;
        return out;
      }).filter((f) => Object.keys(f).length);
      // Without filters, list ZMK keyboards and USB devices with a serial (CDC) interface.
      const device = await navigator.usb.requestDevice({ filters: filters.length ? filters
        : [{ vendorId: 0x1d50, productId: 0x615e }, { classCode: CDC_COMM }, { classCode: CDC_DATA }] });
      if (!isSerial(device)) throw new DOMException("選んだUSB機器にはシリアル（CDC）の入出力がありません。", "NotFoundError");
      return portOf(device);
    }
    async getPorts() {
      return (await navigator.usb.getDevices()).filter(isSerial).map(portOf);
    }
  }
  const serial = new Serial();
  const install = () => {
    if (!wanted()) return false;
    navigator.usb.addEventListener?.("connect", (event) => {
      if (isSerial(event.device)) serial.dispatchEvent(Object.assign(new Event("connect"), { port: portOf(event.device) }));
    });
    navigator.usb.addEventListener?.("disconnect", (event) => {
      const port = ports.get(event.device);
      if (!port) return;
      port.lost();
      port.dispatchEvent(new Event("disconnect"));
      serial.dispatchEvent(Object.assign(new Event("disconnect"), { port }));
    });
    addEventListener("pagehide", () => {
      for (const device of opened) try { device.close(); } catch { /* Gone. */ }
    });
    Object.defineProperty(navigator, "serial", { value: serial, configurable: true });
    return true;
  };
  return { installed: install(), Port, Serial, findCdc, sleep };
})();
export default lfhUsbSerial;
