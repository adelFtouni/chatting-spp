import { z } from 'zod';
import { LIMITS } from '../limits';
import { REPORT_REASONS } from '../models';

export const idSchema = z.string().regex(/^[0-9a-f]{24}$/, 'Invalid id');

const messageContentSchema = z
  .string()
  .trim()
  .min(1, 'Write a message')
  .max(LIMITS.messageMax, `Use at most ${LIMITS.messageMax} characters`);

const emojiSchema = z
  .string()
  .max(40)
  .refine((value) => new RegExp('^\\p{RGI_Emoji}$', 'v').test(value), 'Choose a single emoji');

const groupNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter a group name')
  .max(LIMITS.groupNameMax, `Use at most ${LIMITS.groupNameMax} characters`);

const userIdsSchema = z
  .array(idSchema)
  .min(1, 'Choose at least one person')
  .max(LIMITS.groupMembersMax - 1)
  .transform((ids) => [...new Set(ids)]);

export const createDirectSchema = z.object({ userId: idSchema });
export const createGroupSchema = z.object({ name: groupNameSchema, memberIds: userIdsSchema });
export const renameGroupSchema = z.object({ name: groupNameSchema });
export const addMembersSchema = z.object({ userIds: userIdsSchema });

export const reportUserSchema = z.object({
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(LIMITS.reportDetailsMax).default(''),
  messageId: idSchema.optional(),
});

export const sendMessageSchema = z.object({
  conversationId: idSchema,
  clientId: z.uuid(),
  content: messageContentSchema,
  replyTo: idSchema.optional(),
});
export const editMessageSchema = z.object({ messageId: idSchema, content: messageContentSchema });
export const messageIdSchema = z.object({ messageId: idSchema });
export const reactSchema = z.object({
  messageId: idSchema,
  emoji: emojiSchema,
  active: z.boolean(),
});
/** Marks everything in the conversation up to and including `messageId`. */
export const markSchema = z.object({ conversationId: idSchema, messageId: idSchema });
export const typingSchema = z.object({ conversationId: idSchema });

/** Text fields sent beside the `file` part of an upload. */
export const uploadFieldsSchema = z.object({
  clientId: z.uuid(),
  kind: z.enum(['attachment', 'voice']),
  content: z.string().trim().max(LIMITS.messageMax).default(''),
  replyTo: idSchema.optional(),
  durationMs: z.coerce.number().int().positive().max(LIMITS.voiceMs).optional(),
  /** Comma-separated bar heights from 0 to 100. */
  waveform: z
    .string()
    .max(LIMITS.waveformBars * 4)
    .default('')
    .transform((value) => (value ? value.split(',').map(Number) : []))
    .pipe(z.array(z.number().int().min(0).max(100)).max(LIMITS.waveformBars)),
});
export type UploadFields = z.output<typeof uploadFieldsSchema>;
