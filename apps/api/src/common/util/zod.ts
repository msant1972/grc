import { z } from 'zod';

/**
 * Versão parcial (para PATCH) de um esquema de criação, sem os valores por omissão.
 * No Zod 4 os `.default()` aplicam-se mesmo dentro de `.partial()`: um PATCH {} reporia esses campos.
 */
export function patchOf<T extends z.ZodRawShape>(schema: z.ZodObject<T>) {
  const shape = Object.fromEntries(
    Object.entries(schema.shape).map(([k, v]) => [k, v instanceof z.ZodDefault ? v.unwrap() : v]),
  );
  return z.object(shape).partial().strict() as unknown as ReturnType<z.ZodObject<T>['partial']>;
}
