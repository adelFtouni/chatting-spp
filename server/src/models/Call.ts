import { CALL_STATUSES, type CallStatus } from '@chat/shared';
import { model, Schema, type Types } from 'mongoose';

/** A finished call. Calls in progress are held in memory by the call service. */
export interface Call {
  _id: Types.ObjectId;
  caller: Types.ObjectId;
  callee: Types.ObjectId;
  status: CallStatus;
  startedAt: Date;
  answeredAt: Date | null;
  endedAt: Date;
  durationSeconds: number;
}

const objectId = Schema.Types.ObjectId;

const callSchema = new Schema<Call>({
  caller: { type: objectId, ref: 'User', required: true },
  callee: { type: objectId, ref: 'User', required: true },
  status: { type: String, enum: CALL_STATUSES, required: true },
  startedAt: { type: Date, required: true },
  answeredAt: { type: Date, default: null },
  endedAt: { type: Date, required: true },
  durationSeconds: { type: Number, required: true },
});
callSchema.index({ caller: 1, startedAt: -1 });
callSchema.index({ callee: 1, startedAt: -1 });

export const CallModel = model<Call>('Call', callSchema);
