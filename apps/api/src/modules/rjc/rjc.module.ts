import { Module } from '@nestjs/common';
import { RjcController } from './rjc.controller';
import { RjcService } from './rjc.service';

@Module({ controllers: [RjcController], providers: [RjcService] })
export class RjcModule {}
