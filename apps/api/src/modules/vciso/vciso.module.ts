import { Module } from '@nestjs/common';
import { FrameworksModule } from '../frameworks/frameworks.module';
import { AssessmentsService } from './assessments.service';
import { Nis2Service } from './nis2.service';
import { VcisoController } from './vciso.controller';

@Module({
  imports: [FrameworksModule],
  controllers: [VcisoController],
  providers: [Nis2Service, AssessmentsService],
})
export class VcisoModule {}
