/**
 * 阅读做题页的「显示偏好」与「本题标记」。
 *
 * 两类状态都只属于**本机习惯**，不是学习数据，所以不进 `drafts` 表：
 * - 显示偏好按全应用记住（字号、左右栏宽度），换一套题继续沿用；
 * - 题目标记按套题记住（`ielts.reading.flags.<setId>`），交卷成功后清掉，
 *   避免下一轮重新做同一套题时还挂着上一轮的旗子。
 *
 * localStorage 一律 try/catch：隐私模式 / 配额异常时退回默认值，界面不能因此白屏。
 */
import { useCallback, useEffect, useState } from 'react';

export type ReadingFontSize = 'sm' | 'md' | 'lg' | 'xl';

export interface ReadingFontOption {
  value: ReadingFontSize;
  label: string;
  px: number;
}

/** 四档字号：15px 是正文舒适档，19px 给 13/14 寸小屏或视力疲劳时用。 */
export const READING_FONT_OPTIONS: readonly ReadingFontOption[] = [
  { value: 'sm', label: '小', px: 14 },
  { value: 'md', label: '中', px: 15 },
  { value: 'lg', label: '大', px: 17 },
  { value: 'xl', label: '特大', px: 19 },
];

export const READING_FONT_PX: Record<ReadingFontSize, number> = {
  sm: 14,
  md: 15,
  lg: 17,
  xl: 19,
};

export interface ReadingPrefs {
  fontSize: ReadingFontSize;
  /** 左栏（原文）占比，30–70。 */
  splitRatio: number;
}

export const DEFAULT_READING_PREFS: ReadingPrefs = { fontSize: 'md', splitRatio: 50 };
export const READING_PREFS_KEY = 'ielts.reading.prefs.v1';
export const READING_FLAGS_PREFIX = 'ielts.reading.flags.';
export const SPLIT_MIN = 30;
export const SPLIT_MAX = 70;

function storage(): Storage | null {
  try {
    const store = globalThis.localStorage;
    if (!store) return null;
    const probe = `${READING_FLAGS_PREFIX}__probe__`;
    store.setItem(probe, '1');
    store.removeItem(probe);
    return store;
  } catch {
    return null;
  }
}

function isFontSize(value: unknown): value is ReadingFontSize {
  return READING_FONT_OPTIONS.some((option) => option.value === value);
}

/** 把任意输入收敛到 30–70 的整数；非数字回默认 50。 */
export function clampSplitRatio(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_READING_PREFS.splitRatio;
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, Math.round(value)));
}

/** 解析持久化偏好；任何缺字段 / 脏数据都只影响自己那一项。 */
export function parseReadingPrefs(raw: string | null | undefined): ReadingPrefs {
  if (!raw) return DEFAULT_READING_PREFS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return DEFAULT_READING_PREFS;
    const record = parsed as { fontSize?: unknown; splitRatio?: unknown };
    return {
      fontSize: isFontSize(record.fontSize) ? record.fontSize : DEFAULT_READING_PREFS.fontSize,
      splitRatio: clampSplitRatio(record.splitRatio),
    };
  } catch {
    return DEFAULT_READING_PREFS;
  }
}

export function readReadingPrefs(): ReadingPrefs {
  const store = storage();
  if (!store) return DEFAULT_READING_PREFS;
  try {
    return parseReadingPrefs(store.getItem(READING_PREFS_KEY));
  } catch {
    return DEFAULT_READING_PREFS;
  }
}

export function writeReadingPrefs(prefs: ReadingPrefs): void {
  const store = storage();
  if (!store) return;
  try {
    store.setItem(READING_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* 偏好写不进去只影响下一次进入，不影响本次做题 */
  }
}

export function readingFlagsKey(setId: string): string {
  return `${READING_FLAGS_PREFIX}${setId}`;
}

/** 只接受字符串数组，并把重复项去掉；损坏数据回空集。 */
export function parseReadingFlags(raw: string | null | undefined): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === 'string' && value !== ''));
  } catch {
    return new Set();
  }
}

export function readReadingFlags(setId: string): Set<string> {
  const store = storage();
  if (!store) return new Set();
  try {
    return parseReadingFlags(store.getItem(readingFlagsKey(setId)));
  } catch {
    return new Set();
  }
}

export function writeReadingFlags(setId: string, flags: Iterable<string>): void {
  const store = storage();
  if (!store) return;
  const values = Array.from(new Set(flags)).filter(Boolean);
  try {
    if (values.length === 0) store.removeItem(readingFlagsKey(setId));
    else store.setItem(readingFlagsKey(setId), JSON.stringify(values));
  } catch {
    /* 标记是辅助信息，写不进去不阻断做题 */
  }
}

export interface UseReadingPrefsResult {
  prefs: ReadingPrefs;
  setFontSize: (size: ReadingFontSize) => void;
  setSplitRatio: (ratio: number) => void;
  reset: () => void;
}

export function useReadingPrefs(): UseReadingPrefsResult {
  const [prefs, setPrefs] = useState<ReadingPrefs>(() => readReadingPrefs());

  const patch = useCallback((next: Partial<ReadingPrefs>) => {
    setPrefs((prev) => {
      const merged: ReadingPrefs = {
        fontSize: next.fontSize ?? prev.fontSize,
        splitRatio: next.splitRatio ?? prev.splitRatio,
      };
      writeReadingPrefs(merged);
      return merged;
    });
  }, []);

  return {
    prefs,
    setFontSize: useCallback((fontSize: ReadingFontSize) => patch({ fontSize }), [patch]),
    setSplitRatio: useCallback((splitRatio: number) => patch({ splitRatio: clampSplitRatio(splitRatio) }), [patch]),
    reset: useCallback(() => patch(DEFAULT_READING_PREFS), [patch]),
  };
}

export interface UseReadingFlagsResult {
  flags: ReadonlySet<string>;
  toggle: (questionId: string) => void;
  clear: () => void;
}

export function useReadingFlags(setId: string): UseReadingFlagsResult {
  const [flags, setFlags] = useState<Set<string>>(() => readReadingFlags(setId));

  useEffect(() => {
    setFlags(readReadingFlags(setId));
  }, [setId]);

  const toggle = useCallback(
    (questionId: string) => {
      setFlags((prev) => {
        const next = new Set(prev);
        if (next.has(questionId)) next.delete(questionId);
        else next.add(questionId);
        writeReadingFlags(setId, next);
        return next;
      });
    },
    [setId],
  );

  const clear = useCallback(() => {
    setFlags(new Set());
    writeReadingFlags(setId, []);
  }, [setId]);

  return { flags, toggle, clear };
}