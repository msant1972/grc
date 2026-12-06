import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit/audit.service';
import { RequestContext } from './context/request-context';

@Global()
@Module({
  providers: [RequestContext, AuditService],
  exports: [RequestContext, AuditService],
})
export class CommonModule {}
