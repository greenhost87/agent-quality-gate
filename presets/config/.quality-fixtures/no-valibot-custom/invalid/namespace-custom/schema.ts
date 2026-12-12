import * as v from 'valibot';

export const PixelSchema = v.custom<`${number}px`>(
  (input): input is `${number}px` => typeof input === 'string' && /^\d+px$/u.test(input),
);
export const PortSchema = v.custom<number>((input): input is number => typeof input === 'number');
