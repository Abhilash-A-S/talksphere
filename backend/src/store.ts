import { Global, Injectable, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';

@Injectable()
export class Store implements OnModuleInit, OnModuleDestroy {
  readonly db = new PrismaClient();
  readonly redis = new Redis(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379', {
    lazyConnect: true, maxRetriesPerRequest: 1,
  });
  async onModuleInit() {
    await Promise.all([this.db.$connect(), this.redis.connect()]);
  }
  async onModuleDestroy() {
    this.redis.disconnect();
    await this.db.$disconnect();
  }
}

@Global()
@Module({ providers: [Store], exports: [Store] })
export class StoreModule {}
