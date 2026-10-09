import { useEffect, useState } from "react";
import spinners, { type SpinnerName } from "cli-spinners";
import { useTheme } from "../lib/theme";

// An animated activity indicator: steps through a cli-spinners frame set at the
// set's own interval, in `color` (a theme value — SessionShell passes the
// mode's accent) or the theme's accent. Pick another style by name —
// cli-spinners ships ~90 ("dots", "line", "arc", …).
//
// cli-spinners is the frame data the opentui-spinner package wraps; we render it
// directly because no opentui-spinner release supports the OpenTUI 0.2 line this
// app is on (0.0.6 targets 0.1, 0.0.7 targets 0.3).
export function Spinner({
  name = "aesthetic",
  color,
}: {
  name?: SpinnerName;
  color?: string;
}) {
  const theme = useTheme();
  const { frames, interval } = spinners[name];
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setFrame((current) => (current + 1) % frames.length);
    }, interval);
    return () => clearInterval(timer);
  }, [frames.length, interval]);

  return <text fg={color ?? theme.accent}>{frames[frame]}</text>;
}
