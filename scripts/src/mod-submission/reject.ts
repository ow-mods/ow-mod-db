import { parseRequiredArgs } from "../helpers/args.ts";
import { getOctokit } from "../helpers/octokit.ts";
import { DATABASE_REPOSITORY, LABELS } from "../config.ts";
import { hasLabel } from "./issue.ts";

const values = parseRequiredArgs({
  options: {
    issueNumber: { type: "string" },
  },
  required: ["issueNumber"],
});

function getRejectionMessage(isAi: boolean) {
  const firstLine = isAi
    ? "Mod submission rejected due to AI usage."
    : "Mod submission rejected.";

  return `${firstLine}

To learn more and to find alternative ways to distribute your mod, check here: https://github.com/ow-mods/ow-mod-db/blob/source/REJECTED.md`;
}

async function run() {
  const issueNumber = Number(values.issueNumber);
  if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
    throw new Error(`Invalid issue number: ${values.issueNumber}`);
  }

  const octokit = getOctokit();
  const { data: issue } = await octokit.rest.issues.get({
    owner: DATABASE_REPOSITORY.owner,
    repo: DATABASE_REPOSITORY.repo,
    issue_number: issueNumber,
  });

  if (issue.pull_request) {
    console.log("Issue is a pull request, skipping");
    return;
  }

  const isAi = hasLabel(issue, LABELS.rejectedAi);
  if (!isAi && !hasLabel(issue, LABELS.rejected)) {
    console.log("Issue is not rejected, skipping");
    return;
  }

  await octokit.rest.issues.createComment({
    owner: DATABASE_REPOSITORY.owner,
    repo: DATABASE_REPOSITORY.repo,
    issue_number: issueNumber,
    body: getRejectionMessage(isAi),
  });

  if (issue.state !== "closed") {
    await octokit.rest.issues.update({
      owner: DATABASE_REPOSITORY.owner,
      repo: DATABASE_REPOSITORY.repo,
      issue_number: issueNumber,
      state: "closed",
      state_reason: "not_planned",
    });
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
