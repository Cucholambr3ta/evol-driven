// Child process of the concurrency test: indexes the project it is given and prints the report as JSON.
import { indexProject } from "../../lib/evol/codeintel/indexer.ts";

const [root, mode] = process.argv.slice(2);
const report = indexProject(root as string, mode === "fresh" ? { fresh: true } : mode === "full" ? { full: true } : {});
process.stdout.write(JSON.stringify({ total: report.total, stats: report.stats, rebuilt: report.rebuilt }));
