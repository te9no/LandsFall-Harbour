// Minimal protobuf helpers for the te9no extension messages.
import protobuf from "protobufjs/minimal.js";

const { Reader, Writer } = protobuf;

export type ExtRecord = Map<number, number | Uint8Array>;

export function readRecord(bytes: Uint8Array): ExtRecord {
  const reader = Reader.create(bytes);
  const record: ExtRecord = new Map();
  while (reader.pos < reader.len) {
    const tag = reader.uint32();
    const wire = tag & 7;
    if (wire === 0) record.set(tag >>> 3, reader.uint32());
    else if (wire === 2) record.set(tag >>> 3, reader.bytes());
    else reader.skipType(wire);
  }
  return record;
}

export function num(record: ExtRecord, field: number): number {
  const value = record.get(field);
  return typeof value === "number" ? value : 0;
}

export function sub(record: ExtRecord, field: number): Uint8Array | null {
  const value = record.get(field);
  return value instanceof Uint8Array ? value : null;
}

export function sint(record: ExtRecord, field: number): number {
  const raw = num(record, field);
  return (raw >>> 1) ^ -(raw & 1);
}

/** Encodes `[field, value]` pairs as varints, omitting zero like proto3 does. */
export function writeVarints(pairs: [number, number][]): Uint8Array {
  const writer = Writer.create();
  for (const [field, value] of pairs) if (value) writer.uint32(field << 3).uint32(value);
  return writer.finish();
}

/** Appends a length-delimited field to an already encoded message. */
export function appendMessage(message: Uint8Array, field: number, body: Uint8Array): Uint8Array {
  const suffix = Writer.create().uint32((field << 3) | 2).bytes(body).finish();
  const out = new Uint8Array(message.length + suffix.length);
  out.set(message);
  out.set(suffix, message.length);
  return out;
}

/** Field number of every te9no extension inside an upstream landsfall.trackpad message. */
export const EXT_FIELD = 1000;
