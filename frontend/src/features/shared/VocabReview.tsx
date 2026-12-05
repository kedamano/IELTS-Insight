/**
 * 生词本「待复习」模式（契约 §19，Wave 10）。
 *
 * 不新增导航项：它挂在生词本屏的标签里，数据来自 `GET /vocab/due`。
 * 卡片先只给单词与音标，点「显示答案」才露释义和出处——先回忆再看答案才叫复习。
 * 四档评分走同一条 `POST /vocab/{word}/review`，评分后自动进入下一词。
 */
import { useCallback, useState } from 'react';
import { Badge, Button, Card, Tile, Toast } from '../../components/ui';
import { useApi } from '../../hooks/useApi';
import { describeActionError, reviewVocab, vocabDue } from '../../services/api';
import type { SrsGrade, VocabNote, WordInfo } from '../../types/ielts';

/** 后端会把 `phonetics_json` 摊平到条目上，这里只取复习卡需要的两个字段。 */
type ReviewRow = VocabNote & Partial<Pick<WordInfo, 'phonetic' | 'zh'>>;

const GRADES: { id: SrsGrade; label: string; hint: string }[] = [
  { id: 'again', label: '忘了', hint: '今天再见一次' },
  { id: 'hard', label: '勉强', hint: '缩短间隔' },
  { id: 'good', label: '记得', hint: '按计划推进' },
  { id: 'easy', label: '很简单', hint: '拉长间隔' },
];

const STAGE_LABEL = ['新词', '1 天后', '3 天后', '1 周', '2 周', '1 个月', '2 个月', '4 个月'];

export interface VocabReviewProps {
  onReviewed?: () => void;
}

export function VocabReview({ onReviewed }: VocabReviewProps) {
  const due = useApi((options) => vocabDue(options), []);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const queue = (due.data?.items ?? []) as ReviewRow[];
  const current = queue[0];

  const grade = useCallback(
    async (value: SrsGrade): Promise<void> => {
      if (!current || busy) return;
      setBusy(true);
      setError(null);
      try {
        await reviewVocab(current.word, value);
        setRevealed(false);
        await due.refetch();
        onReviewed?.();
      } catch (caught) {
        setError(describeActionError(caught, '这次复习没有记下来'));
      } finally {
        setBusy(false);
      }
    },
    [busy, current, due, onReviewed],
  );

  return (
    <Card
      title="待复习"
      subtitle="先回忆再看答案；四档评分会排好下一次见面时间"
      actions={
        <Button size="sm" variant="ghost" loading={due.loading} onClick={() => void due.refetch()}>
          刷新队列
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {due.error ? <Toast tone="danger">{due.error}</Toast> : null}
        {error ? <Toast tone="danger">{error}</Toast> : null}

        <dl aria-label="复习关键指标" className="grid grid-cols-2 gap-3">
          <Tile metric="vocab.due" label="今日待复习" value={String(queue.length)} unit="词" />
          <Tile
            metric="vocab.due-progress"
            label="当前阶段"
            value={current ? STAGE_LABEL[Math.min(current.srs_stage ?? 0, STAGE_LABEL.length - 1)] : '—'}
            hint="按上一次评分排到下一次"
          />
        </dl>

        {!current ? (
          <p role="status" className="text-sm text-ink-secondary">
            {due.loading
              ? '正在读取到期队列…'
              : '今天没有到期的词。新增的词会立刻进入队列；复习过的词会按间隔回来。'}
          </p>
        ) : (
          <div className="flex flex-col gap-4 rounded-card border border-rule bg-paper-raised px-4 py-5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="accent">第 1 / {queue.length} 个</Badge>
              <span className="font-serif text-2xl font-semibold text-ink">{current.word}</span>
              {current.phonetic ? <span className="text-sm text-ink-muted">/{current.phonetic}/</span> : null}
            </div>

            {!revealed ? (
              <Button variant="outline" onClick={() => setRevealed(true)}>
                显示答案
              </Button>
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-base text-ink">{current.zh || current.note_zh || '暂无释义'}</p>
                {current.context ? (
                  <p className="text-sm italic text-ink-secondary">出处：{current.context}</p>
                ) : null}
                {current.note_zh && current.zh ? (
                  <p className="text-sm text-ink-secondary">备注：{current.note_zh}</p>
                ) : null}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {GRADES.map((item) => (
                    <Button
                      key={item.id}
                      variant={item.id === 'again' ? 'danger' : 'outline'}
                      size="sm"
                      disabled={busy}
                      title={item.hint}
                      onClick={() => void grade(item.id)}
                    >
                      {item.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}

export default VocabReview;
