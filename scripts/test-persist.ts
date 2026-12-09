import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// 必须在 import persist.ts 之前设置，因为 config.ts 在模块加载时就固定了目录。
const sandboxRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'purity-persist-'));
process.env.CLASH_VERGE_DIR = sandboxRoot;

const YAML = (await import('yaml')).default;
const { persistSelection } = await import('../src/server/clash/persist.ts');

const source = path.join(import.meta.dirname, 'fixtures', 'profiles.yaml');

let failures = 0;

function check(name: string, ok: boolean, extra?: unknown) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`, extra ?? '');
  if (!ok) failures += 1;
}

function sandbox(transform?: (text: string) => string): string {
  const dir = fs.mkdtempSync(path.join(sandboxRoot, 'case-'));
  const text = fs.readFileSync(source, 'utf8');
  fs.writeFileSync(path.join(dir, 'profiles.yaml'), transform ? transform(text) : text, 'utf8');
  return dir;
}

function read(dir: string) {
  const text = fs.readFileSync(path.join(dir, 'profiles.yaml'), 'utf8');
  const doc = YAML.parse(text) as {
    current: string;
    items: { uid: string; selected?: { name: string; now: string }[] }[];
  };
  const profile = doc.items.find((item) => item.uid === doc.current)!;
  return { text, profile };
}

// 1. 更新已有分组
{
  const dir = sandbox();
  process.env.CLASH_VERGE_DIR = dir;
  const before = read(dir);
  const result = persistSelection('节点选择', '🇸🇬新加坡高速06|BGP|CTCU');
  const after = read(dir);
  check(
    'update existing group',
    after.profile.selected?.find((i) => i.name === '节点选择')?.now === '🇸🇬新加坡高速06|BGP|CTCU',
  );
  check('selected count unchanged', after.profile.selected?.length === before.profile.selected?.length);
  check('backup created', fs.existsSync(result.backup));
  check('only one line changed', diffLines(before.text, after.text) === 1);
  fs.rmSync(dir, { recursive: true, force: true });
}

// 2. 追加新分组
{
  const dir = sandbox();
  process.env.CLASH_VERGE_DIR = dir;
  const before = read(dir);
  persistSelection('🧪 测试分组', '🇭🇰香港高速04|BGP|CMCU');
  const after = read(dir);
  check(
    'append new group',
    after.profile.selected?.find((i) => i.name === '🧪 测试分组')?.now === '🇭🇰香港高速04|BGP|CMCU',
  );
  check(
    'count incremented',
    after.profile.selected?.length === (before.profile.selected?.length ?? 0) + 1,
  );
  fs.rmSync(dir, { recursive: true, force: true });
}

// 3. 订阅项没有 selected 段
{
  const dir = sandbox((text) =>
    text.replace(/^  selected:\n(?:  - name:.*\n    now:.*\n)+/m, ''),
  );
  process.env.CLASH_VERGE_DIR = dir;
  persistSelection('节点选择', '🇯🇵日本高速01|CTCU|0.5x');
  const after = read(dir);
  check(
    'create selected from scratch',
    after.profile.selected?.find((i) => i.name === '节点选择')?.now === '🇯🇵日本高速01|CTCU|0.5x',
  );
  fs.rmSync(dir, { recursive: true, force: true });
}

// 4. 不存在的 uid 必须报错且不改文件
{
  const dir = sandbox((text) => text.replace(/^current:\s*\S+/m, 'current: does-not-exist'));
  process.env.CLASH_VERGE_DIR = dir;
  const before = fs.readFileSync(path.join(dir, 'profiles.yaml'), 'utf8');
  let threw = false;
  try {
    persistSelection('节点选择', 'x');
  } catch {
    threw = true;
  }
  const after = fs.readFileSync(path.join(dir, 'profiles.yaml'), 'utf8');
  check('unknown uid throws', threw);
  check('file untouched on error', before === after);
  fs.rmSync(dir, { recursive: true, force: true });
}

function diffLines(a: string, b: string): number {
  const left = a.split('\n');
  const right = b.split('\n');
  if (left.length !== right.length) return -1;
  let changed = 0;
  for (let i = 0; i < left.length; i += 1) if (left[i] !== right[i]) changed += 1;
  return changed;
}

fs.rmSync(sandboxRoot, { recursive: true, force: true });
console.log(failures === 0 ? '\nall persist tests passed' : `\n${failures} test(s) failed`);
process.exit(failures === 0 ? 0 : 1);
