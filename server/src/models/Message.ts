import { MESSAGE_TYPES, type MessageType } from '@chat/shared';
import { model, Schema, type Types } from 'mongoose';

export interface Attachment {
  key: string;
  name: string;
  mimeType: string;
  size: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  waveform: number[];
}

interface Receipt {
  user: Types.ObjectId;
  at: Date;
}

interface Reaction {
  user: Types.ObjectId;
  emoji: string;
}

export interface Message {
  _id: Types.ObjectId;
  conversationId: Types.ObjectId;
  sender: Types.ObjectId;
  clientId: string;
  type: MessageType;
  content: string;
  attachment: Attachment | null;
  replyTo: Types.ObjectId | null;
  reactions: Reaction[];
  readBy: Receipt[];
  deliveredTo: Receipt[];
  createdAt: Date;
  editedAt: Date | null;
  deletedAt: Date | null;
}

const objectId = Schema.Types.ObjectId;

const attachmentSchema = new Schema<Attachment>(
  {
    key: { type: String, required: true },
    name: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    durationMs: { type: Number, default: null },
    waveform: { type: [Number], default: [] },
  },
  { _id: false },
);

const receiptSchema = new Schema<Receipt>(
  { user: { type: objectId, required: true }, at: { type: Date, required: true } },
  { _id: false },
);

const reactionSchema = new Schema<Reaction>(
  { user: { type: objectId, required: true }, emoji: { type: String, required: true } },
  { _id: false },
);

const messageSchema = new Schema<Message>(
  {
    conversationId: { type: objectId, ref: 'Conversation', required: true },
    sender: { type: objectId, ref: 'User', required: true },
    clientId: { type: String, required: true },
    type: { type: String, enum: MESSAGE_TYPES, required: true },
    content: { type: String, default: '' },
    attachment: { type: attachmentSchema, default: null },
    replyTo: { type: objectId, ref: 'Message', default: null },
    reactions: { type: [reactionSchema], default: [] },
    readBy: { type: [receiptSchema], default: [] },
    deliveredTo: { type: [receiptSchema], default: [] },
    editedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
messageSchema.index({ conversationId: 1, createdAt: -1, _id: -1 });
// Makes sending safe to retry: the same client id is stored once.
messageSchema.index({ sender: 1, clientId: 1 }, { unique: true });

export const MessageModel = model<Message>('Message', messageSchema);
