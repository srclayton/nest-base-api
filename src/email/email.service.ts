import { MailerService } from '@nestjs-modules/mailer';
import {
  HttpStatus,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';

@Injectable()
export class EmailService {
  constructor(private readonly mailService: MailerService) {}

  async sendEmail(to: string, bcc: string, subject: string, text: string) {
    const htmlTemplate = await fs.readFileSync(
      path.resolve(__dirname, '../../src/views/password-reset.html'),
      'utf8',
    );
    // const htmlTemplate = process.env.HTML_EMAIL_TEMPLATE;
    const htmlTemplateWithPassword = htmlTemplate.replace(
      '{{ password }}',
      text,
    );
    console.log('htmlTemplate:', htmlTemplateWithPassword);
    const mailOptions = {
      from: `${process.env.EMAIL_FROM_NAME} <${process.env.EMAIL_FROM_ADDRESS}>`,
      to,
      bcc,
      subject,
      html: htmlTemplateWithPassword,
    };

    const info = await this.mailService.sendMail(mailOptions);
    if (!info.messageId)
      return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR };
    return { statusCode: HttpStatus.CREATED, messageId: info.messageId };
  }
}
