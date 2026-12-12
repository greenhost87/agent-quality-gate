import * as v from 'valibot';

export const ProjectSchema = v.object({
  custom: v.pipe(
    v.string(),
    v.check((value) => value.length > 0),
  ),
  tags: v.array(v.string()),
});
