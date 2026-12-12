import * as v from 'valibot';

export const NameSchema = v.string();
export const StringArraySchema = v.array(v.string());
export const OptionalNameSchema = v.optional(v.string());
