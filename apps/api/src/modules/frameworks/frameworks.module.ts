import { Module } from '@nestjs/common';
import { CatalogService } from './catalog.service';
import { FrameworksCatalogController, OrganizationFrameworksController } from './frameworks.controller';
import { FrameworksService } from './frameworks.service';

@Module({
  controllers: [FrameworksCatalogController, OrganizationFrameworksController],
  providers: [CatalogService, FrameworksService],
  exports: [FrameworksService, CatalogService],
})
export class FrameworksModule {}
