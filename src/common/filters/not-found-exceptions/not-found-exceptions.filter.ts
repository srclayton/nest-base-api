import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  NotFoundException,
} from '@nestjs/common';

@Catch(NotFoundException)
export class NotFoundExceptionsFilter implements ExceptionFilter {
  catch(exception: NotFoundException, host: ArgumentsHost) {
    if (
      !exception.message.includes('Cannot GET') &&
      !exception.message.includes('Cannot POST') &&
      !exception.message.includes('Cannot PUT') &&
      !exception.message.includes('Cannot DELETE') &&
      !exception.message.includes('Cannot PATCH')
    )
      throw exception;
    const ctx = host.switchToHttp();
    const response = ctx.getResponse();

    response.status(404).send();
  }
}
