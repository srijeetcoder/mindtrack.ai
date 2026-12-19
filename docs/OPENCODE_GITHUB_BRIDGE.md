# OpenCode GitHub Actions bridge

This repository uses a small, repository-owned GitHub Actions workflow to run the current OpenCode CLI on an existing pull request. It does not use the discontinued OpenCode GitHub App or `opencode github install` command.

## Trigger

On a pull request opened from a branch in this same repository, the repository owner (`srijeetcoder`) can add a conversation comment:

```text
/opencode Fix the failing subject route tests. Keep the change scoped to the route and add regression tests.
```

The workflow checks out the PR head, runs `opencode run`, and pushes any resulting commit back to that same PR branch. It does not merge the PR.

For safety, the workflow ignores comments from other accounts and PRs from forks. Keep the actor allowlist in the workflow aligned with the repository owner account.

## Required GitHub Actions configuration

In **Repository → Settings → Secrets and variables → Actions**, add:

- **Variable** `OPENCODE_MODEL`: the exact `provider/model` identifier shown by `/models` in your OpenCode installation.
- **One provider secret** matching that model, for example `GEMINI_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `OPENROUTER_API_KEY`. For Google, add `GEMINI_API_KEY`; the workflow also exposes it as `GOOGLE_GENERATIVE_AI_API_KEY` and `GOOGLE_API_KEY` for provider compatibility.

Do not put API keys in this repository, workflow YAML, issue comments, or commit history. A local OpenCode browser/OAuth login is not automatically available to a GitHub Actions runner; the runner needs a provider credential of its own.

## Important limitations

- The workflow is available only after this setup change is merged into the repository's default branch.
- It handles comments on existing same-repository pull requests; it does not start work from standalone issues.
- The model can modify the checked-out PR files and run project commands. Review every resulting commit and test report before merging.
- The workflow does not merge PRs automatically.
- GitHub Actions and provider usage may consume quota or incur charges according to your GitHub and model-provider plans.
