/**
 * 阅读双栏工作区（参考 IELTS-practice 的可拖动分隔条）。
 *
 * - 桌面（≥1280px）是「原文 | 拖动条 | 题目」三列；更窄时自动上下堆叠；
 * - 拖动条可鼠标/触控拖动，也可聚焦后用 ←/→ 每次调 2%，Home/End 到边界，
 *   Enter / 空格 / 双击回 50:50；
 * - 比例由调用方持久化（`readingPrefs`），本组件只负责交互与布局。
 *
 * 分隔条是 `role="separator"`，`aria-valuenow` 是**原文**占比，屏幕阅读器能直接听懂。
 */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { cx } from '../../components/ui';
import { clampSplitRatio, SPLIT_MAX, SPLIT_MIN } from './readingPrefs';

export interface ReadingWorkspaceProps {
  left: ReactNode;
  right: ReactNode;
  /** 左栏（原文）百分比：30–70。 */
  ratio: number;
  onRatioChange: (ratio: number) => void;
  className?: string;
}

export function ReadingWorkspace({ left, right, ratio, onRatioChange, className }: ReadingWorkspaceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const resizeFromClientX = useCallback(
    (clientX: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0) return;
      const next = ((clientX - rect.left) / rect.width) * 100;
      onRatioChange(clampSplitRatio(next));
    },
    [onRatioChange],
  );

  useEffect(() => {
    if (!dragging) return;
    const onMove = (event: PointerEvent) => {
      event.preventDefault();
      resizeFromClientX(event.clientX);
    };
    const stop = () => setDragging(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    const previous = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      document.body.style.userSelect = previous;
    };
  }, [dragging, resizeFromClientX]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 2;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      onRatioChange(clampSplitRatio(ratio - step));
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      onRatioChange(clampSplitRatio(ratio + step));
    } else if (event.key === 'Home') {
      event.preventDefault();
      onRatioChange(SPLIT_MIN);
    } else if (event.key === 'End') {
      event.preventDefault();
      onRatioChange(SPLIT_MAX);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onRatioChange(50);
    }
  };

  const safeRatio = clampSplitRatio(ratio);

  return (
    <div
      ref={containerRef}
      data-testid="reading-workspace"
      className={cx('reading-split', className)}
      style={
        {
          '--reading-left': `${safeRatio}fr`,
          '--reading-right': `${100 - safeRatio}fr`,
        } as CSSProperties
      }
    >
      {left}

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="调整原文与题目宽度"
        aria-valuemin={SPLIT_MIN}
        aria-valuemax={SPLIT_MAX}
        aria-valuenow={safeRatio}
        aria-valuetext={`原文 ${safeRatio}%`}
        tabIndex={0}
        title="拖动调整两栏宽度；方向键每次 2%"
        data-dragging={dragging ? 'true' : 'false'}
        className={cx(
          'group hidden cursor-col-resize touch-none select-none items-center justify-center',
          'rounded-control transition-colors duration-[var(--motion-fast)] xl:flex',
          dragging ? 'bg-accent-soft' : 'hover:bg-accent-soft',
        )}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          setDragging(true);
        }}
        onDoubleClick={() => onRatioChange(50)}
        onKeyDown={onKeyDown}
      >
        <span
          aria-hidden="true"
          className={cx(
            'h-16 w-1.5 rounded-full transition-colors duration-[var(--motion-fast)]',
            dragging ? 'bg-accent' : 'bg-ink-muted/35 group-hover:bg-accent',
          )}
        />
      </div>

      {right}
    </div>
  );
}

export default ReadingWorkspace;