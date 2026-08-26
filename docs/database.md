# Database Design

Status: **implemented** (Phase 2). Schema lives in `prisma/schema.prisma`;
initial migration applied via `prisma migrate dev`.

## Conventions

* PostgreSQL 16, Prisma ORM, one migration per logical change.
* Money: `Decimal(14,2)` + currency code — never floats.
* Every business-domain table carries `organizationId` with composite indexes
  `(organizationId, …)` on hot query paths — including child rows (invoice
  lines, PO lines, ticket comments), so tenant scoping needs no joins.
* Deleting an `Organization` cascades to all of its data by design (tenant
  cleanup); deleting referenced parents of historical records (payments,
  stock movements) is blocked by restrict-by-default.
* Aggregate children cascade (invoice lines, PO lines, ticket comments,
  AI messages); optional references use set-null defaults.
* Users are global; membership in organizations is expressed through
  `OrganizationMember` with the full role matrix enum.

## Entity map

| Domain | Entities |
|---|---|
| Tenancy | Organization (plan FREE/PRO/BUSINESS/ENTERPRISE), User, OrganizationMember (role), Invitation |
| CRM | Customer, Contact, Lead, Deal, Activity, Task, Note |
| Finance | Invoice + lines, Payment, Expense, FinancialCategory |
| Inventory | Product, Warehouse, StockLevel, StockMovement, Supplier, PurchaseOrder + lines |
| HR | Employee, Department, JobOpening, Candidate, Application |
| Support | Ticket, TicketComment (internal flag) |
| Platform | AuditLog, Notification, Insight, AiConversation, AiMessage, PendingAiAction, RefreshToken |

## Key relationships

* Customer 1—n Contacts / Deals / Invoices / Tickets
* Deal → Customer + owning User; stage pipeline Lead→Qualified→Proposal→Negotiation→Won/Lost
* StockMovement adjusts StockLevel transactionally (productId + warehouseId)
* PurchaseOrder → Supplier (+ warehouse destination)
* All AI conversations/actions reference the acting User and Organization
