import type { RequestHandler } from 'express';
import { getHealth } from '../services/health.service';

/** Returns 503 while the database is unreachable so load balancers stop sending traffic. */
export const healthController: RequestHandler = (_req, res) => {
  const health = getHealth();
  res.status(health.status === 'ok' ? 200 : 503).json(health);
};
