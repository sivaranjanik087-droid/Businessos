import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  MovementType,
  PurchaseOrderStatus,
} from '@prisma/client';
import type { Prisma } from '@prisma/client';

import { contains, parseListQuery, skipTake } from '../common/pagination';
import { AuditService } from '../common/audit/audit.service';
import type { TenantPrismaClient } from '../prisma/prisma.service';
import { TENANT_DB } from '../prisma/prisma.service';
import { requireTenantContext } from '../tenancy/tenant-context';
import { tenantCreateData } from '../common/prisma-input';
import {
  CreateProductDto,
  CreatePurchaseOrderDto,
  CreateStockMovementDto,
  CreateSupplierDto,
  CreateWarehouseDto,
  ReceivePurchaseOrderDto,
  UpdateProductDto,
  UpdateSupplierDto,
} from './dto/inventory.dto';

const DELTA_BY_TYPE: Record<MovementType, 1 | -1> = {
  PURCHASE_RECEIPT: 1,
  SALE: -1,
  ADJUSTMENT: 1,
  TRANSFER_IN: 1,
  TRANSFER_OUT: -1,
  CUSTOMER_RETURN: 1,
  SUPPLIER_RETURN: -1,
};

/**
 * Inventory domain: suppliers, products, warehouses, stock levels/movements
 * and purchase orders with receiving. Stock is NEVER written directly —
 * every change goes through a movement so the audit trail is complete.
 */
@Injectable()
export class InventoryService {
  constructor(
    @Inject(TENANT_DB) private readonly db: TenantPrismaClient,
    private readonly audit: AuditService,
  ) {}

  // -------------------------------------------------------------------------
  // Suppliers
  // -------------------------------------------------------------------------

  async listSuppliers(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.SupplierWhereInput = {
      name: q.search ? contains(q.search) : undefined,
      isActive:
        query.active === 'true' ? true : query.active === 'false' ? false : undefined,
    };
    const [total, rows] = await Promise.all([
      this.db.supplier.count({ where }),
      this.db.supplier.findMany({
        where,
        orderBy: { name: 'asc' },
        ...skipTake(q),
        include: { _count: { select: { purchaseOrders: true } } },
      }),
    ]);
    return { rows, total, query: q };
  }

  async createSupplier(dto: CreateSupplierDto) {
    return this.db.supplier.create({
      data: tenantCreateData({
        name: dto.name,
        contactName: dto.contactName,
        email: dto.email?.toLowerCase(),
        phone: dto.phone,
        leadTimeDays: dto.leadTimeDays,
      }),
    });
  }

  async updateSupplier(id: string, dto: UpdateSupplierDto) {
    this.must(await this.db.supplier.findUnique({ where: { id }, select: { id: true } }), 'Supplier');
    return this.db.supplier.update({
      where: { id },
      data: {
        name: dto.name,
        contactName: dto.contactName,
        email: dto.email === undefined ? undefined : dto.email.toLowerCase(),
        phone: dto.phone,
        leadTimeDays: dto.leadTimeDays,
        isActive: dto.isActive,
      },
    });
  }

  // -------------------------------------------------------------------------
  // Products & Warehouses
  // -------------------------------------------------------------------------

  async listProducts(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.ProductWhereInput = {
      OR: q.search
        ? [{ name: contains(q.search) }, { sku: contains(q.search) }]
        : undefined,
      category: query.category ? String(query.category) : undefined,
      isActive: query.active === 'true' ? true : query.active === 'false' ? false : undefined,
    };
    const [total, rows] = await Promise.all([
      this.db.product.count({ where }),
      this.db.product.findMany({
        where,
        orderBy: { name: 'asc' },
        ...skipTake(q),
        include: {
          stockLevels: { select: { quantity: true, warehouseId: true } },
        },
      }),
    ]);
    return {
      rows: rows.map((p) => ({
        ...p,
        stockOnHand: p.stockLevels.reduce((s, l) => s + l.quantity, 0),
      })),
      total,
      query: q,
    };
  }

  async createProduct(dto: CreateProductDto) {
    try {
      return await this.db.product.create({
        data: tenantCreateData({
          sku: dto.sku.toUpperCase(),
          name: dto.name,
          description: dto.description,
          unitPrice: dto.unitPrice,
          costPrice: dto.costPrice,
          category: dto.category,
          reorderPoint: dto.reorderPoint,
        }),
      });
    } catch (error) {
      throw this.mapUnique(error, 'A product with this SKU already exists');
    }
  }

  async updateProduct(id: string, dto: UpdateProductDto) {
    this.must(await this.db.product.findUnique({ where: { id }, select: { id: true } }), 'Product');
    return this.db.product.update({ where: { id }, data: { ...dto } });
  }

  async listWarehouses() {
    return this.db.warehouse.findMany({
      orderBy: { createdAt: 'asc' },
    });
  }

  async createWarehouse(dto: CreateWarehouseDto) {
    if (dto.isDefault) await this.clearDefaultWarehouse();
    return this.db.warehouse.create({
      data: tenantCreateData({
        name: dto.name,
        address: dto.address,
        isDefault: dto.isDefault ?? false,
      }),
    });
  }

  private async clearDefaultWarehouse(): Promise<void> {
    await this.db.warehouse.updateMany({
      where: { isDefault: true },
      data: { isDefault: false },
    });
  }

  // -------------------------------------------------------------------------
  // Stock movements (the ONLY way stock changes)
  // -------------------------------------------------------------------------

  async listMovements(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.StockMovementWhereInput = {
      productId: query.productId ? String(query.productId) : undefined,
      warehouseId: query.warehouseId ? String(query.warehouseId) : undefined,
      type: query.type ? (String(query.type) as MovementType) : undefined,
    };
    const [total, rows] = await Promise.all([
      this.db.stockMovement.count({ where }),
      this.db.stockMovement.findMany({
        where,
        orderBy: { occurredAt: 'desc' },
        ...skipTake(q),
        include: {
          product: { select: { id: true, sku: true, name: true } },
          warehouse: { select: { id: true, name: true } },
          user: { select: { id: true, name: true } },
        },
      }),
    ]);
    return { rows, total, query: q };
  }

  /**
   * Records a movement and applies the signed delta to the stock level in one
   * transaction. Negative resulting stock is rejected.
   */
  async createMovement(dto: CreateStockMovementDto) {
    const ctx = requireTenantContext();
    const delta = DELTA_BY_TYPE[dto.type] * dto.quantity;

    await this.db.$transaction(async (tx) => {
      const level = await tx.stockLevel.findFirst({
        where: { productId: dto.productId, warehouseId: dto.warehouseId },
      });

      const newQty = (level?.quantity ?? 0) + delta;
      if (newQty < 0) {
        throw new BadRequestException(
          `Insufficient stock: move would take quantity to ${newQty}`,
        );
      }
      if (!level && delta <= 0) {
        throw new BadRequestException('Cannot remove stock that was never received');
      }

      if (level) {
        await tx.stockLevel.update({
          where: { id: level.id },
          data: { quantity: newQty },
        });
      } else {
        await tx.stockLevel.create({
          data: tenantCreateData({
            productId: dto.productId,
            warehouseId: dto.warehouseId,
            quantity: newQty,
          }),
        });
      }

      await tx.stockMovement.create({
        data: tenantCreateData({
          productId: dto.productId,
          warehouseId: dto.warehouseId,
          type: dto.type,
          quantityDelta: delta,
          reason: dto.reason,
          userId: ctx.userId,
        }),
      });
    });

    void this.audit.log({
      action: 'STOCK_MOVED',
      entityType: 'StockMovement',
      metadata: {
        productId: dto.productId,
        warehouseId: dto.warehouseId,
        delta,
      },
    });
    return { success: true };
  }

  /** Products at or below their reorder point across all warehouses. */
  async lowStock() {
    const levels = await this.db.stockLevel.findMany({
      include: {
        product: { select: { id: true, sku: true, name: true, reorderPoint: true } },
        warehouse: { select: { id: true, name: true } },
      },
    });

    const byProduct = new Map<
      string,
      {
        productId: string;
        sku: string;
        name: string;
        totalOnHand: number;
        reorderPoint: number;
      }
    >();
    for (const level of levels) {
      const entry = byProduct.get(level.productId) ?? {
        productId: level.productId,
        sku: level.product.sku,
        name: level.product.name,
        totalOnHand: 0,
        reorderPoint: level.reorderPoint ?? level.product.reorderPoint,
      };
      entry.totalOnHand += level.quantity;
      byProduct.set(level.productId, entry);
    }

    return [...byProduct.values()]
      .filter((p) => p.totalOnHand <= p.reorderPoint)
      .sort((a, b) => a.totalOnHand / (a.reorderPoint || 1) - b.totalOnHand / (b.reorderPoint || 1));
  }

  // -------------------------------------------------------------------------
  // Purchase orders + receiving
  // -------------------------------------------------------------------------

  async listPurchaseOrders(query: Record<string, unknown>) {
    const q = parseListQuery(query);
    const where: Prisma.PurchaseOrderWhereInput = {
      status: query.status ? (String(query.status) as PurchaseOrderStatus) : undefined,
      supplierId: query.supplierId ? String(query.supplierId) : undefined,
    };
    const [total, rows] = await Promise.all([
      this.db.purchaseOrder.count({ where }),
      this.db.purchaseOrder.findMany({
        where,
        orderBy: { orderDate: 'desc' },
        ...skipTake(q),
        include: {
          supplier: { select: { id: true, name: true } },
          warehouse: { select: { id: true, name: true } },
          lines: { select: { quantityOrdered: true, quantityReceived: true } },
        },
      }),
    ]);
    return {
      rows: rows.map((po) => ({
        ...po,
        fullyReceived:
          po.lines.length > 0 &&
          po.lines.every((l) => l.quantityReceived >= l.quantityOrdered),
      })),
      total,
      query: q,
    };
  }

  /** PO numbers auto-increment per organization: PO-000001… */
  async createPurchaseOrder(dto: CreatePurchaseOrderDto) {
    if (dto.lines.length === 0) {
      throw new BadRequestException('Purchase order needs at least one line');
    }
    for (const line of dto.lines) {
      if (line.quantityOrdered <= 0 || line.unitCost < 0) {
        throw new BadRequestException('Line quantities/costs are invalid');
      }
    }

    const latest = await this.db.purchaseOrder.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { poNumber: true },
    });
    const lastNum = latest?.poNumber.startsWith('PO-')
      ? Number.parseInt(latest.poNumber.slice(3), 10)
      : Number.NaN;
    const poNumber = `PO-${String((Number.isNaN(lastNum) ? 0 : lastNum) + 1).padStart(6, '0')}`;

    let po;
    try {
      po = await this.db.purchaseOrder.create({
        data: tenantCreateData({
          poNumber,
          supplierId: dto.supplierId,
          warehouseId: dto.warehouseId,
          status: PurchaseOrderStatus.SUBMITTED,
          expectedDate: dto.expectedDate ? new Date(dto.expectedDate) : undefined,
          notes: dto.notes,
        }),
      });
    } catch (error) {
      throw this.mapUnique(error, `PO number ${poNumber} already exists`);
    }

    await this.db.purchaseOrderLine.createMany({
      data: dto.lines.map((line) =>
        tenantCreateData({
          purchaseOrderId: po.id,
          productId: line.productId,
          quantityOrdered: line.quantityOrdered,
          unitCost: line.unitCost,
        }),
      ),
    });

    void this.audit.log({
      action: 'PURCHASE_ORDER_CREATED',
      entityType: 'PurchaseOrder',
      entityId: po.id,
      metadata: { poNumber, lines: dto.lines.length },
    });
    return this.db.purchaseOrder.findUnique({
      where: { id: po.id },
      include: {
        lines: { include: { product: { select: { sku: true, name: true } } } },
        supplier: { select: { id: true, name: true } },
      },
    });
  }

  /**
   * Receiving: increments PO-line quantities, flips status to RECEIVED when
   * complete (PARTIALLY_RECEIVED otherwise), and books PURCHASE_RECEIPT stock
   * movements into the target warehouse.
   */
  async receivePurchaseOrder(id: string, dto: ReceivePurchaseOrderDto) {
    const ctx = requireTenantContext();
    const result = await this.db.$transaction(async (tx) => {
      const po = await tx.purchaseOrder.findUnique({
        where: { id },
        include: { lines: true },
      });
      if (!po) throw new NotFoundException('Purchase order not found');
      if (
        po.status === PurchaseOrderStatus.CANCELLED ||
        po.status === PurchaseOrderStatus.RECEIVED
      ) {
        throw new BadRequestException(
          `Cannot receive against a ${po.status.toLowerCase()} PO`,
        );
      }

      let anyReceived = false;
      const receiptTarget =
        po.warehouseId ??
        (await tx.warehouse.findFirst({ where: { isDefault: true } }))?.id;

      if (!receiptTarget) {
        throw new BadRequestException(
          'No warehouse set on the PO and no default warehouse exists',
        );
      }

      for (const line of dto.lines) {
        const poLine = po.lines.find((l) => l.id === line.lineId);
        if (!poLine) {
          throw new NotFoundException(`PO line ${line.lineId} not found`);
        }
        if (line.quantityReceived <= 0) continue;
        const outstanding =
          poLine.quantityOrdered - poLine.quantityReceived;
        if (line.quantityReceived > outstanding) {
          throw new BadRequestException(
            `Line over-receipt: ${line.quantityReceived} > outstanding ${outstanding}`,
          );
        }
        anyReceived = true;
        await tx.purchaseOrderLine.update({
          where: { id: poLine.id },
          data: { quantityReceived: { increment: line.quantityReceived } },
        });

        const level = await tx.stockLevel.findFirst({
          where: { productId: poLine.productId, warehouseId: receiptTarget },
        });
        if (level) {
          await tx.stockLevel.update({
            where: { id: level.id },
            data: { quantity: { increment: line.quantityReceived } },
          });
        } else {
          await tx.stockLevel.create({
            data: tenantCreateData({
              productId: poLine.productId,
              warehouseId: receiptTarget,
              quantity: line.quantityReceived,
            }),
          });
        }

        await tx.stockMovement.create({
          data: tenantCreateData({
            productId: poLine.productId,
            warehouseId: receiptTarget,
            type: MovementType.PURCHASE_RECEIPT,
            quantityDelta: line.quantityReceived,
            referenceType: 'PurchaseOrder',
            referenceId: po.id,
            reason: `Receipt against ${po.poNumber}`,
            userId: ctx.userId,
          }),
        });
      }

      if (!anyReceived && dto.lines.length > 0) {
        throw new BadRequestException('Nothing to receive');
      }

      const refreshedLines = await tx.purchaseOrderLine.findMany({
        where: { purchaseOrderId: po.id },
        select: { quantityOrdered: true, quantityReceived: true },
      });
      const complete = refreshedLines.every(
        (l) => l.quantityReceived >= l.quantityOrdered,
      );

      return tx.purchaseOrder.update({
        where: { id: po.id },
        data: {
          status: complete
            ? PurchaseOrderStatus.RECEIVED
            : PurchaseOrderStatus.PARTIALLY_RECEIVED,
          receivedAt: complete ? new Date() : null,
        },
        include: { lines: true, supplier: { select: { id: true, name: true } } },
      });
    });

    void this.audit.log({
      action: 'PURCHASE_ORDER_RECEIVED',
      entityType: 'PurchaseOrder',
      entityId: id,
      metadata: { status: result.status },
    });
    return result;
  }

  async cancelPurchaseOrder(id: string) {
    const updated = await this.db.purchaseOrder.updateMany({
      where: { id, status: { in: ['DRAFT', 'SUBMITTED'] as never[] } },
      data: { status: PurchaseOrderStatus.CANCELLED },
    });
    if (updated.count === 0) {
      throw new BadRequestException(
        'Only draft/submitted purchase orders can be cancelled',
      );
    }
    return { success: true };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private must<T>(row: T | null | undefined, label: string): T {
    if (!row) throw new NotFoundException(`${label} not found`);
    return row;
  }

  private mapUnique(error: unknown, message: string): unknown {
    const code = (error as { code?: string })?.code;
    return code === 'P2002'
      ? new ConflictException(message)
      : (error as Error);
  }
}
