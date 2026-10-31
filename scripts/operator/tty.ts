/**
 * Phase 3E (Native05b gate item 6): interactive terminal answers for the operator commands.
 *
 * - The prompt is always shown; a HIDDEN answer (an account address, its confirmation) is not echoed
 *   while it is typed (the echo goes to a muted output), so it never appears in the terminal's
 *   scrollback or a terminal recording. A visible answer (the fixed participation statement) echoes.
 * - No history (historySize 0); answers come from the terminal only (the commands refuse a non-TTY
 *   stdin / stdout before calling this), never from argv or a pipe.
 * - Ctrl+C or end of input cancels: the pending question rejects with InputCancelled, so the command
 *   stops before any database work.
 * The input / output streams are injectable for unit tests (no real terminal needed).
 */
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

/** Forwards everything to `target` except while muted (the echo of a hidden answer). */
export class MutableOutput extends Writable {
  muted = false;

  constructor(private readonly target: NodeJS.WritableStream) {
    super();
  }

  override _write(chunk: Buffer | string, encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    if (!this.muted) {
      if (typeof chunk === "string") this.target.write(chunk, encoding);
      else this.target.write(chunk);
    }
    callback();
  }
}

export class InputCancelled extends Error {
  readonly code = "cancelled";

  constructor() {
    super("input cancelled");
    this.name = "InputCancelled";
  }
}

export type Question = { text: string; hidden: boolean };

export async function askAll(questions: readonly Question[], io: { input: NodeJS.ReadableStream; output: NodeJS.WritableStream } = { input: process.stdin, output: process.stdout }): Promise<string[]> {
  const out = new MutableOutput(io.output);
  const rl = createInterface({ input: io.input, output: out, terminal: true, historySize: 0 });
  const ac = new AbortController();
  rl.on("SIGINT", () => ac.abort());
  rl.on("close", () => ac.abort());
  const answers: string[] = [];
  try {
    for (const q of questions) {
      out.muted = false;
      let a: string;
      if (q.hidden) {
        // The prompt goes straight to the terminal; readline's own prompt refresh and every echo of
        // the typed characters go to the muted output.
        io.output.write(q.text);
        out.muted = true;
        a = await rl.question("", { signal: ac.signal });
        out.muted = false;
        io.output.write("\n");
      } else {
        a = await rl.question(q.text, { signal: ac.signal });
      }
      answers.push(a);
    }
    return answers;
  } catch (e) {
    if (ac.signal.aborted || (e as { name?: string }).name === "AbortError") throw new InputCancelled();
    throw e;
  } finally {
    out.muted = false;
    rl.close();
  }
}
