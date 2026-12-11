// te9no extension: keymap export/import as a JSON file. Imported bindings
// become unsaved drafts; behaviors are matched by display name so files survive
// firmware builds that renumber behavior ids.
import type { Keymap } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import type { BehaviorParameterValueDescription, GetBehaviorDetailsResponse } from "@zmkfirmware/zmk-studio-ts-client/behaviors";

type Binding = Keymap["layers"][number]["bindings"][number];
type Details = Record<number, GetBehaviorDetailsResponse>;
type Names = Record<number, string>;

/** The app's own binding helpers, so this module follows upstream's rules. */
export type KeymapFileDeps = {
  parameters: (detail: GetBehaviorDetailsResponse | undefined, param: "param1" | "param2", first: number) => BehaviorParameterValueDescription[];
  validBinding: (binding: Binding, detail: GetBehaviorDetailsResponse | undefined) => boolean;
  equalBinding: (a: Binding, b: Binding) => boolean;
};

export type KeymapFile = {
  format: string;
  version: number;
  exportedAt: string;
  device: string | null;
  layers: { index: number; id: number; name: string;
    bindings: { behavior: string | null; behaviorId: number; param1: number; param2: number }[] }[];
};

export type KeymapImportPlan = {
  drafts: { layerId: number; keyPosition: number; binding: Binding }[];
  nameDrafts: Record<number, string>;
  unknown: Set<string>;
  invalid: number;
  extraLayers: number;
  keyMismatch: number;
};

const FORMAT = "landsfall-harbour-keymap";
const VERSION = 1;
const MAX_FILE_BYTES = 1024 * 1024;
const isParam = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 4294967295;

export function buildKeymapFile(data: Keymap, details: Details, names: Names, device: string | null): KeymapFile {
  return {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    device,
    layers: data.layers.map((layer, index) => ({
      index,
      id: layer.id,
      name: layer.name ?? "",
      bindings: layer.bindings.map((b) => ({
        behavior: details[b.behaviorId]?.displayName ?? names[b.behaviorId] ?? null,
        behaviorId: b.behaviorId,
        param1: b.param1,
        param2: b.param2,
      })),
    })),
  };
}

export function downloadKeymapFile(file: KeymapFile): void {
  const device = String(file.device ?? "keyboard").replace(/[^\w.-]+/g, "_").slice(0, 40);
  const stamp = file.exportedAt.slice(0, 19).replace(/[:T]/g, "-");
  const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2) + "\n"], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `keymap-${device}-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The parsed file, or null when the picker was dismissed. */
export function pickKeymapFile(): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.addEventListener("change", () => {
      const f = input.files?.[0];
      if (!f) return resolve(null);
      if (f.size > MAX_FILE_BYTES) return reject(new Error("ファイルが大きすぎます。"));
      f.text()
        .then((text) => {
          try { resolve(JSON.parse(text)); } catch { reject(new Error("JSON として読み取れないファイルです。")); }
        })
        .catch(() => reject(new Error("ファイルを読み込めませんでした。")));
    });
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

export function planKeymapImport(input: unknown, data: Keymap, details: Details, names: Names,
                                 deps: KeymapFileDeps): KeymapImportPlan {
  const file = input as Partial<KeymapFile> | null;
  if (!file || file.format !== FORMAT || !Array.isArray(file.layers)) {
    throw new Error("LandsFall Harbour のキーマップファイルではありません。");
  }
  if (file.version !== VERSION) throw new Error(`対応していないファイル形式です (version ${file.version})。`);
  const fileLayers = file.layers;

  const byName = new Map<string, number>();
  for (const [id, d] of Object.entries(details)) {
    if (d?.displayName && !byName.has(d.displayName)) byName.set(d.displayName, Number(id));
  }
  for (const [id, n] of Object.entries(names)) if (n && !byName.has(n)) byName.set(n, Number(id));

  // Layer-id parameters (&mo, &lt, &to ...) follow layer order, not raw ids.
  const layerIdMap = new Map<number, number>();
  fileLayers.forEach((l, i) => {
    const cur = data.layers[i];
    if (cur && Number.isInteger(l?.id)) layerIdMap.set(l.id, cur.id);
  });
  const isLayerParam = (detail: GetBehaviorDetailsResponse, key: "param1" | "param2", param1: number) =>
    deps.parameters(detail, key, param1).some((d) => d.layerId !== undefined);

  const result: KeymapImportPlan = {
    drafts: [], nameDrafts: {}, unknown: new Set(), invalid: 0,
    extraLayers: Math.max(0, fileLayers.length - data.layers.length), keyMismatch: 0,
  };
  const maxName = data.maxLayerNameLength || 20;

  data.layers.forEach((cur, i) => {
    const src = fileLayers[i];
    if (!src) return;
    if (!Array.isArray(src.bindings)) throw new Error(`レイヤー ${i} のキー割り当てが不正です。`);
    if (src.bindings.length !== cur.bindings.length) result.keyMismatch++;
    const name = typeof src.name === "string" ? src.name.trim().slice(0, maxName) : "";
    if (name && name !== cur.name) result.nameDrafts[cur.id] = name;

    cur.bindings.forEach((old, pos) => {
      const b = src.bindings[pos];
      if (!b || typeof b !== "object") return;
      let id: number | undefined;
      if (typeof b.behavior === "string" && b.behavior) {
        id = byName.get(b.behavior);
        if (id === undefined) { result.unknown.add(b.behavior); return; }
      } else if (Number.isInteger(b.behaviorId) && details[b.behaviorId]) {
        id = b.behaviorId;
      } else {
        result.invalid++;
        return;
      }
      const detail = details[id];
      let { param1, param2 } = b;
      if (!detail || !isParam(param1) || !isParam(param2)) { result.invalid++; return; }
      if (isLayerParam(detail, "param1", param1)) {
        const mapped = layerIdMap.get(param1);
        if (mapped === undefined) { result.invalid++; return; }
        param1 = mapped;
      }
      if (isLayerParam(detail, "param2", param1)) {
        const mapped = layerIdMap.get(param2);
        if (mapped === undefined) { result.invalid++; return; }
        param2 = mapped;
      }
      const binding: Binding = { behaviorId: id, param1, param2 };
      if (!deps.validBinding(binding, detail)) { result.invalid++; return; }
      if (!deps.equalBinding(old, binding)) result.drafts.push({ layerId: cur.id, keyPosition: pos, binding });
    });
  });
  return result;
}

export function keymapImportSummary(r: KeymapImportPlan): string {
  const names = Object.keys(r.nameDrafts).length;
  const parts = [
    r.drafts.length || names
      ? `ファイルから ${r.drafts.length} 件のキー割り当てと ${names} 件のレイヤー名を読み込みました。未保存の変更として反映されます。内容を確認して「保存」を押してください（取り消すには「破棄」）。`
      : "ファイルの内容は現在のキーマップと同じです。",
  ];
  if (r.extraLayers) parts.push(`このキーボードにない ${r.extraLayers} レイヤー分は読み込んでいません（先に「レイヤーを追加」してから読み込み直してください）。`);
  if (r.keyMismatch) parts.push(`${r.keyMismatch} レイヤーでキー数が一致しないため、共通する位置だけ読み込みました。`);
  if (r.unknown.size) parts.push(`このファームウェアにない動作の割り当ては読み込んでいません: ${[...r.unknown].join(", ")}。`);
  if (r.invalid) parts.push(`値が不正な ${r.invalid} 件の割り当ては読み込んでいません。`);
  return parts.join(" ");
}
