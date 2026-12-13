import { Module } from '@nestjs/common';
import { HealthController } from './health.controller';
import { IdentityModule } from './identity/identity';
import { SocialModule } from './social/social';
import { RealtimeModule } from './realtime/realtime';
import { StoreModule } from './store';

@Module({ imports: [StoreModule, IdentityModule, SocialModule, RealtimeModule], controllers: [HealthController] })
export class AppModule {}
