import { Inject, Injectable } from '@nestjs/common';

import { TENANT_DB } from '../prisma/prisma.service';
import type { TenantPrismaClient } from '../prisma/prisma.service';

export interface SearchResult {
  entityType: string;
  entityId: string;
  title: string;
  subtitle: string | null;
  url: string;
}

@Injectable()
export class SearchService {
  constructor(@Inject(TENANT_DB) private readonly db: TenantPrismaClient) {}

  async search(q: string): Promise<SearchResult[]> {
    const term = q.trim();
    if (term.length < 2) return [];

    const [customers, deals, tickets, invoices, employees, products] = await Promise.all([
      this.db.customer.findMany({
        where: {
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { domain: { contains: term, mode: 'insensitive' } },
            { industry: { contains: term, mode: 'insensitive' } },
          ],
        },
        take: 5,
        select: { id: true, name: true, industry: true, domain: true },
      }),

      this.db.deal.findMany({
        where: {
          OR: [
            { title: { contains: term, mode: 'insensitive' } },
            { lostReason: { contains: term, mode: 'insensitive' } },
          ],
        },
        take: 5,
        select: { id: true, title: true, stage: true, amount: true },
      }),

      this.db.ticket.findMany({
        where: {
          OR: [
            { subject: { contains: term, mode: 'insensitive' } },
            { description: { contains: term, mode: 'insensitive' } },
            { number: { contains: term, mode: 'insensitive' } },
          ],
        },
        take: 5,
        select: { id: true, subject: true, status: true, number: true },
      }),

      this.db.invoice.findMany({
        where: {
          OR: [
            { number: { contains: term, mode: 'insensitive' } },
          ],
        },
        take: 5,
        select: { id: true, number: true, total: true, status: true },
      }),

      this.db.employee.findMany({
        where: {
          OR: [
            { firstName: { contains: term, mode: 'insensitive' } },
            { lastName: { contains: term, mode: 'insensitive' } },
            { email: { contains: term, mode: 'insensitive' } },
            { jobTitle: { contains: term, mode: 'insensitive' } },
          ],
        },
        take: 5,
        select: { id: true, firstName: true, lastName: true, jobTitle: true },
      }),

      this.db.product.findMany({
        where: {
          OR: [
            { name: { contains: term, mode: 'insensitive' } },
            { sku: { contains: term, mode: 'insensitive' } },
          ],
        },
        take: 5,
        select: { id: true, name: true, sku: true },
      }),
    ]);

    const results: SearchResult[] = [];

    for (const c of customers) {
      results.push({
        entityType: 'customer',
        entityId: c.id,
        title: c.name,
        subtitle: c.industry ?? c.domain,
        url: '/crm',
      });
    }

    for (const d of deals) {
      results.push({
        entityType: 'deal',
        entityId: d.id,
        title: d.title,
        subtitle: `${d.stage} \u00b7 \u20b9${Number(d.amount).toLocaleString()}`,
        url: '/crm',
      });
    }

    for (const t of tickets) {
      results.push({
        entityType: 'ticket',
        entityId: t.id,
        title: t.subject,
        subtitle: `${t.number} \u00b7 ${t.status}`,
        url: '/support',
      });
    }

    for (const inv of invoices) {
      results.push({
        entityType: 'invoice',
        entityId: inv.id,
        title: inv.number,
        subtitle: `${inv.status} \u00b7 \u20b9${Number(inv.total).toLocaleString()}`,
        url: '/finance',
      });
    }

    for (const e of employees) {
      results.push({
        entityType: 'employee',
        entityId: e.id,
        title: `${e.firstName} ${e.lastName}`,
        subtitle: e.jobTitle,
        url: '/hr',
      });
    }

    for (const p of products) {
      results.push({
        entityType: 'product',
        entityId: p.id,
        title: p.name,
        subtitle: p.sku,
        url: '/inventory',
      });
    }

    return results;
  }
}
