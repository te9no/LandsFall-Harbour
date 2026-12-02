const lfhKeymapFile = (() => {
  const FORMAT = "landsfall-harbour-keymap";
  const VERSION = 1;
  const MAX_FILE_BYTES = 1024 * 1024;
  const isParam = (v) => Number.isInteger(v) && v >= 0 && v <= 4294967295;
  const behaviorName = (id, details, names) =>
    details[id]?.displayName ?? names[id] ?? null;
  const isLayerParam = (detail, key, param1) =>
    di(detail, key, param1).some((d) => d.layerId !== void 0);

  function build(data, details, names, device) {
    return {
      format: FORMAT,
      version: VERSION,
      exportedAt: new Date().toISOString(),
      device: device ?? null,
      layers: data.layers.map((layer, index) => ({
        index,
        id: layer.id,
        name: layer.name ?? "",
        bindings: layer.bindings.map((b) => ({
          behavior: behaviorName(b.behaviorId, details, names),
          behaviorId: b.behaviorId,
          param1: b.param1,
          param2: b.param2,
        })),
      })),
    };
  }

  function download(file) {
    const device = String(file.device ?? "keyboard")
      .replace(/[^\w.-]+/g, "_")
      .slice(0, 40);
    const stamp = file.exportedAt.slice(0, 19).replace(/[:T]/g, "-");
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(file, null, 2) + "\n"], {
        type: "application/json",
      }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = `keymap-${device}-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function pick() {
    return new Promise((resolve, reject) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,application/json";
      input.addEventListener("change", () => {
        const f = input.files?.[0];
        if (!f) return resolve(null);
        if (f.size > MAX_FILE_BYTES)
          return reject(new Error("ファイルが大きすぎます。"));
        f.text()
          .then((text) => {
            try {
              resolve(JSON.parse(text));
            } catch {
              reject(new Error("JSON として読み取れないファイルです。"));
            }
          })
          .catch(() => reject(new Error("ファイルを読み込めませんでした。")));
      });
      input.addEventListener("cancel", () => resolve(null));
      input.click();
    });
  }

  function plan(file, data, details, names) {
    if (!file || file.format !== FORMAT || !Array.isArray(file.layers))
      throw new Error("LandsFall Harbour のキーマップファイルではありません。");
    if (file.version !== VERSION)
      throw new Error(`対応していないファイル形式です (version ${file.version})。`);

    const byName = new Map();
    for (const [id, d] of Object.entries(details))
      d?.displayName && !byName.has(d.displayName) && byName.set(d.displayName, Number(id));
    for (const [id, n] of Object.entries(names))
      n && !byName.has(n) && byName.set(n, Number(id));

    // Layer-id parameters (&mo, &lt, &to ...) follow layer order, not raw ids.
    const layerIdMap = new Map();
    file.layers.forEach((l, i) => {
      const cur = data.layers[i];
      cur && Number.isInteger(l?.id) && layerIdMap.set(l.id, cur.id);
    });

    const result = {
      drafts: [],
      nameDrafts: {},
      unknown: new Set(),
      invalid: 0,
      extraLayers: Math.max(0, file.layers.length - data.layers.length),
      keyMismatch: 0,
    };
    const maxName = data.maxLayerNameLength || 20;

    data.layers.forEach((cur, i) => {
      const src = file.layers[i];
      if (!src) return;
      if (!Array.isArray(src.bindings))
        throw new Error(`レイヤー ${i} のキー割り当てが不正です。`);
      if (src.bindings.length !== cur.bindings.length) result.keyMismatch++;
      const name = typeof src.name === "string" ? src.name.trim().slice(0, maxName) : "";
      if (name && name !== cur.name) result.nameDrafts[cur.id] = name;

      cur.bindings.forEach((old, pos) => {
        const b = src.bindings[pos];
        if (!b || typeof b !== "object") return;
        let id;
        if (typeof b.behavior === "string" && b.behavior) {
          id = byName.get(b.behavior);
          if (id === void 0) {
            result.unknown.add(b.behavior);
            return;
          }
        } else if (Number.isInteger(b.behaviorId) && details[b.behaviorId]) {
          id = b.behaviorId;
        } else {
          result.invalid++;
          return;
        }
        const detail = details[id];
        let { param1, param2 } = b;
        if (!isParam(param1) || !isParam(param2)) {
          result.invalid++;
          return;
        }
        if (isLayerParam(detail, "param1", param1)) {
          if (!layerIdMap.has(param1)) return void result.invalid++;
          param1 = layerIdMap.get(param1);
        }
        if (isLayerParam(detail, "param2", param1)) {
          if (!layerIdMap.has(param2)) return void result.invalid++;
          param2 = layerIdMap.get(param2);
        }
        const binding = { behaviorId: id, param1, param2 };
        if (!Jd(binding, detail)) {
          result.invalid++;
          return;
        }
        dv(old, binding) ||
          result.drafts.push({ layerId: cur.id, keyPosition: pos, binding });
      });
    });
    return result;
  }

  function summary(r) {
    const names = Object.keys(r.nameDrafts).length;
    const parts = [
      r.drafts.length || names
        ? `ファイルから ${r.drafts.length} 件のキー割り当てと ${names} 件のレイヤー名を読み込みました。未保存の変更として反映されます。内容を確認して「保存」を押してください（取り消すには「破棄」）。`
        : "ファイルの内容は現在のキーマップと同じです。",
    ];
    r.extraLayers &&
      parts.push(`このキーボードにない ${r.extraLayers} レイヤー分は読み込んでいません（先に「レイヤーを追加」してから読み込み直してください）。`);
    r.keyMismatch &&
      parts.push(`${r.keyMismatch} レイヤーでキー数が一致しないため、共通する位置だけ読み込みました。`);
    r.unknown.size &&
      parts.push(`このファームウェアにない動作の割り当ては読み込んでいません: ${[...r.unknown].join(", ")}。`);
    r.invalid && parts.push(`値が不正な ${r.invalid} 件の割り当ては読み込んでいません。`);
    return parts.join(" ");
  }

  return { build, download, pick, plan, summary };
})();
