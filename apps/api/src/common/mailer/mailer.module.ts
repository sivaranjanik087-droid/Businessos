import { Global, Module } from '@nestjs/common';

import { ConsoleMailer } from './console-mailer';

export const MAILER = 'MAILER';

@Global()
@Module({
  providers: [{ provide: MAILER, useClass: ConsoleMailer }],
  exports: [MAILER],
})
export class MailerModule {}
