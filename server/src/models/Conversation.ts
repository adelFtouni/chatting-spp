import { CONVERSATION_TYPES, type ConversationType } from '@chat/shared';
import { model, Schema, type Types } from 'mongoose';

/** How far one member has got. Everything up to these times is read or delivered. */
export interface ReadState {
  user: Types.ObjectId;
  lastReadAt: Date;
  lastDeliveredAt: Date;
}

export interface Conversation {
  _id: Types.ObjectId;
  type: ConversationType;
  name: string | null;
  /** Both user ids, sorted. Unique, so two people share at most one direct conversation. */
  directKey?: string;
  members: Types.ObjectId[];
  admins: Types.ObjectId[];
  createdBy: Types.ObjectId;
  lastMessage: Types.ObjectId | null;
  activeAt: Date;
  readState: ReadState[];
  createdAt: Date;
  updatedAt: Date;
}

const objectId = Schema.Types.ObjectId;

const conversationSchema = new Schema<Conversation>(
  {
    type: { type: String, enum: CONVERSATION_TYPES, required: true },
    name: { type: String, default: null },
    directKey: { type: String },
    members: { type: [objectId], ref: 'User', required: true },
    admins: { type: [objectId], ref: 'User', default: [] },
    createdBy: { type: objectId, ref: 'User', required: true },
    lastMessage: { type: objectId, ref: 'Message', default: null },
    activeAt: { type: Date, required: true },
    readState: {
      type: [
        new Schema<ReadState>(
          {
            user: { type: objectId, required: true },
            lastReadAt: { type: Date, required: true },
            lastDeliveredAt: { type: Date, required: true },
          },
          { _id: false },
        ),
      ],
      default: [],
    },
  },
  // Two admins editing a group at once: the second save fails instead of undoing the first.
  { timestamps: true, optimisticConcurrency: true },
);
conversationSchema.index({ members: 1, activeAt: -1 });
conversationSchema.index(
  { directKey: 1 },
  { unique: true, partialFilterExpression: { directKey: { $type: 'string' } } },
);

export const ConversationModel = model<Conversation>('Conversation', conversationSchema);
