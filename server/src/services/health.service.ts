import type { HealthResponse } from '@chat/shared';
import { isDatabaseConnected } from '../config/database';

export function getHealth(): HealthResponse {
  const connected = isDatabaseConnected();
  return {
    status: connected ? 'ok' : 'degraded',
    database: connected ? 'connected' : 'disconnected',
    uptimeSeconds: Math.floor(process.uptime()),
  };
}
