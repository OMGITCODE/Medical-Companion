/**
 * Push notifications. Today: a console stub. Later: FCM for the Android app and Wear OS
 * (look up the user's device tokens and send via firebase-admin).
 */
export type PushType = "MISSED_DOSE" | "REFILL" | "SAFETY" | "DOSE_REMINDER";

export type PushPayload = {
  type: PushType;
  title: string;
  body: string;
  /** String-only data, as FCM requires: profileId, medicationId, doseEventId, … */
  data?: Record<string, string>;
};

export interface Notifier {
  sendPush(userId: string, payload: PushPayload): Promise<void>;
}

export const consoleNotifier: Notifier = {
  async sendPush(userId, payload) {
    console.info(`[notify] push to user ${userId}: [${payload.type}] ${payload.title}: ${payload.body}`, payload.data ?? {});
  },
};

let notifier: Notifier = consoleNotifier;

/** Swap the implementation (FCM later, a recorder in tests). */
export function setNotifier(next: Notifier): void {
  notifier = next;
}

/** Never throws: a failed push must not fail the request or job that triggered it. */
export async function sendPush(userId: string, payload: PushPayload): Promise<void> {
  try {
    await notifier.sendPush(userId, payload);
  } catch (err) {
    console.error("[notify] sendPush failed", err);
  }
}
