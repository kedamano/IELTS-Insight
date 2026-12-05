/**
 * 「错误与诊断」卡（契约 §18.1）：展示的是后端那份额外记录的 UI 安全事件，
 * 不是日志文件。断言重心：中文级别、本地时间、筛选、导出链接、重启清空的诚实说明。
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from '../../test/testUtils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { server } from '../../test/mocks/server';
import { API_BASE } from '../../services/api';
import type { DiagnosticEvent } from '../../types/ielts';
import { createDiagnosticsHandlers } from './testHandlers';
import DiagnosticsPanel from './DiagnosticsPanel';

const EVENTS: DiagnosticEvent[] = [
  {
    id: 'evt_aaaaaaaaaa',
    at: '2026-12-05T01:02:03Z',
    level: 'ERROR',
    tag: 'AI',
    message: '批改没有完成：[异常类型已省略]，请检查端点配置',
  },
  {
    id: 'evt_bbbbbbbbbb',
    at: '2026-12-05T02:03:04Z',
    level: 'WARNING',
    tag: 'Health',
    message: '库读不出来，按环境变量报告',
  },
];

function open(initial: DiagnosticEvent[] = EVENTS) {
  const ctx = createDiagnosticsHandlers(initial);
  server.use(...ctx.handlers);
  render(<DiagnosticsPanel />);
  return ctx;
}

afterEach(() => {
  cleanup();
  server.resetHandlers();
  vi.restoreAllMocks();
});

describe('错误与诊断（§18.1）', () => {
  it('关键指标来自 summary，事件用中文级别与本地时间展示', async () => {
    open();
    await screen.findByRole('list', { name: '诊断事件' });
    const valueOf = (metric: string) => {
      const tile = document.querySelector(`[data-metric="${metric}"]`);
      if (!tile) throw new Error(`缺少磁贴 ${metric}`);
      return within(tile as HTMLElement).getByText(/^\d+$/).textContent;
    };
    expect([valueOf('diagnostics.count'), valueOf('diagnostics.errors'), valueOf('diagnostics.warnings')]).toEqual([
      '2',
      '1',
      '1',
    ]);

    const list = await screen.findByRole('list', { name: '诊断事件' });
    expect(within(list).getByText('错误')).toBeTruthy();
    expect(within(list).getByText('警告')).toBeTruthy();
    expect(within(list).getByText(/批改没有完成/)).toBeTruthy();
    expect(within(list).getByText('evt_aaaaaaaaaa')).toBeTruthy();
    const local = new Date(EVENTS[0].at);
    const pad = (n: number) => String(n).padStart(2, '0');
    expect(
      within(list).getByText(
        `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())} ${pad(local.getHours())}:${pad(local.getMinutes())}`,
      ),
    ).toBeTruthy();
  });

  it('按级别筛选时只显示该级别，并说明筛选结果数', async () => {
    open();
    await screen.findByRole('list', { name: '诊断事件' });
    const group = screen.getByRole('group', { name: '按级别筛选诊断事件' });
    await waitFor(() => {
      expect(within(group).getByText('共 2 条')).toBeTruthy();
    });

    const warningButton = within(group).getByRole('button', { name: '警告' });
    fireEvent.click(warningButton);
    await waitFor(() => {
      const list = screen.getByRole('list', { name: '诊断事件' });
      expect(within(list).queryByText(/批改没有完成/)).toBeNull();
      expect(within(list).getByText(/库读不出来/)).toBeTruthy();
      expect(within(group).getByText('共 1 条')).toBeTruthy();
    });
  });

  it('导出链接指向裸 JSON 文件而不是 envelope', async () => {
    open();
    const link = await screen.findByRole('link', { name: '导出报告' });
    expect(link.getAttribute('href')).toBe(`${API_BASE}/diagnostics/export`);
    expect(link.getAttribute('download')).toBe('ielts-diagnostics.json');
  });

  it('空队列与「重启后清空」都说人话，不假装是 7 天持久化', async () => {
    open([]);
    expect(await screen.findByText(/本次运行还没有记下诊断事件/)).toBeTruthy();
    expect(screen.getByText(/重启后清空/)).toBeTruthy();
    expect(screen.getByText(/完整日志.*仍只在本机数据目录里/)).toBeTruthy();
  });
});
