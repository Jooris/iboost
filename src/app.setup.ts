import type { INestApplication } from '@nestjs/common';

/** HTTP setup shared by main.ts and the e2e tests. */
export function configureApp(app: INestApplication): INestApplication {
  app.setGlobalPrefix('api');
  app.useSecurityHeaders();
  app.enableCsrfProtection({ trustedOrigins: trustedOrigins() });
  app.enableShutdownHooks();
  return app;
}

/** The web app's origin, when it is served from another origin than the API. */
export function trustedOrigins(): string[] {
  return process.env.APP_URL ? [new URL(process.env.APP_URL).origin] : [];
}
