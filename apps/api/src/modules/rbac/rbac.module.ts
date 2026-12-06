import { Global, Module } from '@nestjs/common';
import { MeController } from './me.controller';
import { RbacService } from './rbac.service';

@Global()
@Module({
  controllers: [MeController],
  providers: [RbacService],
  exports: [RbacService],
})
export class RbacModule {}
