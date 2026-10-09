import { executor } from "../executor";
import { resolveWithinCwd } from "../workspace";
import { editFile } from "./definition";

function countOccurrences(haystack: string, needle: string): number {
  // needle is guaranteed non-empty by the schema (min length 1), so
  // split().length - 1 is a safe occurrence count.
  return haystack.split(needle).length - 1;
}

export const executeEditFile = executor(editFile.inputSchema, async (input) => {
  const abs = resolveWithinCwd(input.path);
  const file = Bun.file(abs);
  if (!(await file.exists())) {
    throw new Error(`File not found: ${input.path}`);
  }

  const content = await file.text();
  const { old_string, new_string, replace_all } = input;
  const count = countOccurrences(content, old_string);

  if (count === 0) {
    throw new Error(`old_string not found in ${input.path}.`);
  }
  if (count > 1 && !replace_all) {
    throw new Error(
      `old_string is not unique in ${input.path} (${count} matches). Add ` +
        `surrounding context to make it unique, or set replace_all.`,
    );
  }

  // Spliced by index rather than with String.replace, whose replacement string
  // treats `$&`, `$'`, `$$` and friends as patterns — new code containing them
  // (shell, regexes, templates) would be silently rewritten.
  const at = content.indexOf(old_string);
  const updated = replace_all
    ? content.split(old_string).join(new_string)
    : content.slice(0, at) + new_string + content.slice(at + old_string.length);

  await Bun.write(abs, updated);
  return { path: input.path, replacements: replace_all ? count : 1 };
});
