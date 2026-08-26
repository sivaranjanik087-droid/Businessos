/**
 * Strips explicitly-`undefined` properties from an object.
 *
 * Prisma's `Exact<>` create inputs reject present-but-undefined keys even
 * when the field is optional; spreading DTOs directly therefore fails to
 * compile. Passing every create payload through this helper keeps
 * "omit = use default" semantics while satisfying the type checker.
 * The tenancy extension injects organizationId at runtime regardless.
 */
/** Same shape, every property's type narrowed to exclude undefined. */
type Defined<T> = { [K in keyof T]: Exclude<T[K], undefined> };

function defined<T extends object>(input: T): Defined<T> {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value !== undefined) output[key] = value;
  }
  return output as Defined<T>;
}

/**
 * Create-payload for TENANT-scoped models.
 *
 * Returns `never` on purpose: Prisma's Exact<> input demands a literal
 * `organizationId`, which the tenancy extension injects at runtime anyway
 * (and would overwrite if provided). `never` is assignable everywhere, so
 * callers keep full inference on the remaining fields while the one
 * extension-owned field stays untyped. This is THE sanctioned relaxation
 * point — do not widen it.
 */
export function tenantCreateData<T extends object>(
  input: T,
  dateFields: ReadonlyArray<keyof T> = [],
): never {
  const cleaned = defined(input) as Record<string, unknown>;
  for (const field of dateFields) {
    const key = field as string;
    if (typeof cleaned[key] === 'string') {
      cleaned[key] = new Date(cleaned[key] as string);
    }
  }
  return cleaned as never;
}
