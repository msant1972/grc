import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { GovernanceModule } from '../governance/governance.module';
import { PlatformPolicyTemplatesController, PolicyTemplatesController } from './policy-templates.controller';
import { PolicyTemplatesService } from './policy-templates.service';

@Module({
  imports: [GovernanceModule, AiModule],
  controllers: [PlatformPolicyTemplatesController, PolicyTemplatesController],
  providers: [PolicyTemplatesService],
})
export class PolicyTemplatesModule {}
