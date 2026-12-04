import { Router } from 'express';
import { z } from 'zod';
import { createLogger, nudgeSinks } from '@aiostreams/core';

const router: Router = Router();
const logger = createLogger('server');

const NudgeBody = z.object({ manifestUrl: z.string().min(1).max(2048) });

/**
 * A tracker addon says its state changed (c38): every profile reading it reads
 * now instead of at its next scheduled read. The manifest URL is the addon's
 * address with its secret, so it is never logged, and the answer is the same
 * whether it matched anything or not.
 */
router.post('/nudge', (req, res) => {
  const body = NudgeBody.safeParse(req.body);
  if (!body.success) {
    res.status(400).json({ success: false, error: 'manifestUrl required' });
    return;
  }
  void nudgeSinks(body.data.manifestUrl).catch((error) => {
    logger.warn(
      { err: error instanceof Error ? error.message : String(error) },
      'watch state nudge failed'
    );
  });
  res.status(202).json({ success: true });
});

export default router;
