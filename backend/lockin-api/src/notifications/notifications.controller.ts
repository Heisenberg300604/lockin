import { Controller, Get, Header, HttpCode, Post, Query } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { PrismaService } from '../database/prisma.service.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Public, token-authenticated unsubscribe. GET serves the link in the email
 * footer; POST serves RFC 8058 one-click unsubscribe from mail clients. Both
 * answer the same way whether or not the token matched, revealing nothing.
 */
@ApiExcludeController()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('unsubscribe')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async unsubscribePage(@Query('token') token?: string) {
    await this.unsubscribe(token);
    return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Unsubscribed · LockIn</title></head>
<body style="margin:0;padding:48px 24px;background:#f2ede6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;color:#231f1c;text-align:center">
<h1 style="font-size:28px">You're unsubscribed.</h1>
<p style="color:#6b645c">LockIn won't send you reminder emails anymore. Turn them back on anytime in Settings.</p>
</body></html>`;
  }

  @Post('unsubscribe')
  @HttpCode(200)
  async unsubscribeOneClick(@Query('token') token?: string) {
    await this.unsubscribe(token);
    return { unsubscribed: true };
  }

  private async unsubscribe(token?: string) {
    if (!token || !UUID.test(token)) return;
    await this.prisma.userProfile.updateMany({
      where: { unsubscribeToken: token },
      data: { emailReminders: false },
    });
  }
}
