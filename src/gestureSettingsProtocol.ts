import protobuf from "protobufjs/minimal.js";
import type { StudioRpcCall } from "./studioRpc";

export const gestureSettingsSubsystem = "landsfall__mouse_gestures";
export const gestureSensitivityLabels = [
  "3本指・左右", "3本指・上下", "4本指・左右", "4本指・上下",
  "上辺", "下辺", "左辺", "右辺", "左上の角", "右上の角", "左下の角", "右下の角", "ピンチ",
] as const;

export const gestureRegionValueCount = 12;
export const gestureRegionMin = 4;
export const gestureRegionMax = 40;
export const gestureRegionDefault = 9;
export const edgeTriggerCount = 4; // API v3 had one pair per edge.
export const edgeTriggerSharedCount = 2;
export const gestureSharedRegionValueCount = 6;
export const cornerTravelMin = 4;
export const cornerTravelMax = 60;
export const cornerTravelDefault = 24;
export const gestureModeLabels = [
  "3本指・左", "3本指・上", "3本指・下", "3本指・右",
  "4本指・左", "4本指・上", "4本指・下", "4本指・右",
  "上辺（左右共通）", "下辺（左右共通）", "左辺（上下共通）", "右辺（上下共通）",
  "左上の角", "右上の角", "左下の角", "右下の角", "ピンチイン", "ピンチアウト",
] as const;
export const gestureSensitivitySteps = [
  ...Array.from({ length: 10 }, (_, i) => i + 1),
  ...Array.from({ length: 19 }, (_, i) => (i + 2) * 10),
];
export const legacyGestureSensitivitySteps = gestureSensitivitySteps.filter(value => value >= 50);
export const gestureModeChoices = ["押下を維持", "1回だけ発動", "移動量に応じて連続入力"] as const;
export const edgeTravelMin = 4;
export const edgeTravelMax = 40;
export const edgeCrossMin = 1;
export const edgeTriggerDefault = { travel: 12, cross: 6 };
export type EdgeTrigger = { travel: number; cross: number };
export const dragReleaseMaxMs = 1000;
export const swipeTravelMinMm = 1;
export const swipeTravelMaxMm = 20;
export type ThreeFingerAction = "swipe" | "drag";
export const tapOptions = [
  { bit: 1 << 0, label: "タップホールド" },
  { bit: 1 << 1, label: "1本指のシングルタップ" },
  { bit: 1 << 2, label: "2本指のシングルタップ" },
] as const;
const maxTipTapHold = 0x0f;
const maxDisabledTaps = tapOptions.reduce((mask, { bit }) => mask | bit, 0);
export type RotationSettings = { sensitivity: number; modes: number[] };
export type GestureSettings = { continuous: boolean; single: boolean; sensitivity: number[];
  regions?: number[]; edgeTriggers?: EdgeTrigger[]; cornerTravel?: number; modes?: number[];
  threeFingerAction?: ThreeFingerAction; dragReleaseMs?: number; disabledTaps?: number; rotation?: RotationSettings; tipTapHold?: number;
  swipeTravelMm?: number };
export type GestureSnapshot = { apiVersion: number; revision: number; status: number;
  applied: GestureSettings; saved: GestureSettings };

export function encodeSettings(value: GestureSettings) {
  const areas = value.regions ?? [];
  const thresholds = value.edgeTriggers?.flatMap(({ travel, cross }) => [travel, cross]) ?? [];
  if (value.modes && value.cornerTravel !== undefined) {
    return Uint8Array.of(...value.sensitivity, ...areas, ...thresholds, value.cornerTravel, ...value.modes);
  }
  return Uint8Array.of(Number(value.continuous), Number(value.single), ...value.sensitivity, ...areas, ...thresholds);
}

export function equalGestureSettings(a: GestureSettings, b: GestureSettings) {
  return a.swipeTravelMm === b.swipeTravelMm &&
    a.tipTapHold === b.tipTapHold && a.rotation?.sensitivity === b.rotation?.sensitivity &&
    (!a.rotation || a.rotation.modes.every((mode, index) => mode === b.rotation?.modes[index])) &&
    a.disabledTaps === b.disabledTaps && a.dragReleaseMs === b.dragReleaseMs && a.threeFingerAction === b.threeFingerAction && a.continuous === b.continuous && a.single === b.single &&
    a.sensitivity.every((value, index) => value === b.sensitivity[index]) &&
    a.regions?.length === b.regions?.length &&
    (!a.regions || a.regions.every((value, index) => value === b.regions?.[index])) &&
    a.edgeTriggers?.length === b.edgeTriggers?.length &&
    (!a.edgeTriggers || a.edgeTriggers.every(({ travel, cross }, index) =>
      travel === b.edgeTriggers?.[index]?.travel && cross === b.edgeTriggers[index].cross)) &&
    a.cornerTravel === b.cornerTravel && a.modes?.length === b.modes?.length &&
    (!a.modes || a.modes.every((mode, index) => mode === b.modes?.[index]));
}

function decodeSettings(bytes: Uint8Array, version: number): GestureSettings {
  const shared = version >= 4;
  const flagsSize = shared ? 0 : 2;
  const sensitivityEnd = flagsSize + gestureSensitivityLabels.length;
  const regionsEnd = sensitivityEnd + (shared ? gestureSharedRegionValueCount :
    version >= 2 ? gestureRegionValueCount : 0);
  const triggerCount = shared ? edgeTriggerSharedCount : version >= 3 ? edgeTriggerCount : 0;
  const triggersEnd = regionsEnd + triggerCount * 2;
  const expectedSize = triggersEnd + (shared ? 1 + gestureModeLabels.length : 0);
  const sensitivity = [...bytes.slice(flagsSize, sensitivityEnd)];
  const regions = [...bytes.slice(sensitivityEnd, regionsEnd)];
  const edgeTriggers = Array.from({ length: triggerCount }, (_, index) => ({
    travel: bytes[regionsEnd + index * 2], cross: bytes[regionsEnd + index * 2 + 1],
  }));
  const cornerTravel = bytes[triggersEnd];
  const modes = [...bytes.slice(triggersEnd + 1)];
  if (bytes.length !== expectedSize || (!shared && (bytes[0] > 1 || bytes[1] > 1)) ||
      sensitivity.some(value => !(version >= 5 ? gestureSensitivitySteps : legacyGestureSensitivitySteps).includes(value)) ||
      regions.some(value => value < gestureRegionMin || value > gestureRegionMax) ||
      edgeTriggers.some(({ travel, cross }) => travel < edgeTravelMin || travel > edgeTravelMax ||
        cross < edgeCrossMin || cross > travel) ||
      (shared && (cornerTravel < cornerTravelMin || cornerTravel > cornerTravelMax ||
        modes.some(mode => mode >= gestureModeChoices.length)))) {
    throw new Error("ジェスチャー設定の形式が不正です。");
  }
  return { continuous: !shared && !!bytes[0], single: !shared && !!bytes[1], sensitivity,
    ...(regions.length ? { regions } : {}), ...(edgeTriggers.length ? { edgeTriggers } : {}),
    ...(shared ? { cornerTravel, modes } : {}) };
}

function decodeRotation(bytes: Uint8Array): RotationSettings {
  const [sensitivity, ...modes] = bytes;
  if (bytes.length !== 3 || !gestureSensitivitySteps.includes(sensitivity) ||
      modes.some(mode => mode >= gestureModeChoices.length)) {
    throw new Error("2本指回転の設定が不正です。");
  }
  return { sensitivity, modes };
}

export function decodeGestureSettings(bytes: Uint8Array): GestureSnapshot {
  const reader = protobuf.Reader.create(bytes);
  let version = 0, status = 0, revision = 0;
  let appliedAction = 0, savedAction = 0;
  let appliedDragRelease = 0, savedDragRelease = 0;
  let appliedDisabledTaps = 0, savedDisabledTaps = 0;
  let appliedTipTapHold = 0, savedTipTapHold = 0;
  let applied: Uint8Array | undefined, saved: Uint8Array | undefined;
  let appliedRotation: Uint8Array | undefined, savedRotation: Uint8Array | undefined;
  let appliedSwipeTravelMm: number | undefined, savedSwipeTravelMm: number | undefined;
  while (reader.pos < reader.len) {
    const tag = reader.uint32();
    switch (tag) {
      case 8: version = reader.uint32(); break;
      case 16: status = reader.sint32(); break;
      case 24: revision = reader.uint32(); break;
      case 34: applied = reader.bytes(); break;
      case 42: saved = reader.bytes(); break;
      case 48: appliedAction = reader.uint32(); break;
      case 56: savedAction = reader.uint32(); break;
      case 64: appliedDragRelease = reader.uint32(); break;
      case 72: savedDragRelease = reader.uint32(); break;
      case 80: appliedDisabledTaps = reader.uint32(); break;
      case 88: savedDisabledTaps = reader.uint32(); break;
      case 98: appliedRotation = reader.bytes(); break;
      case 106: savedRotation = reader.bytes(); break;
      case 112: appliedTipTapHold = reader.uint32(); break;
      case 120: savedTipTapHold = reader.uint32(); break;
      case 144: appliedSwipeTravelMm = reader.uint32(); break;
      case 152: savedSwipeTravelMm = reader.uint32(); break;
      default: reader.skipType(tag & 7);
    }
  }
  if ((version < 1 || version > 5) || !applied || !saved) {
    throw new Error("ジェスチャー設定の RPC 版が未対応です。");
  }
  if (appliedAction > 2 || savedAction > 2 || !!appliedAction !== !!savedAction) {
    throw new Error("3本指の動作設定が不正です。");
  }
  if (appliedDragRelease > dragReleaseMaxMs + 1 || savedDragRelease > dragReleaseMaxMs + 1 ||
      !!appliedDragRelease !== !!savedDragRelease) {
    throw new Error("ドラッグの再開猶予が不正です。");
  }
  if (appliedDisabledTaps > maxDisabledTaps + 1 || savedDisabledTaps > maxDisabledTaps + 1 ||
      !!appliedDisabledTaps !== !!savedDisabledTaps) {
    throw new Error("タップの有効化設定が不正です。");
  }
  if (appliedTipTapHold > maxTipTapHold + 1 || savedTipTapHold > maxTipTapHold + 1 ||
      !!appliedTipTapHold !== !!savedTipTapHold) {
    throw new Error("TipTapの修飾キー保持設定が不正です。");
  }
  const active = decodeSettings(applied, version);
  const stored = decodeSettings(saved, version);
  if (appliedAction && savedAction) {
    active.threeFingerAction = appliedAction === 2 ? "drag" : "swipe";
    stored.threeFingerAction = savedAction === 2 ? "drag" : "swipe";
  }
  if (appliedDragRelease && savedDragRelease) {
    active.dragReleaseMs = appliedDragRelease - 1;
    stored.dragReleaseMs = savedDragRelease - 1;
  }
  if (appliedDisabledTaps && savedDisabledTaps) {
    active.disabledTaps = appliedDisabledTaps - 1;
    stored.disabledTaps = savedDisabledTaps - 1;
  }
  if (appliedTipTapHold && savedTipTapHold) {
    active.tipTapHold = appliedTipTapHold - 1;
    stored.tipTapHold = savedTipTapHold - 1;
  }
  if (!!appliedRotation !== !!savedRotation) throw new Error("2本指回転の設定が不正です。");
  if (appliedRotation && savedRotation) {
    active.rotation = decodeRotation(appliedRotation);
    stored.rotation = decodeRotation(savedRotation);
  }
  if (appliedSwipeTravelMm !== undefined || savedSwipeTravelMm !== undefined) {
    if (appliedSwipeTravelMm === undefined || savedSwipeTravelMm === undefined ||
        appliedSwipeTravelMm < swipeTravelMinMm || appliedSwipeTravelMm > swipeTravelMaxMm ||
        savedSwipeTravelMm < swipeTravelMinMm || savedSwipeTravelMm > swipeTravelMaxMm) {
      throw new Error("スワイプの発動距離が不正です。");
    }
    active.swipeTravelMm = appliedSwipeTravelMm;
    stored.swipeTravelMm = savedSwipeTravelMm;
  }
  return { apiVersion: version, revision, status, applied: active, saved: stored };
}

export async function callGestureSettings(
  call: StudioRpcCall, index: number, operation: number, revision = 0, settings?: GestureSettings,
) {
  const request = protobuf.Writer.create().uint32(8).uint32(operation).uint32(16).uint32(revision);
  if (settings) {
    request.uint32(26).bytes(encodeSettings(settings));
    if (settings.dragReleaseMs !== undefined) {
      request.uint32(40).uint32(settings.dragReleaseMs + 1);
    }
    if (settings.threeFingerAction) {
      request.uint32(32).uint32(settings.threeFingerAction === "drag" ? 2 : 1);
    }
    if (settings.disabledTaps !== undefined) {
      request.uint32(48).uint32(settings.disabledTaps + 1);
    }
    if (settings.tipTapHold !== undefined) {
      request.uint32(64).uint32(settings.tipTapHold + 1);
    }
    if (settings.swipeTravelMm !== undefined) {
      request.uint32(80).uint32(settings.swipeTravelMm);
    }
    if (settings.rotation) {
      request.uint32(58).bytes(Uint8Array.of(settings.rotation.sensitivity, ...settings.rotation.modes));
    }
  }
  const response = await call({ custom: { call: { subsystemIndex: index, payload: request.finish() } } },
    6000, "ジェスチャー設定");
  const payload = response.custom?.call?.payload;
  if (!payload) throw new Error("ジェスチャー設定を取得できませんでした。");
  return decodeGestureSettings(payload);
}
