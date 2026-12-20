import { readFile } from "node:fs/promises";

import { parseRequiredArgs } from "../helpers/args.ts";
import { postDiscordMessage } from "../helpers/discord.ts";
import { getOctokit } from "../helpers/octokit.ts";
import { DATABASE_REPOSITORY, LABELS } from "../config.ts";
import {
  parseModIssueForm,
  type ModIssueForm,
} from "./issue-form.ts";
import { hasLabel, type Issue } from "./issue.ts";

const SUBMISSION_COLOR = 3447003;

const values = parseRequiredArgs({
  options: {
    issueNumber: { type: "string" },
    issueTemplateFile: { type: "string" },
  },
  required: ["issueNumber", "issueTemplateFile"],
});

function getSubmissionEmbed(issue: Issue, form: ModIssueForm) {
  const submitter = issue.user;

  const fields = [
    ...(form.uniqueName
      ? [{ name: "Unique name", value: `\`${form.uniqueName}\``, inline: true }]
      : []),
    ...(form.authorDisplay
      ? [{ name: "Author", value: form.authorDisplay, inline: true }]
      : []),
    ...(form.repoUrl
      ? [{ name: "Repository", value: form.repoUrl, inline: false }]
      : []),
    {
      name: "Submitted by",
      value: submitter
        ? `[${submitter.login}](${submitter.html_url})`
        : "Unknown",
      inline: false,
    },
  ];

  return {
    title: `New mod submission: ${form.name ?? issue.title}`,
    url: issue.html_url,
    color: SUBMISSION_COLOR,
    fields,
    ...(form.thumbnailUrl
      ? { thumbnail: { url: form.thumbnailUrl } }
      : {}),
  };
}

async function run() {
  const issueNumber = Number(values.issueNumber);
  if (!Number.isInteger(issueNumber) || issueNumber <= 0) {
    throw new Error(`Invalid issue number: ${values.issueNumber}`);
  }

  const webhookUrl = process.env.DISCORD_SUBMISSION_HOOK_URL;
  if (!webhookUrl) {
    throw new Error("DISCORD_SUBMISSION_HOOK_URL is not set");
  }

  const octokit = getOctokit();
  const { data: issue } = await octokit.rest.issues.get({
    owner: DATABASE_REPOSITORY.owner,
    repo: DATABASE_REPOSITORY.repo,
    issue_number: issueNumber,
  });

  if (issue.pull_request || !hasLabel(issue, LABELS.submission)) {
    console.log("Issue is not a mod submission, skipping");
    return;
  }

  let form: ModIssueForm = { alpha: [], dlc: [], tags: [] };
  try {
    const template = await readFile(values.issueTemplateFile, "utf8");
    form = parseModIssueForm(issue.body ?? "", template);
  } catch (error) {
    console.error("Failed to parse mod submission form: ", error);
  }

  const roleId = process.env.DISCORD_SUBMISSION_ROLE_ID ?? "";
  const content = roleId ? `<@&${roleId}>` : undefined;

  await postDiscordMessage(webhookUrl, {
    ...(content ? { content } : {}),
    embeds: [getSubmissionEmbed(issue, form)],
  });

  console.log(`Sent submission notification for issue #${issueNumber}`);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
