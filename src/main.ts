import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureApp } from './app.setup.js';
import { AppModule, ObserveInstrument } from './app.module.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    instrument: ObserveInstrument,
  });
  // Behind a reverse proxy (production): which proxies to believe for the client's address in
  // X-Forwarded-For, e.g. "loopback, uniquelocal" for proxies on the Docker network. Rate limits
  // and session records use that address; without this every user looks like the proxy.
  const trustProxy = process.env.TRUST_PROXY;
  if (trustProxy) app.set('trust proxy', trustProxy);
  configureApp(app);
  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
