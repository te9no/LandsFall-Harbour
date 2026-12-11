import { useAutoApply, useSettingsEdit } from "./settingsEdits";
import ScrollRegion from "./ScrollRegion";
import { sideStateLabel } from "./trackpadActivationProtocol";
import { useEffect, useRef, useState } from "react";
import { MetaError, NoResponseError } from "@zmkfirmware/zmk-studio-ts-client";
import { ErrorConditions } from "@zmkfirmware/zmk-studio-ts-client/meta";
import { decodeTrackpadReply, defaultTrackpadSettings, encodeTrackpadRequest,
  DEFAULT_SCROLL_START_TENTHS_MM, equalTrackpadSettings, TRACKPAD_API_VERSION, TRACKPAD_SCHEMA_VERSION, TRACKPAD_SUBSYSTEM,
  validateTrackpadSettings, trackpadProfileLabel } from "./trackpadSettingsProtocol";
import type { TrackpadCapabilities, TrackpadSettings, TrackpadSnapshot } from "./trackpadSettingsProtocol";
import { StudioRpcTimeoutError } from "./studioRpc";
import type { StudioRpcCall } from "./studioRpc";
import TrackpadExtPanel from "./ext/TrackpadExtPanel";

type Props = { callRpc: StudioRpcCall | null; studioUnlocked: boolean | null; active?: boolean };
type ViewState = "disconnected" | "checking" | "unsupported" | "incompatible" | "ready" | "error";

function codeMessage(code: number, message: string): string {
  const description: Record<number, string> = {
    1: "Studio のロックを解除してから変更してください。",
    2: "設定が別の操作で更新されました。状態を再読み込みしてください。",
    3: "設定値または設定の組み合わせが無効です。値を確認してください。",
    4: "右側のトラックパッドに接続できません。接続と同期を確認してください。",
    5: "右側のドライバが実行中設定 API に対応していません。",
    6: "右側のドライバが設定を適用できませんでした。",
    7: "左右間通信が時間内に応答しませんでした。状態を再読み込みしてください。",
    8: "設定をキーボードに保存できませんでした。適用中の値は再確認してください。",
    9: "旧設定への復旧を確認できませんでした。同期状態を確認してください。",
    10: "この接続からは選択したプロファイルを操作できません。USBで接続してください。",
  };
  return message ? `${description[code] ?? "設定操作に失敗しました。"} (${message})` : description[code] ?? "設定操作に失敗しました。";
}

function rangeLabel(range: { min: number; max: number }): string {
  return `${range.min}〜${range.max}`;
}

export default function TrackpadSettingsPanel({ callRpc, studioUnlocked, active = true }: Props) {
  const [profileId, setProfileId] = useState(0);
  const [viewState, setViewState] = useState<ViewState>("disconnected");
  const [statusMessage, setStatusMessage] = useState("接続後に対応状況を確認します。");
  const [capabilities, setCapabilities] = useState<TrackpadCapabilities | null>(null);
  const [snapshot, setSnapshot] = useState<TrackpadSnapshot | null>(null);
  const [draft, setDraft] = useState<TrackpadSettings>(defaultTrackpadSettings);
  const [busy, setBusy] = useState<string | null>(null);
  const [operationMessage, setOperationMessage] = useState<string | null>(null);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [subsystemIndex, setSubsystemIndex] = useState<number | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const generation = useRef(0);
  const operationLock = useRef(false);

  const callTrackpad = async (connection: StudioRpcCall, subsystemIndex: number,
                              operation: "getCapabilities" | "getSettings" | "applyTemporary" | "save" | "restoreSaved" | "stopPreview",
                              settings?: TrackpadSettings, revision?: string) => {
    const response = await connection({ custom: { call: {
      subsystemIndex,
      payload: encodeTrackpadRequest(operation, settings, revision, profileId),
    } } }, 8000, `トラックパッド ${operation}`);
    const payload = response.custom?.call?.payload;
    if (!payload) throw new Error("トラックパッド設定 RPC の応答がありません。");
    const reply = decodeTrackpadReply(payload);
    const state = reply.kind === "snapshot" ? reply.snapshot : reply.kind === "error" ? reply.snapshot : null;
    if (state && state.profileId !== profileId) throw new Error("要求と異なる設定プロファイルが返りました。");
    return reply;
  };

  useEffect(() => { setProfileId(0); }, [callRpc]);

  useEffect(() => {
    const currentGeneration = ++generation.current;
    operationLock.current = false;
    setCapabilities(null);
    setSnapshot(null);
    setSubsystemIndex(null);
    setDraft(defaultTrackpadSettings());
    setBusy(null);
    setOperationMessage(null);
    setNeedsRefresh(false);
    if (!callRpc) {
      setViewState("disconnected");
      setStatusMessage("接続後に対応状況を確認します。");
      return;
    }

    setViewState("checking");
    setStatusMessage("トラックパッド設定の対応状況を確認中…");
    void (async () => {
      try {
        const listing = await callRpc({ custom: { listCustomSubsystems: {} } }, 6000, "トラックパッド対応確認");
        if (generation.current !== currentGeneration) return;
        const subsystem = listing.custom?.listCustomSubsystems?.subsystems
          .find((item) => item.identifier === TRACKPAD_SUBSYSTEM);
        if (!subsystem) {
          setViewState("unsupported");
          setStatusMessage("このファームウェアは通常トラックパッド設定 RPC に対応していません。");
          return;
        }
        setSubsystemIndex(subsystem.index);
        const reply = await callTrackpad(callRpc, subsystem.index, "getCapabilities");
        if (generation.current !== currentGeneration) return;
        if (reply.kind !== "capabilities") throw new Error("能力情報ではない応答が返りました。");
        const caps = reply.capabilities;
        if (caps.apiVersion !== TRACKPAD_API_VERSION || caps.schemaVersion !== TRACKPAD_SCHEMA_VERSION || !caps.supportsSettings) {
          setViewState("incompatible");
          setStatusMessage(`対応版が一致しません (API ${caps.apiVersion} / schema ${caps.schemaVersion})。`);
          return;
        }
        setCapabilities(caps);
        setViewState("ready");
        setStatusMessage("接続先別のトラックパッド設定に対応しています。");
        const initial = await callTrackpad(callRpc, subsystem.index, "getSettings");
        if (generation.current !== currentGeneration) return;
        if (initial.kind === "snapshot") {
          setSnapshot(initial.snapshot);
          setDraft(initial.snapshot.applied);
          setStatusMessage(`${trackpadProfileLabel(profileId)}用の設定と左右のセンサー状態を取得しました。`);
        } else if (initial.kind === "error") {
          if (initial.snapshot) {
            setSnapshot(initial.snapshot);
            setDraft(initial.snapshot.applied);
          } else {
            setViewState("error");
          }
          setStatusMessage(codeMessage(initial.code, initial.message));
        } else {
          throw new Error("設定状態ではない応答が返りました。");
        }
      } catch (cause) {
        if (generation.current !== currentGeneration) return;
        if (cause instanceof MetaError && cause.condition === ErrorConditions.UNLOCK_REQUIRED) {
          setViewState("error");
          setStatusMessage("Studio のロックを解除してからトラックパッド設定を読み込んでください。");
        } else if (cause instanceof NoResponseError) {
          setViewState("unsupported");
          setStatusMessage("このファームウェアはトラックパッド設定 RPC に対応していません。");
        } else if (cause instanceof MetaError && cause.condition === ErrorConditions.RPC_NOT_FOUND) {
          setViewState("unsupported");
          setStatusMessage("このファームウェアは Harbour のトラックパッド設定 RPC に対応していません。");
        } else {
          setViewState("error");
          setStatusMessage(cause instanceof Error ? cause.message : "トラックパッド設定を確認できませんでした。");
        }
      }
    })();
    return () => { generation.current += 1; };
  }, [callRpc, retryCount, profileId]);

  useEffect(() => {
    if (!callRpc || subsystemIndex === null || viewState !== "ready") return;
    const current = generation.current;
    const timer = setInterval(() => {
      if (operationLock.current) return;
      operationLock.current = true; setBusy("status");
      void callTrackpad(callRpc, subsystemIndex, "getSettings").then((reply) => {
        if (generation.current !== current) return;
        if (reply.kind !== "snapshot") throw new Error("状態を取得できませんでした。");
        if (snapshot && reply.snapshot.revision !== snapshot.revision) setNeedsRefresh(true);
        setSnapshot(reply.snapshot);
      }).catch(() => {
        if (generation.current === current) { setNeedsRefresh(true); setOperationMessage("状態の再確認に失敗しました。再読み込みしてください。"); }
      }).finally(() => {
        if (generation.current === current) { operationLock.current = false; setBusy(null); }
      });
    }, 2000);
    return () => clearInterval(timer);
  }, [callRpc, subsystemIndex, viewState, snapshot?.revision, profileId]);

  const runOperation = async (operation: "getSettings" | "applyTemporary" | "save" | "restoreSaved" | "stopPreview") => {
    if (!callRpc || subsystemIndex === null || capabilities === null || snapshot === null || operationLock.current) return false;
    const currentGeneration = generation.current;
    operationLock.current = true;
    setBusy(operation);
    setOperationMessage(null);
    try {
      const reply = await callTrackpad(callRpc, subsystemIndex, operation,
        operation === "applyTemporary" ? draft : undefined, snapshot.revision);
      if (generation.current !== currentGeneration) return false;
      if (reply.kind === "error") {
        if (reply.snapshot) setSnapshot(reply.snapshot);
        if (reply.code === 2) setNeedsRefresh(true);
        setOperationMessage(codeMessage(reply.code, reply.message));
        return false;
      }
      if (reply.kind !== "snapshot") {
        setOperationMessage("設定状態ではない応答が返りました。");
        return false;
      }
      setSnapshot(reply.snapshot);
      if (operation === "getSettings") {
        setDraft(previous => equalTrackpadSettings(previous, snapshot.applied) ? reply.snapshot.applied : { ...previous });
      } else {
        setDraft(previous => operation === "applyTemporary" && previous !== draft ? previous : reply.snapshot.applied);
      }
      setNeedsRefresh(false);
      setOperationMessage(operation === "applyTemporary" ? `${trackpadProfileLabel(profileId)}用の設定を一時適用しました。USB接続中に操作感を確認できます。`
        : operation === "save" ? `${trackpadProfileLabel(profileId)}用の設定をキーボードに保存しました。`
          : operation === "restoreSaved" ? "保存済みの設定に戻しました。" : operation === "stopPreview" ? "試用を終了し、USB用の設定に戻しました。" : "状態を再読み込みしました。");
      return true;
    } catch (cause) {
      if (generation.current !== currentGeneration) return false;
      if (cause instanceof MetaError && cause.condition === ErrorConditions.UNLOCK_REQUIRED) {
        setOperationMessage("Studio のロックを解除してから変更してください。");
      } else if (cause instanceof StudioRpcTimeoutError || cause instanceof NoResponseError) {
        setNeedsRefresh(true);
        setOperationMessage("応答を確認できませんでした。操作を繰り返す前に状態を再読み込みしてください。");
      } else {
        setOperationMessage(cause instanceof Error ? cause.message : "設定操作に失敗しました。");
      }
      return false;
    } finally {
      if (generation.current === currentGeneration) { operationLock.current = false; setBusy(null); }
    }
  };

  const localDirty = !!snapshot && !equalTrackpadSettings(draft, snapshot.applied);
  const validationMessage = capabilities ? validateTrackpadSettings(draft, capabilities) : null;

  // Polling must not disable a focused native select or input: doing so closes
  // its menu or interrupts editing. RPC actions still wait for the poll to finish.
  const foregroundBusy = busy !== null && busy !== "status";
  const formWritable = !!callRpc && viewState === "ready" && !!capabilities && !!snapshot &&
    snapshot.commonReady && studioUnlocked === true && (!foregroundBusy || busy === "applyTemporary") && !needsRefresh;
  const deviceWritable = formWritable && !busy;
  const canApply = deviceWritable && localDirty && !validationMessage;
  const canSave = deviceWritable && !localDirty && snapshot?.temporary === true;
  const canRestore = !!snapshot && !busy && (snapshot.temporary ? deviceWritable : localDirty && !needsRefresh);
  const discard = async () => {
    if (!snapshot || operationLock.current || !canRestore) return false;
    if (snapshot.temporary) return runOperation("restoreSaved");
    setDraft(snapshot.applied);
    setOperationMessage("編集中の変更を破棄しました。");
    return true;
  };
  useAutoApply(draft, active && canApply, () => runOperation("applyTemporary"));
  useSettingsEdit("trackpad-feel", {
    label: `トラックパッドの操作感（${trackpadProfileLabel(profileId)}）`,
    dirty: localDirty || snapshot?.temporary === true || busy === "applyTemporary",
    canSave, canDiscard: canRestore, save: () => runOperation("save"), discard,
  });
  const controlsDisabled = !formWritable;
  const scrollStartTenthsMm = draft.scrollStartTenthsMm ?? DEFAULT_SCROLL_START_TENTHS_MM;
  const scrollStartLabel = (scrollStartTenthsMm / 10).toFixed(1) + " mm";

  const update = <K extends keyof TrackpadSettings>(key: K, value: TrackpadSettings[K]) => {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setOperationMessage(null);
  };

  return (
    <section className="panel trackpad-settings-panel" aria-label="操作感">
      <ScrollRegion>
      <p className="keymap-help">編集すると選択した接続先用の操作感が自動で反映され、USB接続中に試せます。BT番号はキーボードの接続スロットです。有効レイヤー・使用する左右は共通設定です。</p>
      <p className={`settings-status ${viewState === "error" || viewState === "unsupported" || viewState === "incompatible" ? "settings-status-error" : ""}`} role="status">
        {statusMessage}
      </p>
      {studioUnlocked === false && callRpc && <p className="notice" role="status">Studio がロック中のため、変更操作は利用できません。設定の読み出しは可能です。</p>}
      {studioUnlocked === null && callRpc && <p className="keymap-help">Studio のロック状態を確認できるまで変更操作を無効にしています。</p>}
      {snapshot && (
        <>
          <div className="profile-controls">
            <label>編集・保存する接続先
              <select aria-label="編集・保存する接続先" value={profileId}
                disabled={foregroundBusy || localDirty || snapshot.temporary || viewState !== "ready"}
                onChange={(event) => setProfileId(Number(event.target.value))}>
                {Array.from({ length: (capabilities?.bleProfileCount ?? 0) + 1 }, (_, id) =>
                  <option key={id} value={id}>{trackpadProfileLabel(id)}</option>)}
              </select>
            </label>
            <button type="button" className="secondary-button" disabled={!formWritable}
              onClick={() => { setDraft({ ...snapshot.runtimeSettings }); setOperationMessage("実際に適用中の値をフォームにコピーしました。"); }}>
              使用中の値をコピー
            </button>
          </div>
          <p className="keymap-help">BT1はファームウェアのスロット0、BT2はスロット1に対応します。未接続のスロットにも保存でき、スロットの再ペアリング後も設定を保持します。</p>
          <div className="settings-device-state" aria-label="デバイス設定状態">
            <span><strong>左:</strong> {sideStateLabel(needsRefresh ? null : snapshot.left)}</span>
            <span><strong>右:</strong> {sideStateLabel(needsRefresh ? null : snapshot.right)}</span>
            <span><strong>編集先:</strong> {trackpadProfileLabel(profileId)}</span>
            <span><strong>実際に使用中:</strong> {trackpadProfileLabel(snapshot.runtimeProfileId)}用{snapshot.preview ? "（USBで試用中）" : ""}</span>
            <span><strong>保存状態:</strong> {snapshot.temporary ? "選択先に未保存の一時設定あり" : "選択先の保存値と一致"}</span>
            <span><strong>適用中の感度:</strong> {snapshot.runtimeSettings.cursorSensitivityPercent}%</span>
            <span><strong>適用中の縦スクロール:</strong> {snapshot.runtimeSettings.invertY ? "反転" : "通常"}</span>
          </div>
          {snapshot.temporary && <p className="keymap-help">接続先を切り替える前に変更を保存または破棄してください。</p>}
          {localDirty && <p className="notice" role="status">編集中の値がまだ反映されていません。反映を確認してから保存できます。</p>}
          {capabilities && <div className="trackpad-settings-grid">
            <fieldset disabled={controlsDisabled}>
              <legend>ポインター</legend>
              <label className="settings-range-control">
                <span>感度 <strong>{draft.cursorSensitivityPercent}%</strong></span>
                <input type="range" min={capabilities.cursorSensitivityPercent.min} max={capabilities.cursorSensitivityPercent.max}
                  step="1" value={Number.isNaN(draft.cursorSensitivityPercent) ? "" : draft.cursorSensitivityPercent}
                  onChange={(event) => update("cursorSensitivityPercent", event.target.valueAsNumber)} />
                <small>{rangeLabel(capabilities.cursorSensitivityPercent)}% · 100% がファームウェアの基準</small>
              </label>
              <label className="settings-check"><input type="checkbox" checked={draft.accelerationEnabled}
                onChange={(event) => update("accelerationEnabled", event.target.checked)} /> 加速を使う</label>
              <label>加速開始の閾値 <span className="settings-value-unit">10 ms 正規化速度</span>
                <input type="number" min={capabilities.accelerationThreshold.min} max={capabilities.accelerationThreshold.max}
                  value={Number.isNaN(draft.accelerationThreshold) ? "" : draft.accelerationThreshold} onChange={(event) => update("accelerationThreshold", event.target.valueAsNumber)} />
              </label>
              <label>加速の飽和点 <span className="settings-value-unit">10 ms 正規化速度</span>
                <input type="number" min={capabilities.accelerationSaturation.min} max={capabilities.accelerationSaturation.max}
                  value={Number.isNaN(draft.accelerationSaturation) ? "" : draft.accelerationSaturation} onChange={(event) => update("accelerationSaturation", event.target.valueAsNumber)} />
              </label>
              <label className="settings-range-control">
                <span>加速時の最大倍率 <strong>{draft.accelerationMaxPercent / 100}倍</strong></span>
                <input type="range" min={capabilities.accelerationMaxPercent.min / 100} max={capabilities.accelerationMaxPercent.max / 100}
                  step="0.5" value={draft.accelerationMaxPercent / 100}
                  onChange={(event) => update("accelerationMaxPercent", Math.round(Number(event.target.value) * 100))} />
                <small>{capabilities.accelerationMaxPercent.min / 100}〜{capabilities.accelerationMaxPercent.max / 100}倍</small>
              </label>
            </fieldset>
            <fieldset disabled={controlsDisabled}>
              <legend>スクロール</legend>
              {capabilities.scrollStartTenthsMm && <label className="settings-range-control">
                <span>スクロール開始距離 <strong>{scrollStartLabel}</strong></span>
                <input type="range" min={capabilities.scrollStartTenthsMm.min}
                  max={capabilities.scrollStartTenthsMm.max} step={1}
                  value={scrollStartTenthsMm} aria-valuetext={scrollStartLabel}
                  onChange={event => update("scrollStartTenthsMm", event.currentTarget.valueAsNumber)} />
                <small>通常マウスの2本指スクロールで、入力を始めるまでの距離</small>
              </label>}
              <label className="settings-range-control">
                <span>基本速度 <strong>{draft.scrollSpeedPercent}%</strong></span>
                <input type="range" min={capabilities.scrollSpeedPercent.min} max={capabilities.scrollSpeedPercent.max}
                  step="10" value={Number.isNaN(draft.scrollSpeedPercent) ? "" : draft.scrollSpeedPercent}
                  onChange={(event) => update("scrollSpeedPercent", event.target.valueAsNumber)} />
                <small>{rangeLabel(capabilities.scrollSpeedPercent)}% · 100% がファームウェアの基準</small>
              </label>
              <label className="settings-check"><input type="checkbox" checked={draft.invertY}
                onChange={(event) => update("invertY", event.target.checked)} /> 縦スクロールを反転</label>
              <label className="settings-check"><input type="checkbox" checked={draft.invertX}
                onChange={(event) => update("invertX", event.target.checked)} /> 横スクロールを反転</label>
              <label className="settings-check"><input type="checkbox" checked={draft.inertiaEnabled}
                onChange={(event) => update("inertiaEnabled", event.target.checked)} /> 慣性スクロールを使う</label>
              <label className="settings-range-control">
                <span>慣性の初速 <strong>{draft.inertiaInitialVelocityPercent / 100}倍</strong></span>
                <input type="range" min={capabilities.inertiaInitialVelocityPercent.min}
                  max={capabilities.inertiaInitialVelocityPercent.max} step="10"
                  disabled={capabilities.inertiaInitialVelocityPercent.max === 100}
                  value={Number.isNaN(draft.inertiaInitialVelocityPercent) ? "" : draft.inertiaInitialVelocityPercent}
                  onChange={(event) => update("inertiaInitialVelocityPercent", event.target.valueAsNumber)} />
                <small>{capabilities.inertiaInitialVelocityPercent.max === 100
                  ? "初速の調整には対応ファームウェアが必要です。"
                  : "1倍はフリックの平均速度。倍率を上げると、指を離した後に速く進みます。"}</small>
              </label>
              <label>慣性開始の閾値 <span className="settings-value-unit">センサー差分単位</span>
                <input type="number" min={capabilities.inertiaStartThreshold.min} max={capabilities.inertiaStartThreshold.max}
                  value={Number.isNaN(draft.inertiaStartThreshold) ? "" : draft.inertiaStartThreshold} onChange={(event) => update("inertiaStartThreshold", event.target.valueAsNumber)} />
              </label>
              <label className="settings-range-control">
                <span>慣性の減衰率 <strong>{draft.inertiaDecayPercent}%</strong></span>
                <input type="range" min={capabilities.inertiaDecayPercent.min} max={capabilities.inertiaDecayPercent.max}
                  step="1" value={Number.isNaN(draft.inertiaDecayPercent) ? "" : draft.inertiaDecayPercent}
                  onChange={(event) => update("inertiaDecayPercent", event.target.valueAsNumber)} />
                <small>{capabilities.driverInertiaTickMs} ms 後に残る速度の割合</small>
              </label>
              <label>慣性の最大持続時間 <span className="settings-value-unit">ms · 0 は上限なし</span>
                <input type="number" min="0" max={capabilities.inertiaMaxDurationMs.max}
                  value={Number.isNaN(draft.inertiaMaxDurationMs) ? "" : draft.inertiaMaxDurationMs} onChange={(event) => update("inertiaMaxDurationMs", event.target.valueAsNumber)} />
              </label>
            </fieldset>
            <TrackpadExtPanel draft={draft} capabilities={capabilities} disabled={controlsDisabled}
              profileLabel={trackpadProfileLabel(profileId)} makeDefault={defaultTrackpadSettings}
              replace={(next) => { setDraft(next); setOperationMessage(null); }} />
          </div>}
          {validationMessage && <p className="error" role="alert">{validationMessage}</p>}
          {operationMessage && <p className="settings-status" role="status">{operationMessage}</p>}

          <p className="keymap-help">加速値と慣性開始閾値はセンサー処理内の単位です。ポインター感度・スクロール速度はファームウェアの基準倍率に追加されます。基準はカーソル1/6・スクロール1/2・横反転です。方向のチェックは基準方向に対する追加反転です。USBで確認した感触は、BT接続先のOS設定などによって異なる場合があります。</p>
        </>
      )}
      {(viewState === "unsupported" || viewState === "incompatible" || viewState === "error") && callRpc &&
        <button className="secondary-button" type="button" onClick={() => {
          setRetryCount((count) => count + 1);
        }}>対応状況を再確認</button>}
      {!snapshot && viewState === "checking" && <p className="keymap-message" role="status">ファームウェアの対応状況と設定を確認しています…</p>}
      {!snapshot && viewState === "disconnected" && <p className="keymap-message">キーボードを接続すると設定状態を読み込みます。</p>}
      </ScrollRegion>
      {snapshot && (
          <div className="settings-actions panel-actions">
            <button className="primary-button" type="button" disabled={!canSave}
              onClick={() => void runOperation("save")}>保存</button>
            <button className="secondary-button" type="button" disabled={!canRestore}
              onClick={() => void discard()}>破棄</button>
            {snapshot.runtimeProfileId !== profileId && <button className="secondary-button" type="button"
              disabled={!deviceWritable || localDirty} onClick={() => void runOperation("applyTemporary")}>選択先をUSBで試用</button>}
            {snapshot.preview && <button className="secondary-button" type="button" disabled={!deviceWritable || localDirty}
              onClick={() => void runOperation("stopPreview")}>USB設定に戻して試用終了</button>}
            <button className="secondary-button" type="button" disabled={!callRpc || !!busy}
              onClick={() => void runOperation("getSettings")}>状態を再読み込み</button>
          </div>
      )}
    </section>
  );
}
