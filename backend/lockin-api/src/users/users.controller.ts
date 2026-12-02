import { Body, Controller, Get, Patch, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { ClerkAuthGuard } from '../auth/clerk-auth.guard.js';
import { CurrentUser } from '../auth/current-user.decorator.js';
import type { AuthenticatedUser } from '../auth/authenticated-user.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { UsersService } from './users.service.js';

/** The unsubscribe token only belongs in emails, never in API responses. */
const publicProfile = <T extends { unsubscribeToken: string }>({ unsubscribeToken, ...profile }: T) => {
  void unsubscribeToken;
  return profile;
};

@ApiTags('profile')
@ApiBearerAuth('clerk')
@UseGuards(ClerkAuthGuard)
@Controller('me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOkResponse({ description: 'The authenticated user profile.' })
  async getMe(@CurrentUser() user: AuthenticatedUser) {
    return publicProfile(await this.users.getOrCreate(user.clerkId));
  }

  @Patch()
  @ApiOkResponse({ description: 'The updated authenticated user profile.' })
  async updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: UpdateProfileDto,
  ) {
    return publicProfile(await this.users.updateProfile(user.clerkId, input));
  }
}
