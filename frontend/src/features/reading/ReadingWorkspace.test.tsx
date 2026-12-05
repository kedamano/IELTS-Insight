import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ReadingWorkspace } from './ReadingWorkspace';

function setup(ratio = 50) {
  const onRatioChange = vi.fn();
  const view = render(
    <ReadingWorkspace
      ratio={ratio}
      onRatioChange={onRatioChange}
      left={<div>原文</div>}
      right={<div>题目</div>}
    />,
  );
  const divider = screen.getByRole('separator', { name: '调整原文与题目宽度' });
  return { ...view, divider, onRatioChange };
}

describe('ReadingWorkspace 分隔条', () => {
  it('暴露 30–70 的可访问范围与当前占比', () => {
    const { divider } = setup(60);
    expect(divider).toHaveAttribute('aria-valuemin', '30');
    expect(divider).toHaveAttribute('aria-valuemax', '70');
    expect(divider).toHaveAttribute('aria-valuenow', '60');
    expect(divider).toHaveAttribute('aria-valuetext', '原文 60%');
  });

  it('方向键每次 2%，Shift 每次 10%，Home/End 到边界', () => {
    const { divider, onRatioChange } = setup(50);

    fireEvent.keyDown(divider, { key: 'ArrowRight' });
    expect(onRatioChange).toHaveBeenLastCalledWith(52);

    fireEvent.keyDown(divider, { key: 'ArrowLeft', shiftKey: true });
    expect(onRatioChange).toHaveBeenLastCalledWith(40);

    fireEvent.keyDown(divider, { key: 'End' });
    expect(onRatioChange).toHaveBeenLastCalledWith(70);

    fireEvent.keyDown(divider, { key: 'Home' });
    expect(onRatioChange).toHaveBeenLastCalledWith(30);
  });

  it('Enter / 空格 / 双击回到 50:50', () => {
    const { divider, onRatioChange } = setup(64);

    fireEvent.keyDown(divider, { key: 'Enter' });
    expect(onRatioChange).toHaveBeenLastCalledWith(50);

    fireEvent.keyDown(divider, { key: ' ' });
    expect(onRatioChange).toHaveBeenLastCalledWith(50);

    fireEvent.doubleClick(divider);
    expect(onRatioChange).toHaveBeenLastCalledWith(50);
  });
});