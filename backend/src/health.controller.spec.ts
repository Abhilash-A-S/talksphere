import { ServiceUnavailableException } from '@nestjs/common';
import { HealthController } from './health.controller';
import type { Store } from './store';

describe('HealthController', () => {
  const query = jest.fn();
  const ping = jest.fn();
  const health = new HealthController({ db: { $queryRaw: query }, redis: { ping } } as unknown as Store);

  it('checks readiness against both backing services', async () => {
    query.mockResolvedValue([1]);
    ping.mockResolvedValue('PONG');
    expect(health.health().service).toBe('talksphere-api');
    await expect(health.ready()).resolves.toEqual({ status: 'ready' });
    ping.mockRejectedValueOnce(new Error('Redis unavailable'));
    await expect(health.ready()).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
