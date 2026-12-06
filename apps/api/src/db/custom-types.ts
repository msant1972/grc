import { customType } from 'drizzle-orm/pg-core';

/** Caminho hierárquico ltree (ex.: 'o_ab12.o_cd34'), tratado como texto na aplicação. */
export const ltree = customType<{ data: string; driverData: string }>({
  dataType: () => 'ltree',
});

/** BYTEA (segredos cifrados). */
export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => 'bytea',
});
