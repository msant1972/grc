import { Module } from '@nestjs/common';
import { FrameworksModule } from '../frameworks/frameworks.module';
import { NotificationsController, ReportingController } from './reporting.controller';
import { ReportingService } from './reporting.service';

@Module({
  imports: [FrameworksModule],
  controllers: [ReportingController, NotificationsController],
  providers: [ReportingService],
  exports: [ReportingService],
})
export class ReportingModule {}
