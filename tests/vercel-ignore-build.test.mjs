import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decideVercelIgnoreBuild, isDeployRelevantPath } from '../scripts/vercel-ignore-build.mjs';

const scriptPath = fileURLToPath(new URL('../scripts/vercel-ignore-build.mjs', import.meta.url));

describe('Vercel production build skip contract', () => {
  test('locks ignoreCommand and keeps the script present', () => {
    const config = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
    assert.equal(config.ignoreCommand, 'node scripts/vercel-ignore-build.mjs');
    assert.deepEqual(config.git?.deploymentEnabled, {
      main: true,
      'wip/**': false,
      'scratch/**': false,
    });
    assert.equal(config.github?.autoJobCancelation, true);
    assert.equal(config.builds, undefined);
    assert.equal(config.routes, undefined);
    assert.ok(fs.existsSync(scriptPath));
  });

  test('classifies only known non-deploy paths as skippable', () => {
    for (const filePath of ['docs/dev/README.md', 'tests/taskboard-core.test.cjs', '.github/workflows/checks.yml', 'README.md', 'AGENTS.md', 'LICENSE', 'SECURITY.md']) {
      assert.equal(isDeployRelevantPath(filePath), false, filePath);
    }
    for (const filePath of ['src/pages/index.astro', 'public/app.js', 'api/chat.js', 'scripts/finalize-build.cjs', 'astro.config.mjs', 'package.json', 'package-lock.json', 'vercel.json']) {
      assert.equal(isDeployRelevantPath(filePath), true, filePath);
    }
  });

  test('skips production only for non-deploy changes and fails open for site changes or unknown states', () => {
    const fixture = fs.mkdtempSync(join(tmpdir(), 'vercel-ignore-build-'));
    const repo = join(fixture, 'repo');
    const cleanEnv = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_') && !key.startsWith('VERCEL_')),
    );
    cleanEnv.GIT_CONFIG_NOSYSTEM = '1';
    cleanEnv.GIT_CONFIG_GLOBAL = join(fixture, 'empty.gitconfig');
    const git = (...args) => execFileSync('git', ['-C', repo, ...args], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: cleanEnv,
    }).trim();
    const run = (cwd, env) => spawnSync(process.execPath, [scriptPath], {
      cwd, encoding: 'utf8', env: { ...cleanEnv, ...env },
    });
    try {
      fs.mkdirSync(repo);
      fs.writeFileSync(cleanEnv.GIT_CONFIG_GLOBAL, '');
      git('init', '-q', '-b', 'main');
      git('config', 'user.name', 'Fixture');
      git('config', 'user.email', 'fixture@example.invalid');
      fs.writeFileSync(join(repo, 'README.md'), 'base\n');
      git('add', '.'); git('commit', '-qm', 'base');
      const base = git('rev-parse', 'HEAD');

      fs.mkdirSync(join(repo, 'docs'));
      fs.writeFileSync(join(repo, 'docs/note.md'), 'docs\n');
      git('add', '.'); git('commit', '-qm', 'docs only');
      const docsOnly = git('rev-parse', 'HEAD');

      fs.mkdirSync(join(repo, 'src'));
      fs.writeFileSync(join(repo, 'src/probe.txt'), 'deploy\n');
      git('add', '.'); git('commit', '-qm', 'site change');
      const siteChange = git('rev-parse', 'HEAD');

      fs.writeFileSync(join(repo, 'docs/note.md'), 'docs after site\n');
      git('commit', '-qam', 'docs after site');
      const docsAfterSite = git('rev-parse', 'HEAD');

      const productionEnvs = (previous) => ({ VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main', VERCEL_GIT_PREVIOUS_SHA: previous });

      git('checkout', '--quiet', docsOnly);
      const skipped = run(repo, productionEnvs(base));
      assert.equal(skipped.status, 0, skipped.stdout + skipped.stderr);
      assert.match(skipped.stdout, /SKIP \(exit 0\): non-deploy-changes-only/);

      git('checkout', '--quiet', siteChange);
      const changed = run(repo, productionEnvs(docsOnly));
      assert.equal(changed.status, 1, changed.stdout + changed.stderr);
      assert.match(changed.stdout, /BUILD \(exit 1\): deploy-relevant-changes/);

      git('checkout', '--quiet', docsAfterSite);
      const cumulative = run(repo, productionEnvs(docsOnly));
      assert.equal(cumulative.status, 1, cumulative.stdout + cumulative.stderr);

      const preview = run(repo, { VERCEL_ENV: 'preview', VERCEL_GIT_COMMIT_REF: 'main', VERCEL_GIT_PREVIOUS_SHA: docsOnly });
      assert.equal(preview.status, 1, preview.stdout + preview.stderr);
      assert.match(preview.stdout, /BUILD \(exit 1\): non-production-env/);

      const nonMain = run(repo, { VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'feature', VERCEL_GIT_PREVIOUS_SHA: docsOnly });
      assert.equal(nonMain.status, 1, nonMain.stdout + nonMain.stderr);
      assert.match(nonMain.stdout, /BUILD \(exit 1\): non-main-ref/);

      const missingBase = run(repo, { VERCEL_ENV: 'production', VERCEL_GIT_COMMIT_REF: 'main' });
      assert.equal(missingBase.status, 1, missingBase.stdout + missingBase.stderr);
      assert.match(missingBase.stdout, /BUILD \(exit 1\): missing-previous-sha/);

      const sameCommit = run(repo, productionEnvs(docsAfterSite));
      assert.equal(sameCommit.status, 1, sameCommit.stdout + sameCommit.stderr);
      assert.match(sameCommit.stdout, /BUILD \(exit 1\): same-commit-redeploy/);

      const shallow = join(fixture, 'shallow');
      execFileSync('git', ['clone', '--quiet', '--depth=1', pathToFileURL(repo).href, shallow], { env: cleanEnv });
      const shallowRun = run(shallow, productionEnvs(base));
      assert.equal(shallowRun.status, 1, shallowRun.stdout + shallowRun.stderr);
      assert.match(shallowRun.stdout, /BUILD \(exit 1\): previous-sha-unavailable-shallow-or-rewritten/);

      git('checkout', '--quiet', siteChange);
      const link = join(fixture, 'vercel-ignore-build-link.mjs');
      fs.symlinkSync(scriptPath, link);
      const symlinkRun = spawnSync(process.execPath, [link], {
        cwd: repo, encoding: 'utf8', env: { ...cleanEnv, ...productionEnvs(docsOnly) },
      });
      assert.equal(symlinkRun.status, 1, symlinkRun.stdout + symlinkRun.stderr);
      assert.match(symlinkRun.stdout, /BUILD \(exit 1\): deploy-relevant-changes/);

      const decision = decideVercelIgnoreBuild({ cwd: repo, env: { ...cleanEnv, ...productionEnvs(docsOnly) } });
      assert.equal(decision.skip, false);
      assert.equal(decision.exitCode, 1);
    } finally {
      fs.rmSync(fixture, { recursive: true, force: true });
    }
  });
});
