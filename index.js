import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { check, count, forCi, line, Problem, Settings, status } from "lynxprompt/client";

// Checks the files that agents read in this repository, and compares the
// linked ones with a server. The rules and the requests are the work of
// lynxprompt/client. This file reads the inputs and shows the result.

const { env } = process;
const summary = [];

// ---- output: text of the server and the repository stays plain text

/** `text` is a `Line`: every foreign part of it went through the client's `line`. */
function say(text) {
  summary.push(text);
  process.stdout.write(`${forCi(text)}\n`);
}
const escaped = (text, characters = /[%\r\n]/g) => text.replace(characters, encodeURIComponent);
function annotate(level, text, file) {
  summary.push(`${level}: ${file ? line`${file}: ` : ""}${text}`);
  process.stdout.write(`::${level}${file ? ` file=${escaped(line`${file}`, /[%\r\n:,]/g)}` : ""}::${escaped(forCi(text))}\n`);
}
/** One block of escaped text, in which GitHub renders nothing. */
function writeSummary() {
  const text = summary.join("\n").slice(0, 100_000).replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `<pre>\n${text}\n</pre>\n`);
}

// ---- which server, and with which token

/** Whether the files of this run come from someone who may write to the repository. */
function isTrusted() {
  if (["push", "schedule", "workflow_dispatch", "merge_group"].includes(env.GITHUB_EVENT_NAME)) return true;
  if (env.GITHUB_EVENT_NAME !== "pull_request") return false;
  const { pull_request: proposal, repository } = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, "utf8"));
  return Number.isInteger(repository?.id) && proposal?.head?.repo?.id === repository.id;
}

/** Null without a server. */
function readContext() {
  const [server, token] = ["SERVER", "TOKEN"].map((name) => (env[`INPUT_${name}`] ?? "").trim());
  token.split(/\s+/).filter(Boolean).forEach((part) => process.stdout.write(`::add-mask::${escaped(part)}\n`));
  if (!server && token) throw new Problem("usage", line`The input server is empty. Write the address of the server that the token belongs to.`);
  if (!server) return null;
  const isUsed = token !== "" && isTrusted();
  if (token && !isUsed) annotate("warning", line`The token is not used, because the files of this run can come from a fork. Only public items are compared.`);
  // Below a file there is no folder, so a login or an answer that this machine keeps never counts
  const nowhere = join(import.meta.filename, "none");
  return {
    ui: { ask: async () => null, tell: say },
    settings: new Settings({
      ...env, HOME: nowhere, USERPROFILE: nowhere, APPDATA: nowhere, XDG_CONFIG_HOME: nowhere,
      LYNXPROMPT_CONFIG_DIR: nowhere, LYNXPROMPT_API_URL: server, LYNXPROMPT_TOKEN: isUsed ? token : "",
    }),
    userAgent: "lynxprompt-action/2",
  };
}

// ---- the check

const fileOf = (kind, target) => (kind === "skill" ? `${target}/SKILL.md` : target);

/** True when no file is broken. An edited one is not. */
function checkFiles() {
  const places = check({ cwd: process.cwd() });
  if (!places.length) throw new Problem("nothing", line`There are no files of agents here. Does the job check out the repository before this step?`);
  for (const { target, kind, problems, changes, notes } of places) {
    say(line`${target} (${kind})`);
    notes.forEach(say);
    problems.forEach((problem) => annotate("error", problem, fileOf(kind, target)));
    if (changes) annotate("notice", changes.note, fileOf(kind, target));
  }
  say(line`${count(places.length, "place")} checked.`);
  return places.every(({ problems }) => !problems.length);
}

const OTHER = {
  newer: ({ version, currentVersion }) => line`The server has version ${currentVersion}, and this is version ${version}. Run \`lynxp pull\` and commit the result.`,
  older: ({ version, currentVersion }) => line`The server has only version ${currentVersion}, and this is version ${version}. Compare them with \`lynxp diff\`.`,
  gone: () => line`The server does not show this item. It is private and the token does not cover it, or it is deleted.`,
};
/** A server that does not answer is no fault of the files, so it does not stop the job. */
const OUTAGE = ["network", "unavailable", "rate_limited", "internal"];
async function compare(context) {
  let found;
  try {
    found = await status(context, { cwd: process.cwd() });
  } catch (error) {
    // The client names the variable in which it got the token. Here a person gives it as an input
    if (error instanceof Problem && error.code === "invalid_credential") throw new Problem(error.code, line`The server does not accept the token. It is mistyped, has expired, or was revoked. Make a new one in the settings of your account there, and save it as the secret that the input token uses.`);
    if (!(error instanceof Problem) || !OUTAGE.includes(error.code)) throw error;
    return annotate("warning", line`Nothing was compared. ${error.line}`);
  }
  const { items, old, server } = found;
  for (const item of items) {
    if (item.server !== "same") annotate("notice", OTHER[item.server](item), fileOf(item.kind, item.targets[0]));
    item.notes.forEach(say);
  }
  old.forEach(({ file, note }) => annotate("notice", note, file));
  say(line`${count(items.length, "linked item")} compared with ${server}.`);
}

try {
  const context = readContext();
  if (!checkFiles()) process.exitCode = 1;
  if (context) await compare(context);
} catch (error) {
  annotate("error", error instanceof Problem ? error.line : line`The action failed in a way that it did not expect: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
writeSummary();
