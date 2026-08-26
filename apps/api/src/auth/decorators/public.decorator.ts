import { SetMetadata } from '@nestjs/common';

/** Marks a route as skipping authentication (login, register, health…). */
export const IS_PUBLIC_KEY = 'isPublic';
export function Public(): MethodDecorator & ClassDecorator {
  return SetMetadata(IS_PUBLIC_KEY, true);
}
