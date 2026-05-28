import { APP_NAME } from "@arthurcode/shared";

interface AsciiArtProps {
  text?: string;
  font?: "tiny" | "block" | "slick" | "shade";
}

export function AsciiArt({ text = APP_NAME, font = "tiny" }: AsciiArtProps) {
  return (
    <box alignItems="center" justifyContent="center">
      <ascii-font font={font} text={text} />
    </box>
  );
}
