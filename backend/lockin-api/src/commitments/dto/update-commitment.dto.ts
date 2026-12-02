import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { REMINDER_TIME } from '../../notifications/reminder-rules.js';

export class UpdateCommitmentDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  description?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  reward?: string;

  /** Daily reminder email time, "HH:MM" local; null turns reminders off. */
  @IsOptional()
  @Matches(REMINDER_TIME, { message: 'reminderTime must be a 24-hour HH:MM time.' })
  reminderTime?: string | null;
}
