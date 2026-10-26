import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "../..");

function rootVars(file: string): Map<string, string> {
  const css = readFileSync(path.join(root, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const block = css.match(/:root\s*\{([\s\S]*?)\}/)?.[1] ?? "";
  const vars = new Map<string, string>();
  for (const m of block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) vars.set(m[1]!, m[2]!.trim());
  return vars;
}

describe("Direction A tokens", () => {
  it("are identical to the approved prototype tokens (1:1)", () => {
    const prototype = rootVars("prototypes/phase2/a/tokens.css");
    const app = rootVars("src/app/styles/tokens.css");
    expect(prototype.size).toBeGreaterThan(40);
    expect([...app.entries()]).toEqual([...prototype.entries()]);
  });

  it("keep the reduced-motion override", () => {
    const css = readFileSync(path.join(root, "src/app/styles/tokens.css"), "utf8");
    expect(css).toMatch(/prefers-reduced-motion:\s*reduce\)\s*\{\s*:root\s*\{\s*--dur:\s*0ms;/);
  });

  it("load no web font and no external resource", () => {
    const css = readFileSync(path.join(root, "src/app/globals.css"), "utf8");
    expect(css).not.toMatch(/@font-face/);
    expect(css).not.toMatch(/url\(\s*["']?(https?:)?\/\//);
    expect(css).not.toMatch(/@import\s+(url\()?\s*["']?(https?:)?\/\//);
  });
});
