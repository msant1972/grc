import { Module } from '@nestjs/common';
import { FrameworksModule } from '../frameworks/frameworks.module';
import { QnrcsController } from './qnrcs.controller';
import { QnrcsService } from './qnrcs.service';

@Module({ imports: [FrameworksModule], controllers: [QnrcsController], providers: [QnrcsService] })
export class QnrcsModule {}
