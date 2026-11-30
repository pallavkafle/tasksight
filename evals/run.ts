import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runReplay } from "../apps/api/src/modules/evals/replay";

export {
  evaluateReplayData,
  formatReplayReport,
  loadReplayData,
  runReplay,
} from "../apps/api/src/modules/evals/replay";

const entryPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (entryPath === fileURLToPath(import.meta.url)) {
  runReplay().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
