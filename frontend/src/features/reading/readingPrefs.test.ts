import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_READING_PREFS,
  READING_PREFS_KEY,
  clampSplitRatio,
  parseReadingFlags,
  parseReadingPrefs,
  readReadingFlags,
  readingFlagsKey,
  writeReadingFlags,
} from './readingPrefs';

afterEach(() => {
  localStorage.clear();
});

describe('parseReadingPrefs', () => {
  it('空值 / 损坏 JSON 回默认值', () => {
    expect(parseReadingPrefs(null)).toEqual(DEFAULT_READING_PREFS);
    expect(parseReadingPrefs('not-json')).toEqual(DEFAULT_READING_PREFS);
    expect(parseReadingPrefs('[]')).toEqual(DEFAULT_READING_PREFS);
  });

  it('只修坏的那一项，另一项继续沿用', () => {
    expect(parseReadingPrefs(JSON.stringify({ fontSize: 'xl', splitRatio: 999 }))).toEqual({
      fontSize: 'xl',
      splitRatio: 70,
    });
    expect(parseReadingPrefs(JSON.stringify({ fontSize: 'huge', splitRatio: 40 }))).toEqual({
      fontSize: 'md',
      splitRatio: 40,
    });
  });
});

describe('clampSplitRatio', () => {
  it('收敛到 30–70 的整数', () => {
    expect(clampSplitRatio(10)).toBe(30);
    expect(clampSplitRatio(90)).toBe(70);
    expect(clampSplitRatio(49.6)).toBe(50);
    expect(clampSplitRatio(Number.NaN)).toBe(50);
    expect(clampSplitRatio('50')).toBe(50);
  });
});

describe('阅读题目标记', () => {
  it('只接受字符串并去重', () => {
    expect(parseReadingFlags(JSON.stringify(['q1', 'q1', 2, null, 'q2']))).toEqual(new Set(['q1', 'q2']));
    expect(parseReadingFlags('{bad')).toEqual(new Set());
  });

  it('按套题分开存；清空时删掉整个键', () => {
    writeReadingFlags('set-a', ['q1', 'q2']);
    writeReadingFlags('set-b', ['q9']);

    expect(readReadingFlags('set-a')).toEqual(new Set(['q1', 'q2']));
    expect(readReadingFlags('set-b')).toEqual(new Set(['q9']));

    writeReadingFlags('set-a', []);
    expect(localStorage.getItem(readingFlagsKey('set-a'))).toBeNull();
    expect(readReadingFlags('set-b')).toEqual(new Set(['q9']));
  });

  it('偏好键使用独立命名空间，不和草稿混在一起', () => {
    expect(READING_PREFS_KEY.startsWith('ielts.reading.')).toBe(true);
    expect(readingFlagsKey('abc')).toBe('ielts.reading.flags.abc');
  });
});