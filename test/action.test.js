import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, before, beforeEach, test } from "node:test";

// Runs index.js as a runner does: a process of its own, with the inputs in the
// environment. The server is a stand-in with the answers of spec/openapi.yaml.
// CI also runs the action against the real one.

const ACTION = resolve(import.meta.dirname, "../index.js");
const TOKEN = `lp_${"a".repeat(64)}`;
const TIME = "2026-01-05T10:00:00.000Z";
const SKILL = "---\nname: tidy\ndescription: Tidies notes.\n---\nSteps.\n";
const base = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), "action-")));
after(() => fs.rmSync(base, { recursive: true, force: true }));

const entry = (path, text) => ({ path, size: Buffer.byteLength(text), sha256: createHash("sha256").update(text).digest("hex"), executable: false });
let items, seen, answer, url;
const server = createServer((request, response) => {
  seen.push({ path: request.url, authorization: request.headers.authorization, agent: request.headers["user-agent"] });
  const send = (body, status = 200) => response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
  if (answer) return answer(send, response);
  if (request.url === "/api/v2/me") return send({ actor: "token", account: { id: "u1", name: "Robin" }, token: { role: "read", collectionId: null, expiresAt: TIME } });
  const item = items.find((i) => request.url === `/api/v2/items/${i.id}`);
  if (!item || (item.private && !request.headers.authorization)) return send({ error: "not_found", message: "Not found." }, 404);
  send(item);
});
before(() => new Promise((done) => server.listen(0, "127.0.0.1", () => { url = `http://127.0.0.1:${server.address().port}`; done(); })));
after(() => server.close());

const item = (id, version, more = {}) => ({
  id, collectionId: "c1", mine: true, kind: "instructions", name: "AGENTS.md", description: null, version, size: 4, fileCount: 1,
  updatedAt: TIME, manifest: { format: 1, files: [entry("AGENTS.md", "one\n")] }, repositoryPath: "", ...more,
});
const link = (id, target, more = {}) => ({ id, kind: "instructions", version: 1, collectionId: `c-${id}`, updatedAt: TIME, targets: [target], files: [entry("AGENTS.md", "one\n")], ...more });

let number = 0;
function project(files, links) {
  const folder = join(base, String(number++));
  const all = { ".git/HEAD": "", ...files, ...(links && { ".lynxprompt/items.json": JSON.stringify({ format: 2, server: url, items: links }) }) };
  for (const [path, text] of Object.entries(all)) {
    fs.mkdirSync(dirname(join(folder, path)), { recursive: true });
    fs.writeFileSync(join(folder, path), text);
  }
  return folder;
}
const event = (head, name = "pull_request", repository = { id: 1 }) => {
  const path = join(base, `event-${number++}.json`);
  fs.writeFileSync(path, JSON.stringify({ repository, pull_request: { head: { repo: head } } }));
  return { GITHUB_EVENT_NAME: name, GITHUB_EVENT_PATH: path };
};
function run(folder, inputs = {}, env = {}) {
  const summary = join(base, `summary-${number++}`);
  const child = spawn(process.execPath, [ACTION], {
    cwd: folder,
    env: { PATH: process.env.PATH, HOME: join(base, "home"), GITHUB_EVENT_NAME: "push", GITHUB_STEP_SUMMARY: summary, INPUT_SERVER: inputs.server ?? "", INPUT_TOKEN: inputs.token ?? "", ...env },
  });
  let out = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (out += d));
  return new Promise((done) => child.on("close", (code) => done({ code, out, summary: fs.readFileSync(summary, "utf8"), commands: out.split("\n").filter((l) => l.startsWith("::")) })));
}
beforeEach(() => { [items, seen, answer] = [[], [], null]; });

// ---- the files

test("good files pass, and without a server nothing is asked", async () => {
  const got = await run(project({ "AGENTS.md": "one\n", ".agents/skills/tidy/SKILL.md": SKILL }));
  assert.equal(got.code, 0, got.out);
  assert.deepEqual(got.commands, []);
  assert.equal(got.summary, "<pre>\n.agents/skills/tidy (skill)\nAGENTS.md (instructions)\n2 places checked.\n</pre>\n");
  assert.deepEqual(seen, []);
});

test("a broken file fails the job and is named", async () => {
  const got = await run(project({ ".agents/skills/tidy/SKILL.md": "no frontmatter\n" }));
  assert.equal(got.code, 1);
  assert.match(got.commands.join(), /^::error file=\.agents\/skills\/tidy\/SKILL\.md::.*frontmatter/);
  assert.match(got.summary, /^error: \.agents\/skills\/tidy\/SKILL\.md: .*frontmatter/m);
});

test("a tracking file that cannot be read fails the job", async () => {
  const got = await run(project({ "AGENTS.md": "one\n", ".lynxprompt/items.json": "{" }));
  assert.equal(got.code, 1);
  assert.match(got.commands.join(), /^::error::.*items\.json is not JSON/);
});

test("a job without the files fails", async () => {
  const got = await run(project({}));
  assert.equal(got.code, 1);
  assert.match(got.out, /check out the repository/);
});

// This one fails when the client words or places it in another way
test("an edited linked file is a notice, with or without a server", async () => {
  items = [item("i1", 1)];
  const folder = project({ "AGENTS.md": "two\n" }, [link("i1", "AGENTS.md")]);
  for (const inputs of [{}, { server: url, token: TOKEN }]) {
    const got = await run(folder, inputs);
    assert.equal(got.code, 0, got.out);
    assert.equal(got.commands.filter((c) => !c.startsWith("::add-mask")).length, 1);
    assert.match(got.out, /^::notice file=AGENTS\.md::Differs from the linked version: AGENTS\.md \(changed\)\. Push it/m);
  }
});

test("an edited file that is broken too fails the job", async () => {
  const broken = "---\nname: other\ndescription: x\n---\n";
  const got = await run(project({ ".agents/skills/tidy/SKILL.md": broken }, [link("i1", ".agents/skills/tidy", { kind: "skill", files: [entry("SKILL.md", SKILL)] })]));
  assert.equal(got.code, 1);
  assert.match(got.out, /^::error /m);
  assert.match(got.out, /^::notice /m);
});

// ---- the server

test("another version on the server is a notice", async () => {
  items = [item("i1", 3), item("i2", 1)];
  const links = [link("i1", "AGENTS.md"), link("i2", "docs/AGENTS.md", { version: 2 }), link("i3", "src/AGENTS.md")];
  const got = await run(project({ "AGENTS.md": "one\n", "docs/AGENTS.md": "one\n", "src/AGENTS.md": "one\n" }, links), { server: url, token: TOKEN });
  assert.equal(got.code, 0, got.out);
  assert.match(got.out, /^::notice file=AGENTS\.md::The server has version 3, and this is version 1\. Run `lynxp pull`/m);
  assert.match(got.out, /^::notice file=docs\/AGENTS\.md::The server has only version 1/m);
  assert.match(got.out, /^::notice file=src\/AGENTS\.md::The server does not show this item/m);
  assert.match(got.out, /3 linked items compared/);
});

test("public items need no token, and a login of the machine is not used", async () => {
  items = [item("i1", 1), item("i2", 1, { private: true })];
  const home = join(base, "home-with-login");
  const login = JSON.stringify({ format: 1, server: null, confirmed: [], logins: { [url]: { token: TOKEN } } });
  for (const folder of [".config/lynxprompt", "xdg/lynxprompt", "named"]) {
    fs.mkdirSync(join(home, folder), { recursive: true });
    fs.writeFileSync(join(home, folder, "logins.json"), login);
  }
  for (const path of [".config/lynxprompt-nodejs", "xdg/lynxprompt-nodejs", "Library/Preferences/lynxprompt-nodejs"]) {
    fs.mkdirSync(join(home, path), { recursive: true });
    fs.writeFileSync(join(home, path, "config.json"), JSON.stringify({ token: TOKEN, apiUrl: url }));
  }
  const folder = project({ "AGENTS.md": "one\n", "docs/AGENTS.md": "one\n" }, [link("i1", "AGENTS.md"), link("i2", "docs/AGENTS.md")]);
  for (const env of [{ HOME: home }, { HOME: home, XDG_CONFIG_HOME: join(home, "xdg") }, { HOME: home, LYNXPROMPT_CONFIG_DIR: join(home, "named") }, { LYNXPROMPT_TOKEN: TOKEN }]) {
    seen = [];
    const got = await run(folder, { server: url }, env);
    assert.equal(got.code, 0, got.out);
    assert.deepEqual(got.commands.map((c) => c.split("::")[1]), ["notice file=docs/AGENTS.md"]);
    assert.ok(seen.length >= 2 && seen.every((s) => s.authorization === undefined), JSON.stringify(seen));
  }
});

test("a server that does not answer is a warning, and one that refuses the token is an error", async () => {
  const folder = project({ "AGENTS.md": "one\n" }, [link("i1", "AGENTS.md")]);
  const outages = [
    (send, response) => response.destroy(),
    (send) => send({}, 503),
    (send) => send({ error: "internal", message: "No." }, 500),
    (send, response) => response.writeHead(429, { "retry-after": "200" }).end(),
  ];
  for (answer of outages) {
    const got = await run(folder, { server: url, token: TOKEN });
    assert.equal(got.code, 0, got.out);
    assert.match(got.out, /^::warning::Nothing was compared/m);
  }
  answer = (send) => send({ error: "invalid_credential", message: "No." }, 401);
  const got = await run(folder, { server: url, token: TOKEN });
  assert.equal(got.code, 1);
  assert.match(got.out, /^::error::The server does not accept the token\. .*has expired, or was revoked/m);
  assert.doesNotMatch(got.out, /LYNXPROMPT_TOKEN/);
});

test("an entry of version 4 is a notice", async () => {
  const got = await run(project({ "AGENTS.md": "one\n", ".lynxprompt/blueprints.yml": "blueprints:\n  - id: sys_a\n    file: AGENTS.md\n" }), { server: url });
  assert.equal(got.code, 0, got.out);
  assert.match(got.out, /^::notice file=AGENTS\.md::.*version 4/m);
});

// ---- the token

test("the token goes to the server of the workflow only", async () => {
  const folder = project({ "AGENTS.md": "one\n" }, [link("i1", "AGENTS.md")]);
  items = [item("i1", 1)];
  // The tracking file names the stand-in, and the workflow another server
  let got = await run(folder, { server: "https://lynxprompt.example", token: TOKEN });
  assert.equal(got.code, 1);
  assert.match(got.out, /belongs to the server/);
  // No server in the workflow, and one in the environment that an earlier step can write
  got = await run(folder, { token: TOKEN }, { LYNXPROMPT_API_URL: url });
  assert.equal(got.code, 1);
  assert.match(got.out, /server is empty/);
  assert.deepEqual(seen, []);
  got = await run(folder, { server: url, token: TOKEN }, { LYNXPROMPT_API_URL: "https://lynxprompt.example", LYNXPROMPT_TOKEN: "other" });
  assert.equal(got.code, 0, got.out);
  assert.ok(seen.length && seen.every((s) => s.authorization === `Bearer ${TOKEN}` && s.agent === "lynxprompt-action/2"));
});

test("the token is not sent when the files can come from a fork", async () => {
  items = [item("i1", 1, { private: true })];
  const folder = project({ "AGENTS.md": "one\n" }, [link("i1", "AGENTS.md")]);
  const foreign = [event({ id: 2 }), event(null), event({}), event({}, "pull_request", {}), event({ id: 1 }, "pull_request_target"), event({ id: 1 }, "issue_comment"), event({ id: 1 }, "workflow_run"), { GITHUB_EVENT_NAME: "" }];
  for (const env of foreign) {
    seen = [];
    const got = await run(folder, { server: url, token: TOKEN }, env);
    assert.equal(got.code, 0, got.out);
    assert.match(got.out, /^::warning::The token is not used/m);
    assert.ok(seen.length && seen.every((s) => s.authorization === undefined), JSON.stringify(env));
  }
  for (const env of [event({ id: 1 }), { GITHUB_EVENT_NAME: "merge_group" }, { GITHUB_EVENT_NAME: "schedule" }, { GITHUB_EVENT_NAME: "workflow_dispatch" }]) {
    seen = [];
    const got = await run(folder, { server: url, token: TOKEN }, env);
    assert.doesNotMatch(got.out, /::warning/);
    assert.ok(seen.length && seen.every((s) => s.authorization === `Bearer ${TOKEN}`), JSON.stringify(env));
  }
});

test("an event that cannot be read fails the job, and nothing is sent", async () => {
  const folder = project({ "AGENTS.md": "one\n" }, [link("i1", "AGENTS.md")]);
  const got = await run(folder, { server: url, token: TOKEN }, { GITHUB_EVENT_NAME: "pull_request", GITHUB_EVENT_PATH: join(base, "none") });
  assert.equal(got.code, 1);
  assert.match(got.out, /^::error::The action failed in a way/m);
  assert.deepEqual(seen, []);
});

test("the token is masked first and never shown", async () => {
  items = [item("i1", 1)];
  const folder = project({ "AGENTS.md": "one\n" }, [link("i1", "AGENTS.md")]);
  for (const token of [TOKEN, "odd%token", "two\nlines"]) {
    const got = await run(folder, { server: url, token });
    const parts = token.split("\n").map((p) => p.replace("%", "%25"));
    const lines = got.out.split("\n");
    assert.deepEqual(lines.slice(0, parts.length), parts.map((p) => `::add-mask::${p}`));
    const rest = lines.slice(parts.length).join("\n") + got.summary;
    for (const part of token.split("\n")) assert.ok(!rest.includes(part), rest);
  }
});

// ---- foreign text

const NASTY = "::error::x%0A##[error]<b>`$(touch pwned)`</pre><img src=x>\u202e";

test("text of the inputs, the server and the repository gives no command and no markup", async () => {
  const folder = project({ "AGENTS.md": "one\n", "docs/AGENTS.md": "one\n", ".agents/skills/<b>##[error]::error::%0A,x/SKILL.md": "broken\n" }, [link("i1", "AGENTS.md"), link("i2", "docs/AGENTS.md")]);
  const only = (got) => {
    for (const l of got.out.split("\n")) {
      // What stands after this one is the secret, as the person gave it
      if (l.startsWith("::add-mask::")) continue;
      // A runner takes ##[ anywhere in a line that is no command, and turns the %0A of a command into a new line
      if (/^(?!::).*##\[|^::.*%0A|\r|\u202e/.test(l) || l.includes("\u001b")) assert.fail(l);
      if (/^\s*::/.test(l)) assert.match(l, /^::(error|warning|notice)( file=[^:,]*)?::(?!.*::)/);
    }
    // The block opens once and closes once, and holds no tag
    assert.match(got.summary, /^<pre>\n[^<>]*\n<\/pre>\n$/);
    assert.ok(!fs.existsSync(join(folder, "pwned")));
  };
  only(await run(folder));
  only(await run(folder, { server: NASTY }));
  only(await run(folder, { server: `https://x\n::error::y`, token: NASTY }));
  only(await run(folder, { server: url, token: NASTY }));
  for (const body of [
    { error: "sign_in_required", message: NASTY }, { error: NASTY, message: NASTY }, { error: "conflict", message: `${NASTY}\r\n::error::two\n##[error]three\u001b[2J` },
  ]) {
    answer = (send) => send(body, 400);
    only(await run(folder, { server: url, token: TOKEN }));
  }
  answer = null;
  items = [item("i1", 2, { name: NASTY, repositoryPath: "x\n::error::y", updatedAt: "2026-02-05T10:00:00.000Z" }), item("i2", 1, { name: NASTY })];
  const got = await run(folder, { server: url, token: TOKEN });
  only(got);
  assert.match(got.out, /another place/);
});

test("the message of an annotation is readable", async () => {
  const got = await run(project({ "AGENTS.md": "one\n" }), { token: TOKEN });
  assert.ok(got.commands.includes("::error::The input server is empty. Write the address of the server that the token belongs to."), got.out);
  assert.doesNotMatch((await run(project({ ".agents/skills/tidy/SKILL.md": "x" }))).out, /%3A|%2C/);
});

test("the summary stays below the limit of GitHub", async () => {
  const files = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`${String(i).padEnd(240, "x")}/AGENTS.md`, "one\n"]));
  const { summary } = await run(project(files));
  assert.equal(summary.length, 100_000 + "<pre>\n\n</pre>\n".length);
});
