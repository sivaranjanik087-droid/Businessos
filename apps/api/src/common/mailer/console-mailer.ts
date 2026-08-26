import { Injectable, Logger } from '@nestjs/common';

import type { Mailer, SendMailInput } from './mailer.interface';

@Injectable()
export class ConsoleMailer implements Mailer {
  private readonly logger = new Logger('Mailer(console)');

  async send(input: SendMailInput): Promise<void> {
    this.logger.log(
      `\n--- EMAIL (not actually sent — dev transport) ---\nTo:      ${input.to}\nSubject: ${input.subject}\n\n${input.body}\n------------------------------------------------`,
    );
  }
}
