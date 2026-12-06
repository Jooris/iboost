import { ConfigService } from '@nestjs/config';
import { LogMailTransport, MailModule, SmtpTransport } from '@nestjs/mail';

/**
 * Email: SMTP when SMTP_URL is set (Gmail: see README), otherwise written to the log, with the
 * body at debug level so invitation links can be followed in development. @nestjs/mail refuses
 * to start with the log transport when NODE_ENV=production.
 */
export const mailModule = MailModule.forRootAsync({
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const url = config.get<string>('SMTP_URL');
    return {
      transport: url ? new SmtpTransport({ url, pool: true }) : new LogMailTransport(),
      from: config.get<string>('MAIL_FROM', 'ImmoBoost <no-reply@immoboost.be>'),
    };
  },
});
