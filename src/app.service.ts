import { Injectable } from '@nestjs/common';

@Injectable()
export class AppService {
  getHello(): string {
    // throw new Error('Method not implemented.');
    return 'Hello World!';
  }
}
