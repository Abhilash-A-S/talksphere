import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadEnvFile } from 'node:process';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { siteOrigin } from './identity/identity';
import { Realtime } from './realtime/realtime';

async function bootstrap() {
  for (const path of [resolve('.env'), resolve('../.env')]) {
    if (existsSync(path)) { loadEnvFile(path); break; }
  }
  const origin = new URL(siteOrigin());
  if (origin.origin !== siteOrigin() || (process.env.NODE_ENV === 'production' && origin.protocol !== 'https:')) {
    throw new Error('Set PUBLIC_ORIGIN to the public origin (HTTPS in production), without a trailing slash.');
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bodyParser: false });
  app.setGlobalPrefix('api');
  app.disable('x-powered-by');
  if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)
      && (req.headers.origin !== siteOrigin() || req.headers['x-talksphere'] !== '1')) {
      return res.status(403).json({ message: 'Request origin could not be verified.' });
    }
    next();
  });
  app.useBodyParser('json', { limit: '1500kb' });
  app.enableShutdownHooks();
  app.get(Realtime).attach(app.getHttpServer());
  await app.listen(Number(process.env.PORT || 3000), '0.0.0.0');
}
void bootstrap().catch(error => { console.error(error); process.exit(1); });
