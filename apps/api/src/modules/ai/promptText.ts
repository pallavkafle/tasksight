export function sanitizePromptText(text: string, closingTags: readonly string[]): string {
  let out = "";
  for (const ch of text) {
    const code = ch.charCodeAt(0);
    out += code < 32 || code === 127 ? " " : ch;
  }

  // User text is data; a closing tag inside it must not end the data block.
  for (const tag of closingTags) {
    out = out.replace(new RegExp(`</${tag}\\s*>`, "gi"), `[/${tag}]`);
  }

  return out.trim();
}
