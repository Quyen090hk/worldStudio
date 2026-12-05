import { useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent, PointerEvent } from "react";
import { RotateCcw, Rotate3D } from "lucide-react";
import { useI18n } from "../../../shared/i18n";
import { CARD_FINISHES, CARD_LAYERS, type CardLayer, type HolographicCard } from "../holographicCard";
import { useAssetObjectUrl } from "./useAssetObjectUrl";
import "./holographicCard.css";

/** 交互式全息角色卡预览组件，支持指针拖拽倾斜、翻转正反面与表面效果调节 */
export function HolographicCardView({ card }: { card: HolographicCard }) {
  const { t } = useI18n();
  const [rotation, setRotation] = useState({ x: -5, y: -9 });
  const [back, setBack] = useState(false);
  const [finish, setFinish] = useState(card.finish);
  const [depth, setDepth] = useState(1);
  const [foil, setFoil] = useState(card.parameters.foil);
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  /** 将卡片旋转角度限制在安全范围内并更新倾斜状态 */
  const tilt = (x: number, y: number) => setRotation({ x: Math.max(-30, Math.min(30, x)), y: Math.max(-45, Math.min(45, y)) });
  /** 重置卡片朝向、倾角、视差深度与箔面参数为初始值 */
  const reset = () => { setBack(false); setRotation({ x: -5, y: -9 }); setDepth(1); setFoil(card.parameters.foil); setFinish(card.finish); };
  /** 响应指针拖拽移动并按位移增量更新卡片倾角 */
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current || drag.current.id !== event.pointerId) return;
    tilt(rotation.x - (event.clientY - drag.current.y) * 0.3, rotation.y + (event.clientX - drag.current.x) * 0.4);
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };
  /** 处理方向键倾斜以及 F 翻转、R 重置等键盘交互 */
  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "f", "F", "r", "R"].includes(event.key)) return;
    event.preventDefault();
    if (event.key.toLowerCase() === "f") setBack(!back);
    else if (event.key.toLowerCase() === "r") reset();
    else tilt(rotation.x + (event.key === "ArrowUp" ? -5 : event.key === "ArrowDown" ? 5 : 0), rotation.y + (event.key === "ArrowLeft" ? -5 : event.key === "ArrowRight" ? 5 : 0));
  };
  const style = { "--holo-x": `${50 + rotation.y}%`, "--holo-y": `${50 + rotation.x}%`, "--holo-angle": `${115 + rotation.y}deg`, "--holo-foil": finish === "original" ? 0 : foil } as CSSProperties;
  return <section className="holo-view" style={style} aria-label={t("holo.preview")}>
    <div className="holo-stage" role="group" tabIndex={0} aria-label={t("holo.interaction")} onKeyDown={keyboard}
      onPointerDown={(event) => { if (event.button !== 0 || drag.current) return; event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.focus({ preventScroll: true }); drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }; }}
      onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}>
      <div className="holo-card" data-back={back} data-finish={finish} style={{ transform: `rotateX(${rotation.x}deg) rotateY(${rotation.y + (back ? 180 : 0)}deg)` }}>
        <div className="holo-face holo-front">
          {CARD_LAYERS.map((layer) => card.layers[layer] ? <HoloLayer key={`${layer}:${card.layers[layer]}`} assetId={card.layers[layer]} layer={layer} card={card} rotation={rotation} depth={depth} /> : null)}
          <div className="holo-sheen" /><div className="holo-glare" />
        </div>
        <div className="holo-face holo-back"><span className="holo-edition">{card.collection || "RUIC COLLECTION"}</span><div><h4>{card.title || t("holo.title")}</h4><p>{card.subtitle}</p><p className="holo-description">{card.description}</p></div><span className="holo-edition">{card.edition}</span><div className="holo-sheen" /></div>
      </div>
    </div>
    <p className="holo-hint">{t("holo.hint")}</p>
    <div className="holo-actions"><button type="button" aria-pressed={back} onClick={() => setBack(!back)}><Rotate3D size={14} />{back ? t("holo.front") : t("holo.back")}</button><button type="button" onClick={reset}><RotateCcw size={13} />{t("holo.reset")}</button></div>
    <div className="holo-finishes" role="group" aria-label={t("holo.finish")}>{CARD_FINISHES.map((value) => <button key={value} type="button" aria-pressed={finish === value} onClick={() => setFinish(value)}>{t(`holo.${value}`)}</button>)}</div>
    <div className="holo-sliders"><label>{t("holo.depth")}<input type="range" min="0" max="2" step="0.05" value={depth} onChange={(event) => setDepth(Number(event.target.value))} /></label><label>{t("holo.foil")}<input type="range" min="0" max="1" step="0.05" value={foil} disabled={finish === "original"} onChange={(event) => setFoil(Number(event.target.value))} /></label></div>
  </section>;
}

/** 渲染单个全息图层，按安全区偏移与视差深度计算实时位姿变换 */
function HoloLayer({ assetId, layer, card, rotation, depth }: { assetId: string; layer: CardLayer; card: HolographicCard; rotation: { x: number; y: number }; depth: number }) {
  const { url, loaded } = useAssetObjectUrl(assetId);
  const { t } = useI18n();
  const p = card.parameters;
  const layerDepth = layer === "background" ? p.backgroundDepth : layer === "effects" ? p.effectsDepth : layer === "text" ? 0 : p.subjectDepth;
  const subject = layer === "subject" || layer === "lineart";
  const scale = subject ? 1 / (p.subjectScale * card.safeArea.scale) : layer === "effects" ? 1 / p.effectsScale : 1;
  const x = subject ? (0.5 - card.safeArea.scale / 2 - card.safeArea.offset[0]) / (p.subjectScale * card.safeArea.scale) * 100 : 0;
  const y = subject ? (card.safeArea.scale / 2 - 0.5 + card.safeArea.offset[1]) / (p.subjectScale * card.safeArea.scale) * 100 : 0;
  if (!url) return loaded && layer === "subject" ? <span className="holo-missing" role="status">{t("holo.missingAsset")}</span> : null;
  return <img draggable={false} alt="" className={`holo-layer holo-layer-${layer}`} src={url} style={{ transform: `translate(${x - rotation.y * layerDepth * depth * 0.2}%, ${y + rotation.x * layerDepth * depth * 0.2}%) scale(${scale})` }} />;
}
