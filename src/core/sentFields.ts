/**
 * Keeps only the fields the client actually sent. `schema.partial()` still fills in
 * defaults for missing fields, and merging those would reset saved settings.
 */
export function sentFields<T extends object>(raw: object, parsed: T): Partial<T> {
  return Object.fromEntries(Object.entries(parsed).filter(([field]) => Object.hasOwn(raw, field))) as Partial<T>;
}
