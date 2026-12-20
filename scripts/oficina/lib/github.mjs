/**
 * The handful of GitHub REST calls the office needs, with the token Actions
 * gives every job. No SDK: one `fetch` wrapper is easier to audit than a
 * dependency, and everything here is documented REST.
 *
 * Outside Actions (a local dry run) there is no token and `github()` returns
 * null; every caller handles that by doing the local equivalent or nothing.
 */

import { execFileSync } from 'node:child_process';

/** The title the office gives the issue when GitHub will not let it open the PR. */
export const TITULO_SIN_PR = 'Artículo listo: ';

export class GitHubError extends Error {
  constructor(status, message, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

export function github(env = process.env) {
  const token = env.GITHUB_TOKEN;
  const repo = env.GITHUB_REPOSITORY;
  if (!token || !repo) return null;
  const [owner, name] = repo.split('/');
  const api = env.GITHUB_API_URL || 'https://api.github.com';
  const server = env.GITHUB_SERVER_URL || 'https://github.com';

  async function request(method, path, body) {
    const res = await fetch(`${api}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'aicapitalwire-oficina',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    const data = text ? JSON.parse(text) : null;
    if (!res.ok) {
      throw new GitHubError(res.status, `GitHub ${method} ${path}: ${res.status} ${data?.message ?? ''}`, data);
    }
    return data;
  }

  const r = `/repos/${owner}/${name}`;

  return {
    owner,
    name,
    repo,
    webUrl: `${server}/${owner}/${name}`,
    request,

    async ensureLabel(label, color = 'a6ff00', description = '') {
      try {
        await request('GET', `${r}/labels/${encodeURIComponent(label)}`);
      } catch (err) {
        if (err.status !== 404) throw err;
        await request('POST', `${r}/labels`, { name: label, color, description });
      }
    },

    /** Open PRs carrying a label. Paged by hand: `--paginate` style helpers are not needed at this size. */
    async openPullsWithLabel(label) {
      const pulls = await request('GET', `${r}/pulls?state=open&per_page=100`);
      return pulls.filter((p) => p.labels.some((l) => l.name === label));
    },

    /**
     * What waits for Lucas: the open PRs with the label, plus the ready articles
     * GitHub would not let the office open as a PR (an issue titled «Artículo
     * listo: …», with no `head`). Both count against the queue's cap.
     */
    async porRevisar(label) {
      const [pulls, issues] = await Promise.all([
        request('GET', `${r}/pulls?state=open&per_page=100`),
        request('GET', `${r}/issues?state=open&labels=${encodeURIComponent(label)}&per_page=100`),
      ]);
      // Only the office's own PRs (they carry its label, which only Lucas and the bot can set):
      // the repo is public, so anyone can open a PR with a matching title.
      const nuestros = pulls.filter((p) => p.labels.some((l) => l.name === label));
      const porTitulo = new Map(nuestros.map((p) => [String(p.title).replace(/^⛔ \[bloqueado\] /, ''), p]));
      const sinPr = [];
      for (const i of issues) {
        if (i.pull_request || !String(i.title).startsWith(TITULO_SIN_PR)) continue;
        const pr = porTitulo.get(String(i.title).slice(TITULO_SIN_PR.length));
        if (!pr) {
          sinPr.push(i);
          continue;
        }
        // Lucas opened the PR from the issue's link: the PR is what waits now, and the issue is done
        // (closed here, so it does not come back once the PR is merged or closed).
        await request('POST', `${r}/issues/${i.number}/comments`, { body: `Abierto como PR #${pr.number}: la revisión sigue allí.` }).catch(() => {});
        await request('PATCH', `${r}/issues/${i.number}`, { state: 'closed', state_reason: 'completed' }).catch(() => {});
      }
      return [...nuestros, ...sinPr];
    },

    async recentClosedPulls(label, pages = 2) {
      const out = [];
      for (let page = 1; page <= pages; page++) {
        const batch = await request('GET', `${r}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`);
        out.push(...batch.filter((p) => p.labels.some((l) => l.name === label)));
        if (batch.length < 100) break;
      }
      return out;
    },

    pullCommits: (number) => request('GET', `${r}/pulls/${number}/commits?per_page=100`),

    createPull: (pull) => request('POST', `${r}/pulls`, pull),
    /** The open pull request whose head is this branch of the repo, or null. */
    async pullForBranch(branch) {
      const pulls = await request('GET', `${r}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}&per_page=10`);
      return pulls[0] ?? null;
    },
    updatePull: (number, patch) => request('PATCH', `${r}/pulls/${number}`, patch),
    addLabels: (number, labels) => request('POST', `${r}/issues/${number}/labels`, { labels }),
    requestReviewers: (number, reviewers) =>
      request('POST', `${r}/pulls/${number}/requested_reviewers`, { reviewers }),
    addAssignees: (number, assignees) => request('POST', `${r}/issues/${number}/assignees`, { assignees }),
    mergePull: (number, title) =>
      request('PUT', `${r}/pulls/${number}/merge`, { merge_method: 'squash', commit_title: title }),

    createIssue: (issue) => request('POST', `${r}/issues`, issue),
    getIssue: (number) => request('GET', `${r}/issues/${number}`),
    async removeLabel(number, label) {
      try {
        await request('DELETE', `${r}/issues/${number}/labels/${encodeURIComponent(label)}`);
      } catch (err) {
        if (err.status !== 404) throw err;
      }
    },
    updateIssue: (number, patch) => request('PATCH', `${r}/issues/${number}`, patch),
    comment: (number, body) => request('POST', `${r}/issues/${number}/comments`, { body }),
    issueComments: (number) => request('GET', `${r}/issues/${number}/comments?per_page=100`),
    updateComment: (id, body) => request('PATCH', `${r}/issues/comments/${id}`, { body }),
    deleteComment: (id) => request('DELETE', `${r}/issues/comments/${id}`),
    async issuesWithLabel(label, state = 'open') {
      const items = await request('GET', `${r}/issues?state=${state}&labels=${encodeURIComponent(label)}&per_page=100`);
      return items.filter((i) => !i.pull_request);
    },
  };
}

/**
 * Git on the checkout Actions made. `actions/checkout` leaves the token in the
 * repo's config, so a plain `git push` is authenticated.
 */
export function git(args, options = {}) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options }).trim();
}

export function configureBotIdentity(gitFn = git) {
  // The same identity the tracker workflow commits with.
  gitFn(['config', 'user.name', 'aicapitalwire-bot']);
  gitFn(['config', 'user.email', 'giladvisory@proton.me']);
}

/** True when a commit was made by Actions rather than a person. */
export function isBotCommit(commit) {
  const login = commit.author?.login ?? '';
  const name = commit.commit?.author?.name ?? '';
  return login === 'github-actions[bot]' || name === 'aicapitalwire-bot' || login.endsWith('[bot]');
}
