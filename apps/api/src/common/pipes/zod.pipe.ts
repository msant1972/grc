import { BadRequestException, type PipeTransform } from '@nestjs/common';
import { z, type ZodType } from 'zod';

/** Validação de corpo/query com zod: @Body(new ZodPipe(Schema)). */
export class ZodPipe<T extends ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const res = this.schema.safeParse(value);
    if (!res.success) {
      throw new BadRequestException({
        message: 'Pedido inválido',
        issues: res.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    return res.data;
  }
}

export const uuidParam = z.uuid();
