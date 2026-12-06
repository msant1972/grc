import { Module } from '@nestjs/common';
import { FrameworksModule } from '../frameworks/frameworks.module';
import { ExceptionsService } from './exceptions.service';
import { RisksController } from './risks.controller';
import { RisksService } from './risks.service';
import { SoaService } from './soa.service';

@Module({
  imports: [FrameworksModule],
  controllers: [RisksController],
  providers: [RisksService, ExceptionsService, SoaService],
})
export class RisksModule {}
