import { promises as fsp } from "node:fs";

import { parseRequiredArgs } from "../helpers/args.ts";
import { getOctokit } from "../helpers/octokit.ts";
import { DATABASE_REPOSITORY, LABELS } from "../config.ts";
import {
  addIssueLabel,
  hasLabel,
  hasRejectedLabel,
  removeIssueLabel,
} from "./issue.ts";
import {
  createPostComment,
  loadSubmissionForm,
  runModCheck,
} from "./submission.ts";

const values = parseRequiredArgs({
  options: {
    modsDirectory: { type: "string" },
    issueTemplateFile: { type: "string" },
    issueNumber: { type: "string" },
    commentAuthor: { type: "string" },
    force: { type: "boolean" },
  },
  required: [
    "modsDirectory",
    "issueTemplateFile",
    "issueNumber",
    "commentAuthor",
  ],
});

const {
  modsDirectory,
  issueTemplateFile,
  issueNumber,
  commentAuthor,
  force = false,
} = values;

async function run() {
  const issueNumberValue = Number(issueNumber);
  if (!Number.isInteger(issueNumberValue) || issueNumberValue <= 0) {
    throw new Error(`Invalid issue number: ${issueNumber}`);
  }

  const octokit = getOctokit();
  const { data: issue } = await octokit.rest.issues.get({
    owner: DATABASE_REPOSITORY.owner,
    repo: DATABASE_REPOSITORY.repo,
    issue_number: issueNumberValue,
  });

  if (issue.pull_request) {
    console.log("Issue is a pull request, skipping");
    return;
  }

  const applicable =
    issue.state !== "closed" &&
    hasLabel(issue, LABELS.submission) &&
    !hasRejectedLabel(issue);

  if (!force && !applicable) {
    console.log("Issue is not applicable for a mod check, skipping");
    return;
  }

  if (hasLabel(issue, LABELS.checkPassed)) {
    await removeIssueLabel(issueNumberValue, LABELS.checkPassed);
  }

  const postComment = createPostComment(issueNumberValue, commentAuthor);
  const template = await fsp.readFile(issueTemplateFile, "utf8");
  const submission = await loadSubmissionForm(
    issue.body ?? "",
    template,
    postComment,
  );

  if (!submission) {
    return;
  }

  const { result } = await runModCheck({
    issueNumber: issueNumberValue,
    modsDirectory,
    modRepo: submission.modRepo,
    expectedUniqueName: submission.form.uniqueName,
    postComment,
  });

  if (result.errors.length > 0) {
    return;
  }

  await addIssueLabel(issueNumberValue, LABELS.checkPassed);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
