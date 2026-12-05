/**
 * 题目列表（FR-R2 右栏）。
 *
 * 相对上一版的阅读体验改动（参考 IELTS-practice 的题单结构）：
 * - 连续同题型的题合成一个 **section**：标题给「第 1–5 题 · 判断题 + 本组进度」，
 *   题干前不再逐题重复题型徽标，长题单更容易扫读；
 * - 每题右上角可以**标记**（页脚答题卡会亮小圆点），方便先跳过回头再看；
 * - 分组标题在题目滚动区里保持 sticky，滚到第 9 题时仍知道自己在哪一组；
 * - 题目行获得焦点时通知父级，答题卡据此高亮「当前题」。
 *
 * 「定位」按钮（AC-R2）规则不变：
 * - `heading_match` 用题目自带的 `paragraph_label`；
 * - 其余题型用题干实词做唯一关键词定位，命中不唯一就禁用按钮（见 locate.ts）。
 */
import { Badge, Button, Card, cx, Icon } from '../../components/ui';
import type { AnswerMap, QuestionType, ReadingQuestionPublic } from '../../types/ielts';
import { QUESTION_TYPE_LABEL_ZH } from '../../types/ielts';
import { locateParagraph, locateTitleZh, questionStemText, type LocateResult } from './locate';
import { QuestionInput } from './QuestionInput';
import { answeredCount, type ReadingSetView } from './readingDraft';

export interface ReadingQuestionGroup {
  type: QuestionType;
  label: string;
  questions: ReadingQuestionPublic[];
}

/** 只合并**连续**的同题型；顺序变了就另起一组，题号范围始终连续。 */
export function groupReadingQuestions(questions: readonly ReadingQuestionPublic[]): ReadingQuestionGroup[] {
  const groups: ReadingQuestionGroup[] = [];
  for (const question of questions) {
    const last = groups[groups.length - 1];
    if (last && last.type === question.type) {
      last.questions.push(question);
      continue;
    }
    groups.push({
      type: question.type,
      label: QUESTION_TYPE_LABEL_ZH[question.type] ?? question.type,
      questions: [question],
    });
  }
  return groups;
}

export type QuestionNavProps = {
  set: ReadingSetView;
  answers: AnswerMap;
  onAnswer: (questionId: string, value: string) => void;
  /** 由面板持有高亮状态（篇章与题目是兄弟节点，状态必须在共同父级）。 */
  onLocate: (label: string | null, question: ReadingQuestionPublic) => void;
  flags?: ReadonlySet<string>;
  onToggleFlag?: (questionId: string) => void;
  activeId?: string | null;
  onFocusQuestion?: (questionId: string) => void;
  disabled?: boolean;
  className?: string;
};

export function QuestionNav({
  set,
  answers,
  onAnswer,
  onLocate,
  flags,
  onToggleFlag,
  activeId = null,
  onFocusQuestion,
  disabled = false,
  className,
}: QuestionNavProps) {
  const paragraphs = set.passage?.paragraphs ?? [];
  const total = set.questions.length;
  const answered = answeredCount(answers);
  const groups = groupReadingQuestions(set.questions);

  return (
    <Card
      className={cx('min-h-0', className)}
      bodyClassName="flex min-h-0 flex-1 flex-col overflow-hidden"
      title={
        <span className="flex items-baseline gap-2">
          <span>题目</span>
          <span className="font-code text-xs text-ink-muted">
            {answered}/{total} 已作答
          </span>
        </span>
      }
      subtitle="滚动查看；点「定位」高亮对应段落，点书签可标记待回看"
    >
      <div
        data-testid="questions-scroll"
        className="min-h-0 flex-1 overflow-y-auto pr-1"
        style={{ fontSize: 'var(--reading-font-size, 15px)' }}
      >
        {groups.map((group, groupIndex) => {
          const first = group.questions[0];
          const last = group.questions[group.questions.length - 1];
          const groupAnswered = group.questions.filter(
            (question) => (answers[question.id] ?? '').trim() !== '',
          ).length;
          const headingId = `reading-question-group-${groupIndex}`;
          return (
            <section key={`${group.type}-${first.id}`} aria-labelledby={headingId}>
              <div className="sticky top-0 z-10 -mx-1 flex items-center gap-2 bg-paper-raised/95 px-1 py-2 backdrop-blur-sm">
                <h4 id={headingId} className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-ink">
                    第 {first.number}–{last.number} 题
                  </span>
                  <Badge tone="accent">{group.label}</Badge>
                </h4>
                <span className="ml-auto shrink-0 font-code text-[11px] tabular-nums text-ink-muted">
                  {groupAnswered}/{group.questions.length}
                </span>
              </div>

              <ol className="flex flex-col">
                {group.questions.map((question, index) => {
                  const value = answers[question.id] ?? '';
                  const located: LocateResult = locateParagraph(question, paragraphs);
                  const stem = questionStemText(question);
                  const flagged = flags?.has(question.id) ?? false;
                  const active = activeId === question.id;
                  return (
                    <li
                      key={question.id}
                      data-question-id={question.id}
                      data-question-active={active ? 'true' : 'false'}
                      onFocusCapture={() => onFocusQuestion?.(question.id)}
                      className={cx(
                        'scroll-mt-10 border-b border-rule px-1 py-3 transition-colors duration-[var(--motion-fast)]',
                        index === group.questions.length - 1 && 'border-b-0',
                        active && 'bg-accent-soft/40',
                      )}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-code text-sm text-accent">{question.number}.</span>
                        {flagged ? (
                          <Badge tone="mid" dot>
                            已标记
                          </Badge>
                        ) : null}
                        <div className="ml-auto flex items-center gap-1">
                          {onToggleFlag ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={disabled}
                              aria-label={
                                flagged
                                  ? `取消标记第 ${question.number} 题`
                                  : `标记第 ${question.number} 题`
                              }
                              aria-pressed={flagged}
                              title={flagged ? '取消标记' : '标记，回头再看'}
                              style={{ color: flagged ? 'var(--band-mid)' : undefined }}
                              onClick={() => onToggleFlag(question.id)}
                            >
                              <Icon name="bookmark" size={15} />
                            </Button>
                          ) : null}
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={disabled || !located.label}
                            title={locateTitleZh(located)}
                            aria-label={`定位第 ${question.number} 题到段落`}
                            onClick={() => onLocate(located.label, question)}
                          >
                            定位
                          </Button>
                        </div>
                      </div>

                      <p className="pl-6 leading-6 text-ink">
                        {question.type === 'heading_match' ? (
                          <>
                            {stem}
                            <span className="ml-1 text-xs text-ink-muted">
                              （段落 <span className="font-code text-accent">{question.paragraph_label}</span>）
                            </span>
                          </>
                        ) : (
                          stem
                        )}
                      </p>

                      <div className="pl-6" data-answer-control>
                        <QuestionInput
                          question={question}
                          value={value}
                          disabled={disabled}
                          onChange={(next) => onAnswer(question.id, next)}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </Card>
  );
}

export default QuestionNav;