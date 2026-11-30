import { Router } from 'express';
import { ValidationError } from '../../domain/money.ts';
import { consumeAdvisorCall, runAdvisor } from '../advisor/run.ts';
import { sendKnownError } from '../http.ts';
import type { Store } from '../store/types.ts';

export function assistantRouter(
  store: Store,
  complete?: (prompt: string) => Promise<string>
): Router {
  const router = Router();
  router.post('/api/v1/assistant', async (req, res) => {
    const started = Date.now();
    try {
      const question = String(req.body?.question ?? '');
      if (!question.trim()) {
        throw new ValidationError('Please enter a question for the business advisor.');
      }
      if (question.trim().length > 1000) {
        throw new ValidationError('Question must be 1000 characters or fewer.');
      }
      const locale = req.body?.locale === 'bn' ? 'bn' : 'en';
      const sessionId = String(res.locals.sessionId ?? '');
      if (!consumeAdvisorCall(sessionId)) {
        res.status(429).json({ error: 'Advisor rate limit reached. Try again in a few minutes.' });
        return;
      }
      const answer = await runAdvisor({
        question: question.trim(),
        locale,
        store,
        now: new Date(),
        complete,
      });
      console.log(
        `advisor specialist=${answer.specialists.join(',')} source=${answer.source} grounded=${answer.grounded} durationMs=${Date.now() - started}`
      );
      res.json({
        answer: answer.answer,
        source: answer.source,
        grounded: answer.grounded,
        specialists: answer.specialists,
      });
    } catch (error) {
      if (!sendKnownError(res, error)) {
        res.status(200).json({
          answer: 'The advisor could not answer from the shop memos.',
          source: 'briefing',
          grounded: true,
        });
      }
    }
  });
  return router;
}
