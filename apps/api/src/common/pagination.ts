import type { Prisma } from '@prisma/client';

export interface ListQuery {
  page: number;
  pageSize: number;
  search?: string;
}

export function parseListQuery(query: Record<string, unknown>): ListQuery {
  const page = Math.max(1, Number.parseInt(String(query.page ?? '1'), 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(1, Number.parseInt(String(query.pageSize ?? '20'), 10) || 20),
  );
  const rawSearch = String(query.search ?? '').trim();
  return { page, pageSize, search: rawSearch === '' ? undefined : rawSearch };
}

export function listMeta(total: number, query: ListQuery) {
  return {
    page: query.page,
    pageSize: query.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export const skipTake = (query: ListQuery) => ({
  skip: (query.page - 1) * query.pageSize,
  take: query.pageSize,
});

/** Case-insensitive contains for searchable text fields. */
export const contains = (
  value: string,
): Prisma.StringFilter => ({
  contains: value,
  mode: 'insensitive',
});
