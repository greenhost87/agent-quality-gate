export const TYPEOF_OBJECT_MODES = ['strict', 'typeof-only', 'off'] as const;
export type TypeofObjectMode = (typeof TYPEOF_OBJECT_MODES)[number];
