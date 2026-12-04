import { Module } from '@nestjs/common';
import { AdminController } from './admin.controller';
import { AdminService } from './admin.service';
import { AdminGuard } from './admin.guard';
import { PrismaModule } from '../prisma/prisma.module';
import { SearchModule } from '../search/search.module';
import { SettingsModule } from '../settings/settings.module';

@Module({
  // SearchModule provides ItemIndexService for the "Rebuild index" endpoint
  imports: [PrismaModule, SearchModule, SettingsModule],
  controllers: [AdminController],
  providers: [AdminService, AdminGuard],
})
export class AdminModule {}
