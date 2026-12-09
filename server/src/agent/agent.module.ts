import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SettingsModule } from '../settings/settings.module';
import { SearchModule } from '../search/search.module';
import { TryonModule } from '../tryon/tryon.module';
import { AgentController } from './agent.controller';
import { AgentService } from './agent.service';
import { ChatRedis } from './chat.redis';

@Module({
  imports: [PrismaModule, SettingsModule, SearchModule, TryonModule],
  controllers: [AgentController],
  providers: [AgentService, ChatRedis],
})
export class AgentModule {}
