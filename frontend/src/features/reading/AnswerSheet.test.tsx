import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReadingQuestionPublic } from '../../types/ielts';
import { AnswerSheet } from './AnswerSheet';

const QUESTIONS: ReadingQuestionPublic[] = [
  { id: 'q1', type: 'true_false_notgiven', number: 1, statement: 'Statement one' },
  { id: 'q2', type: 'true_false_notgiven', number: 2, statement: 'Statement two' },
  { id: 'q3', type: 'true_false_notgiven', number: 3, statement: 'Statement three' },
];

function setup(options: {
  answers?: Record<string, string>;
  flags?: string[];
  activeId?: string | null;
} = {}) {
  const onJump = vi.fn();
  render(
    <AnswerSheet
      questions={QUESTIONS}
      answers={options.answers ?? {}}
      flags={new Set(options.flags ?? [])}
      activeId={options.activeId ?? null}
      onJump={onJump}
    />,
  );
  return { onJump };
}

describe('AnswerSheet', () => {
  it('题号同时表达已答 / 未答 / 已标记，并显示计数', () => {
    setup({ answers: { q1: 'TRUE' }, flags: ['q2'] });

    expect(screen.getByText('1/3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '第 1 题，已作答' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '第 2 题，未作答，已标记' })).toBeInTheDocument();
    expect(screen.getByText('标记 1')).toBeInTheDocument();
  });

  it('点题号跳到对应题，当前题用 aria-current 标出', () => {
    const { onJump } = setup({ activeId: 'q2' });

    const current = screen.getByRole('button', { name: '第 2 题，未作答' });
    expect(current).toHaveAttribute('aria-current', 'step');

    fireEvent.click(screen.getByRole('button', { name: '第 3 题，未作答' }));
    expect(onJump).toHaveBeenCalledWith(QUESTIONS[2]);
  });

  it('上一题 / 下一题在两端禁用，未选中题时下一题从第 1 题开始', () => {
    const { onJump } = setup();

    expect(screen.getByRole('button', { name: '上一题' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: '下一题' }));
    expect(onJump).toHaveBeenLastCalledWith(QUESTIONS[0]);
  });

  it('已有当前题时上一题 / 下一题按顺序移动', () => {
    const { onJump } = setup({ activeId: 'q2' });

    fireEvent.click(screen.getByRole('button', { name: '上一题' }));
    expect(onJump).toHaveBeenLastCalledWith(QUESTIONS[0]);

    fireEvent.click(screen.getByRole('button', { name: '下一题' }));
    expect(onJump).toHaveBeenLastCalledWith(QUESTIONS[2]);
  });

  it('最后一题时下一题禁用', () => {
    setup({ activeId: 'q3' });
    expect(screen.getByRole('button', { name: '下一题' })).toBeDisabled();
  });
});