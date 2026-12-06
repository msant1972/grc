import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { loadConfig } from './config';
import { configureApp } from './bootstrap';

async function main() {
  const config = loadConfig();
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: false });
  configureApp(app);
  app.enableShutdownHooks();
  // Bind exclusivamente local: só o Nginx é exposto (secção 10).
  await app.listen(config.PORT, config.HOST);
}

void main();
