import { AssetsExcelService } from './assets-excel.service';
import { Module } from '@nestjs/common';
import { FrameworksModule } from '../frameworks/frameworks.module';
import { ExceptionsService } from './exceptions.service';
import { RisksController } from './risks.controller';
import { RisksService } from './risks.service';
import { SoaService } from './soa.service';
import { QuantController } from './quant.controller';
import { QuantService } from './quant.service';

@Module({
  imports: [FrameworksModule],
  controllers: [RisksController, QuantController],
  providers: [RisksService, AssetsExcelService, ExceptionsService, SoaService, QuantService],
})
export class RisksModule {}
