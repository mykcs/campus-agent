#!/usr/bin/env node
/**
 * Vercel Ignored Build Step for mykcs/campus-agent.
 *
 * Vercel exit-code contract:
 *   0 => skip build (deployment marked CANCELED; still counts toward daily deployment quota)
 *   1 => proceed with build
 *
 * Policy:
 *   - Preview/Development and non-main refs NEVER skip (exit 1).
 *   - Production on `main` skips ONLY when every changed path since
 *     VERCEL_GIT_PREVIOUS_SHA is a known non-deploy path (docs/governance).
 *   - Any missing/invalid base, same-commit redeploy, non-ancestor base,
 *     shallow-clone gap, git error or unexpected state fails OPEN (exit 1).
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NON_DEPLOY_PREFIXES = ['docs/', 'tests/', '.github/'];
const NON_DEPLOY_FILES = new Set(['AGENTS.md', 'README.md', 'LICENSE', 'SECURITY.md']);
const SHA_RE = /^[0-9a-f]{40}$/i;

export function isDeployRelevantPath(filePath) {
  return !(
    NON_DEPLOY_FILES.has(filePath) ||
    NON_DEPLOY_PREFIXES.some((prefix) => filePath.startsWith(prefix))
  );
}

export function shouldBuildForFiles(filePaths) {
  return filePaths.some(isDeployRelevantPath);
}

function runGit(repoRoot, args) {
  return execFileSync('git', args, {
    cwd: repoRoot,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function build(reason, detail) {
  return { skip: false, exitCode: 1, reason, detail };
}

function skip(reason, detail) {
  return { skip: true, exitCode: 0, reason, detail };
}

export function decideVercelIgnoreBuild({ env = process.env, cwd = process.cwd() } = {}) {
  const vercelEnv = (env.VERCEL_ENV || '').trim();
  if (vercelEnv !== 'production') {
    return build('non-production-env', `VERCEL_ENV=${vercelEnv || '(unset)'}`);
  }

  const commitRef = (env.VERCEL_GIT_COMMIT_REF || '').trim();
  if (commitRef && commitRef !== 'main') {
    return build('non-main-ref', `VERCEL_GIT_COMMIT_REF=${commitRef}`);
  }

  const baseSha = (env.VERCEL_GIT_PREVIOUS_SHA || '').trim();
  if (!SHA_RE.test(baseSha)) {
    return build('missing-previous-sha', `VERCEL_GIT_PREVIOUS_SHA=${baseSha || '(empty)'}`);
  }

  let repoRoot;
  try {
    repoRoot = runGit(cwd, ['rev-parse', '--show-toplevel']);
  } catch (error) {
    return build('git-root-unavailable', error.message);
  }

  let headSha;
  try {
    headSha = runGit(repoRoot, ['rev-parse', '--verify', 'HEAD^{commit}']);
  } catch (error) {
    return build('head-unavailable', error.message);
  }

  if (baseSha.toLowerCase() === headSha.toLowerCase()) {
    return build('same-commit-redeploy', `base=${baseSha.slice(0, 7)} head=${headSha.slice(0, 7)}`);
  }

  try {
    const resolvedBase = runGit(repoRoot, ['rev-parse', '--verify', `${baseSha}^{commit}`]);
    if (resolvedBase.toLowerCase() !== baseSha.toLowerCase()) {
      return build('previous-sha-mismatch', `expected=${baseSha.slice(0, 7)} got=${resolvedBase.slice(0, 7)}`);
    }
  } catch {
    return build('previous-sha-unavailable-shallow-or-rewritten', `base=${baseSha.slice(0, 7)}`);
  }

  try {
    runGit(repoRoot, ['merge-base', '--is-ancestor', baseSha, headSha]);
  } catch {
    return build('previous-sha-not-ancestor', `base=${baseSha.slice(0, 7)} head=${headSha.slice(0, 7)}`);
  }

  let changedFiles;
  try {
    changedFiles = runGit(repoRoot, ['diff', '--no-renames', '--name-only', '-z', baseSha, headSha])
      .split('\0')
      .filter(Boolean);
  } catch (error) {
    return build('git-diff-failed', error.message);
  }

  if (changedFiles.length === 0) {
    return skip('no-path-changes', `${baseSha.slice(0, 7)}..${headSha.slice(0, 7)}`);
  }

  const deployRelevant = changedFiles.filter(isDeployRelevantPath);
  if (deployRelevant.length > 0) {
    return build('deploy-relevant-changes', deployRelevant.slice(0, 10).join(', '));
  }

  return skip('non-deploy-changes-only', `${changedFiles.length} path(s): ${changedFiles.slice(0, 10).join(', ')}`);
}

function isDirectExecution() {
  const invokedPath = process.argv[1];
  if (!invokedPath) return false;
  const modulePath = fileURLToPath(import.meta.url);
  try {
    // Normalize symlinked/alias paths so CLI execution is never mistaken for
    // an import and allowed to exit 0 without evaluating the guard.
    return fs.realpathSync(modulePath) === fs.realpathSync(path.resolve(invokedPath));
  } catch {
    return modulePath === path.resolve(invokedPath);
  }
}

if (isDirectExecution()) {
  try {
    const decision = decideVercelIgnoreBuild();
    console.log(
      `[vercel-ignore-build] ${decision.skip ? 'SKIP' : 'BUILD'} (exit ${decision.exitCode}): ${decision.reason} (${decision.detail})`,
    );
    process.exit(decision.exitCode);
  } catch (error) {
    console.error(`[vercel-ignore-build] BUILD (exit 1): unexpected-error (${error.message})`);
    process.exit(1);
  }
}
