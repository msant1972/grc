import { Module } from '@nestjs/common';
import { FrameworksModule } from '../frameworks/frameworks.module';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsService } from './organizations.service';
import { PlatformController } from './platform.controller';
import { PlatformService } from './platform.service';

@Module({
  imports: [FrameworksModule],
  controllers: [OrganizationsController, PlatformController],
  providers: [OrganizationsService, PlatformService],
})
export class OrganizationsModule {}
