// Controls of the te9no trackpad extension, shown inside the upstream
// "操作感" panel. Renders nothing for firmware without the extension.
import { useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import type { TrackpadCapabilities, TrackpadSettings } from "../trackpadSettingsProtocol";
import { CORNER_ACTIONS, defaultExtSettings, EDGE_ACTIONS, TUNING_NUMBERS } from "./trackpadExt";
import type { ExtFlagKey, ExtNumberKey, ExtRange, TrackpadExtCapabilities, TrackpadExtSettings } from "./trackpadExt";

const FILE_FORMAT = "landsfall-harbour-trackpad";

function exportFile(settings: TrackpadSettings, profileLabel: string): void {
  const body = JSON.stringify({ format: FILE_FORMAT, version: 2, profile: profileLabel, settings }, null, 2) + "\n";
  const url = URL.createObjectURL(new Blob([body], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `landsfall-trackpad-${profileLabel}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function mergeTyped<T extends object>(template: T, source: Record<string, unknown>, skip: string[]): T {
  const result = { ...template } as Record<string, unknown>;
  for (const [key, current] of Object.entries(template)) {
    if (skip.includes(key) || !(key in source)) continue;
    const value = source[key];
    if (typeof value !== typeof current || (typeof value === "number" && (!Number.isInteger(value) || value < 0))) {
      throw new Error(`設定ファイルの ${key} の値が不正です。`);
    }
    result[key] = value;
  }
  return result as T;
}

/** Reads a backup into the shape of `template`; keys the file lacks keep the template's value.
 * Version 1 files (from the patched bundle) carry the extension fields at the top level. */
export function parseTrackpadFile(text: string, template: TrackpadSettings): TrackpadSettings {
  let data: { format?: unknown; version?: unknown; settings?: unknown };
  try { data = JSON.parse(text); } catch { throw new Error("JSON として読み取れませんでした。"); }
  if (data?.format !== FILE_FORMAT || (data.version !== 1 && data.version !== 2) ||
      typeof data.settings !== "object" || !data.settings) {
    throw new Error("LandsFall Harbour のトラックパッド設定ファイルではありません。");
  }
  const source = data.settings as Record<string, unknown>;
  const { ext, ...base } = template;
  const result: TrackpadSettings = mergeTyped(base, source, ["schemaVersion", "ext"]);
  if (ext) {
    const extSource = data.version === 1 ? source
      : typeof source.ext === "object" && source.ext ? source.ext as Record<string, unknown> : {};
    result.ext = mergeTyped(ext, extSource, []);
  }
  return result;
}

function pickFile(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.click();
  });
}

const COLOR = { outer: "#5aa9e6", inner: "#e6a15a", low: "#7fc97f", corner: "#d07fd0" };

/** Both pads with the strips and corners of the current draft, to scale. */
function PadDiagram({ ext, caps }: { ext: TrackpadExtSettings; caps: TrackpadExtCapabilities }) {
  const W = 97.5, H = 64, gap = 14;
  const side = (ext.edgeSideWidthTenthMm || caps.edgeSideWidthDefault || 80) / 10;
  const bottom = (ext.edgeBottomWidthTenthMm || caps.edgeBottomWidthDefault || 80) / 10;
  const corner = (caps.cornerSizeTenthMm || 120) / 10;
  const outer = ext.edgeScrollDisabled ? 1 : ext.edgeOuterAction || 2;
  const inner = ext.edgeCaretDisabled ? 1 : ext.edgeInnerAction || 3;
  const low = ext.edgeCaretDisabled ? 1 : ext.edgeBottomAction || 3;
  const corners: [ExtNumberKey, boolean, number][] = [
    ["cornerTopOuterAction", true, 0], ["cornerTopInnerAction", false, 0],
    ["cornerBottomOuterAction", true, H - corner], ["cornerBottomInnerAction", false, H - corner],
  ];
  const legend: [string, string][] = [
    [COLOR.outer, `外側端: ${EDGE_ACTIONS[outer]}`], [COLOR.inner, `内側端: ${EDGE_ACTIONS[inner]}`],
    [COLOR.low, `下端: ${EDGE_ACTIONS[low]}`], [COLOR.corner, "枠: 角タップ"],
  ];
  return (
    <figure style={{ margin: "12px 0" }}>
      <svg viewBox={`-1 -1 ${W * 2 + gap + 2} ${H + 2}`} style={{ width: "100%", maxWidth: 520, display: "block" }}
        role="img" aria-label="端の帯と角の位置">
        {[0, 1].map((pad) => {
          const x0 = pad * (W + gap);
          const outerX = pad ? x0 + W - side : x0, innerX = pad ? x0 : x0 + W - side;
          const cornerX = (isOuter: boolean) => ((pad === 1) === isOuter ? x0 + W - corner : x0);
          return (
            <g key={pad}>
              <rect x={x0} y={0} width={W} height={H} rx={3} fill="none" stroke="#777" strokeWidth={0.6} />
              {low !== 1 && <rect x={x0} y={H - bottom} width={W} height={bottom} fill={COLOR.low} opacity={0.45} />}
              {outer !== 1 && <rect x={outerX} y={0} width={side} height={H} fill={COLOR.outer} opacity={0.5} />}
              {inner !== 1 && <rect x={innerX} y={0} width={side} height={H} fill={COLOR.inner} opacity={0.5} />}
              {corners.map(([name, isOuter, y]) => ext[name]
                ? <rect key={name} x={cornerX(isOuter)} y={y} width={corner} height={corner} fill="none"
                    stroke={COLOR.corner} strokeWidth={1.2} /> : null)}
              <text x={x0 + W / 2} y={H / 2} textAnchor="middle" fontSize={6} fill="#999">{pad ? "右" : "左"}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="keymap-help" style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px", margin: "6px 0 0" }}>
        {legend.map(([fill, text]) => (
          <span key={text}>
            <span style={{ display: "inline-block", width: 10, height: 10, background: fill, marginRight: 5, verticalAlign: "middle" }} />
            {text}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

type Props = {
  draft: TrackpadSettings;
  capabilities: TrackpadCapabilities;
  disabled: boolean;
  profileLabel: string;
  makeDefault: () => TrackpadSettings;
  /** Replaces the whole draft (upstream's setDraft plus clearing its message). */
  replace: (next: TrackpadSettings) => void;
};

const sliderRow: CSSProperties = {
  display: "grid", gridTemplateColumns: "minmax(140px,1fr) 2fr minmax(96px,auto)",
  alignItems: "center", gap: 10, margin: "6px 0", fontSize: 12,
};
const heading: CSSProperties = { fontSize: 13, margin: "18px 0 4px" };

export default function TrackpadExtPanel({ draft, capabilities, disabled, profileLabel, makeDefault, replace }: Props) {
  const [note, setNote] = useState<string | null>(null);
  const caps = capabilities.ext;
  const ext = draft.ext;

  const tools = (
    <div className="profile-controls">
      <button type="button" className="secondary-button" title="表示中の接続先の設定を JSON ファイルに保存します"
        onClick={() => { exportFile(draft, profileLabel); setNote(`${profileLabel}用の設定を書き出しました。`); }}>
        設定を書き出し
      </button>
      <button type="button" className="secondary-button" disabled={disabled}
        title="JSON ファイルの設定を表示中の接続先へ読み込みます（保存するまで一時適用）"
        onClick={async () => {
          const file = await pickFile();
          if (!file) return;
          try {
            replace(parseTrackpadFile(await file.text(), { ...makeDefault(), ...draft }));
            setNote(`${file.name} を読み込みました。内容を確認して保存してください。`);
          } catch (error) {
            setNote(error instanceof Error ? error.message : "読み込めませんでした。");
          }
        }}>
        設定を読み込み
      </button>
      {note && <span className="keymap-help" role="status" style={{ margin: 0 }}>{note}</span>}
    </div>
  );
  if (!caps || !ext) return tools;

  const set = <K extends keyof TrackpadExtSettings>(name: K, value: TrackpadExtSettings[K]) =>
    replace({ ...draft, ext: { ...ext, [name]: value } });
  const check = (name: ExtFlagKey, supported: boolean, label: string) => (
    <label className="settings-check">
      <input type="checkbox" disabled={!supported} checked={supported && !ext[name]}
        onChange={(event) => set(name, !event.target.checked)} /> {label}
    </label>
  );
  const slider = (name: ExtNumberKey, range: ExtRange | null, fallback: number, label: string, unit: string,
                  scale: number, step: number, zeroLabel?: string) => {
    const limits = range ?? { min: 0, max: 0 };
    const stored = ext[name], shown = stored || fallback;
    const text = stored === 0 && zeroLabel ? zeroLabel
      : `${(shown / scale).toFixed(scale > 1 ? 1 : 0)} ${unit}${stored === 0 ? "（既定）" : ""}`;
    return (
      <label style={sliderRow}>
        {label}
        <input type="range" min={zeroLabel ? 0 : limits.min} max={limits.max} step={step} value={zeroLabel ? stored : shown}
          onChange={(event) => { const v = Number(event.target.value); set(name, zeroLabel && v < limits.min ? 0 : v); }} />
        <span style={{ textAlign: "right" }}>{text}</span>
      </label>
    );
  };
  const select = (name: ExtNumberKey, label: string, options: string[], count: number) => (
    <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 12 }}>
      {label}
      <select value={ext[name]} onChange={(event) => set(name, Number(event.target.value))}>
        {options.slice(0, count || options.length).map((text, id) => <option key={id} value={id}>{text}</option>)}
      </select>
    </label>
  );
  const grid = (children: ReactNode) => (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))", gap: 12, margin: "8px 0 14px" }}>
      {children}
    </div>
  );
  const edgeOptions = (first: string) => EDGE_ACTIONS.map((text, id) => (id ? text : first));
  const tuned = TUNING_NUMBERS.some((name) => ext[name] !== 0) || ext.edgeRepeatDisabled || ext.edgeTypingGuardDisabled;
  const resetTuning = () => {
    const defaults = defaultExtSettings();
    replace({ ...draft, ext: { ...defaults, edgeScrollDisabled: ext.edgeScrollDisabled,
      edgeCaretDisabled: ext.edgeCaretDisabled, cursorInertiaDisabled: ext.cursorInertiaDisabled } });
  };

  return (
    <fieldset disabled={disabled}>
      <legend>端なぞり・カーソル慣性（拡張）</legend>
      {check("edgeScrollDisabled", caps.supportsEdgeGestures, "左右の外側端をなぞって縦スクロール")}
      {check("edgeCaretDisabled", caps.supportsEdgeGestures, "内側端・下端をなぞってキャレット移動（↑↓・←→）")}
      {check("cursorInertiaDisabled", caps.supportsCursorInertia, "カーソルの慣性移動を使う")}
      {!caps.supportsEdgeTuning
        ? <p className="keymap-help">帯の幅・割り当て・角タップ・打鍵ガードの設定には対応ファームウェアが必要です。</p>
        : <>
          <h3 style={heading}>端なぞりと角タップ</h3>
          <PadDiagram ext={ext} caps={caps} />
          {slider("edgeSideWidthTenthMm", caps.edgeWidthTenthMm, caps.edgeSideWidthDefault, "左右の帯の幅", "mm", 10, 5)}
          {slider("edgeBottomWidthTenthMm", caps.edgeWidthTenthMm, caps.edgeBottomWidthDefault, "下端の帯の高さ", "mm", 10, 5)}
          {slider("edgeStepTenthMm", caps.edgeStepTenthMm, caps.edgeStepDefault, "キー1回あたりの移動距離", "mm", 10, 5)}
          {grid(<>
            {select("edgeOuterAction", "外側端の動作", edgeOptions("既定（スクロール）"), caps.edgeActionCount)}
            {select("edgeInnerAction", "内側端の動作", edgeOptions("既定（キャレット移動）"), caps.edgeActionCount)}
            {select("edgeBottomAction", "下端の動作", edgeOptions("既定（キャレット移動）"), caps.edgeActionCount)}
          </>)}
          {check("edgeRepeatDisabled", true, "なぞった指を端で止めると、キーを出し続ける")}
          <p className="keymap-help">角タップ: 四隅を1本指で短くタップします。外側は左パッドの左・右パッドの右です。割り当てた角ではタップが左クリックになりません。</p>
          {grid(<>
            {select("cornerTopOuterAction", "上・外側の角", CORNER_ACTIONS, caps.cornerActionCount)}
            {select("cornerTopInnerAction", "上・内側の角", CORNER_ACTIONS, caps.cornerActionCount)}
            {select("cornerBottomOuterAction", "下・外側の角", CORNER_ACTIONS, caps.cornerActionCount)}
            {select("cornerBottomInnerAction", "下・内側の角", CORNER_ACTIONS, caps.cornerActionCount)}
          </>)}
          <h3 style={heading}>カーソル慣性と打鍵ガード</h3>
          {slider("cursorInertiaStrengthPercent", caps.cursorInertiaStrengthPercent, caps.cursorInertiaStrengthDefault, "慣性で進む距離", "%", 1, 5)}
          {slider("cursorInertiaDecayPercent", caps.cursorInertiaDecayPercent, caps.cursorInertiaDecayDefault, "慣性の伸び（大きいほど長く進む）", "%", 1, 1)}
          {slider("typingGuardMs", caps.typingGuardMs, 0, "打鍵ガード", "ms", 1, 50, "オフ")}
          <p className="keymap-help">打鍵ガード: キーを押してからこの時間内に触れた指を無視します。入力中の誤タッチ対策です。</p>
          {(caps.edgeTypingGuardMs?.max ?? 0) > 0 && <>
            {check("edgeTypingGuardDisabled", true, "打鍵中に外側端へ触れた指を無視する")}
            {!ext.edgeTypingGuardDisabled &&
              slider("edgeTypingGuardMs", caps.edgeTypingGuardMs, caps.edgeTypingGuardDefault, "キーを押してから無視する時間", "ms", 1, 50)}
            <p className="keymap-help">キーを押してからこの時間内に外側端（左パッドの左端・右パッドの右端）に触れた指は、離すまで無視します。端スクロールにも、指の本数にもなりません。帯の幅は左右の帯の幅と同じです。</p>
          </>}
          {(caps.precisionSpeedPercent?.max ?? 0) > 0 && <>
            {slider("precisionSpeedPercent", caps.precisionSpeedPercent, 0, "指を足したときのカーソル速度", "%", 1, 5, "オフ")}
            <p className="keymap-help">1本指でカーソルを動かしている間に別の指を置くと、置いている間だけカーソルがこの速度になります。反対側のパッドに置いても働きます。2本を同時に置いた場合は今までどおりスクロールです。</p>
          </>}
          <div className="profile-controls">
            <button type="button" className="secondary-button" disabled={!tuned} onClick={resetTuning}>この欄を既定に戻す</button>
          </div>
        </>}
      {tools}
    </fieldset>
  );
}
