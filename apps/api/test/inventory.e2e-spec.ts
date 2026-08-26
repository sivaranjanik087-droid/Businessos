import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import cookieParser from 'cookie-parser';

import { AppModule } from '../src/app.module';
import { PrismaService } from '../src/prisma/prisma.service';
import { authHeader, capturingMailer, registerAccount } from './helpers';

describe('Inventory workflows (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let token: string;
  let orgId: string;
  const mail = capturingMailer();

  const get = (url: string) =>
    request(app.getHttpServer()).get(url).set(authHeader(token));
  const post = (url: string, body?: Record<string, unknown>) =>
    request(app.getHttpServer())
      .post(url)
      .set(authHeader(token))
      .send(body);

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(mail.provides.provide)
      .useValue(mail.provides.useValue)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    await app.init();
    prisma = app.get(PrismaService);

    const session = await registerAccount(app);
    token = session.accessToken;
    orgId = session.organizationId;
  });

  afterAll(async () => {
    await prisma.organization.deleteMany({ where: { id: orgId } });
    await app.close();
  });

  it('supplier → product/warehouse → PO receive books stock; sale drains it', async () => {
    const supplier = await post('/api/v1/inventory/suppliers', {
      name: 'Tata Steel Distributors',
      leadTimeDays: 5,
    }).expect(201);
    const supplierId = supplier.body.data.id as string;

    const warehouse = await post('/api/v1/inventory/warehouses', {
      name: 'Main Godown - Pune',
      isDefault: true,
    }).expect(201);
    const warehouseId = warehouse.body.data.id as string;

    const product = await post('/api/v1/inventory/products', {
      sku: 'TMT-12MM',
      name: 'TMT Bar 12mm',
      unitPrice: 1250,
      costPrice: 990,
      reorderPoint: 100,
    }).expect(201);
    const productId = product.body.data.id as string;

    // Duplicate SKU rejected
    await post('/api/v1/inventory/products', {
      sku: 'tmt-12mm',
      name: 'Duplicate SKU attempt',
      unitPrice: 1,
      costPrice: 1,
    }).expect(409);

    // Purchase order + full receipt
    const po = await post('/api/v1/inventory/purchase-orders', {
      supplierId,
      warehouseId,
      lines: [{ productId, quantityOrdered: 500, unitCost: 990 }],
    }).expect(201);
    const poData = po.body.data;
    const poId = poData.id as string;
    const lineId = poData.lines[0].id as string;
    expect(poData.poNumber).toBe('PO-000001');
    expect(poData.status).toBe('SUBMITTED');

    // Over-receipt refused
    await post(`/api/v1/inventory/purchase-orders/${poId}/receive`, {
      lines: [{ lineId, quantityReceived: 501 }],
    }).expect(400);

    // Partial then complete
    await post(`/api/v1/inventory/purchase-orders/${poId}/receive`, {
      lines: [{ lineId, quantityReceived: 200 }],
    }).expect(200);
    const received = await post(
      `/api/v1/inventory/purchase-orders/${poId}/receive`,
      { lines: [{ lineId, quantityReceived: 300 }] },
    ).expect(200);
    expect(received.body.data.status).toBe('RECEIVED');

    // Stock landed: 500 on hand
    const products = await get('/api/v1/inventory/products').expect(200);
    const stocked = products.body.data.rows.find(
      (p: { id: string }) => p.id === productId,
    );
    expect(stocked.stockOnHand).toBe(500);

    // Movements recorded (2 receipts)
    const movements = await get('/api/v1/inventory/stock/movements').expect(200);
    expect(movements.body.data.total).toBe(2);

    // Sale of 450 → 50 left → below reorder point
    await post('/api/v1/inventory/stock/movements', {
      productId,
      warehouseId,
      type: 'SALE',
      quantity: 450,
      reason: 'Bulk order to L&T',
    }).expect(201);

    const low = await get('/api/v1/inventory/stock/low').expect(200);
    const lowItem = low.body.data.find(
      (p: { productId: string }) => p.productId === productId,
    );
    expect(lowItem.totalOnHand).toBe(50);

    // Selling more than available is refused at the movement level
    await post('/api/v1/inventory/stock/movements', {
      productId,
      warehouseId,
      type: 'SALE',
      quantity: 999,
    }).expect(400);
  });
});
