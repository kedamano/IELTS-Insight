/**
 * 模考里的阅读步骤单独成文件，供 `ExamPanel` 懒加载——
 * 否则静态 import 会把 ReadingPanel 拽进主包，破坏 App 屏级懒加载（Wave 9 的取舍）。
 */
import { Card, Toast } from '../../components/ui';
import { useApi } from '../../hooks/useApi';
import { readingSet } from '../../services/api';
import type { ReadingObjectiveReport } from '../../types/ielts';
import { useParagraphHighlight } from '../reading/Highlight';
import { useReadingPrefs } from '../reading/readingPrefs';
import { ReadingExam } from '../reading/ReadingPanel';
import type { ReadingSetView } from '../reading/readingDraft';

export interface ExamReadingStepProps {
  setId: string;
  onDone: (report: ReadingObjectiveReport) => void;
  onExit: () => void;
}

export function ExamReadingStep({ setId, onDone, onExit }: ExamReadingStepProps) {
  const setApi = useApi((options) => readingSet(setId, options), [setId]);
  const highlight = useParagraphHighlight();
  const readingPrefs = useReadingPrefs();

  if (setApi.loading && !setApi.data) {
    return (
      <Card>
        <p role="status" className="text-sm text-ink-muted">
          正在加载阅读篇章…
        </p>
      </Card>
    );
  }
  if (!setApi.data) {
    return (
      <Card>
        <Toast tone="danger">{setApi.error ?? '这篇阅读暂时读不出来。'}</Toast>
      </Card>
    );
  }
  return (
    <ReadingExam
      set={setApi.data as ReadingSetView}
      highlight={highlight}
      prefs={readingPrefs.prefs}
      onFontSize={readingPrefs.setFontSize}
      onSplitRatio={readingPrefs.setSplitRatio}
      onResetPrefs={readingPrefs.reset}
      onSubmitted={onDone}
      onExit={onExit}
    />
  );
}

export default ExamReadingStep;
