/**
 * 阅读显示设置（参考 IELTS-practice 的 Options 面板）。
 *
 * 只放「做题时随时会想改」的两项：原文字号、左右栏宽度。
 * 主题（浅色/深色）已由顶栏统一管理，这里不重复造一个开关。
 *
 * 交互约束：
 * - 按钮带 `aria-expanded` / `aria-controls`，面板是 `role="dialog"`；
 * - 点面板外或按 Escape 关闭，焦点回到触发按钮（原生 button 行为）；
 * - 所有选项用 `aria-pressed` 标记当前档位，不靠颜色单独表达状态。
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Button, cx, Icon } from '../../components/ui';
import {
  READING_FONT_OPTIONS,
  type ReadingFontSize,
  type ReadingPrefs,
} from './readingPrefs';

export interface ReadingOptionsProps {
  prefs: ReadingPrefs;
  onFontSize: (size: ReadingFontSize) => void;
  onSplitRatio: (ratio: number) => void;
  onReset: () => void;
  className?: string;
}

const SPLIT_PRESETS: readonly { value: number; label: string; hint: string }[] = [
  { value: 50, label: '1:1', hint: '原文与题目等宽' },
  { value: 60, label: '3:2', hint: '原文更宽' },
  { value: 40, label: '2:3', hint: '题目更宽' },
];

export function ReadingOptions({
  prefs,
  onFontSize,
  onSplitRatio,
  onReset,
  className,
}: ReadingOptionsProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const ids = useId();
  const panelId = `reading-options-${ids}`;
  const triggerId = `reading-options-trigger-${ids}`;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent | MouseEvent) => {
      const root = rootRef.current;
      if (root && event.target instanceof Node && !root.contains(event.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const close = () => {
    setOpen(false);
    document.getElementById(triggerId)?.focus();
  };

  return (
    <div ref={rootRef} className={cx('relative', className)}>
      <Button
        id={triggerId}
        variant="ghost"
        size="sm"
        icon={<Icon name="sliders" size={15} />}
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
      >
        显示设置
      </Button>

      {open ? (
        <div
          id={panelId}
          role="dialog"
          aria-label="阅读显示设置"
          className={cx(
            'absolute right-0 top-full z-40 mt-2 w-72 rounded-card border border-rule',
            'bg-paper-raised p-3 shadow-elevated',
          )}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.stopPropagation();
              close();
            }
          }}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-serif text-sm text-ink">阅读显示设置</h2>
            <Button variant="ghost" size="sm" onClick={close} aria-label="关闭显示设置">
              关闭
            </Button>
          </div>

          <fieldset className="m-0 border-0 p-0">
            <legend className="text-xs font-medium text-ink-secondary">原文字号</legend>
            <div className="mt-1.5 grid grid-cols-4 gap-1">
              {READING_FONT_OPTIONS.map((option) => {
                const active = prefs.fontSize === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onFontSize(option.value)}
                    className={cx(
                      'h-8 rounded-control border text-xs transition-colors duration-[var(--motion-fast)]',
                      active
                        ? 'border-accent bg-accent-soft font-semibold text-accent'
                        : 'border-rule bg-paper text-ink-secondary hover:bg-paper-sunken',
                    )}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            <p
              className="mt-2 rounded-control bg-paper-sunken px-2 py-1.5 font-serif leading-snug text-ink-secondary"
              style={{ fontSize: `${READING_FONT_OPTIONS.find((o) => o.value === prefs.fontSize)?.px ?? 15}px` }}
              aria-live="polite"
            >
              Aa — 原文将以这个字号显示。
            </p>
          </fieldset>

          <fieldset className="m-0 mt-3 hidden border-0 p-0 xl:block">
            <legend className="text-xs font-medium text-ink-secondary">左右栏宽度</legend>
            <div className="mt-1.5 grid grid-cols-3 gap-1">
              {SPLIT_PRESETS.map((preset) => {
                const active = prefs.splitRatio === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    title={preset.hint}
                    aria-pressed={active}
                    onClick={() => onSplitRatio(preset.value)}
                    className={cx(
                      'h-8 rounded-control border text-xs transition-colors duration-[var(--motion-fast)]',
                      active
                        ? 'border-accent bg-accent-soft font-semibold text-accent'
                        : 'border-rule bg-paper text-ink-secondary hover:bg-paper-sunken',
                    )}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[11px] leading-4 text-ink-muted">
              拖动中间分隔条可微调；聚焦分隔条后按 ← / → 每次 2%。
            </p>
          </fieldset>

          <div className="mt-3 flex justify-end border-t border-rule pt-2">
            <Button variant="ghost" size="sm" onClick={onReset}>
              恢复默认
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export default ReadingOptions;