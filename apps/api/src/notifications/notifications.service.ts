import { Inject, Injectable, NotFoundException } from '@nestjs/common';

import { TENANT_DB } from '../prisma/prisma.service';
import type { TenantPrismaClient } from '../prisma/prisma.service';
import { requireTenantContext } from '../tenancy/tenant-context';
import { tenantCreateData } from '../common/prisma-input';
import { CreateNotificationDto } from './dto/notifications.dto';

@Injectable()
export class NotificationsService {
  constructor(@Inject(TENANT_DB) private readonly db: TenantPrismaClient) {}

  /** Called internally by other services to create a notification. */
  async create(dto: CreateNotificationDto) {
    return this.db.notification.create({
      data: tenantCreateData({
        userId: dto.userId ?? undefined,
        type: dto.type,
        title: dto.title,
        body: dto.body,
        entityType: dto.entityType,
        entityId: dto.entityId,
      }),
    });
  }

  async list() {
    const ctx = requireTenantContext();
    const where = {
      organizationId: ctx.organizationId,
      OR: [{ userId: ctx.userId }, { userId: null }],
    };
    const [unread, rows] = await Promise.all([
      this.db.notification.count({ where: { ...where, readAt: null } }),
      this.db.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
    ]);
    return { rows, unread };
  }

  async markRead(id: string) {
    const ctx = requireTenantContext();
    const existing = await this.db.notification.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) throw new NotFoundException('Notification not found');
    if (existing.readAt) return existing;
    return this.db.notification.update({
      where: { id },
      data: { readAt: new Date() },
    });
  }

  async markAllRead() {
    const ctx = requireTenantContext();
    const result = await this.db.notification.updateMany({
      where: {
        organizationId: ctx.organizationId,
        OR: [{ userId: ctx.userId }, { userId: null }],
        readAt: null,
      },
      data: { readAt: new Date() },
    });
    return { updated: result.count };
  }

  async delete(id: string) {
    const ctx = requireTenantContext();
    const existing = await this.db.notification.findFirst({
      where: { id, organizationId: ctx.organizationId },
    });
    if (!existing) throw new NotFoundException('Notification not found');
    await this.db.notification.delete({ where: { id } });
  }
}
