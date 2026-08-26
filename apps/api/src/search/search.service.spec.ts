/* eslint-disable @typescript-eslint/no-explicit-any */
import { Test, type TestingModule } from '@nestjs/testing';

import { TENANT_DB, type TenantPrismaClient } from '../prisma/prisma.service';
import { SearchService } from './search.service';

function mockDb(overrides: Record<string, any> = {}): TenantPrismaClient {
  const defaultMany = jest.fn().mockResolvedValue([]);
  return new Proxy({} as TenantPrismaClient, {
    get(_target, prop: string) {
      if (overrides[prop]) return overrides[prop];
      return new Proxy(
        {},
        {
          get: () => defaultMany,
        },
      );
    },
  });
}

describe('SearchService', () => {
  let service: SearchService;
  let db: ReturnType<typeof mockDb>;

  beforeEach(async () => {
    db = mockDb();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SearchService,
        { provide: TENANT_DB, useValue: db },
      ],
    }).compile();
    service = module.get(SearchService);
  });

  it('returns empty for short queries', async () => {
    expect(await service.search('')).toEqual([]);
    expect(await service.search('a')).toEqual([]);
  });

  it('searches across all entity types', async () => {
    const customerFindMany = jest.fn().mockResolvedValue([
      { id: 'c1', name: 'Acme Corp', industry: 'Tech', domain: 'acme.com' },
    ]);
    const dealFindMany = jest.fn().mockResolvedValue([
      { id: 'd1', title: 'Big Deal', stage: 'NEGOTIATION', amount: 50000 },
    ]);
    const ticketFindMany = jest.fn().mockResolvedValue([
      { id: 't1', subject: 'Login broken', status: 'OPEN', number: 'TK-001' },
    ]);
    const invoiceFindMany = jest.fn().mockResolvedValue([
      { id: 'i1', number: 'INV-001', total: 1200, status: 'SENT' },
    ]);
    const employeeFindMany = jest.fn().mockResolvedValue([
      { id: 'e1', firstName: 'Jane', lastName: 'Doe', jobTitle: 'Engineer' },
    ]);
    const productFindMany = jest.fn().mockResolvedValue([
      { id: 'p1', name: 'Widget', sku: 'WG-001' },
    ]);

    const testDb = mockDb({
      customer: { findMany: customerFindMany },
      deal: { findMany: dealFindMany },
      ticket: { findMany: ticketFindMany },
      invoice: { findMany: invoiceFindMany },
      employee: { findMany: employeeFindMany },
      product: { findMany: productFindMany },
    });

    const module = await Test.createTestingModule({
      providers: [SearchService, { provide: TENANT_DB, useValue: testDb }],
    }).compile();
    const svc = module.get(SearchService);

    const results = await svc.search('test');

    expect(results).toHaveLength(6);
    expect(results[0]).toEqual({
      entityType: 'customer',
      entityId: 'c1',
      title: 'Acme Corp',
      subtitle: 'Tech',
      url: '/crm',
    });
    expect(results[1]).toEqual({
      entityType: 'deal',
      entityId: 'd1',
      title: 'Big Deal',
      subtitle: expect.stringContaining('NEGOTIATION'),
      url: '/crm',
    });
    expect(results[2]).toEqual({
      entityType: 'ticket',
      entityId: 't1',
      title: 'Login broken',
      subtitle: 'TK-001 · OPEN',
      url: '/support',
    });
    expect(results[3]).toEqual({
      entityType: 'invoice',
      entityId: 'i1',
      title: 'INV-001',
      subtitle: 'SENT · ₹1,200',
      url: '/finance',
    });
    expect(results[4]).toEqual({
      entityType: 'employee',
      entityId: 'e1',
      title: 'Jane Doe',
      subtitle: 'Engineer',
      url: '/hr',
    });
    expect(results[5]).toEqual({
      entityType: 'product',
      entityId: 'p1',
      title: 'Widget',
      subtitle: 'WG-001',
      url: '/inventory',
    });
  });

  it('limits results to 5 per entity type', async () => {
    const sixCustomers = Array.from({ length: 6 }, (_, i) => ({
      id: `c${i}`,
      name: `Customer ${i}`,
      industry: null,
      domain: null,
    }));

    const testDb = mockDb({
      customer: { findMany: jest.fn().mockResolvedValue(sixCustomers.slice(0, 5)) },
      deal: { findMany: jest.fn().mockResolvedValue([]) },
      ticket: { findMany: jest.fn().mockResolvedValue([]) },
      invoice: { findMany: jest.fn().mockResolvedValue([]) },
      employee: { findMany: jest.fn().mockResolvedValue([]) },
      product: { findMany: jest.fn().mockResolvedValue([]) },
    });

    const module = await Test.createTestingModule({
      providers: [SearchService, { provide: TENANT_DB, useValue: testDb }],
    }).compile();
    const svc = module.get(SearchService);

    const results = await svc.search('Customer');
    expect(results).toHaveLength(5);
  });
});
