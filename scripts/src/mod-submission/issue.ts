import { RequestError } from "@octokit/request-error";

import { DATABASE_REPOSITORY, LABELS } from "../config.ts";
import { getOctokit, type CreatedOctokit } from "../helpers/octokit.ts";

export const REPORT_COMMENT_MARKER = "<!-- mod-check-report -->";

export type Issue = Awaited<
  ReturnType<CreatedOctokit["rest"]["issues"]["get"]>
>["data"];

export function hasLabel(issue: Issue, labelName: string) {
  return issue.labels.some((label) =>
    typeof label !== "string" ? label.name === labelName : label === labelName,
  );
}

export function hasRejectedLabel(issue: Issue) {
  return [LABELS.rejected, LABELS.rejectedAi].some((label) =>
    hasLabel(issue, label),
  );
}

export async function addIssueLabel(issueNumber: number, labelName: string) {
  const octokit = getOctokit();

  await octokit.rest.issues.addLabels({
    owner: DATABASE_REPOSITORY.owner,
    repo: DATABASE_REPOSITORY.repo,
    issue_number: issueNumber,
    labels: [labelName],
  });
}

export async function removeIssueLabel(issueNumber: number, labelName: string) {
  const octokit = getOctokit();

  try {
    await octokit.rest.issues.removeLabel({
      owner: DATABASE_REPOSITORY.owner,
      repo: DATABASE_REPOSITORY.repo,
      issue_number: issueNumber,
      name: labelName,
    });
  } catch (error) {
    if (error instanceof RequestError && error.status === 404) {
      return;
    }

    throw error;
  }
}

async function findReportComment(issueNumber: number, commentAuthor: string) {
  const octokit = getOctokit();
  const comments = await octokit.paginate(octokit.rest.issues.listComments, {
    owner: DATABASE_REPOSITORY.owner,
    repo: DATABASE_REPOSITORY.repo,
    issue_number: issueNumber,
    per_page: 100,
  });

  const reportComment = comments.find(
    (comment) =>
      comment.user?.login === commentAuthor &&
      comment.body?.includes(REPORT_COMMENT_MARKER),
  );

  return reportComment ? Number(reportComment.id) : undefined;
}

export async function updateOrCreateReportComment(
  issueNumber: number,
  body: string,
  commentAuthor: string,
  commentId?: number,
) {
  const octokit = getOctokit();
  const existingId =
    commentId ?? (await findReportComment(issueNumber, commentAuthor));

  if (existingId) {
    try {
      await octokit.rest.issues.updateComment({
        owner: DATABASE_REPOSITORY.owner,
        repo: DATABASE_REPOSITORY.repo,
        comment_id: existingId,
        body,
      });
      return existingId;
    } catch (error) {
      console.warn(
        "Failed to update report comment, creating a new one: ",
        error,
      );
    }
  }

  const { data } = await octokit.rest.issues.createComment({
    owner: DATABASE_REPOSITORY.owner,
    repo: DATABASE_REPOSITORY.repo,
    issue_number: issueNumber,
    body,
  });

  return Number(data.id);
}
