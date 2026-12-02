import { Module } from '@nestjs/common';
import { MailService } from './mail.service.js';
import { NotificationsController } from './notifications.controller.js';
import { RemindersService } from './reminders.service.js';

@Module({
  controllers: [NotificationsController],
  providers: [MailService, RemindersService],
  exports: [RemindersService],
})
export class NotificationsModule {}
