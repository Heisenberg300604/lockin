import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Idempotently provisions the minimum application record for a Clerk identity. */
  async getOrCreate(clerkId: string) {
    return this.prisma.userProfile.upsert({
      where: { clerkId },
      create: { clerkId },
      update: {},
    });
  }

  /** Updates only the fields sent, so saving one setting never clears another. */
  async updateProfile(clerkId: string, input: { displayName?: string; emailReminders?: boolean }) {
    const data = {
      ...(input.displayName !== undefined ? { displayName: input.displayName.trim() || null } : {}),
      ...(input.emailReminders !== undefined ? { emailReminders: input.emailReminders } : {}),
    };
    return this.prisma.userProfile.upsert({
      where: { clerkId },
      create: { clerkId, ...data },
      update: data,
    });
  }
}
