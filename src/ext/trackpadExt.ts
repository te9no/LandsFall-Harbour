// te9no extension of the trackpad profile: edge strokes, corner taps, cursor
// inertia, typing guards and precision pointing. Carried in
// landsfall.trackpad.Settings.ext / Capabilities.ext (field 1000); firmware
// without the extension omits both and the controls stay hidden.
import { num, readRecord, sub, writeVarints } from "./proto";

export type ExtRange = { min: number; max: number };

const NUMBERS = [
  ["edgeSideWidthTenthMm", 4], ["edgeBottomWidthTenthMm", 5], ["edgeStepTenthMm", 6],
  ["cursorInertiaStrengthPercent", 7], ["cursorInertiaDecayPercent", 8],
  ["edgeOuterAction", 9], ["edgeInnerAction", 10], ["edgeBottomAction", 11],
  ["cornerTopOuterAction", 12], ["cornerTopInnerAction", 13],
  ["cornerBottomOuterAction", 14], ["cornerBottomInnerAction", 15],
  ["typingGuardMs", 17], ["precisionSpeedPercent", 18], ["edgeTypingGuardMs", 19],
] as const;
const FLAGS = [
  ["edgeScrollDisabled", 1], ["edgeCaretDisabled", 2], ["cursorInertiaDisabled", 3],
  ["edgeRepeatDisabled", 16], ["edgeTypingGuardDisabled", 20],
] as const;

export type ExtNumberKey = typeof NUMBERS[number][0];
export type ExtFlagKey = typeof FLAGS[number][0];
/** Numbers: 0 selects the firmware default. Flags are inverted: false is on. */
export type TrackpadExtSettings = Record<ExtNumberKey, number> & Record<ExtFlagKey, boolean>;

export type TrackpadExtCapabilities = {
  supportsEdgeGestures: boolean;
  supportsCursorInertia: boolean;
  supportsEdgeTuning: boolean;
  edgeWidthTenthMm: ExtRange | null;
  edgeStepTenthMm: ExtRange | null;
  cursorInertiaStrengthPercent: ExtRange | null;
  cursorInertiaDecayPercent: ExtRange | null;
  typingGuardMs: ExtRange | null;
  precisionSpeedPercent: ExtRange | null;
  edgeTypingGuardMs: ExtRange | null;
  edgeSideWidthDefault: number;
  edgeBottomWidthDefault: number;
  edgeStepDefault: number;
  cursorInertiaStrengthDefault: number;
  cursorInertiaDecayDefault: number;
  edgeActionCount: number;
  cornerActionCount: number;
  cornerSizeTenthMm: number;
  edgeTypingGuardDefault: number;
};

/** The tuning part only: what "reset this section" restores. */
export const TUNING_NUMBERS: readonly ExtNumberKey[] = NUMBERS.map(([name]) => name);

export function defaultExtSettings(): TrackpadExtSettings {
  const value = {} as TrackpadExtSettings;
  for (const [name] of NUMBERS) value[name] = 0;
  for (const [name] of FLAGS) value[name] = false;
  return value;
}

export function encodeExtSettings(settings: TrackpadExtSettings): Uint8Array {
  return writeVarints([
    ...NUMBERS.map(([name, field]): [number, number] => [field, settings[name]]),
    ...FLAGS.map(([name, field]): [number, number] => [field, settings[name] ? 1 : 0]),
  ]);
}

export function decodeExtSettings(bytes: Uint8Array): TrackpadExtSettings {
  const record = readRecord(bytes);
  const value = {} as TrackpadExtSettings;
  for (const [name, field] of NUMBERS) value[name] = num(record, field);
  for (const [name, field] of FLAGS) value[name] = num(record, field) !== 0;
  return value;
}

export function equalExtSettings(a: TrackpadExtSettings | undefined, b: TrackpadExtSettings | undefined): boolean {
  if (!a || !b) return a === b;
  return NUMBERS.every(([name]) => a[name] === b[name]) && FLAGS.every(([name]) => a[name] === b[name]);
}

export function decodeExtCapabilities(bytes: Uint8Array): TrackpadExtCapabilities {
  const record = readRecord(bytes);
  const range = (field: number): ExtRange | null => {
    const body = sub(record, field);
    if (!body) return null;
    const value = readRecord(body);
    return { min: num(value, 1), max: num(value, 2) };
  };
  return {
    supportsEdgeGestures: num(record, 1) !== 0,
    supportsCursorInertia: num(record, 2) !== 0,
    supportsEdgeTuning: num(record, 3) !== 0,
    edgeWidthTenthMm: range(4), edgeStepTenthMm: range(5),
    cursorInertiaStrengthPercent: range(6), cursorInertiaDecayPercent: range(7),
    typingGuardMs: range(8),
    edgeSideWidthDefault: num(record, 9), edgeBottomWidthDefault: num(record, 10),
    edgeStepDefault: num(record, 11),
    cursorInertiaStrengthDefault: num(record, 12), cursorInertiaDecayDefault: num(record, 13),
    edgeActionCount: num(record, 14), cornerActionCount: num(record, 15),
    cornerSizeTenthMm: num(record, 16),
    precisionSpeedPercent: range(17), edgeTypingGuardMs: range(18),
    edgeTypingGuardDefault: num(record, 19),
  };
}

export const EDGE_ACTIONS = ["既定", "なし", "スクロール", "キャレット移動（矢印キー）", "音量", "画面の明るさ", "タブ切り替え"];
export const CORNER_ACTIONS = ["なし", "右クリック", "中クリック", "戻る", "進む"];

const RANGED: [ExtNumberKey, keyof TrackpadExtCapabilities, string][] = [
  ["edgeSideWidthTenthMm", "edgeWidthTenthMm", "左右の帯の幅"],
  ["edgeBottomWidthTenthMm", "edgeWidthTenthMm", "下端の帯の高さ"],
  ["edgeStepTenthMm", "edgeStepTenthMm", "キー1回あたりの移動距離"],
  ["cursorInertiaStrengthPercent", "cursorInertiaStrengthPercent", "カーソル慣性の強さ"],
  ["cursorInertiaDecayPercent", "cursorInertiaDecayPercent", "カーソル慣性の減衰"],
  ["typingGuardMs", "typingGuardMs", "打鍵ガード"],
  ["precisionSpeedPercent", "precisionSpeedPercent", "指を足したときのカーソル速度"],
  ["edgeTypingGuardMs", "edgeTypingGuardMs", "外側端の打鍵中ガードの時間"],
];
const ACTIONS: [ExtNumberKey, "edgeActionCount" | "cornerActionCount", string][] = [
  ["edgeOuterAction", "edgeActionCount", "外側端の動作"], ["edgeInnerAction", "edgeActionCount", "内側端の動作"],
  ["edgeBottomAction", "edgeActionCount", "下端の動作"],
  ["cornerTopOuterAction", "cornerActionCount", "上・外側の角"], ["cornerTopInnerAction", "cornerActionCount", "上・内側の角"],
  ["cornerBottomOuterAction", "cornerActionCount", "下・外側の角"], ["cornerBottomInnerAction", "cornerActionCount", "下・内側の角"],
];

/** A message for the first invalid value, or null. */
export function validateExtSettings(settings: TrackpadExtSettings | undefined,
                                    caps: TrackpadExtCapabilities | undefined): string | null {
  if (!settings || !caps?.supportsEdgeTuning) return null;
  for (const [name, rangeName, label] of RANGED) {
    const value = settings[name], range = caps[rangeName] as ExtRange | null;
    if (!Number.isInteger(value) || (value !== 0 && range && (value < range.min || value > range.max))) {
      return `${label}が範囲外です。`;
    }
  }
  for (const [name, countName, label] of ACTIONS) {
    const value = settings[name];
    if (!Number.isInteger(value) || value < 0 || value >= (caps[countName] || 1)) return `${label}の値が不正です。`;
  }
  return null;
}
