/**
 * The rules for a blueprint's repository path: where in a repository its file
 * may be written, and which of those places hold instructions. Nobody is there
 * to answer a question in a workflow, so generate goes by the location alone.
 *
 * cleanRepositoryPath and isProtectedPath follow LynxPrompt's
 * packages/shared/src/repository-path.ts (change both), and refuse more: here a
 * path is never trimmed, and no part of it may end in a dot or a space.
 */

// C0 and C1 controls, line separators, and the characters that reorder text
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

/**
 * The path with "/" separators and "." and ".." segments resolved, or null when
 * it does not name a file a blueprint may be written to: an absolute path, a
 * drive letter, a ".." that leaves the repository, a segment that ends in a dot
 * or a space, control characters, or a protected path.
 */
export function cleanRepositoryPath(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const path = input.replace(/\\/g, '/');
  if (CONTROL_CHARACTERS.test(path) || path.startsWith('/') || /^[a-z]:/i.test(path)) return null;
  const segments: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (segments.pop() === undefined) return null;
    } else if (/[. ]$/.test(segment) || segmentName(segment) === '') {
      return null; // Windows reads "a. " as "a", and "..:x" as ".."
    } else {
      segments.push(segment);
    }
  }
  if (segments.length === 0) return null;
  const clean = segments.join('/');
  // Again, now that the segments in front of a drive letter are gone ("a/../C:/x")
  if (/^[a-z]:/i.test(clean)) return null;
  return isProtectedPath(clean) ? null : clean;
}

/**
 * A path segment as the file system may read it: some ignore case, invisible
 * characters, trailing dots and spaces, or a ":stream" suffix.
 */
function segmentName(segment: string): string {
  return segment
    .normalize('NFKC')
    .replace(/\p{Cf}/gu, '')
    .toUpperCase()
    .toLowerCase()
    .split(':')[0]
    .replace(/[. ]+$/, '');
}

/** Whether a path is inside a .git folder or .github/workflows, at any depth. */
export function isProtectedPath(path: string): boolean {
  const names = path.split(/[\\/]/).map(segmentName);
  // "git~1" is the short name Windows gives ".git"
  return names.some(
    (name, i) =>
      /^(\.git|git~\d+)$/.test(name) ||
      (/^(\.github|github~\d+)$/.test(name) && /^(workflows|workfl~\d+)$/.test(names[i + 1] ?? '')),
  );
}

// The locations below are those of LynxPrompt's packages/shared/src/platforms.ts
// and agent-assets.ts, in lower case. A project can hold them in any folder.

/** Instruction files, in any folder that is not a tool's own (".claude/..."). */
const INSTRUCTION_FILES = new Set([
  'agents.md', 'claude.md', 'gemini.md', 'qwen.md', 'warp.md', 'crush.md', 'aider.md',
  '.cursorrules', '.windsurfrules', '.clinerules', '.rules', '.goosehints',
  'llms.txt', 'llms-full.txt',
]);

/** Instruction files inside a tool's folder. */
const TOOL_INSTRUCTION_FILES = new Set([
  '.claude/claude.md', '.github/copilot-instructions.md', '.junie/agents.md',
  '.junie/guidelines.md', '.openhands/microagents/repo.md',
]);

/** Folders whose every .md and .mdc file is a rule. */
const RULE_FOLDERS = [
  '.agents/rules', '.augment/rules', '.claude/rules', '.cline/rules', '.clinerules',
  '.cursor/rules', '.devin/rules', '.firebender/rules', '.github/instructions', '.grok/rules',
  '.junie/rules', '.kilocode/rules', '.kiro/steering', '.roo/rules', '.tabnine/guidelines',
  '.trae/rules', '.windsurf/rules',
];

/** Folders of commands (or prompts, or workflows) and their extension. */
const COMMAND_FOLDERS: [string, string][] = [
  ['.augment/commands', '.md'], ['.claude/commands', '.md'], ['.clinerules/workflows', '.md'],
  ['.crush/commands', '.md'], ['.cursor/commands', '.md'], ['.devin/workflows', '.md'],
  ['.factory/commands', '.md'], ['.firebender/commands', '.mdc'], ['.gemini/commands', '.toml'],
  ['.github/prompts', '.prompt.md'], ['.junie/commands', '.md'], ['.kilo/commands', '.md'],
  ['.kiro/prompts', '.md'], ['.opencode/commands', '.md'], ['.pi/prompts', '.md'],
  ['.qwen/commands', '.md'], ['.roo/commands', '.md'], ['.trae/commands', '.md'],
];

/** Folders of agents, one file each, and their extension. */
const AGENT_FOLDERS: [string, string][] = [
  ['.agents/agents', '.md'], ['.augment/agents', '.md'], ['.claude/agents', '.md'],
  ['.cline/agents', '.md'], ['.codex/agents', '.toml'], ['.cursor/agents', '.md'],
  ['.devin/agents', '.md'], ['.factory/droids', '.md'], ['.gemini/agents', '.md'],
  ['.github/agents', '.agent.md'], ['.junie/agents', '.md'], ['.kilo/agents', '.md'],
  ['.kiro/agents', '.json'], ['.kiro/agents', '.md'], ['.opencode/agents', '.md'],
  ['.qwen/agents', '.md'], ['.trae/agents', '.md'],
];

/** Every tool folder above, and others that hold settings or scripts. */
const TOOL_FOLDERS = new Set([
  ...[
    ...TOOL_INSTRUCTION_FILES, ...RULE_FOLDERS,
    ...COMMAND_FOLDERS.map(([folder]) => folder), ...AGENT_FOLDERS.map(([folder]) => folder),
  ].map((location) => location.split('/')[0]),
  '.aider', '.amazonq', '.codeium', '.continue', '.copilot', '.githooks', '.goose', '.husky', '.idea',
  '.idx', '.kilo', '.mcp', '.vibe', '.vscode', '.zed',
]);

/** Folder names tools load files from that run or start something. */
const COMMAND_FOLDER_NAME = /^(agents?|commands?|droids?|hooks?|modes?|plugins?|prompts?|scripts?|skills?|workflows?)$/;

/** A skill: "<tool folder>/skills/<name>/SKILL.md". */
const SKILL_FILE = /^\.[\w-]+\/(agent\/)?skills\/[^/]+\/skill\.md$/;

/** Folders in .clinerules, which is itself a rules folder, that hold something else. */
const CLINE_FOLDERS = new Set(['workflows', 'skills', 'hooks', 'agents', 'commands', 'prompts']);

/**
 * What a blueprint file at a clean path is: instructions, a command (which here
 * covers skills and agents too), or null for any other file.
 */
export function fileKind(path: string): 'instructions' | 'command' | null {
  const segments = path.toLowerCase().split('/');
  const names = path.split('/').map(segmentName);
  const isInstructionFile = INSTRUCTION_FILES.has(segments[segments.length - 1]);
  const folders = names.slice(0, -1);
  const hidden = folders.findIndex((name) => name.startsWith('.'));
  if (hidden < 0) return isInstructionFile ? 'instructions' : null;
  // The part from the tool's own folder on ("apps/web/.cursor/rules/a.mdc")
  const tool = folders.findIndex((name) => TOOL_FOLDERS.has(name));
  if (tool < 0 && isInstructionFile && !folders.slice(hidden).some((name) => COMMAND_FOLDER_NAME.test(name))) {
    return 'instructions'; // An ordinary hidden folder (".devcontainer/AGENTS.md")
  }
  const at = tool < 0 ? hidden : tool;
  // One tool's folder inside another's is not a location any table lists
  if (names.slice(at + 1, -1).some((name) => name.startsWith('.'))) return null;
  const inTool = segments.slice(at).join('/');
  if (TOOL_INSTRUCTION_FILES.has(inTool)) return 'instructions';
  const isIn = ([folder, extension]: [string, string]) =>
    inTool.startsWith(`${folder}/`) && inTool.endsWith(extension) && !inTool.endsWith(`/${extension}`);
  if (COMMAND_FOLDERS.some(isIn) || AGENT_FOLDERS.some(isIn) || SKILL_FILE.test(inTool)) return 'command';
  if (RULE_FOLDERS.some((folder) => isIn([folder, '.md']) || isIn([folder, '.mdc']))) {
    return names[at] === '.clinerules' && CLINE_FOLDERS.has(names[at + 1]) ? null : 'instructions';
  }
  return null;
}
