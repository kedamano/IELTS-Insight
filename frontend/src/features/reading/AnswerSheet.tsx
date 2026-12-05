/**
 * 阅读答题卡（参考 IELTS-practice 的底部题号导航）。
 *
 * 解决的是长题单里最烦的两件事：
 * 1. 13 题纵向排开，想回看第 3 题要手动滚很久 → 题号一键跳转；
 * 2. 不知道「还有哪题没答、哪题标记过」 → 题号本身携带状态，标题行给计数。
 *
 * 状态只用本屏已有的 answers / flags / activeId，不另发请求。
 */
import { Badge, Button, cx, Icon } from '../../components/ui';
import type { AnswerMap, ReadingQuestionPublic } from '../../types/ielts';

export interface AnswerSheetProps {
  questions: readonly ReadingQuestionPublic[];
  answers: AnswerMap;
  flags: ReadonlySet<string>;
  /** 当前正在看/作答的题目（点题号或聚焦题目行时更新）。 */
  activeId: string | null;
  onJump: (question: ReadingQuestionPublic) => void;
  className?: string;
}

export function AnswerSheet({
  questions,
  answers,
  flags,
  activeId,
  onJump,
  className,
}: AnswerSheetProps) {
  const answered = questions.filter((question) => (answers[question.id] ?? '').trim() !== '').length;
  const total = questions.length;
  const flagCount = questions.filter((question) => flags.has(question.id)).length;
  const activeIndex = questions.findIndex((question) => question.id === activeId);

  const goRelative = (delta: number) => {
    if (questions.length === 0) return;
    const base = activeIndex >= 0 ? activeIndex : delta > 0 ? -1 : 0;
    const next = Math.min(questions.length - 1, Math.max(0, base + delta));
    onJump(questions[next]);
  };

  return (
    <nav
      aria-label="阅读答题卡"
      data-testid="reading-answer-sheet"
      className={cx(
        'reading-answer-sheet sticky bottom-0 z-20 flex flex-wrap items-center gap-x-3 gap-y-2',
        'rounded-card border border-rule px-3 py-2 shadow-elevated',
        className,
      )}
    >
      <div className="flex shrink-0 items-center gap-2 text-xs text-ink-secondary">
        <span className="flex items-center gap-1.5 font-semibold text-ink">
          <Icon name="checklist" size={15} />
          答题卡
        </span>
        <span className="font-code tabular-nums">
          {answered}/{total}
        </span>
        {flagCount > 0 ? (
          <Badge tone="mid" dot>
            标记 {flagCount}
          </Badge>
        ) : null}
      </div>

      <ol className="flex flex-wrap items-center gap-1" aria-label="题号导航">
        {questions.map((question) => {
          const isAnswered = (answers[question.id] ?? '').trim() !== '';
          const isFlagged = flags.has(question.id);
          const isActive = activeId === question.id;
          return (
            <li key={question.id}>
              <button
                type="button"
                onClick={() => onJump(question)}
                aria-current={isActive ? 'step' : undefined}
                aria-label={`第 ${question.number} 题，${isAnswered ? '已作答' : '未作答'}${
                  isFlagged ? '，已标记' : ''
                }`}
                title={`跳到第 ${question.number} 题`}
                className={cx(
                  'relative flex h-7 min-w-7 items-center justify-center rounded-control border px-1',
                  'font-code text-xs tabular-nums transition-colors duration-[var(--motion-fast)]',
                  isAnswered
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-rule bg-paper text-ink-secondary hover:bg-paper-sunken',
                  isActive && 'font-semibold',
                )}
                style={
                  isActive
                    ? { boxShadow: 'inset 0 0 0 2px var(--accent)' }
                    : isFlagged
                      ? { borderColor: 'var(--band-mid)' }
                      : undefined
                }
              >
                {question.number}
                {isFlagged ? (
                  <span
                    aria-hidden="true"
                    className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: 'var(--band-mid)' }}
                  />
                ) : null}
              </button>
            </li>
          );
        })}
      </ol>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        <Button
          variant="ghost"
          size="sm"
          disabled={questions.length === 0 || activeIndex <= 0}
          onClick={() => goRelative(-1)}
        >
          上一题
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={questions.length === 0 || activeIndex === questions.length - 1}
          onClick={() => goRelative(1)}
        >
          下一题
        </Button>
      </div>
    </nav>
  );
}

export default AnswerSheet;