import { IsBoolean, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  displayName?: string;

  /** Master switch for reminder and "about to break" emails. */
  @IsOptional()
  @IsBoolean()
  emailReminders?: boolean;
}
