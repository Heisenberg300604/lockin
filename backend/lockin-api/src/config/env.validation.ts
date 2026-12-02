import { plainToInstance } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  validateSync,
} from 'class-validator';

class EnvironmentVariables {
  @IsOptional()
  @IsIn(['development', 'test', 'production'])
  NODE_ENV?: string = 'development';

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT?: number = 3001;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  @IsString()
  @IsNotEmpty()
  CLERK_SECRET_KEY!: string;

  @IsString()
  @IsNotEmpty()
  FRONTEND_ORIGINS!: string;

  @IsOptional()
  @IsString()
  CLERK_JWT_KEY?: string;

  /** Resend API key. Unset: reminder emails are logged instead of sent. */
  @IsOptional()
  @IsString()
  RESEND_API_KEY?: string;

  /** Sender, e.g. "LockIn <reminders@yourdomain.com>" on a Resend-verified domain. */
  @IsOptional()
  @IsString()
  EMAIL_FROM?: string;

  /** Public frontend URL used in email links. Defaults to the first FRONTEND_ORIGINS entry. */
  @IsOptional()
  @IsString()
  APP_URL?: string;

  /** Public API base URL (…/api/v1) used for unsubscribe links. */
  @IsOptional()
  @IsString()
  API_PUBLIC_URL?: string;

  /** Set to "false" to stop the reminder scheduler (e.g. on extra replicas). */
  @IsOptional()
  @IsIn(['true', 'false'])
  REMINDERS_ENABLED?: string;
}

export function validateEnvironment(config: Record<string, unknown>) {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });
  const errors = validateSync(validated, { skipMissingProperties: false });
  if (errors.length) {
    throw new Error(
      `Invalid environment configuration: ${errors
        .flatMap((error) => Object.values(error.constraints ?? {}))
        .join(', ')}`,
    );
  }
  return validated;
}
