/**
 * 「错误与诊断」卡（契约 §18.1，Wave 10）。
 *
 * 参照 IELTS-practice 的「错误与诊断」，但**不读日志文件**：§15.3 第 5 条是墙，
 * `app.log` 里有路径与异常类型名，用户可见文案里不许有。后端在写日志的同时记一份
 * UI 安全的结构化事件，这里只展示那一份，并明确告诉用户「本次运行期间，重启后清空」。
 */
import { useCallback, useState } from 'react';
import { Badge, Button, Card, Tile, Toast, cx } from '../../components/ui';
import { useApi } from '../../hooks/useApi';
import { diagnosticsEvents, diagnosticsExportUrl, diagnosticsSummary } from '../../services/api';
import type { DiagnosticEvent, DiagnosticSummary } from '../../types/ielts';
import { formatDateTime } from '../report/format';

type LevelFilter = 'ALL' | 'ERROR' | 'WARNING' | 'INFO';

const LEVELS: { id: LevelFilter; label: string }[] = [
  { id: 'ALL', label: '全部' },
  { id: 'ERROR', label: '错误' },
  { id: 'WARNING', label: '警告' },
  { id: 'INFO', label: '信息' },
];

const LEVEL_TONE: Record<string, 'poor' | 'mid' | 'neutral'> = {
  ERROR: 'poor',
  WARNING: 'mid',
  INFO: 'neutral',
};

function LevelBadge({ level }: { level: string }) {
  const label = level === 'ERROR' ? '错误' : level === 'WARNING' ? '警告' : level === 'INFO' ? '信息' : level;
  return <Badge tone={LEVEL_TONE[level] ?? 'neutral'}>{label}</Badge>;
}

export function DiagnosticsPanel() {
  const summaryCall = useApi((options) => diagnosticsSummary(options), []);
  const [level, setLevel] = useState<LevelFilter>('ALL');
  const eventsCall = useApi(
    (options) => diagnosticsEvents(level === 'ALL' ? { limit: 50 } : { level, limit: 50 }, options),
    [level],
  );

  const reload = useCallback(async (): Promise<void> => {
    await Promise.all([summaryCall.refetch(), eventsCall.refetch()]);
  }, [summaryCall, eventsCall]);

  const summary: DiagnosticSummary | null = summaryCall.data;
  const events: DiagnosticEvent[] = eventsCall.data?.items ?? [];
  const byLevel = summary?.by_level ?? {};

  return (
    <Card
      title="错误与诊断"
      subtitle="只记本次运行期间的故障线索：路径、异常类型名与凭据一律不展示；重启后清空"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" loading={eventsCall.loading || summaryCall.loading} onClick={() => void reload()}>
            刷新
          </Button>
          <a
            href={diagnosticsExportUrl()}
            download="ielts-diagnostics.json"
            className="inline-flex h-7 items-center justify-center rounded-card border border-accent bg-transparent px-2.5 text-xs font-medium text-accent hover:bg-accent-soft"
          >
            导出报告
          </a>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        {summaryCall.error || eventsCall.error ? (
          <Toast tone="warn">{summaryCall.error ?? eventsCall.error}</Toast>
        ) : null}

        <dl aria-label="诊断关键指标" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Tile metric="diagnostics.count" label="事件总数" value={summary ? String(summary.count) : '—'} unit="条" />
          <Tile
            metric="diagnostics.errors"
            label="错误"
            value={summary ? String(byLevel.ERROR ?? 0) : '—'}
            hint="批改失败、存储异常等需要处理的故障"
          />
          <Tile
            metric="diagnostics.warnings"
            label="警告"
            value={summary ? String(byLevel.WARNING ?? 0) : '—'}
            hint="可见降级、端口不一致等提醒"
          />
        </dl>

        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="按级别筛选诊断事件">
          {LEVELS.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={level === item.id}
              onClick={() => setLevel(item.id)}
              className={cx(
                'rounded-card border px-2.5 py-1 text-xs font-medium transition-colors',
                level === item.id
                  ? 'border-accent bg-accent-soft text-accent'
                  : 'border-rule bg-transparent text-ink-secondary hover:text-ink',
              )}
            >
              {item.label}
            </button>
          ))}
          <span className="ml-auto text-xs text-ink-muted" aria-live="polite">
            {eventsCall.data ? `共 ${eventsCall.data.total ?? events.length} 条` : ''}
          </span>
        </div>

        {eventsCall.loading && !eventsCall.data ? (
          <p role="status" className="text-sm text-ink-muted">
            正在读取诊断事件…
          </p>
        ) : null}

        {eventsCall.data && events.length === 0 ? (
          <p className="text-sm text-ink-secondary">
            本次运行还没有记下诊断事件。真发生故障时，这里会出现带编号的线索，可导出给排查用。
          </p>
        ) : null}

        {events.length > 0 ? (
          <ol aria-label="诊断事件" className="flex flex-col divide-y divide-rule">
            {events.map((event) => (
              <li key={event.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-2">
                <span className="font-code text-xs text-ink-muted">{formatDateTime(event.at)}</span>
                <LevelBadge level={event.level} />
                <span className="font-code text-xs text-ink-secondary">[{event.tag}]</span>
                <span className="min-w-0 flex-1 break-words text-sm text-ink">{event.message}</span>
                <code className="font-code text-[11px] text-ink-muted">{event.id}</code>
              </li>
            ))}
          </ol>
        ) : null}

        {eventsCall.data?.truncated ? (
          <p className="text-xs text-ink-muted">只显示最近 50 条；导出报告可拿到本次运行的全部事件。</p>
        ) : null}

        <p className="text-xs text-ink-muted">
          说明：这里显示的是引擎额外记下的 UI 安全副本；完整日志（含技术细节）仍只在本机数据目录里。
        </p>
      </div>
    </Card>
  );
}

export default DiagnosticsPanel;
