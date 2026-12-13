import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { Store } from './store';

@Controller('health')
export class HealthController {
  constructor(private readonly store: Store) {}

  @Get()
  health() {
    return { status: 'ok', service: 'talksphere-api', timestamp: new Date().toISOString() };
  }

  @Get('ready')
  async ready() {
    try {
      await Promise.all([this.store.db.$queryRaw`SELECT 1`, this.store.redis.ping()]);
      return { status: 'ready' };
    } catch {
      throw new ServiceUnavailableException('A required dependency is unavailable.');
    }
  }
}
