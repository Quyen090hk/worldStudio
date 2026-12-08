import { Dices, Loader2, Sparkles, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { isTopmostModal, lockBodyScroll, trapModalFocus } from "../../../shared/components/modalFocus";
import { useI18n } from "../../../shared/i18n";
import {
  DEFAULT_MAP_GENERATION_CONFIG,
  defaultLandRatioForTemplate,
} from "../generator/generateProceduralMap";
import type { HeightSourceId, MapGenerationConfig, MapTemplateId } from "../types";

const TEMPLATE_OPTIONS: MapTemplateId[] = ["continents", "pangea", "archipelago", "drowned", "island"];
const HEIGHT_SOURCES: HeightSourceId[] = ["hybrid", "noise", "structured"];

/** 生成随机十六进制风格的地图种子字符串。 */
function createRandomSeed(): string {
  const words = ["aethel", "valen", "khor", "mire", "syl", "drak", "ost", "thal", "sol", "eld"];
  const w = words[Math.floor(Math.random() * words.length)];
  const n = Math.floor(1000 + Math.random() * 9000);
  return `${w}-${n}`;
}

/**
 * 程序化奇幻地图生成向导弹窗，支持选择形态预设、高度算法、国家数与行省密度，
 * 可创建新地图或重生成覆盖当前地图。
 */
export function GenerateMapDialog({
  activeMapName,
  hasActiveMap,
  busy,
  onGenerate,
  onCancel,
  onClose,
}: {
  activeMapName: string;
  hasActiveMap: boolean;
  busy: boolean;
  onGenerate: (options: {
    target: "replace" | "new";
    mapName: string;
    config: MapGenerationConfig;
  }) => Promise<void>;
  onCancel?: () => void;
  onClose: () => void;
}) {
  const { locale, t } = useI18n();
  const [target, setTarget] = useState<"replace" | "new">(hasActiveMap ? "replace" : "new");
  const [mapName, setMapName] = useState(hasActiveMap ? activeMapName : t("map.generatedDefaultName"));
  const [seed, setSeed] = useState(() => createRandomSeed());
  const [template, setTemplate] = useState<MapTemplateId>("continents");
  const [heightSource, setHeightSource] = useState<HeightSourceId>("hybrid");
  const [landRatio, setLandRatio] = useState(() => defaultLandRatioForTemplate("continents"));
  const [stateCount, setStateCount] = useState(7);
  const [averageCellsPerProvince, setAverageCellsPerProvince] = useState(34);
  const [coastErosionAmp, setCoastErosionAmp] = useState(36);
  const [errorMessage, setErrorMessage] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const unlock = lockBodyScroll();
    /** 处理 Escape 关闭与焦点限制。 */
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && isTopmostModal(dialogRef.current)) {
        event.preventDefault();
        if (busy) {
          onCancel?.();
        } else {
          onClose();
        }
        return;
      }
      trapModalFocus(event, dialogRef.current);
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      unlock();
    };
  }, [busy, onCancel, onClose]);

  /** 切换地貌预设时同步更新建议的陆地占比。 */
  function selectTemplate(next: MapTemplateId) {
    setTemplate(next);
    setLandRatio(defaultLandRatioForTemplate(next));
  }

  /** 提交生成配置并等待地图引擎完成构图。 */
  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setErrorMessage("");
    try {
      await onGenerate({
        target,
        mapName: mapName.trim() || activeMapName || t("map.generatedDefaultName"),
        config: {
          ...DEFAULT_MAP_GENERATION_CONFIG,
          seed: seed.trim() || "world-studio",
          template,
          heightSource,
          landRatio,
          stateCount,
          averageCellsPerProvince,
          coastErosionAmp,
          locale,
        },
      });
      } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        return;
      }
      setErrorMessage(t("map.generateError"));
    }
  }

  return (
    <div
      className="ws-backdrop-enter fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="generate-map-dialog-title"
        style={{ maxHeight: "90vh" }}
        className="ws-dialog-surface ws-popover-enter ws-panel-padding w-full max-w-2xl overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="ws-section-icon">
              <Sparkles size={18} />
            </span>
            <div>
              <h2 id="generate-map-dialog-title" className="text-lg font-semibold text-[var(--text)]">
                {t("map.generateTitle")}
              </h2>
              <p className="text-xs text-[var(--text-muted)]">{t("map.generateSubtitle")}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
            aria-label={t("common.close")}
          >
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {hasActiveMap ? (
            <div className="grid grid-cols-2 gap-2">
              {(["replace", "new"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setTarget(mode);
                    if (mode === "replace") setMapName(activeMapName);
                    else setMapName(t("map.generatedDefaultName"));
                  }}
                  aria-pressed={target === mode}
                  className={`rounded-xl border px-3 py-2 text-left text-xs font-semibold transition ${
                    target === mode
                      ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]"
                      : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]"
                  }`}
                >
                  {mode === "replace" ? t("map.generateTargetReplace", { name: activeMapName }) : t("map.generateTargetNew")}
                </button>
              ))}
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="ws-field-label">{t("map.mapName")}</span>
              <input
                value={mapName}
                onChange={(event) => setMapName(event.target.value)}
                className="ws-input mt-1.5 h-10 w-full rounded-[var(--radius-control)] px-3 text-sm"
                required
              />
            </label>
            <label className="block">
              <span className="ws-field-label">{t("map.seed")}</span>
              <div className="mt-1.5 flex gap-2">
                <input
                  value={seed}
                  onChange={(event) => setSeed(event.target.value)}
                  className="ws-input h-10 min-w-0 flex-1 rounded-[var(--radius-control)] px-3 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setSeed(createRandomSeed())}
                  className="ws-button-secondary flex h-10 items-center gap-1.5 rounded-[var(--radius-control)] px-3 text-xs font-semibold"
                  title={t("map.rerollSeed")}
                >
                  <Dices size={14} />
                  {t("map.rerollSeed")}
                </button>
              </div>
            </label>
          </div>

          <div>
            <span className="ws-field-label">{t("map.templateLabel")}</span>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {TEMPLATE_OPTIONS.map((item) => {
                const selected = template === item;
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => selectTemplate(item)}
                    aria-pressed={selected}
                    className={`rounded-xl border px-2.5 py-2 text-center text-xs font-semibold transition ${
                      selected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]"
                        : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {t(`map.template.${item}`)}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <span className="ws-field-label">{t("map.heightSourceLabel")}</span>
            <div className="mt-2 grid grid-cols-3 gap-2">
              {HEIGHT_SOURCES.map((src) => {
                const selected = heightSource === src;
                return (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setHeightSource(src)}
                    aria-pressed={selected}
                    className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      selected
                        ? "border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-strong)]"
                        : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)]"
                    }`}
                  >
                    {t(`map.heightSource.${src}`)}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-3 sm:grid-cols-2">
            <label className="block text-xs">
              <span className="flex justify-between font-semibold text-[var(--text)]">
                <span>{t("map.stateCount")}</span>
                <span className="tabular-nums text-[var(--text-muted)]">{stateCount}</span>
              </span>
              <input
                type="range"
                min={2}
                max={16}
                step={1}
                value={stateCount}
                onChange={(e) => setStateCount(Number(e.target.value))}
                className="mt-1.5 w-full accent-[var(--accent)]"
              />
            </label>
            <label className="block text-xs">
              <span className="flex justify-between font-semibold text-[var(--text)]">
                <span>{t("map.provinceDensity")}</span>
                <span className="tabular-nums text-[var(--text-muted)]">{averageCellsPerProvince}</span>
              </span>
              <input
                type="range"
                min={18}
                max={65}
                step={2}
                value={averageCellsPerProvince}
                onChange={(e) => setAverageCellsPerProvince(Number(e.target.value))}
                className="mt-1.5 w-full accent-[var(--accent)]"
              />
            </label>
            <label className="block text-xs">
              <span className="flex justify-between font-semibold text-[var(--text)]">
                <span>{t("map.landRatio")}</span>
                <span className="tabular-nums text-[var(--text-muted)]">{Math.round(landRatio * 100)}%</span>
              </span>
              <input
                type="range"
                min={0.12}
                max={0.58}
                step={0.02}
                value={landRatio}
                onChange={(e) => setLandRatio(Number(e.target.value))}
                className="mt-1.5 w-full accent-[var(--accent)]"
              />
            </label>
            <label className="block text-xs">
              <span className="flex justify-between font-semibold text-[var(--text)]">
                <span>{t("map.coastErosion")}</span>
                <span className="tabular-nums text-[var(--text-muted)]">{coastErosionAmp}</span>
              </span>
              <input
                type="range"
                min={0}
                max={60}
                step={4}
                value={coastErosionAmp}
                onChange={(e) => setCoastErosionAmp(Number(e.target.value))}
                className="mt-1.5 w-full accent-[var(--accent)]"
              />
            </label>
          </div>

          {errorMessage ? (
            <p className="rounded-lg bg-red-500/10 px-3 py-2 text-xs text-red-500">{errorMessage}</p>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-[var(--border)] pt-4">
            <button
              type="button"
              onClick={() => (busy ? onCancel?.() : onClose())}
              className="ws-button-secondary h-10 rounded-[var(--radius-control)] px-4 text-sm font-semibold"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="ws-button-primary inline-flex h-10 items-center gap-2 rounded-[var(--radius-control)] px-5 text-sm font-semibold disabled:opacity-50"
            >
              {busy ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
              {busy ? t("map.generating") : t("map.generateConfirm")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
