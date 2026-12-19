// Child process of the concurrency tests: registers a source, or indexes one, in the shared knowledge folder.
import { ingestSource } from "../../lib/evol/knowledge/lexical-index.ts";
import { addSource } from "../../lib/evol/knowledge/sources.ts";

const [command, id, folder] = process.argv.slice(2) as [string, string, string];
if (command === "ingest") {
	ingestSource(id);
} else {
	addSource({ id, nombre: `Docs ${id}`, version: "1.0", licencia: "MIT", licenciaUrl: "https://example.com/license", ruta: folder, origen: "https://example.com/docs" });
}
process.stdout.write("ok");
