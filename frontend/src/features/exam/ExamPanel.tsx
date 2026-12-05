/**
 * 全科模考（契约 §20，Wave 10）。
 *
 * 不新增导航项：挂在概览屏的「日常 / 模考」标签里。四科照常走各自面板的判分与落库，
 * 这里只做编排：选题 → 逐科练习 → 把 attempt/band 记进 exam_sessions → 汇总总分。
 * 会话 id 落 localStorage，刷新后能接回未结束的那一场（同 §16.5 的陪练思路）。
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Card, ScoreBand, Tile, Toast } from '../../components/ui';
import { useApi } from '../../hooks/useApi';
import {
  createExamSession,
  describeActionError,
  examSession,
  examSessions,
  examSets,
  finishExam,
  postExamResult,
} from '../../services/api';
import type {
  ExamSession,
  ListeningObjectiveReport,
  Module,
  ReadingObjectiveReport,
  SpeakingReport,
  WritingReport,
} from '../../types/ielts';

// 四科面板必须懒加载：App 已经按屏懒加载，这里静态 import 会把它们拽回主包。
const ListeningPanel = lazy(() =>
  import('../listening/ListeningPanel').then((m) => ({ default: m.ListeningPanel })),
);
const WritingPanel = lazy(() =>
  import('../writing/WritingPanel').then((m) => ({ default: m.WritingPanel })),
);
const SpeakingPanel = lazy(() =>
  import('../speaking/SpeakingPanel').then((m) => ({ default: m.SpeakingPanel })),
);
const ExamReadingStep = lazy(() => import('./ExamReadingStep'));

const STEP_ORDER: Module[] = ['listening', 'reading', 'writing', 'speaking'];
const STEP_LABEL_ZH: Record<Module, string> = {
  listening: '听力',
  reading: '阅读',
  writing: '写作',
  speaking: '口语',
};
const STORAGE_KEY = 'ielts.exam-session';

type AnyReport =
  | ListeningObjectiveReport
  | ReadingObjectiveReport
  | WritingReport
  | SpeakingReport;

function bandOf(report: AnyReport): number {
  const band = report.band;
  return typeof band === 'number' ? band : Number(band.overall);
}

export interface ExamPanelProps {
  ready?: boolean;
  onAttemptRecorded?: () => void;
}

export function ExamPanel({ ready, onAttemptRecorded }: ExamPanelProps) {
  const setsApi = useApi((options) => examSets(options), []);
  const past = useApi((options) => examSessions(20, options), []);
  const [selected, setSelected] = useState<Partial<Record<Module, string>>>({});
  const [session, setSession] = useState<ExamSession | null>(null);
  const [phase, setPhase] = useState<'setup' | 'running' | 'summary'>('setup');
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stepStartedAt = useRef(Date.now());

  useEffect(() => {
    const loaded = setsApi.data;
    if (!loaded) return;
    setSelected((prev) => {
      const next = { ...prev };
      for (const module of STEP_ORDER) {
        if (!next[module]) next[module] = loaded[module][0]?.id ?? '';
      }
      return next;
    });
  }, [setsApi.data]);

  /** 刷新/重开接回未结束的那一场。 */
  useEffect(() => {
    const remembered = localStorage.getItem(STORAGE_KEY);
    if (!remembered) return;
    void examSession(remembered)
      .then((resumed) => {
        if (resumed.status !== 'in_progress') {
          localStorage.removeItem(STORAGE_KEY);
          return;
        }
        setSession(resumed);
        setStep(Math.max(0, STEP_ORDER.findIndex((m) => !resumed.results[m])));
        setPhase('running');
        stepStartedAt.current = Date.now();
      })
      .catch(() => localStorage.removeItem(STORAGE_KEY));
  }, []);

  const start = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const chosen: Record<string, string> = {};
      for (const module of STEP_ORDER) {
        // 首屏还没回填 state 时，直接取该科第一套，而不是把用户挡在「请先选题」。
        const id = selected[module] || setsApi.data?.[module]?.[0]?.id;
        if (!id) {
          setError(`请先为${STEP_LABEL_ZH[module]}选一套题。`);
          return;
        }
        chosen[module] = id;
      }
      const created = await createExamSession(chosen);
      localStorage.setItem(STORAGE_KEY, created.id);
      setSession(created);
      setStep(0);
      setPhase('running');
      stepStartedAt.current = Date.now();
    } catch (caught) {
      setError(describeActionError(caught, '模考没有开始'));
    } finally {
      setBusy(false);
    }
  };

  const resume = async (id: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const resumed = await examSession(id);
      if (resumed.status === 'finished') {
        setSession(resumed);
        setPhase('summary');
        return;
      }
      localStorage.setItem(STORAGE_KEY, id);
      setSession(resumed);
      setStep(Math.max(0, STEP_ORDER.findIndex((m) => !resumed.results[m])));
      setPhase('running');
      stepStartedAt.current = Date.now();
    } catch (caught) {
      setError(describeActionError(caught, '这场模考接不回来'));
    } finally {
      setBusy(false);
    }
  };

  const record = useCallback(
    async (module: Module, report: AnyReport): Promise<void> => {
      if (!session || busy) return;
      setBusy(true);
      setError(null);
      try {
        const durationSec = Math.max(1, Math.round((Date.now() - stepStartedAt.current) / 1000));
        const updated = await postExamResult(session.id, {
          module,
          attempt_id: report.attempt_id,
          band: bandOf(report),
          duration_sec: durationSec,
          approximate: report.ai_used === false || report.approximate === true,
        });
        stepStartedAt.current = Date.now();
        const next = STEP_ORDER.indexOf(module) + 1;
        if (next >= STEP_ORDER.length) {
          const finished = await finishExam(session.id);
          localStorage.removeItem(STORAGE_KEY);
          setSession(finished);
          setPhase('summary');
          onAttemptRecorded?.();
          void past.refetch();
        } else {
          setSession(updated);
          setStep(next);
        }
      } catch (caught) {
        setError(describeActionError(caught, '这一科的成绩没有记进模考'));
      } finally {
        setBusy(false);
      }
    },
    [busy, onAttemptRecorded, past, session],
  );

  const currentModule = STEP_ORDER[step];
  const results = session?.results ?? {};

  if (phase === 'summary' && session) {
    return (
      <Card
        title="模考完成"
        subtitle={`会话 ${session.id}`}
        actions={
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setSession(null);
              setPhase('setup');
              void past.refetch();
            }}
          >
            回到选题
          </Button>
        }
      >
        <div className="flex flex-col gap-3">
          <dl aria-label="模考成绩关键指标" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile metric="exam.overall" label="综合 Band" value={session.overall_band?.toFixed(1) ?? '—'} hint="四科平均后按 0.5 夹紧" />
            {STEP_ORDER.map((module) => (
              <Tile
                key={module}
                metric={`exam.${module}`}
                label={STEP_LABEL_ZH[module]}
                value={results[module]?.band.toFixed(1) ?? '—'}
                hint={results[module]?.approximate ? '近似分' : undefined}
              />
            ))}
          </dl>
          {session.approximate ? (
            <Toast tone="warn">这场模考含近似分（写作或口语未接上 AI 端点），总分仅供参考。</Toast>
          ) : null}
          <div className="flex items-center gap-2">
            <ScoreBand band={session.overall_band ?? 0} />
            <span className="text-sm text-ink-secondary">总用时约 {Math.round((session.total_duration_sec ?? 0) / 60)} 分钟</span>
          </div>
          <p className="text-xs text-ink-muted">
            四科已各自落进练习记录与报告；这里只是把同一场考试的成绩并排看。
          </p>
        </div>
      </Card>
    );
  }

  if (phase === 'running' && session) {
    return (
      <div className="flex flex-col gap-3">
        <Card
          title={`全科模考 · ${STEP_LABEL_ZH[currentModule]}`}
          subtitle={`第 ${step + 1} / ${STEP_ORDER.length} 科 · 完成后自动进入下一科，可离开本屏稍后回来`}
          actions={
            <div className="flex flex-wrap items-center gap-1">
              {STEP_ORDER.map((module, index) => (
                <Badge
                  key={module}
                  tone={results[module] ? 'good' : index === step ? 'accent' : 'neutral'}
                  dot
                >
                  {STEP_LABEL_ZH[module]}
                </Badge>
              ))}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setPhase('setup');
                  void past.refetch();
                }}
              >
                暂离
              </Button>
            </div>
          }
        >
          {error ? <Toast tone="danger">{error}</Toast> : null}
          {busy ? (
            <p role="status" className="text-sm text-ink-muted">
              正在记录这一科的成绩…
            </p>
          ) : null}
        </Card>

        <Suspense
          fallback={
            <Card>
              <p role="status" className="text-sm text-ink-muted">
                正在加载这一科的练习…
              </p>
            </Card>
          }
        >
          {currentModule === 'listening' ? (
            <ListeningPanel
              ready={ready}
              initialSetId={session.sets.listening}
              initialAccent="en-GB"
              onAttemptRecorded={(report) => void record('listening', report)}
            />
          ) : null}
          {currentModule === 'reading' ? (
            <ExamReadingStep
              setId={session.sets.reading}
              onDone={(report) => void record('reading', report)}
              onExit={() => setPhase('setup')}
            />
          ) : null}
          {currentModule === 'writing' ? (
            <WritingPanel
              ready={ready}
              initialTaskId={session.sets.writing}
              initialKind="task2"
              onAttemptRecorded={(report) => void record('writing', report)}
            />
          ) : null}
          {currentModule === 'speaking' ? (
            <SpeakingPanel
              ready={ready}
              initialSetId={session.sets.speaking}
              initialPart={1}
              onAttemptRecorded={(report) => void record('speaking', report)}
            />
          ) : null}
        </Suspense>
      </div>
    );
  }

  return (
    <Card
      title="全科模拟考试"
      subtitle="把听力模拟卷、阅读、写作、口语串成一场；四科照常落库，这里只汇总总分"
      actions={
        <Button size="sm" variant="outline" loading={busy} onClick={() => void start()}>
          开始模考
        </Button>
      }
    >
      <div className="flex flex-col gap-3">
        {setsApi.error ? <Toast tone="danger">{setsApi.error}</Toast> : null}
        {error ? <Toast tone="danger">{error}</Toast> : null}
        {past.data?.items?.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-ink-muted">未结束的场次</span>
            {past.data.items
              .filter((row) => row.status === 'in_progress')
              .slice(0, 3)
              .map((row) => (
                <Button key={row.id} size="sm" variant="ghost" onClick={() => void resume(row.id)}>
                  接回 {row.id}
                </Button>
              ))}
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {STEP_ORDER.map((module) => (
            <label key={module} className="flex flex-col gap-1 text-xs text-ink-secondary">
              {STEP_LABEL_ZH[module]}
              <select
                value={selected[module] ?? ''}
                onChange={(event) => setSelected((prev) => ({ ...prev, [module]: event.target.value }))}
                className="h-9 rounded-card border border-rule bg-paper px-2 text-sm text-ink"
              >
                {(setsApi.data?.[module] ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title_zh || item.id}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <p className="text-xs text-ink-muted">
          写作与口语如果没接 AI 端点会走近似分并如实标注；四科中有一科近似，总分也会标「含近似分」。
        </p>
      </div>
    </Card>
  );
}

export default ExamPanel;
