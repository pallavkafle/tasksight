import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runLiveRecording } from "../apps/api/src/modules/evals/record";

const entryPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (entryPath === fileURLToPath(import.meta.url)) {
  runLiveRecording().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : "Unknown live evaluation error";
    console.error(`Live eval recording failed: ${message}`);
    process.exitCode = 1;
  });
}
