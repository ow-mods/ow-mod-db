import path from "node:path";

import { readMods } from "../mod-list.ts";
import {
  checkMod,
  getErrorMessage,
  renderMarkdown,
  type CheckResult,
} from "./checker.ts";
import { parseModIssueForm, type ParsedIssue } from "./issue-form.ts";
import {
  REPORT_COMMENT_MARKER,
  updateOrCreateReportComment,
} from "./issue.ts";

const RETRY_HINT =
  "You can retry this check anytime by commenting `checker, retry`.";

export type ValidParsedIssue = ParsedIssue & {
  name: string;
  uniqueName: string;
  repoUrl: string;
};

export type PostComment = (
  body: string,
  commentId?: number,
) => Promise<number>;

export function createPostComment(issueNumber: number, commentAuthor: string) {
  return (body: string, commentId?: number) =>
    updateOrCreateReportComment(issueNumber, body, commentAuthor, commentId);
}

export function extractModRepo(repoUrl: string): string | undefined {
  let repo = repoUrl.match(/github\.com\/([^/]+\/[^/]+)\/?.*/)?.[1];

  if (repo?.endsWith(".git")) {
    repo = repo.slice(0, -4);
  }

  return repo;
}

export function buildPendingComment() {
  return `${REPORT_COMMENT_MARKER}\n:hourglass: **Checking mod...**\n\n${RETRY_HINT}`;
}

export function buildResultsComment(resultsContent: string) {
  return `${REPORT_COMMENT_MARKER}\n${resultsContent}\n\n${RETRY_HINT}`;
}

export function buildFailureComment(message: string) {
  return `${REPORT_COMMENT_MARKER}\n:warning: **Couldn't process this mod request:** ${message}\n\n${RETRY_HINT}`;
}

export async function loadSubmissionForm(
  issueBody: string,
  template: string,
  postComment: PostComment,
) {
  let form: ParsedIssue;

  try {
    form = parseModIssueForm(issueBody, template);
  } catch (error) {
    console.error("Failed to parse the issue form: ", error);
    await postComment(
      buildFailureComment("the issue form could not be parsed."),
    );
    return undefined;
  }

  if (!form.name || !form.uniqueName || !form.repoUrl) {
    await postComment(
      buildFailureComment(
        "the issue form is missing required fields. Mod name, Mod uniqueName and GitHub repository URL are all required, please edit the issue to fill them in.",
      ),
    );
    return undefined;
  }

  const modRepo = extractModRepo(form.repoUrl);
  if (!modRepo) {
    await postComment(
      buildFailureComment(
        `"${form.repoUrl}" is not a valid GitHub repository URL.`,
      ),
    );
    return undefined;
  }

  return {
    form: {
      ...form,
      name: form.name,
      uniqueName: form.uniqueName,
      repoUrl: form.repoUrl,
    } satisfies ValidParsedIssue,
    modRepo,
  };
}

export async function runModCheck(options: {
  issueNumber: number;
  modsDirectory: string;
  modRepo: string;
  expectedUniqueName: string;
  postComment: PostComment;
}) {
  const reportCommentId = await options.postComment(buildPendingComment());

  const existingMods = await readMods(path.resolve(options.modsDirectory));
  const mods = new Map(existingMods.map((mod) => [mod.uniqueName, mod.name]));

  let result: CheckResult;
  try {
    result = await checkMod({
      repo: options.modRepo,
      expectedUniqueName: options.expectedUniqueName,
      mods,
    });
  } catch (error) {
    result = {
      url: null,
      warnings: [],
      errors: [`The mod check crashed: ${getErrorMessage(error)}`],
    };
  }

  await options.postComment(
    buildResultsComment(renderMarkdown(result)),
    reportCommentId,
  );

  return { result, reportCommentId };
}
