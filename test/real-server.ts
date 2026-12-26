// Starts the server of version 5 from a checkout of GeiserX/LynxPrompt, with
// one public and one private item, and links both in a project.
//   cd <checkout> && npx tsx <this file> <project> <port>
// It needs a PostgreSQL in MIGRATE_TEST_DATABASE_URL. The read token goes to
// <project>/../token, and every request with its
// status to <project>/../requests.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const load = (path: string) => import(pathToFileURL(resolve(path)).href);
const { world, person, collection, item, file, publicNow, token, call } = await load("tests/server/world.ts");
const { writeZip } = await load("packages/core/src/index.ts");
const { handle } = await load("src/server/api/handler.ts");
const { sha256 } = await load("packages/client/src/files.ts");

const [folder, port] = [resolve(process.argv[2]), Number(process.argv[3])];
const url = `http://127.0.0.1:${port}`;
const rt = await world("action");
const me = await person(rt, { canPublish: true });
const open = await collection(rt, me.id, { name: "Open" });
const texts: Record<string, string> = { "examples/public/AGENTS.md": "Public rules.\n", "examples/private/AGENTS.md": "Private rules.\n" };
const links: object[] = [];
for (const [target, text] of Object.entries(texts)) {
  const at = target.includes("public") ? open : me.personal;
  const { id } = await item(me.session, at, writeZip([file("AGENTS.md", text)]), "instructions");
  const { version, updatedAt, manifest } = (await call(me.session, "GET", `/items/${id}`)).body;
  if (manifest.files[0].sha256 !== sha256(Buffer.from(text))) throw new Error("the server saved other bytes");
  links.push({ id, kind: "instructions", version, collectionId: at, updatedAt, targets: [target], files: manifest.files });
  mkdirSync(dirname(join(folder, target)), { recursive: true });
  writeFileSync(join(folder, target), text);
}
await publicNow(rt, open);
mkdirSync(join(folder, ".lynxprompt"), { recursive: true });
writeFileSync(join(folder, ".lynxprompt/items.json"), JSON.stringify({ format: 2, server: url, items: links }, null, 2));
writeFileSync(join(folder, "../requests"), "");

createServer(async (request, response) => {
  // The stand-in for an edit on the web page: a new version of the public item
  if (request.url === "/edit") {
    await publicNow(rt, open, "private");
    const { id } = links[0] as { id: string };
    const saved = await call(me.session, "POST", `/items/${id}/versions`, { meta: { baseVersion: 1, baseCollectionId: open }, archive: writeZip([file("AGENTS.md", "New rules.\n")]) });
    await publicNow(rt, open);
    return void response.writeHead(saved.status).end();
  }
  const got: Response = await handle(new Request(`${url}${request.url}`, { method: request.method, headers: { ...(request.headers as Record<string, string>), "x-forwarded-for": "192.0.2.1" } }));
  appendFileSync(join(folder, "../requests"), `${request.headers.authorization ? "token" : "anonymous"} ${got.status} ${request.url}\n`);
  response.writeHead(got.status, Object.fromEntries(got.headers)).end(Buffer.from(await got.arrayBuffer()));
}).listen(port, "127.0.0.1", async () => writeFileSync(join(folder, "../token"), (await token(rt, me.id, "read")).bearer));
