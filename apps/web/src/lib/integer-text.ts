import { z } from "zod";

export function nonnegativeIntegerText(maximum: number) {
  const message = `Enter a whole number from 0 to ${maximum}.`;
  return z.string().max(32, message).regex(/^\d+$/, message).transform(Number)
    .refine((value) => Number.isSafeInteger(value) && value >= 0 && value <= maximum, message);
}
