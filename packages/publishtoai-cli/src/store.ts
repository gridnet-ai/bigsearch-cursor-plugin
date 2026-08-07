import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import chalk from 'chalk';
import ora from 'ora';
import { ensureAuthenticated } from './login.js';
import { createStoreUploadSession, getStoreHostedStatus, putStoreBuild } from './api.js';
import { die, hint } from './output.js';

const execFileAsync = promisify(execFile);

const REQUIRED_MARKERS = [
  { kind: 'html', names: ['index.html', 'app.html', 'play.html', 'game.html'] },
  { kind: 'manifest', names: ['manifest.webmanifest', 'manifest.json', 'site.webmanifest'] },
  { kind: 'aiwa', names: ['aiwa-build.json'] },
  { kind: 'sw', names: ['aisw-sw.js', 'sw.js', 'service-worker.js'] },
] as const;

export type StorePublishOptions = {
  dir?: string;
  slug?: string;
  title?: string;
  version?: string;
  backendOrigin?: string;
  blurb?: string;
  pollMs?: number;
  timeoutMs?: number;
};

function walkFiles(root: string, base = root): string[] {
  const out: string[] = [];
  for (const name of fs.readdirSync(root)) {
    if (name === '.' || name === '..' || name === 'node_modules' || name === '.git') continue;
    const full = path.join(root, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) out.push(...walkFiles(full, base));
    else out.push(path.relative(base, full).replace(/\\/g, '/'));
  }
  return out;
}

function findMarker(files: string[], names: readonly string[]): string | null {
  const lower = new Map(files.map((f) => [f.toLowerCase(), f]));
  for (const n of names) {
    if (lower.has(n.toLowerCase())) return lower.get(n.toLowerCase())!;
    const nested = files.find((f) => f.toLowerCase().endsWith(`/${n.toLowerCase()}`));
    if (nested) return nested;
  }
  return null;
}

export function resolveStoreBuildDir(preferred?: string): string {
  const candidates = [
    preferred,
    'dist',
    'build',
    'www',
    'out',
    path.join('client', 'dist'),
    '.',
  ].filter(Boolean) as string[];

  for (const c of candidates) {
    const abs = path.resolve(process.cwd(), c);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) continue;
    const files = walkFiles(abs);
    const hasHtml = findMarker(files, REQUIRED_MARKERS[0].names);
    const hasAiwa = findMarker(files, REQUIRED_MARKERS[2].names);
    if (hasHtml && hasAiwa) return abs;
  }
  die(
    'Could not find a Store-ready build (need HTML + aiwa-build.json). Pass --dir <folder> after building your AI Web App client.',
  );
}

export function validateStoreBuildDir(dir: string): { files: string[]; missing: string[] } {
  const files = walkFiles(dir);
  const missing: string[] = [];
  for (const marker of REQUIRED_MARKERS) {
    if (!findMarker(files, marker.names)) missing.push(marker.kind);
  }
  return { files, missing };
}

function readAiwaMeta(dir: string): { protocol?: string; name?: string; slug?: string } {
  for (const name of ['aiwa-build.json', path.join('www', 'aiwa-build.json')]) {
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) continue;
    try {
      return JSON.parse(fs.readFileSync(p, 'utf8')) as {
        protocol?: string;
        name?: string;
        slug?: string;
      };
    } catch {
      return {};
    }
  }
  return {};
}

function readManifestName(dir: string): string | undefined {
  for (const name of ['manifest.webmanifest', 'manifest.json', 'site.webmanifest']) {
    const p = path.join(dir, name);
    if (!fs.existsSync(p)) continue;
    try {
      const m = JSON.parse(fs.readFileSync(p, 'utf8')) as { name?: string; short_name?: string };
      return m.name || m.short_name;
    } catch {
      /* ignore */
    }
  }
  return undefined;
}

/** Package build dir for the Store pipeline (internal plumbing — never a user step). */
async function packageBuildDir(dir: string): Promise<{ zipPath: string; cleanup: () => void }> {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'publishtoai-store-'));
  const zipPath = path.join(tmpRoot, 'bundle.zip');

  if (process.platform === 'win32') {
    const ps = `
$ErrorActionPreference = 'Stop'
Compress-Archive -Path (Join-Path '${dir.replace(/'/g, "''")}' '*') -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force
`;
    await execFileAsync('powershell.exe', ['-NoProfile', '-Command', ps], { windowsHide: true });
  } else {
    await execFileAsync('zip', ['-r', '-q', zipPath, '.'], { cwd: dir });
  }

  if (!fs.existsSync(zipPath)) {
    die('Failed to package the AI Web App build for Store upload.');
  }
  return {
    zipPath,
    cleanup: () => {
      try {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    },
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function normalizeSlug(raw?: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 ** 2).toFixed(1)} MB`;
}

export async function runStorePublish(opts: StorePublishOptions = {}): Promise<void> {
  const apiKey = await ensureAuthenticated();
  const dir = resolveStoreBuildDir(opts.dir);
  const { missing } = validateStoreBuildDir(dir);
  if (missing.length > 0) {
    console.log(chalk.red('✗ Store build is missing required pieces:'));
    for (const m of missing) {
      if (m === 'html') hint('  - Entry HTML (index.html)');
      if (m === 'manifest') hint('  - Web app manifest (manifest.webmanifest)');
      if (m === 'aiwa') hint('  - aiwa-build.json (AIWA protocol)');
      if (m === 'sw') hint('  - Service worker (aisw-sw.js or sw.js)');
    }
    process.exit(1);
  }

  const aiwa = readAiwaMeta(dir);
  const slug =
    normalizeSlug(opts.slug) ||
    normalizeSlug(aiwa.slug) ||
    normalizeSlug(path.basename(process.cwd()));
  const title =
    (opts.title || '').trim() ||
    (aiwa.name || '').trim() ||
    readManifestName(dir) ||
    slug;
  const version = (opts.version || '').trim() || `v${Date.now()}`;

  if (!slug) die('Provide --slug <kebab-case-slug>');

  console.log(chalk.bold('Publish app to Store'));
  hint(`  build:   ${dir}`);
  hint(`  slug:    ${slug}`);
  hint(`  title:   ${title}`);
  hint(`  version: ${version}`);
  if (opts.backendOrigin) hint(`  backend: ${opts.backendOrigin}`);
  console.log('');

  const sessionSpinner = ora('Connecting to Store upload…').start();
  const session = await createStoreUploadSession(
    {
      slug,
      title,
      version,
      backendOrigin: opts.backendOrigin,
      blurb: opts.blurb || title,
    },
    apiKey,
  );
  if (!session.ok || !session.uploadUrl) {
    sessionSpinner.fail(session.error || 'Upload session failed');
    die(session.hint || session.error || 'Could not start Store publish');
  }
  sessionSpinner.succeed('Upload session ready');

  const packSpinner = ora('Packaging AI Web App client…').start();
  const { zipPath, cleanup } = await packageBuildDir(dir);
  packSpinner.succeed('Client packaged');

  try {
    const bytes = fs.readFileSync(zipPath);
    const putSpinner = ora(`Pushing build (${formatBytes(bytes.length)})…`).start();
    const put = await putStoreBuild(session.uploadUrl, bytes);
    if (!put.ok) {
      putSpinner.fail(`Upload failed HTTP ${put.status}`);
      die(put.error || 'Store upload failed');
    }
    putSpinner.succeed('Build pushed — verifying + provisioning AI Web Hosting');

    const pollMs = opts.pollMs ?? 2500;
    const timeoutMs = opts.timeoutMs ?? 5 * 60 * 1000;
    const started = Date.now();
    const wait = ora('Waiting for Store verify + hosting…').start();

    while (Date.now() - started < timeoutMs) {
      const st = await getStoreHostedStatus(slug, apiKey);
      if (st.ready) {
        wait.succeed('Live on AI Web Hosting');
        console.log('');
        console.log(chalk.green(`✓ ${title}`));
        hint(`  store:     ${st.storeUrl || session.storeUrl}`);
        if (st.hostedUrl) hint(`  hosted:    ${st.hostedUrl}`);
        hint('  note:      Store publish does not create an IRL page');
        return;
      }
      if (st.provisionStatus === 'failed' || st.checkStatus === 'failed') {
        wait.fail('Store verify / provision failed');
        if (st.checkReport) console.log(chalk.red(st.checkReport));
        if (st.provisionError) console.log(chalk.red(st.provisionError));
        process.exit(1);
      }
      wait.text = `Waiting… (${st.provisionStatus || 'pending'} / ${st.checkStatus || 'pending'})`;
      await sleep(pollMs);
    }
    wait.fail('Timed out waiting for Store hosting');
    hint(`  Poll later: publishtoai store status --slug ${slug}`);
    process.exit(1);
  } finally {
    cleanup();
  }
}

export async function runStoreStatus(slugRaw: string): Promise<void> {
  const apiKey = await ensureAuthenticated();
  const slug = normalizeSlug(slugRaw);
  if (!slug) die('Provide --slug <slug>');
  const spinner = ora(`Store status for ${slug}…`).start();
  const st = await getStoreHostedStatus(slug, apiKey);
  spinner.stop();
  if (st.error === 'not_found') die(`Not found: ${slug}`);
  if (st.error) die(st.error);
  console.log(chalk.bold(slug));
  hint(`  provision: ${st.provisionStatus}`);
  hint(`  check:     ${st.checkStatus}`);
  if (st.hostedUrl) hint(`  hosted:    ${st.hostedUrl}`);
  if (st.storeUrl) hint(`  store:     ${st.storeUrl}`);
  hint(`  ready:     ${String(Boolean(st.ready))}`);
}
