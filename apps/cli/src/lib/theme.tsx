import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { ModeId } from "@arthurcode/ai/modes";
import { readConfig, writeConfig } from "./config";

// The single source of truth for every colour the CLI paints. Colours are named
// by *role* (what they mean) rather than by hue, so a component asks for
// `theme.danger` instead of "red" and the whole palette can be swapped in one
// place. Values are OpenTUI colour strings — a CSS colour name ("cyan") or a hex
// literal ("#1e1e2e", or "#rrggbbaa" for translucency) — exactly what `fg` /
// `backgroundColor` accept. Not rgba(): OpenTUI doesn't parse it (see scrim).
export interface Theme {
  // Foreground text roles.
  accent: string; // interactive / branded text — command list, the "you" label
  // The accent while in plan mode (read-only). The mode label, the input's rule
  // and the spinner take it in place of `accent`, so which mode is on is
  // visible at a glance (see modeAccent below). Distinct from accent by hue.
  planAccent: string;
  success: string; // positive output — the "assistant" label
  danger: string; // errors and failure states
  muted: string; // secondary text — the first half of the two-tone logo

  // The app's own background, painted behind every screen so a theme looks the
  // same in any terminal rather than inheriting the terminal's colours.
  background: string;

  // A highlighted row in a list or popover (the item Enter/click will act on):
  // a filled background with contrasting text.
  selectionBackground: string;
  selectionForeground: string;

  // Modal surfaces.
  surface: string; // a dialog panel's background
  // The dimmed backdrop drawn behind a modal. Translucency goes in the hex as
  // #rrggbbaa: OpenTUI parses hex and CSS colour names only, and an rgba(...)
  // string silently renders as opaque magenta.
  scrim: string;
}

// The theme used unless another is selected. Additional themes are extra
// objects of this same shape (see catppuccinMochaTheme below).
export const defaultTheme: Theme = {
  accent: "cyan",
  planAccent: "yellow",
  success: "green",
  danger: "red",
  muted: "gray",
  background: "#0d0d12",
  selectionBackground: "cyan",
  selectionForeground: "black",
  surface: "#1e1e2e",
  scrim: "#00000099",
};

// An alternative palette: the full Catppuccin Mocha set. The default theme
// already borrowed Mocha's base (#1e1e2e) for its surface; this commits to the
// rest of that palette, so every role is a curated Mocha colour rather than a
// raw ANSI name. The role mapping matches defaultTheme exactly — the accent
// doubles as the selection fill, and the selected row's text flips to a dark
// colour for contrast against it — so nothing but the values changes.
export const catppuccinMochaTheme: Theme = {
  accent: "#89dceb", // sky
  planAccent: "#fab387", // peach
  success: "#a6e3a1", // green
  danger: "#f38ba8", // red
  muted: "#7f849c", // overlay1
  background: "#1e1e2e", // base
  selectionBackground: "#89dceb", // sky
  selectionForeground: "#181825", // mantle — dark text on the bright fill
  surface: "#181825", // mantle — a shade below the base for the dialog panel
  scrim: "#00000099",
};

// Popular editor palettes, mapped onto the same roles: accent is each palette's
// signature colour and doubles as the selection fill, surface is its raised
// panel shade, muted its comment colour. Values are the palettes' published
// hex codes.
export const draculaTheme: Theme = {
  accent: "#bd93f9", // purple
  planAccent: "#ffb86c", // orange
  success: "#50fa7b", // green
  danger: "#ff5555", // red
  muted: "#6272a4", // comment
  background: "#282a36", // background
  selectionBackground: "#bd93f9", // purple
  selectionForeground: "#282a36", // background
  surface: "#44475a", // current line
  scrim: "#00000099",
};

export const nordTheme: Theme = {
  accent: "#88c0d0", // nord8 — frost
  planAccent: "#ebcb8b", // nord13 — yellow
  success: "#a3be8c", // nord14 — green
  danger: "#bf616a", // nord11 — red
  muted: "#616e88", // comment
  background: "#2e3440", // nord0
  selectionBackground: "#88c0d0", // nord8
  selectionForeground: "#2e3440", // nord0
  surface: "#3b4252", // nord1
  scrim: "#00000099",
};

export const gruvboxTheme: Theme = {
  accent: "#fabd2f", // yellow
  planAccent: "#83a598", // blue — accent is already the warm one
  success: "#b8bb26", // green
  danger: "#fb4934", // red
  muted: "#928374", // gray
  background: "#282828", // bg0
  selectionBackground: "#fabd2f", // yellow
  selectionForeground: "#282828", // bg0
  surface: "#3c3836", // bg1
  scrim: "#00000099",
};

export const tokyoNightTheme: Theme = {
  accent: "#7aa2f7", // blue
  planAccent: "#ff9e64", // orange
  success: "#9ece6a", // green
  danger: "#f7768e", // red
  muted: "#565f89", // comment
  background: "#1a1b26", // bg
  selectionBackground: "#7aa2f7", // blue
  selectionForeground: "#1a1b26", // bg
  surface: "#292e42", // bg_highlight
  scrim: "#00000099",
};

// Every theme we ship, keyed by name. Add a palette here and it becomes
// selectable — nothing else needs to change.
export const themes = {
  default: defaultTheme,
  mocha: catppuccinMochaTheme,
  dracula: draculaTheme,
  nord: nordTheme,
  gruvbox: gruvboxTheme,
  "tokyo-night": tokyoNightTheme,
} satisfies Record<string, Theme>;

export type ThemeName = keyof typeof themes;

// Typed against the mode registry, so renaming the mode is a compile error here
// rather than plan mode quietly losing its colour.
const PLAN_MODE: ModeId = "plan";

// The accent for a mode: planAccent in plan mode, accent otherwise. Everything
// that shows which mode is on — the mode label, the input's rule, the spinner —
// paints with this, so they change together on Tab.
export function modeAccent(theme: Theme, modeId: string | undefined): string {
  return modeId === PLAN_MODE ? theme.planAccent : theme.accent;
}

// Resolve a theme *name*, falling back to "default" for an unset, blank, or
// unrecognised value.
export function resolveThemeName(name: string | undefined): ThemeName {
  return name && name in themes ? (name as ThemeName) : "default";
}

// The theme picker's handle on the provider: the active name, the names to pick
// from, a live setter, and a persisting setter.
export interface ThemeControls {
  name: ThemeName;
  names: ThemeName[];
  // Switch the active theme for this session only (used to preview). Cheap —
  // safe to call on every highlight.
  setTheme: (name: ThemeName) => void;
  // Switch *and* persist to the config file, so the choice survives restarts
  // (used to commit a selection). Kept separate from setTheme so previewing
  // doesn't thrash the file.
  saveTheme: (name: ThemeName) => void;
}

// Two contexts: the palette (read by every component via useTheme) and the
// controls (read only by the theme picker). Splitting them keeps useTheme's
// return type a plain Theme, so making the theme settable touched no existing
// consumer. The palette is seeded with defaultTheme so useTheme() is safe even
// outside the provider (e.g. a dialog mounted through the modal overlay).
const ThemeContext = createContext<Theme>(defaultTheme);
const ThemeControlsContext = createContext<ThemeControls | null>(null);

export function ThemeProvider({
  initialTheme,
  children,
}: {
  // Starting theme; defaults to the CLI_THEME env var (Bun auto-loads
  // apps/cli/.env), then to "default". Overridable (e.g. for tests).
  initialTheme?: ThemeName;
  children: ReactNode;
}) {
  const [name, setName] = useState<ThemeName>(
    () =>
      // Precedence: an explicit prop (tests) > the persisted config > CLI_THEME
      // (the first-run default before anything is saved) > "default". Config
      // wins over the env var so a choice made in the /theme picker sticks even
      // when the shipped .env sets CLI_THEME.
      initialTheme ??
      resolveThemeName(readConfig().theme ?? process.env.CLI_THEME),
  );
  const saveTheme = useCallback((next: ThemeName) => {
    setName(next);
    writeConfig({ theme: next });
  }, []);
  const controls = useMemo<ThemeControls>(
    () => ({
      name,
      names: Object.keys(themes) as ThemeName[],
      setTheme: setName,
      saveTheme,
    }),
    [name, saveTheme],
  );
  return (
    <ThemeContext.Provider value={themes[name]}>
      <ThemeControlsContext.Provider value={controls}>
        {children}
      </ThemeControlsContext.Provider>
    </ThemeContext.Provider>
  );
}

// Read the active theme. Call it in render and paint with the returned tokens
// (`fg={theme.danger}`) instead of hardcoding a colour.
export function useTheme(): Theme {
  return useContext(ThemeContext);
}

// Switch the active theme (used by the /theme picker). Throws outside the
// provider — unlike useTheme, there's no sensible default for a setter.
export function useThemeControls(): ThemeControls {
  const ctx = useContext(ThemeControlsContext);
  if (!ctx)
    throw new Error("useThemeControls must be used within a <ThemeProvider>");
  return ctx;
}
