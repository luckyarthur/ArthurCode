import { useEffect, useRef } from "react";
import { SearchDialog } from "./search-dialog";
import { useThemeControls, type ThemeName } from "../lib/theme";

// Opened by the /theme command. Previews as you browse (OpenCode's behaviour):
// highlighting a theme sets it active immediately, so the whole UI re-themes,
// but that's only a preview — it's committed on select (Enter/click) and
// reverted if the dialog is dismissed (Escape/backdrop) without selecting.
export function ThemeDialog() {
  const { name, names, setTheme, saveTheme } = useThemeControls();

  // The theme in effect when the dialog opened. Captured once (a ref keeps only
  // the first render's value), since `name` changes underfoot as we preview.
  const original = useRef(name).current;
  // Set true when a selection commits, so the revert-on-unmount is skipped.
  const committed = useRef(false);

  const options = names.map((themeName) => ({
    id: themeName,
    label: themeName,
    description: themeName === original ? "current" : undefined,
  }));

  // Any close unmounts this dialog. If nothing was committed (Escape, Ctrl+C,
  // backdrop, esc button), restore the theme the user started with — undoing the
  // live preview. Runs on unmount only.
  useEffect(() => {
    return () => {
      if (!committed.current) setTheme(original);
    };
  }, []);

  return (
    <SearchDialog
      title="Theme"
      placeholder="Search themes…"
      emptyText="No themes"
      options={options}
      initialSelectedId={original}
      onHighlight={(option) => setTheme(option.id as ThemeName)}
      onSelect={(option) => {
        committed.current = true;
        saveTheme(option.id as ThemeName); // commit: switch + persist to config
      }}
    />
  );
}
