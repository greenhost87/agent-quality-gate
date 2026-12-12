import * as v from 'valibot';

export const AssistantContentSchema = v.optional(v.union([v.array(v.looseObject({})), v.string()]));

const NamedToolPartSchema = v.object({
  type: v.string(),
  name: v.string(),
});

/** True when content includes a tool part with the given type and name. */
export function contentHasNamedTool(
  content: v.InferOutput<typeof AssistantContentSchema>,
  toolType: string,
  toolName: string,
): boolean {
  if (content === undefined || typeof content === 'string') return false;
  return content.some((part) => {
    const parsed = v.safeParse(NamedToolPartSchema, part);
    return parsed.success && parsed.output.type === toolType && parsed.output.name === toolName;
  });
}
