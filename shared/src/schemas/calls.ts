import { z } from 'zod';
import { idSchema } from './chat';

const callId = z.uuid();
const sdp = z.string().min(1).max(50_000);

export const callIdSchema = z.object({ callId });
export const callOfferSchema = z.object({ callId, calleeId: idSchema, sdp });
export const callAnswerSchema = z.object({ callId, sdp });
export const iceCandidateSchema = z.object({
  callId,
  candidate: z.object({
    candidate: z.string().max(2000),
    sdpMid: z.string().max(100).nullish(),
    sdpMLineIndex: z.number().int().min(0).nullish(),
    usernameFragment: z.string().max(300).nullish(),
  }),
});
export const callEndSchema = z.object({ callId, failed: z.boolean().optional() });
