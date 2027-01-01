import { json, Router, type RequestHandler, type Response } from 'express';
import type { AuthRequest } from '../middleware/auth.ts';
import { gradePracticalMock, listPracticalMocks, PracticalMockError, publishPracticalMock,
  readPracticalMock, savePracticalMockAnswer, skipPracticalMock, startPracticalMock } from '../db/practical-mock.ts';

import { mockExamsPaused } from './practical-mock.ts';

export function practicalMockRouter(requireAdmin: RequestHandler) {
  const router = Router();
  router.use((_req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });

  if (mockExamsPaused) {
    router.get('/', (_req, res) => { res.json([]); });
    router.use((_req, res) => { res.status(404).json({ error: 'No mock exams are available.' }); });
    return router;
  }

  const handle = (action: (req: AuthRequest, res: Response) => Promise<unknown>): RequestHandler => async (req, res) => {
    try { await action(req, res); }
    catch (error) {
      if (error instanceof PracticalMockError) { res.status(error.status).json({ error: error.message }); return; }
      console.error('Practical mock exam request failed:', (error as { code?: string }).code);
      res.status(500).json({ error: 'Practical mock exams are temporarily unavailable. Please try again.' });
    }
  };

  router.get('/', handle(async (req, res) => {
    const id = req.query.exam;
    if (id !== undefined && typeof id !== 'string') throw new PracticalMockError('Exam not found.', 404);
    res.json(await listPracticalMocks(req.user!.uid, id));
  }));
  router.post('/', requireAdmin, json({ limit: '4mb' }),
    handle(async (req, res) => res.status(201).json({ id: await publishPracticalMock(req.body) })));
  router.get('/:id', handle(async (req, res) => res.json(await readPracticalMock(req.user!.uid, req.params.id))));
  router.post('/:id/start', handle(async (req, res) => res.json(await startPracticalMock(req.user!.uid, req.params.id))));
  router.put('/:id/answer', handle(async (req, res) => {
    const authMs = Math.round(performance.now() - res.locals.practicalMockRequestStarted);
    const { revision, poolMs, databaseMs } = await savePracticalMockAnswer(
      req.user!.uid, req.params.id, req.body, res.locals.practicalMockReceivedAt,
    );
    if (Number.isFinite(authMs)) {
      res.set('Server-Timing', `auth;dur=${authMs}, pool;dur=${poolMs}, db;dur=${databaseMs}`);
      if (authMs + poolMs + databaseMs >= 750) console.info('[practical-save] slow acknowledgement', { authMs, poolMs, databaseMs });
    }
    res.json({ revision });
  }));
  router.post('/:id/skip', handle(async (req, res) => res.json(await skipPracticalMock(req.user!.uid, req.params.id, req.body))));
  router.post('/:id/grade', handle(async (req, res) => res.json(await gradePracticalMock(req.user!.uid, req.params.id))));
  return router;
}
