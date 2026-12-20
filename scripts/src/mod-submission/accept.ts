import { promises as fsp } from "node:fs";
import os from "node:os";
import path from "node:path";

import { parseRequiredArgs } from "../helpers/args.ts";
import { getOctokit } from "../helpers/octokit.ts";
import { DATABASE_REPOSITORY, LABELS, MODS_BRANCH } from "../config.ts";
import { MODS_DIRECTORY_NAME } from "../mod-list.ts";
import { buildDatabase } from "../update-database/build-database.ts";
import { getErrorMessage, renderMarkdown } from "./checker.ts";
import { createModFile } from "./create-mod-file.ts";
import { hasLabel, hasRejectedLabel, removeIssueLabel } from "./issue.ts";
import {
  buildFailureComment,
  buildResultsComment,
  createPostComment,
  loadSubmissionForm,
  runModCheck,
} from "./submission.ts";

const COMMIT_AUTHOR = {
  name: "Outer Wilds Mods",
  email: "workflows@outerwildsmods.com",
} as const;

const values = parseRequiredArgs({
  options: {
    modsDirectory: { type: "string" },
    issueTemplateFile: { type: "string" },
    issueNumber: { type: "string" },
    commentAuthor: { type: "string" },
    previousDatabaseFile: { type: "string" },
  },
  required: [
    "modsDirectory",
    "issueTemplateFile",
    "issueNumber",
    "commentAuthor",
    "previousDatabaseFile",
  ],
});

const {
  modsDirectory,
  issueTemplateFile,
  issueNumber,
  commentAuthor,
  previousDatabaseFile,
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
    issue.state === "open" &&
    hasLabel(issue, LABELS.submission) &&
    hasLabel(issue, LABELS.approved) &&
    hasLabel(issue, LABELS.checkPassed) &&
    !hasRejectedLabel(issue);

  if (!applicable) {
    console.log("Issue is not ready to be accepted, skipping");
    return;
  }

  const postComment = createPostComment(issueNumberValue, commentAuthor);
  const invalidateCheck = () =>
    removeIssueLabel(issueNumberValue, LABELS.checkPassed);

  const template = await fsp.readFile(issueTemplateFile, "utf8");
  const submission = await loadSubmissionForm(
    issue.body ?? "",
    template,
    postComment,
  );

  if (!submission) {
    await invalidateCheck();
    return;
  }

  const { form, modRepo } = submission;
  const { result, reportCommentId } = await runModCheck({
    issueNumber: issueNumberValue,
    modsDirectory,
    modRepo,
    expectedUniqueName: form.uniqueName,
    postComment,
  });

  if (result.errors.length > 0) {
    await invalidateCheck();
    return;
  }

  const cloudflareApiToken = process.env.CLOUDFLARE_API_TOKEN;
  if (!cloudflareApiToken) {
    throw new Error("CLOUDFLARE_API_TOKEN is not set");
  }

  const { fileName, content } = createModFile(form, modRepo);
  const candidatePath = path.join(modsDirectory, fileName);
  const outputDirectory = await fsp.mkdtemp(
    path.join(os.tmpdir(), "ow-mod-db-check-"),
  );

  await fsp.writeFile(candidatePath, content);
  try {
    await buildDatabase(
      path.resolve(modsDirectory),
      path.resolve(previousDatabaseFile),
      outputDirectory,
      cloudflareApiToken,
    );
  } catch (error) {
    await postComment(
      buildResultsComment(
        renderMarkdown({
          ...result,
          errors: [
            ...result.errors,
            `Failed to test this mod against the database: ${getErrorMessage(error)}`,
          ],
        }),
      ),
      reportCommentId,
    );
    await invalidateCheck();
    return;
  } finally {
    await Promise.all([
      fsp.rm(candidatePath, { force: true }),
      fsp.rm(outputDirectory, { recursive: true, force: true }),
    ]);
  }

  const title = `Add mod: ${form.uniqueName}`;

  try {
    await octokit.rest.repos.createOrUpdateFileContents({
      owner: DATABASE_REPOSITORY.owner,
      repo: DATABASE_REPOSITORY.repo,
      path: `${MODS_DIRECTORY_NAME}/${fileName}`,
      message: title,
      content: Buffer.from(content, "utf8").toString("base64"),
      branch: MODS_BRANCH,
      author: COMMIT_AUTHOR,
      committer: COMMIT_AUTHOR,
    });
  } catch (error) {
    await postComment(
      buildFailureComment(
        `failed to commit the mod file: ${getErrorMessage(error)}`,
      ),
      reportCommentId,
    );
    await invalidateCheck();
    return;
  }

  await octokit.rest.issues.createComment({
    owner: DATABASE_REPOSITORY.owner,
    repo: DATABASE_REPOSITORY.repo,
    issue_number: issueNumberValue,
    body: ":white_check_mark: Mod approved and added to the database.",
  });

  await octokit.rest.issues.update({
    owner: DATABASE_REPOSITORY.owner,
    repo: DATABASE_REPOSITORY.repo,
    issue_number: issueNumberValue,
    state: "closed",
    state_reason: "completed",
  });
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
