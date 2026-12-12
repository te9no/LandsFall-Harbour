import GestureRegionEditor, { GestureRegionControls } from "./GestureRegionEditor";
import WarningMessage from "./WarningMessage";
import { legacyTipTapBindingCount, tipTapPositions, gestureDirectionName, gestureGroups, gesturePair, gesturePairName, gestureSettingsIndices, isPinchGesture, isRotationGesture, isTipTapGesture } from "./trackpadGestures";
import type { ReactNode } from "react";
import type { PhysicalLayouts } from "@zmkfirmware/zmk-studio-ts-client/keymap";
import { useEffect, useRef, useState } from "react";
import { useAutoApply, useSettingsEdit } from "./settingsEdits";
import type { StudioRpcCall } from "./studioRpc";
import {
  callGestureSettings, dragReleaseMaxMs, equalGestureSettings, gestureSensitivityLabels, gestureSettingsSubsystem,
  gestureModeChoices, gestureSensitivitySteps, legacyGestureSensitivitySteps, tapOptions, gestureModeLabels,
  swipeTravelMinMm, swipeTravelMaxMm,
} from "./gestureSettingsProtocol";
import type { GestureSettings, GestureSnapshot } from "./gestureSettingsProtocol";

type Props = { callRpc: StudioRpcCall | null; unlocked: boolean; onSupported: (supported: boolean) => void;
  onDirty: (dirty: boolean) => void; layouts: PhysicalLayouts | null; sideMask: number | null;
  showDiagram: boolean; showExtended: boolean; showRotation: boolean; tipTapBindingCount: number; selected: number | null;
  onSelect: (position: number) => void; renderBindingEditor: (position: number, heading: string) => ReactNode;
  canHoldTipTap: (position: number) => boolean; selectionDisabled: boolean; unsavedBindings: ReadonlySet<number> };

export default function GestureSettingsPanel({ callRpc, unlocked, onSupported, onDirty, layouts, sideMask,
  showDiagram, showExtended, showRotation, tipTapBindingCount, selected, onSelect, renderBindingEditor, canHoldTipTap, selectionDisabled, unsavedBindings }: Props) {
  const [index, setIndex] = useState<number | null>(null);
  const [current, setCurrent] = useState<GestureSnapshot | null>(null);
  const [draft, setDraft] = useState<GestureSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const request = useRef<symbol | null>(null);
  const session = useRef(0);
  useEffect(() => {
    const generation = ++session.current;
    request.current = null;
    setIndex(null);
    setCurrent(null);
    setDraft(null);
    setError("");
    setBusy(false);
    onSupported(false);
    if (!callRpc) return;
    void (async () => {
      try {
        const result = await callRpc({custom: {listCustomSubsystems: {}}}, 6000, "ジェスチャーの対応確認");
        const subsystem = result.custom?.listCustomSubsystems?.subsystems
          .find(entry => entry.identifier === gestureSettingsSubsystem);
        if (!subsystem) return;
        const initial = await callGestureSettings(callRpc, subsystem.index, 0);
        if (initial.status) throw new Error(`ジェスチャー設定の読込に失敗しました (${initial.status})。`);
        if (generation !== session.current) return;
        setIndex(subsystem.index);
        setCurrent(initial);
        setDraft(initial.applied);
        onSupported(true);
      } catch (cause) {
        if (generation === session.current) setError(String(cause));
      }
    })();
    return () => { session.current++; };
  }, [callRpc, onSupported, retry]);

  const pending = !!current && !!draft && !equalGestureSettings(draft, current.applied);
  const dirty = !!current && !!draft && (pending || !equalGestureSettings(current.saved, draft));
  const canWrite = !!callRpc && !!current && index !== null && unlocked && !busy;
  useEffect(() => { onDirty(dirty); return () => onDirty(false); }, [dirty, onDirty]);

  async function run(operation: number) {
    if (!canWrite || !callRpc || index === null || !current || !draft || request.current) return false;
    const token = Symbol();
    const generation = session.current;
    request.current = token;
    setBusy(true);
    setError("");
    try {
      let revision = current.revision;
      if (operation === 2 && pending) {
        const applied = await callGestureSettings(callRpc, index, 1, revision, draft);
        if (generation !== session.current) return false;
        setCurrent(applied);
        if (applied.status) throw new Error(`ジェスチャー設定の反映に失敗しました (${applied.status})。`);
        revision = applied.revision;
      }
      const result = await callGestureSettings(callRpc, index, operation, revision,
        operation === 1 ? draft : undefined);
      if (generation !== session.current) return false;
      setCurrent(result);
      if (result.status) throw new Error(`ジェスチャー設定の操作に失敗しました (${result.status})。`);
      setDraft(latest => latest === draft ? result.applied : latest);
      return true;
    } catch (cause) {
      if (generation === session.current) setError(String(cause));
      return false;
    } finally {
      if (request.current === token) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  useAutoApply(draft, canWrite && pending && !error, () => run(1));
  const canSave = canWrite && dirty;
  const save = () => run(2);
  useSettingsEdit("gesture-settings", { label: "ジェスチャーの発動設定",
    dirty: dirty || busy, canSave, canDiscard: canWrite && dirty, save, discard: () => run(3) });

  const mirrored = (current?.apiVersion ?? 0) >= 5;
  const steps = mirrored ? gestureSensitivitySteps : legacyGestureSensitivitySteps;
  const rotationSelected = selected !== null && isRotationGesture(selected);
  const tipTapSelected = selected !== null && isTipTapGesture(selected);
  const legacyTipTap = tipTapSelected && tipTapBindingCount === legacyTipTapBindingCount;
  const targets = selected !== null && !tipTapSelected ? gestureSettingsIndices(selected) : null;
  const pair = selected === null ? [] : gesturePair(selected);
  const directions = pair.map(position => ({
    position, label: legacyTipTap ? (position === pair[0] ? "A" : "B") : gestureDirectionName(position, mirrored), slot: tipTapSelected ? -1 : gestureSettingsIndices(position).mode,
  }));
  const fingers = gestureGroups.find(group => group.gestures.some(gesture => gesture.position === selected))?.fingers;
  const threeFingerAction = fingers === 3 ? draft?.threeFingerAction : undefined;
  const showSwipeBindings = threeFingerAction !== "drag";
  const selectedTitle = selected === null ? "" : showSwipeBindings ? (legacyTipTap ? "TipTap" : gesturePairName(selected, mirrored)) : "3本指ドラッグ";
  const independentModes = !!draft?.modes && new Set(directions.map(({ slot }) => slot)).size > 1;
  const modeForSlot = (slot: number) => rotationSelected
    ? draft?.rotation?.modes[slot - gestureModeLabels.length] ?? 0
    : draft?.modes?.[slot] ?? (draft?.continuous ? 2 : draft?.single ? 1 : 0);
  const showSensitivity = !tipTapSelected && directions.some(({ slot }) => modeForSlot(slot) === 2);
  const sensitivity = rotationSelected ? draft?.rotation?.sensitivity ?? 100 :
    draft && targets ? draft.sensitivity[targets.sensitivity] : 100;
  const canSelect = (sideMask ?? 0) !== 0;
  const setRegions = (regions: number[]) => {
    setError("");
    setDraft(previous => previous && { ...previous, regions });
  };
  function renderModeSelector(slot: number, label: string) {
    return <label className="gesture-mode-selector">{label}
      <select value={modeForSlot(slot)} disabled={!unlocked}
        onChange={event => {
          const value = Number(event.currentTarget.value);
          setError("");
          setDraft(previous => {
            if (!previous) return previous;
            if (rotationSelected && previous.rotation) {
              return { ...previous, rotation: { ...previous.rotation, modes: previous.rotation.modes.map(
                (mode, index) => index === slot - gestureModeLabels.length ? value : mode) } };
            }
            return previous.modes ? { ...previous, modes: previous.modes.map((m, i) =>
              i === slot ? value : m) } : { ...previous, continuous: value === 2,
              single: value === 2 ? previous.single : value === 1 };
          });
        }}>
        {gestureModeChoices.map((name, index) => <option value={index} key={name}>{name}</option>)}
      </select>
    </label>;
  }

  const disabledTaps = draft?.disabledTaps;
  const swipeTravelMm = draft?.swipeTravelMm;
  return <div className="gesture-response-settings">
    {disabledTaps !== undefined && <fieldset className="gesture-mode-fields gesture-tap-options" disabled={!unlocked}
      aria-describedby="gesture-tap-scope">
      <legend>タップ（通常マウスモード）</legend>
      {tapOptions.map(({ bit, label }) => <label key={bit}>
        <input type="checkbox" checked={!(disabledTaps & bit)} onChange={event => {
          const enabled = event.currentTarget.checked;
          setError("");
          setDraft(previous => previous?.disabledTaps === undefined ? previous : {
            ...previous, disabledTaps: enabled ? previous.disabledTaps & ~bit : previous.disabledTaps | bit,
          });
        }} />
        {label}
      </label>)}
      <p id="gesture-tap-scope" className="keymap-help">全レイヤー・全接続先に適用します。Windows の PTP では Windows 側で設定します。</p>
    </fieldset>}
    {swipeTravelMm !== undefined && <fieldset className="gesture-mode-fields gesture-swipe-travel" disabled={!unlocked}>
      <label>スワイプの発動距離
        <output>{swipeTravelMm} mm</output>
        <input type="range" min={swipeTravelMinMm} max={swipeTravelMaxMm} step={1} value={swipeTravelMm}
          aria-valuetext={`${swipeTravelMm} mm`} aria-describedby="swipe-travel-help" onChange={event => {
            const swipeTravelMm = event.currentTarget.valueAsNumber;
            setError("");
            setDraft(previous => previous && { ...previous, swipeTravelMm });
          }} />
      </label>
      <p id="swipe-travel-help" className="keymap-help">
        3本指・4本指の上下左右で共通です。全レイヤー・全接続先に適用します。
      </p>
    </fieldset>}
    <div className="gesture-editor-layout">
    {showDiagram && <GestureRegionEditor layouts={layouts} sideMask={sideMask} values={draft?.regions} disabled={!unlocked}
      showExtended={showExtended} showRotation={showRotation && !!draft?.rotation} tipTapBindingCount={tipTapBindingCount} threeFingerDrag={draft?.threeFingerAction === "drag"} mirrored={mirrored} selected={selected} onSelect={onSelect}
      onChange={setRegions} unsaved={unsavedBindings} selectionDisabled={selectionDisabled} />}
    {showDiagram && canSelect && selected !== null && <section className="gesture-selected-settings"
      aria-label={`${selectedTitle}の設定`}>
      <h3>{selectedTitle}</h3>
      {legacyTipTap && <p className="keymap-help">同じパッドで、最初の指を置いたまま2本目をタップするとAが発動します。2本目を置いたまま最初の指を離し、その指でタップするとBが発動します。</p>}
      {tipTapSelected && !legacyTipTap && <p className="keymap-help">
        {pair[0] === tipTapPositions[0][0]
          ? "同じパッドに指を1本置いたまま、その指の内側か外側をタップします。"
          : "同じパッドに指を2本置いたまま、両方より内側か外側をタップします。"}
        キーボードの中央に近い方が内側です。
      </p>}
      {isPinchGesture(selected) && <WarningMessage>
        WindowsでPTPとして使用する場合は、LandsFallの2本指ピンチ割り当ては無効です。Windows標準のピンチ操作が使えます。
      </WarningMessage>}
      {rotationSelected && <WarningMessage>
        2本指回転は通常マウスモードで使えます。WindowsのPTPでは2本指の座標がWindowsに渡ります。
      </WarningMessage>}
      {threeFingerAction && <fieldset className="gesture-mode-fields" disabled={!unlocked}>
        <label className="gesture-mode-selector">3本指の動作（全レイヤー共通）
          <select value={threeFingerAction} onChange={event => {
            const threeFingerAction = event.currentTarget.value === "drag" ? "drag" : "swipe";
            setError("");
            setDraft(previous => previous && { ...previous, threeFingerAction });
          }}>
            <option value="swipe">上下左右スワイプ</option>
            <option value="drag">ドラッグ</option>
          </select>
        </label>
        {draft?.dragReleaseMs !== undefined && <>
          <label>ドラッグの再開猶予
            <output>{draft.dragReleaseMs} ms</output>
            <input type="range" min={0} max={dragReleaseMaxMs} step={10} value={draft.dragReleaseMs}
              aria-valuetext={`${draft.dragReleaseMs} ミリ秒`} aria-describedby="drag-release-help"
              onChange={event => {
                const dragReleaseMs = event.currentTarget.valueAsNumber;
                setError("");
                setDraft(previous => previous && { ...previous, dragReleaseMs });
              }} />
          </label>
          <p id="drag-release-help" className="keymap-help">
            指を離してからドラッグを保持する時間です。通常マウスのタップホールドと共通で、0 ms にするとすぐに解放します。
          </p>
        </>}
        {threeFingerAction === "drag" && <p className="keymap-help">
          3本指を動かすとドラッグを開始し、2本・4本でも継続します。
          {draft?.dragReleaseMs === undefined
            ? "1本になるとドロップしてカーソル操作に戻ります。"
            : "猶予内に2本以上を置き直すと再開し、1本指を動かすとドロップしてカーソル操作に戻ります。"}
        </p>}
      </fieldset>}
      {fingers && showSwipeBindings && <p className="keymap-help">
        WindowsでPTPとして使用するときは、同じ指の本数の上下左右をすべてNoneにすると、Windows標準のジェスチャーを使えます。
      </p>}
      {showExtended && !fingers && !isPinchGesture(selected) && !rotationSelected && !tipTapSelected && <p className="keymap-help">
        WindowsでPTPとして使用するときは、Noneに設定するとWindowsが接触を処理します。
        辺では両方向をNoneに設定してください。角の判定領域が重なる場合は角の設定も適用されます。
      </p>}
      {showSwipeBindings && <>
        <h4 className="gesture-binding-title">キー割り当て</h4>
        <div className="gesture-binding-group">
          {directions.map(({ position, label, slot }) => {
            const hold = draft?.tipTapHold;
            const showHold = tipTapSelected && !legacyTipTap && hold !== undefined;
            const holdBit = 1 << (position - tipTapPositions[0][0]);
            const eligible = showHold && canHoldTipTap(position);
            return <div className="gesture-binding-column" key={position}>
              <div className="gesture-binding-card">{renderBindingEditor(position, label)}</div>
              {showHold && <label className="gesture-mode-selector"
                title="修飾キー付きの Key Press で使用できます">
                <input type="checkbox" aria-label={`${label}のTipTapで修飾キーを保持`}
                  disabled={!canWrite || selectionDisabled || !eligible} checked={eligible && !!(hold & holdBit)}
                  onChange={event => {
                    const enabled = event.currentTarget.checked;
                    setError("");
                    setDraft(previous => previous?.tipTapHold === undefined ? previous : {
                      ...previous, tipTapHold: enabled ? previous.tipTapHold | holdBit : previous.tipTapHold & ~holdBit,
                    });
                  }} />
                修飾キーを保持（全レイヤー共通）
              </label>}
              {independentModes && renderModeSelector(slot, `${label}の発動方式（全レイヤー共通）`)}
            </div>;
          })}
        </div>
        {draft && targets && (!independentModes || showSensitivity) &&
          <fieldset className="gesture-mode-fields" disabled={!unlocked}>
          <legend>{independentModes ? "感度" : showSensitivity ? "発動と感度" : "発動方式"}（全レイヤー共通）</legend>
          {!independentModes && renderModeSelector(targets.mode,
            draft.modes && pair.length > 1 ? "発動方式（両方向共通）" : "発動方式")}
          {!draft.modes && <p className="keymap-help">このファームウェアの発動方式は全ジェスチャー共通です。</p>}
          {showSensitivity && <>
          <label>連続入力の感度
            <output>{sensitivity}%</output>
            <input type="range" min={0} max={steps.length - 1} step={1}
              value={steps.indexOf(sensitivity)} aria-valuetext={`${sensitivity}%`}
              aria-describedby="gesture-sensitivity-scope" onChange={event => {
                const value = steps[event.currentTarget.valueAsNumber];
                setError("");
                setDraft(previous => {
                  if (!previous) return previous;
                  if (rotationSelected && previous.rotation) {
                    return { ...previous, rotation: { ...previous.rotation, sensitivity: value } };
                  }
                  return { ...previous, sensitivity: previous.sensitivity.map((s, i) =>
                    i === targets.sensitivity ? value : s) };
                });
              }} />
          </label>
          <p id="gesture-sensitivity-scope" className="keymap-help">適用範囲 {rotationSelected ? "2本指回転（両方向共通）" : gestureSensitivityLabels[targets.sensitivity]
            .replace(/^左辺/, mirrored ? "外側" : "左辺").replace(/^右辺/, mirrored ? "内側" : "右辺")
            .replace(/^左上の角/, mirrored ? "外側上の角" : "左上の角")
            .replace(/^右上の角/, mirrored ? "内側上の角" : "右上の角")
            .replace(/^左下の角/, mirrored ? "外側下の角" : "左下の角")
            .replace(/^右下の角/, mirrored ? "内側下の角" : "右下の角")}</p>
          </>}
        </fieldset>}
      </>}
      {draft?.regions && <GestureRegionControls selected={selected} values={draft.regions}
        mirrored={mirrored} disabled={!unlocked} onChange={setRegions}
        edgeTriggers={draft.edgeTriggers} cornerTravel={draft.cornerTravel}
        onCornerTravelChange={cornerTravel => {
          setError(""); setDraft(previous => previous && { ...previous, cornerTravel });
        }}
        onEdgeTriggersChange={edgeTriggers => {
          setError(""); setDraft(previous => previous && { ...previous, edgeTriggers });
        }} />}
    </section>}
    </div>
    {error && <p role="alert" className="keymap-help">{error} {!draft && <button type="button" className="secondary-button"
      onClick={() => setRetry(value => value + 1)}>再読み込み</button>}</p>}
  </div>;
}
