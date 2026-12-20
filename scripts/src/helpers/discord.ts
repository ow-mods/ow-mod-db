import { setTimeout as sleep } from "node:timers/promises";

const MAX_SEND_ATTEMPTS = 3;

export async function postDiscordMessage(webhookUrl: string, payload: unknown) {
  const url = new URL(webhookUrl);
  url.searchParams.set("wait", "true");

  const body = JSON.stringify(payload);

  for (let attempt = 1; attempt <= MAX_SEND_ATTEMPTS; attempt++) {
    let response: Response;

    try {
      response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body,
      });
    } catch (error) {
      if (attempt === MAX_SEND_ATTEMPTS) {
        throw error;
      }

      const delayMs = getBackoffDelayMs(attempt);
      console.warn(
        `Discord request failed: ${error}. Retrying in ${delayMs}ms...`,
      );
      await sleep(delayMs);
      continue;
    }

    if (response.ok) {
      return;
    }

    const responseText = await response.text().catch(() => "");
    const error = new Error(
      `Discord API post response not ok. ${response.status}: ${
        response.statusText
      }${responseText ? ` - ${responseText}` : ""}`,
    );

    const isRetryable = response.status === 429 || response.status >= 500;

    if (!isRetryable || attempt === MAX_SEND_ATTEMPTS) {
      throw error;
    }

    const retryAfterSeconds = Number(response.headers.get("retry-after"));
    const delayMs =
      Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? retryAfterSeconds * 1000
        : getBackoffDelayMs(attempt);

    console.warn(`${error.message}. Retrying in ${delayMs}ms...`);
    await sleep(delayMs);
  }
}

function getBackoffDelayMs(attempt: number) {
  return 1000 * 2 ** (attempt - 1);
}
