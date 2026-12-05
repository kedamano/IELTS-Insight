/**
 * 全科模考（契约 §20）：编排层的断言重心是「选题 → 建会话 → 接回」，
 * 四科自己的判分由各自面板的用例负责，这里不复刻它们的 40 题流程。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { http, type RequestHandler } from 'msw';
import { cleanup, fireEvent, render, screen, waitFor } from '../../test/testUtils';
import { server } from '../../test/mocks/server';
import { API_BASE } from '../../services/api';
import type { ExamSession, SetMeta } from '../../types/ielts';
import ExamPanel from './ExamPanel';

function set_(id: string, module: SetMeta['module']): SetMeta {
  return {
    id,
    module,
    kind: module === 'listening' ? 'mock_test' : 'practice',
    target_band: 6.5,
    title_zh: `${module} 套题`,
    topic: 'test',
    source: 'hand',
    generated_at: '2026-12-01T00:00:00Z',
  };
}

function session(overrides: Partial<ExamSession> = {}): ExamSession {
  return {
    id: 'exam_test0001',
    started_at: '2026-12-05T00:00:00Z',
    finished_at: null,
    sets: {
      listening: 'li_mock_1',
      reading: 're_1',
      writing: 'wr_1',
      speaking: 'sp_1',
    },
    results: {},
    overall_band: null,
    total_duration_sec: null,
    status: 'in_progress',
    approximate: false,
    ...overrides,
  };
}

function install(handlers: RequestHandler[] = []) {
  const createBodies: Record<string, unknown>[] = [];
  server.use(
    http.get(`${API_BASE}/exam/sets`, () =>
      Response.json({
        data: {
          listening: [set_('li_mock_1', 'listening')],
          reading: [set_('re_1', 'reading')],
          writing: [set_('wr_1', 'writing')],
          speaking: [set_('sp_1', 'speaking')],
        },
      }),
    ),
    http.get(`${API_BASE}/exam/sessions`, () => Response.json({ data: { items: [] } })),
    http.post(`${API_BASE}/exam/sessions`, async ({ request }) => {
      createBodies.push((await request.json()) as Record<string, unknown>);
      return Response.json({ data: session() });
    }),
    ...handlers,
  );
  return { createBodies };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  server.resetHandlers();
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('全科模考（§20）', () => {
  it('四科选题默认落到各科第一套，开始时不漏任何一科', async () => {
    const ctx = install();
    render(<ExamPanel />);

    await waitFor(() => {
      expect((screen.getByLabelText('听力') as HTMLSelectElement).value).toBe('li_mock_1');
    });
    expect((screen.getByLabelText('阅读') as HTMLSelectElement).value).toBe('re_1');
    expect((screen.getByLabelText('写作') as HTMLSelectElement).value).toBe('wr_1');
    expect((screen.getByLabelText('口语') as HTMLSelectElement).value).toBe('sp_1');

    fireEvent.click(screen.getByRole('button', { name: '开始模考' }));
    await waitFor(() => {
      expect(ctx.createBodies).toHaveLength(1);
    });
    expect(ctx.createBodies[0]).toEqual({
      sets: { listening: 'li_mock_1', reading: 're_1', writing: 'wr_1', speaking: 'sp_1' },
    });
    expect(localStorage.getItem('ielts.exam-session')).toBe('exam_test0001');
    expect(await screen.findByText(/全科模考 · 听力/)).toBeTruthy();
  });

  it('未结束的场次可以接回，接回后直接落到缺的那一科', async () => {
    const past = session({ results: { listening: { attempt_id: 'att_1', band: 7, duration_sec: 100, approximate: false } } });
    install();
    server.use(
      http.get(`${API_BASE}/exam/sessions`, () => Response.json({ data: { items: [past] } })),
      http.get(`${API_BASE}/exam/sessions/:id`, () => Response.json({ data: past })),
    );
    render(<ExamPanel />);

    const resumeButton = await screen.findByRole('button', { name: /接回 exam_test0001/ });
    fireEvent.click(resumeButton);
    expect(await screen.findByText(/全科模考 · 阅读/)).toBeTruthy();
    expect(localStorage.getItem('ielts.exam-session')).toBe('exam_test0001');
  });
});
