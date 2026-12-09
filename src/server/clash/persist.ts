import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { vergeDir } from '../config.ts';

export interface PersistResult {
  ok: true;
  file: string;
  backup: string;
  group: string;
  node: string;
}

/**
 * 把某个分组的当前选择写进 Clash Verge 的 profiles.yaml。
 *
 * 为什么必须写这里：只通过 API 切换是临时的，Verge 重启会回退到 selected 记录的值。
 * 写之前先备份，写完重新解析校验，任何异常都回滚。
 */
export function persistSelection(group: string, node: string): PersistResult {
  const dir = vergeDir();
  const file = path.join(dir, 'profiles.yaml');
  if (!fs.existsSync(file)) throw new Error(`找不到 ${file}`);

  const original = fs.readFileSync(file, 'utf8');
  const next = editSelection(original, group, node);

  // 写前校验：新内容必须能解析且分组已生效
  const check = YAML.parse(next) as {
    current?: string;
    items?: { uid?: string; selected?: { name?: string; now?: string }[] }[];
  };
  const checkProfile = check.items?.find((item) => item.uid === check.current);
  const checkEntry = checkProfile?.selected?.find((item) => item.name === group);
  if (checkEntry?.now !== node) throw new Error('写入校验失败，未修改文件');

  const stamp = new Date()
    .toISOString()
    .replace(/[-:T]/g, '')
    .slice(0, 14);
  const backup = path.join(dir, `profiles.yaml.bak-purity-${stamp}`);
  fs.copyFileSync(file, backup);

  try {
    fs.writeFileSync(file, next, 'utf8');
  } catch (err) {
    fs.copyFileSync(backup, file);
    throw err;
  }

  return { ok: true, file, backup, group, node };
}

/**
 * 只改目标行的文本，避免整份 YAML 重新序列化。
 * Verge 的 profiles.yaml 用的是「顶格序列」风格，YAML.stringify 会改成缩进风格，
 * 虽然语义等价，但会让 diff 噪声很大，也更容易在 Verge 自己的读写里出意外。
 */
function editSelection(text: string, group: string, node: string): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);

  const currentIdx = lines.findIndex((line) => /^current:\s*\S/.test(line));
  if (currentIdx === -1) throw new Error('profiles.yaml 缺少 current');
  const currentUid = lines[currentIdx].replace(/^current:\s*/, '').trim();

  // 定位当前订阅项（顶格 `- uid:` 或缩进 `- uid:`）
  const itemIdx = lines.findIndex((line) =>
    new RegExp(`^\\s*-\\s*uid:\\s*${escapeRegExp(currentUid)}\\s*$`).test(line),
  );
  if (itemIdx === -1) throw new Error(`找不到订阅项 ${currentUid}`);

  const itemIndent = (lines[itemIdx].match(/^\s*/) ?? [''])[0].length;
  const selectedIdx = findKey(lines, itemIdx + 1, itemIndent, 'selected');

  const quote = (value: string) => JSON.stringify(value);

  if (selectedIdx === -1) {
    // 没有 selected 段：在订阅项内追加
    let end = itemIdx + 1;
    while (end < lines.length) {
      const line = lines[end];
      if (line.trim() && (line.match(/^\s*/) ?? [''])[0].length <= itemIndent) break;
      end += 1;
    }
    lines.splice(
      end,
      0,
      `${' '.repeat(itemIndent + 2)}selected:`,
      `${' '.repeat(itemIndent + 2)}- name: ${quote(group)}`,
      `${' '.repeat(itemIndent + 4)}now: ${quote(node)}`,
    );
    return lines.join(eol);
  }

  const selectedIndent = (lines[selectedIdx].match(/^\s*/) ?? [''])[0].length;
  const entryIdx = findSelectedEntry(lines, selectedIdx + 1, selectedIndent, group);

  if (entryIdx === -1) {
    // selected 存在但没这个分组：插到 selected 段末尾
    const end = selectedBlockEnd(lines, selectedIdx + 1, selectedIndent);
    lines.splice(
      end,
      0,
      `${' '.repeat(selectedIndent)}- name: ${quote(group)}`,
      `${' '.repeat(selectedIndent + 2)}now: ${quote(node)}`,
    );
    return lines.join(eol);
  }

  const entryIndent = (lines[entryIdx].match(/^\s*/) ?? [''])[0].length;
  const nowIdx = findKey(lines, entryIdx + 1, entryIndent, 'now');
  if (nowIdx === -1) {
    lines.splice(entryIdx + 1, 0, `${' '.repeat(entryIndent + 2)}now: ${quote(node)}`);
  } else {
    lines[nowIdx] = `${' '.repeat(entryIndent + 2)}now: ${quote(node)}`;
  }
  return lines.join(eol);
}

function findKey(lines: string[], from: number, parentIndent: number, key: string): number {
  for (let i = from; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    const indent = (line.match(/^\s*/) ?? [''])[0].length;
    if (indent <= parentIndent) return -1;
    if (new RegExp(`^\\s*${key}:(\\s|$)`).test(line)) return i;
  }
  return -1;
}

function findSelectedEntry(
  lines: string[],
  from: number,
  seqIndent: number,
  group: string,
): number {
  for (let i = from; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    const indent = (line.match(/^\s*/) ?? [''])[0].length;
    if (indent < seqIndent) return -1;
    if (indent === seqIndent && !/^\s*-/.test(line)) return -1;
    if (indent > seqIndent) continue;
    const match = /^\s*-\s*name:\s*(.+?)\s*$/.exec(line);
    if (match && unquote(match[1]) === group) return i;
  }
  return -1;
}

/**
 * 序列项可以和键同缩进（YAML 允许），所以判断结束要看「缩进更小」
 * 或者「同缩进但不是列表项」。
 */
function selectedBlockEnd(lines: string[], from: number, seqIndent: number): number {
  for (let i = from; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    const indent = (line.match(/^\s*/) ?? [''])[0].length;
    if (indent < seqIndent) return i;
    if (indent === seqIndent && !/^\s*-/.test(line)) return i;
  }
  return lines.length;
}

function unquote(value: string): string {
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
