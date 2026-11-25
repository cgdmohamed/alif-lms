import { AccessToken, RoomServiceClient, WebhookReceiver } from 'livekit-server-sdk';
import { env } from '../../env.js';
import { badRequest } from '../../utils/http-error.js';

const PLACEHOLDER_PREFIX = 'change-me';
const PLACEHOLDER_URL = 'livekit.example.invalid';

function configuredValue(value: string | undefined, placeholder: string): boolean {
  return Boolean(value && value.trim() && value !== placeholder && !value.startsWith(PLACEHOLDER_PREFIX));
}

/** True only when real server credentials are available. Never returns secret values. */
export function livekitConfigured(): boolean {
  return (
    configuredValue(env.LIVEKIT_URL, PLACEHOLDER_URL) &&
    configuredValue(env.LIVEKIT_API_KEY, '') &&
    configuredValue(env.LIVEKIT_API_SECRET, '')
  );
}

/** Device-scoped identity: one LiveKit participant per user/device pair. */
export function participantIdentity(
  sessionId: string,
  userId: string,
  rawDeviceId: string,
): string {
  const deviceId = rawDeviceId.trim().replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
  if (!deviceId) throw badRequest('deviceId is required');
  return `alif:${sessionId}:${userId}:${deviceId}`;
}

export type ParticipantTokenInput = {
  roomName: string;
  identity: string;
  displayName: string;
  userId: string;
  courseId: string;
  sessionId: string;
  deviceId: string;
  participantRole: string;
  canPublish: boolean;
};

/** Signs a short-lived LiveKit join token. Secrets never leave this module. */
export async function createParticipantToken(input: ParticipantTokenInput): Promise<string> {
  if (!livekitConfigured()) {
    throw badRequest('LiveKit credentials are not configured');
  }
  const token = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: input.identity,
    name: input.displayName,
    ttl: env.LIVEKIT_TOKEN_TTL,
    attributes: {
      userId: input.userId,
      courseId: input.courseId,
      sessionId: input.sessionId,
      deviceId: input.deviceId,
      participantRole: input.participantRole,
      alif: '1',
    },
  });
  token.addGrant({
    room: input.roomName,
    roomJoin: true,
    canPublish: input.canPublish,
    canSubscribe: true,
    // Chat/Q&A stay on REST; participants must never publish data channels.
    canPublishData: false,
    canUpdateOwnMetadata: false,
  });
  return token.toJwt();
}

function roomService(): RoomServiceClient {
  return new RoomServiceClient(env.LIVEKIT_URL, env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);
}

/**
 * Disconnects every LiveKit device belonging to a removed user. We match by the
 * server-issued attribute/prefix rather than trusting a client-supplied identity.
 */
export async function removeUserFromRoom(input: {
  sessionId: string;
  roomName: string;
  userId: string;
  knownIdentity?: string | null;
}): Promise<void> {
  if (!livekitConfigured()) return;
  const client = roomService();
  const prefix = `alif:${input.sessionId}:${input.userId}:`;
  const participants = await client.listParticipants(input.roomName).catch(() => []);
  const identities = new Set<string>();
  if (input.knownIdentity) identities.add(input.knownIdentity);
  for (const participant of participants) {
    const identity = participant.identity;
    if (!identity) continue;
    const attributes = (participant.attributes ?? {}) as Record<string, string>;
    if (identity.startsWith(prefix) || attributes.userId === input.userId) {
      identities.add(identity);
    }
  }
  // A removed participant rejoining is harmless: token issuance stays denied.
  for (const identity of identities) {
    await client.removeParticipant(input.roomName, identity).catch(() => undefined);
  }
}

export function webhookReceiver(): WebhookReceiver {
  return new WebhookReceiver(
    env.LIVEKIT_API_KEY,
    env.LIVEKIT_WEBHOOK_SECRET ?? env.LIVEKIT_API_SECRET,
  );
}
