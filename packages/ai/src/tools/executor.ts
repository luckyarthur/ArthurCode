import { asSchema, type FlexibleSchema } from "ai";

// Pair a tool's input schema with its implementation. The model-supplied input
// is validated against the schema before the implementation runs (the wire is a
// trust boundary — parse, don't cast), and the implementation's parameter type
// comes from that same schema, so the two cannot drift. `validate` is optional
// on the SDK's Schema type but always defined for zod schemas.
//
// Every */execute.ts builds its executor with this, passing its own
// definition's inputSchema.
export function executor<INPUT, OUTPUT>(
  inputSchema: FlexibleSchema<INPUT>,
  run: (input: INPUT) => Promise<OUTPUT>,
): (rawInput: unknown) => Promise<OUTPUT> {
  const schema = asSchema(inputSchema);
  return async (rawInput) => {
    const validate = schema.validate;
    if (!validate) throw new Error("Tool input schema has no validator.");
    const result = await validate(rawInput);
    if (!result.success) throw result.error;
    return run(result.value);
  };
}
