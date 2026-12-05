import type { Locale } from "../i18n/types";
import { safeGetLocalStorage, safeSetLocalStorage } from "../storage/safeStorage";

export type OpeningQuote = {
  text: string;
  translation: string;
  source: string;
};

// Public-domain texts with concise editorial translations. Keeping both lines
// lets every locale include poetry and prose without hiding the original voice.
const quotes: Record<Locale, OpeningQuote[]> = {
  "zh-CN": [
    { text: "天地有大美而不言。", translation: "Heaven and earth possess a wordless beauty.", source: "《庄子·知北游》" },
    { text: "The world was all before them.", translation: "整个世界都在他们面前。", source: "约翰·弥尔顿《失乐园》" },
    { text: "云无心以出岫，鸟倦飞而知还。", translation: "Clouds drift from the peaks; weary birds know their way home.", source: "陶渊明《归去来兮辞》" },
    { text: "There is no charm equal to tenderness of heart.", translation: "没有什么魅力，能与内心的温柔相比。", source: "简·奥斯汀《爱玛》" },
    { text: "操千曲而后晓声，观千剑而后识器。", translation: "Know music after a thousand tunes; know craft after a thousand blades.", source: "刘勰《文心雕龙》" },
    { text: "I had not lived enough in the world to know the value of a journal.", translation: "那时我涉世未深，还不懂一本日记的价值。", source: "亨利·戴维·梭罗《瓦尔登湖》" },
    { text: "行到水穷处，坐看云起时。", translation: "Walk to where the stream ends; sit and watch the clouds arise.", source: "王维《终南别业》" },
    { text: "Forever is composed of nows.", translation: "永恒由一个个此刻组成。", source: "艾米莉·狄金森" },
  ],
  "en-US": [
    { text: "The world was all before them.", translation: "整个世界都在他们面前。", source: "John Milton · Paradise Lost" },
    { text: "行到水穷处，坐看云起时。", translation: "Walk to where the stream ends; sit and watch the clouds arise.", source: "Wang Wei · My Retreat at Mount Zhongnan" },
    { text: "There is no charm equal to tenderness of heart.", translation: "没有什么魅力，能与内心的温柔相比。", source: "Jane Austen · Emma" },
    { text: "云无心以出岫，鸟倦飞而知还。", translation: "Clouds drift from the peaks; weary birds know their way home.", source: "Tao Yuanming · Returning Home" },
    { text: "Forever is composed of nows.", translation: "永恒由一个个此刻组成。", source: "Emily Dickinson" },
    { text: "天地有大美而不言。", translation: "Heaven and earth possess a wordless beauty.", source: "Zhuangzi · Knowledge Wandered North" },
    { text: "I had not lived enough in the world to know the value of a journal.", translation: "那时我涉世未深，还不懂一本日记的价值。", source: "Henry David Thoreau · Walden" },
    { text: "海内存知己，天涯若比邻。", translation: "A kindred heart makes the farthest horizon feel near.", source: "Wang Bo · Farewell to Vice-Prefect Du" },
  ],
};

const selectedQuoteKey = "world-studio-selected-opening-quote";
const customQuotesKey = "world-studio-custom-opening-quotes";

/** 从 localStorage 读取并校验指定语言下的用户自定义开屏引语列表。 */
function readCustomQuotes(locale: Locale): OpeningQuote[] {
  try {
    const value: unknown = JSON.parse(safeGetLocalStorage(`${customQuotesKey}.${locale}`) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is OpeningQuote => {
      if (!item || typeof item !== "object") return false;
      const quote = item as Partial<OpeningQuote>;
      return typeof quote.text === "string" && Boolean(quote.text.trim())
        && typeof quote.translation === "string"
        && typeof quote.source === "string" && Boolean(quote.source.trim());
    });
  } catch {
    return [];
  }
}

/** 将指定语言下的自定义开屏引语列表持久化写入 localStorage。 */
function writeCustomQuotes(locale: Locale, collection: OpeningQuote[]) {
  safeSetLocalStorage(`${customQuotesKey}.${locale}`, JSON.stringify(collection));
}

/** 获取指定语言下的完整开屏引语集合（内置引语在前，自定义引语在后）。 */
export function getOpeningQuotes(locale: Locale) {
  return [...quotes[locale], ...readCustomQuotes(locale)];
}

/** 向指定语言追加一条自定义开屏引语（自动裁剪首尾空白）并返回其总索引。 */
export function addCustomOpeningQuote(locale: Locale, quote: OpeningQuote) {
  const normalized = {
    text: quote.text.trim(),
    translation: quote.translation.trim(),
    source: quote.source.trim(),
  };
  const custom = [...readCustomQuotes(locale), normalized];
  writeCustomQuotes(locale, custom);
  return quotes[locale].length + custom.length - 1;
}

/** 根据总索引移除指定的自定义开屏引语，越界或指向内置引语时返回 false。 */
export function removeCustomOpeningQuote(locale: Locale, index: number) {
  const customIndex = index - quotes[locale].length;
  const custom = readCustomQuotes(locale);
  if (customIndex < 0 || customIndex >= custom.length) return false;
  custom.splice(customIndex, 1);
  writeCustomQuotes(locale, custom);
  return true;
}

/** 判断给定索引是否属于用户自定义开屏引语。 */
export function isCustomOpeningQuote(locale: Locale, index: number) {
  return index >= quotes[locale].length;
}

/** 按 UTC 日期序号稳定轮换并返回指定语言当日的默认开屏引语。 */
export function getDailyOpeningQuote(locale: Locale, date = new Date()) {
  const day = Math.floor(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) /
      86_400_000,
  );
  const collection = getOpeningQuotes(locale);
  return collection[((day % collection.length) + collection.length) % collection.length];
}

/** 读取当前语言已选中的开屏引语及其索引；若未保存或索引无效则回退到当日默认引语。 */
export function getSelectedOpeningQuote(locale: Locale) {
  const rawStored = safeGetLocalStorage(`${selectedQuoteKey}.${locale}`);
  if (rawStored !== null) {
    const stored = Number(rawStored);
    const collection = getOpeningQuotes(locale);
    if (Number.isInteger(stored) && stored >= 0 && stored < collection.length) {
      return { quote: collection[stored], index: stored };
    }
  }
  const quote = getDailyOpeningQuote(locale);
  return { quote, index: getOpeningQuotes(locale).indexOf(quote) };
}

/** 归一化索引并持久化当前语言选中的开屏引语，返回引语对象与归一化后的索引。 */
export function selectOpeningQuote(locale: Locale, index: number) {
  const collection = getOpeningQuotes(locale);
  const normalized = ((index % collection.length) + collection.length) % collection.length;
  safeSetLocalStorage(`${selectedQuoteKey}.${locale}`, String(normalized));
  return { quote: collection[normalized], index: normalized };
}
