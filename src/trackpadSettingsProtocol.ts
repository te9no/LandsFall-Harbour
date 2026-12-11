import { decodeSideState } from "./trackpadActivationProtocol.ts";
import type { SideState } from "./trackpadActivationProtocol.ts";
import protobuf from "protobufjs/minimal.js";
import type { Writer as ProtoWriter } from "protobufjs/minimal.js";

import { appendMessage, EXT_FIELD } from "./ext/proto";
import { decodeExtCapabilities, decodeExtSettings, encodeExtSettings, equalExtSettings,
  validateExtSettings } from "./ext/trackpadExt";
import type { TrackpadExtCapabilities, TrackpadExtSettings } from "./ext/trackpadExt";

const { Reader, Writer } = protobuf;

export const TRACKPAD_SUBSYSTEM = "landsfall__trackpad";
export const TRACKPAD_API_VERSION = 4;
export const TRACKPAD_SCHEMA_VERSION = 2;
export const DEFAULT_SCROLL_START_TENTHS_MM = 0;

export type NumericRange = { min: number; max: number };

export type TrackpadSettings = {
  schemaVersion: number;
  cursorSensitivityPercent: number;
  scrollSpeedPercent: number;
  scrollStartTenthsMm?: number;
  invertX: boolean;
  invertY: boolean;
  accelerationEnabled: boolean;
  accelerationThreshold: number;
  accelerationSaturation: number;
  accelerationMaxPercent: number;
  inertiaEnabled: boolean;
  inertiaStartThreshold: number;
  inertiaDecayPercent: number;
  inertiaMaxDurationMs: number;
  inertiaInitialVelocityPercent: number;
  ext?: TrackpadExtSettings;
};

export type TrackpadCapabilities = {
  apiVersion: number;
  supportsSettings: boolean;
  bleProfileCount: number;
  schemaVersion: number;
  cursorSensitivityPercent: NumericRange;
  scrollSpeedPercent: NumericRange;
  scrollStartTenthsMm?: NumericRange;
  accelerationThreshold: NumericRange;
  accelerationSaturation: NumericRange;
  accelerationMaxPercent: NumericRange;
  inertiaStartThreshold: NumericRange;
  inertiaDecayPercent: NumericRange;
  inertiaMaxDurationMs: NumericRange;
  inertiaInitialVelocityPercent: NumericRange;
  inertiaUnlimitedDurationMs: number;
  driverBaseSensitivityPercent: number;
  driverScrollDivisor: number;
  driverInertiaTriggerMs: number;
  driverInertiaTickMs: number;
  ext?: TrackpadExtCapabilities;
};

export type TrackpadSnapshot = {
  profileId: number;
  runtimeProfileId: number;
  runtimeSettings: TrackpadSettings;
  preview: boolean;
  saved: TrackpadSettings;
  applied: TrackpadSettings;
  left: SideState; right: SideState; commonReady: boolean;
  revision: string;
  savedRevision: string;
  temporary: boolean;
};

export type TrackpadReply =
  | { kind: "capabilities"; capabilities: TrackpadCapabilities }
  | { kind: "snapshot"; snapshot: TrackpadSnapshot }
  | { kind: "error"; code: number; message: string; snapshot: TrackpadSnapshot | null };

export function defaultTrackpadSettings(): TrackpadSettings {
  return {
    schemaVersion: TRACKPAD_SCHEMA_VERSION,
    cursorSensitivityPercent: 100,
    scrollSpeedPercent: 100,
    invertX: false,
    invertY: false,
    accelerationEnabled: true,
    accelerationThreshold: 10,
    accelerationSaturation: 360,
    accelerationMaxPercent: 1000,
    inertiaEnabled: false,
    inertiaStartThreshold: 1,
    inertiaDecayPercent: 90,
    inertiaMaxDurationMs: 0,
    inertiaInitialVelocityPercent: 100,
  };
}

type ProtoValue = number | string | Uint8Array;
type ProtoRecord = Map<number, ProtoValue>;

function parseRecord(bytes: Uint8Array): ProtoRecord {
  const reader = Reader.create(bytes);
  const result: ProtoRecord = new Map();
  while (reader.pos < reader.len) {
    const tag = reader.uint32();
    const field = tag >>> 3;
    const wire = tag & 7;
    switch (wire) {
      case 0:
        result.set(field, reader.uint32());
        break;
      case 1: {
        const low = BigInt(reader.fixed32());
        const high = BigInt(reader.fixed32());
        result.set(field, ((high << 32n) | low).toString());
        break;
      }
      case 2:
        result.set(field, reader.bytes());
        break;
      case 5:
        result.set(field, reader.fixed32());
        break;
      default:
        reader.skipType(wire);
    }
  }
  return result;
}

function numberAt(record: ProtoRecord, field: number): number {
  const value = record.get(field);
  return typeof value === "number" ? value : 0;
}

function bytesAt(record: ProtoRecord, field: number): Uint8Array | null {
  const value = record.get(field);
  return value instanceof Uint8Array ? value : null;
}

function textAt(record: ProtoRecord, field: number): string {
  const value = bytesAt(record, field);
  return value ? new TextDecoder().decode(value) : "";
}

function requiredBytes(record: ProtoRecord, field: number, label: string): Uint8Array {
  const value = bytesAt(record, field);
  if (!value) throw new Error(`トラックパッド RPC 応答に ${label} がありません。`);
  return value;
}

function uint32Field(writer: ProtoWriter, field: number, value: number): void {
  writer.uint32((field << 3) | 0).uint32(value);
}

function boolField(writer: ProtoWriter, field: number, value: boolean): void {
  writer.uint32((field << 3) | 0).bool(value);
}

function fixed64Field(writer: ProtoWriter, field: number, value: string): void {
  if (!/^(0|[1-9]\d*)$/.test(value)) throw new Error("revision の形式が正しくありません。");
  const integer = BigInt(value);
  if (integer > 0xffff_ffff_ffff_ffffn) throw new Error("revision が範囲外です。");
  writer.uint32((field << 3) | 1)
    .fixed32(Number(integer & 0xffff_ffffn))
    .fixed32(Number((integer >> 32n) & 0xffff_ffffn));
}

function encodeSettings(settings: TrackpadSettings): Uint8Array {
  const writer = Writer.create();
  uint32Field(writer, 1, settings.schemaVersion);
  uint32Field(writer, 2, settings.cursorSensitivityPercent);
  uint32Field(writer, 3, settings.scrollSpeedPercent);
  boolField(writer, 4, settings.invertX);
  boolField(writer, 5, settings.invertY);
  boolField(writer, 6, settings.accelerationEnabled);
  uint32Field(writer, 7, settings.accelerationThreshold);
  uint32Field(writer, 8, settings.accelerationSaturation);
  uint32Field(writer, 9, settings.accelerationMaxPercent);
  boolField(writer, 10, settings.inertiaEnabled);
  uint32Field(writer, 11, settings.inertiaStartThreshold);
  uint32Field(writer, 12, settings.inertiaDecayPercent);
  uint32Field(writer, 13, settings.inertiaMaxDurationMs);
  uint32Field(writer, 14, settings.inertiaInitialVelocityPercent);
  if (settings.scrollStartTenthsMm !== undefined) {
    uint32Field(writer, 15, settings.scrollStartTenthsMm);
  }
  const encoded = writer.finish();
  return settings.ext ? appendMessage(encoded, EXT_FIELD, encodeExtSettings(settings.ext)) : encoded;
}

function encodeRevisionRequest(operation: "save" | "restoreSaved" | "stopPreview", revision: string): Uint8Array {
  const request = Writer.create();
  fixed64Field(request, 1, revision);
  return Writer.create().uint32(operation === "save" ? 34 : operation === "restoreSaved" ? 42 : 50).bytes(request.finish()).finish();
}

export function encodeTrackpadRequest(
  operation: "getCapabilities" | "getSettings" | "applyTemporary" | "save" | "restoreSaved" | "stopPreview",
  settings?: TrackpadSettings,
  revision?: string,
  profileId = 0,
): Uint8Array {
  if (!Number.isInteger(profileId) || profileId < 0 || profileId > 255) throw new Error("設定プロファイルが不正です。");
  const target = (bytes: Uint8Array) => {
    const suffix = Writer.create();
    uint32Field(suffix, 7, profileId);
    return Uint8Array.from([...bytes, ...suffix.finish()]);
  };
  if (operation === "getCapabilities") return Writer.create().uint32(10).uint32(0).finish();
  if (operation === "getSettings") {
    const request = Writer.create().uint32(10).uint32(0).finish();
    return target(Writer.create().uint32(18).bytes(request).finish());
  }
  if (operation === "save" || operation === "restoreSaved" || operation === "stopPreview") {
    if (revision === undefined) throw new Error("revision が必要です。");
    return target(encodeRevisionRequest(operation, revision));
  }
  if (!settings || revision === undefined) throw new Error("一時適用には設定と revision が必要です。");
  const body = Writer.create();
  body.uint32(10).bytes(encodeSettings(settings));
  fixed64Field(body, 2, revision);
  return target(Writer.create().uint32(26).bytes(body.finish()).finish());
}

function parseRange(bytes: Uint8Array): NumericRange {
  const range = parseRecord(bytes);
  return { min: numberAt(range, 1), max: numberAt(range, 2) };
}

function parseCapabilities(bytes: Uint8Array): TrackpadCapabilities {
  const record = parseRecord(bytes);
  if (numberAt(record, 1) !== TRACKPAD_API_VERSION) throw new Error("トラックパッド設定RPC API v4が必要です。");
  const bleProfileCount = numberAt(record, 21);
  if (bleProfileCount < 1 || bleProfileCount > 255) throw new Error("BTスロット数を取得できませんでした。");
  const range = (field: number, name: string) => parseRange(requiredBytes(record, field, name));
  return {
    apiVersion: numberAt(record, 1),
    supportsSettings: numberAt(record, 2) !== 0,
    bleProfileCount,
    schemaVersion: numberAt(record, 4),
    cursorSensitivityPercent: range(5, "感度範囲"),
    scrollSpeedPercent: range(6, "スクロール速度範囲"),
    ...(record.has(22) ? { scrollStartTenthsMm: range(22, "スクロール開始距離範囲") } : {}),
    accelerationThreshold: range(7, "加速閾値範囲"),
    accelerationSaturation: range(8, "加速飽和点範囲"),
    accelerationMaxPercent: range(9, "加速最大倍率範囲"),
    inertiaStartThreshold: range(10, "慣性開始閾値範囲"),
    inertiaDecayPercent: range(11, "慣性減衰範囲"),
    inertiaMaxDurationMs: range(12, "慣性持続時間範囲"),
    inertiaInitialVelocityPercent: range(20, "慣性初速倍率範囲"),
    inertiaUnlimitedDurationMs: numberAt(record, 13),
    driverBaseSensitivityPercent: numberAt(record, 14),
    driverScrollDivisor: numberAt(record, 15),
    driverInertiaTriggerMs: numberAt(record, 16),
    driverInertiaTickMs: numberAt(record, 17),
    ...(bytesAt(record, EXT_FIELD) ? { ext: decodeExtCapabilities(bytesAt(record, EXT_FIELD)!) } : {}),
  };
}

function parseSettings(bytes: Uint8Array): TrackpadSettings {
  const record = parseRecord(bytes);
  return {
    schemaVersion: numberAt(record, 1),
    cursorSensitivityPercent: numberAt(record, 2),
    scrollSpeedPercent: numberAt(record, 3),
    ...(record.has(15) ? { scrollStartTenthsMm: numberAt(record, 15) } : {}),
    invertX: numberAt(record, 4) !== 0,
    invertY: numberAt(record, 5) !== 0,
    accelerationEnabled: numberAt(record, 6) !== 0,
    accelerationThreshold: numberAt(record, 7),
    accelerationSaturation: numberAt(record, 8),
    accelerationMaxPercent: numberAt(record, 9),
    inertiaEnabled: numberAt(record, 10) !== 0,
    inertiaStartThreshold: numberAt(record, 11),
    inertiaDecayPercent: numberAt(record, 12),
    inertiaMaxDurationMs: numberAt(record, 13),
    inertiaInitialVelocityPercent: numberAt(record, 14),
    ...(bytesAt(record, EXT_FIELD) ? { ext: decodeExtSettings(bytesAt(record, EXT_FIELD)!) } : {}),
  };
}

function parseSnapshot(bytes: Uint8Array): TrackpadSnapshot {
  const record = parseRecord(bytes);
  const saved = requiredBytes(record, 1, "保存済み設定");
  const applied = requiredBytes(record, 2, "適用中設定");
  const revision = record.get(4);
  const savedRevisionField = record.get(5);
  if (typeof revision !== "string" ||
      (savedRevisionField !== undefined && typeof savedRevisionField !== "string")) {
    throw new Error("トラックパッド RPC の revision を読み取れませんでした。");
  }
  // proto3 omits scalar fields with their default value. Before the first save,
  // firmware reports saved_revision = 0, so field 5 is absent on the wire.
  const savedRevision = savedRevisionField ?? "0";
  return {
    profileId: numberAt(record, 15),
    runtimeProfileId: numberAt(record, 16),
    runtimeSettings: parseSettings(requiredBytes(record, 17, "実際に適用中の設定")),
    preview: numberAt(record, 18) !== 0,
    saved: parseSettings(saved),
    applied: parseSettings(applied),
    revision,
    savedRevision,
    temporary: numberAt(record, 6) !== 0,
    left: decodeSideState(requiredBytes(record, 12, "左センサー状態")),
    right: decodeSideState(requiredBytes(record, 13, "右センサー状態")),
    commonReady: numberAt(record, 14) !== 0,
  };
}

export function decodeTrackpadReply(bytes: Uint8Array): TrackpadReply {
  const response = parseRecord(bytes);
  const errorBytes = bytesAt(response, 1);
  if (errorBytes) {
    const error = parseRecord(errorBytes);
    const snapshotBytes = bytesAt(error, 3);
    return {
      kind: "error",
      code: numberAt(error, 1),
      message: textAt(error, 2),
      snapshot: snapshotBytes ? parseSnapshot(snapshotBytes) : null,
    };
  }
  const capabilitiesBytes = bytesAt(response, 2);
  if (capabilitiesBytes) return { kind: "capabilities", capabilities: parseCapabilities(capabilitiesBytes) };
  const snapshotBytes = bytesAt(response, 3);
  if (snapshotBytes) return { kind: "snapshot", snapshot: parseSnapshot(snapshotBytes) };
  throw new Error("トラックパッド RPC 応答を読み取れませんでした。");
}

export function equalTrackpadSettings(a: TrackpadSettings, b: TrackpadSettings): boolean {
  return a.schemaVersion === b.schemaVersion &&
    a.cursorSensitivityPercent === b.cursorSensitivityPercent &&
    a.scrollSpeedPercent === b.scrollSpeedPercent &&
    a.scrollStartTenthsMm === b.scrollStartTenthsMm &&
    a.invertX === b.invertX && a.invertY === b.invertY &&
    a.accelerationEnabled === b.accelerationEnabled &&
    a.accelerationThreshold === b.accelerationThreshold &&
    a.accelerationSaturation === b.accelerationSaturation &&
    a.accelerationMaxPercent === b.accelerationMaxPercent &&
    a.inertiaEnabled === b.inertiaEnabled &&
    a.inertiaStartThreshold === b.inertiaStartThreshold &&
    a.inertiaDecayPercent === b.inertiaDecayPercent &&
    a.inertiaMaxDurationMs === b.inertiaMaxDurationMs &&
    a.inertiaInitialVelocityPercent === b.inertiaInitialVelocityPercent &&
    equalExtSettings(a.ext, b.ext);
}

export function validateTrackpadSettings(settings: TrackpadSettings, caps: TrackpadCapabilities): string | null {
  const checks: [number, NumericRange, string][] = [
    [settings.cursorSensitivityPercent, caps.cursorSensitivityPercent, "カーソル感度"],
    [settings.scrollSpeedPercent, caps.scrollSpeedPercent, "スクロール速度"],
    [settings.accelerationThreshold, caps.accelerationThreshold, "加速閾値"],
    [settings.accelerationSaturation, caps.accelerationSaturation, "加速飽和点"],
    // Retain legacy 90–99% values until the user changes the control.
    [settings.accelerationMaxPercent, { ...caps.accelerationMaxPercent,
      min: Math.min(caps.accelerationMaxPercent.min, 90) }, "加速最大倍率"],
    [settings.inertiaStartThreshold, caps.inertiaStartThreshold, "慣性開始閾値"],
    [settings.inertiaDecayPercent, caps.inertiaDecayPercent, "慣性減衰率"],
    [settings.inertiaInitialVelocityPercent, caps.inertiaInitialVelocityPercent, "慣性初速倍率"],
  ];
  for (const [value, limits, label] of checks) {
    if (!Number.isInteger(value) || value < limits.min || value > limits.max) {
      return `${label}は${limits.min}〜${limits.max}の整数で入力してください。`;
    }
  }
  if (caps.scrollStartTenthsMm && settings.scrollStartTenthsMm !== undefined) {
    const { min, max } = caps.scrollStartTenthsMm;
    const value = settings.scrollStartTenthsMm;
    if (!Number.isInteger(value) || value < min || value > max) {
      return `スクロール開始距離は ${min / 10}〜${max / 10} mm の範囲で 0.1 mm 刻みにしてください。`;
    }
  }
  if (settings.scrollSpeedPercent % 10 !== 0) {
    return "スクロール速度は10%刻みで入力してください。";
  }
  if (settings.accelerationSaturation <= settings.accelerationThreshold) {
    return "加速飽和点は加速閾値より大きい値にしてください。";
  }
  if (settings.inertiaMaxDurationMs !== caps.inertiaUnlimitedDurationMs &&
      (!Number.isInteger(settings.inertiaMaxDurationMs) ||
       settings.inertiaMaxDurationMs < 50 || settings.inertiaMaxDurationMs > caps.inertiaMaxDurationMs.max)) {
    return `慣性持続時間は0（無制限）または50〜${caps.inertiaMaxDurationMs.max} msで入力してください。`;
  }
  return validateExtSettings(settings.ext, caps.ext);
}

export function trackpadProfileLabel(id: number): string {
  return id === 0 ? "USB" : `BT${id}`;
}
