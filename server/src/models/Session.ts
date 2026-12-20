import { model, Schema, type Types } from 'mongoose';

/** One signed-in device. Its id stays the same while its refresh token rotates. */
export interface Session {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  /** SHA-256 of the only refresh token that currently works. */
  tokenHash: string;
  /** Hashes of tokens that were already exchanged. Seeing one again means it was copied. */
  usedTokenHashes: string[];
  userAgent: string;
  ip: string;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

const sessionSchema = new Schema<Session>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    usedTokenHashes: { type: [String], default: [], index: true },
    userAgent: { type: String, default: '' },
    ip: { type: String, default: '' },
    lastUsedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
    revokedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const SessionModel = model<Session>('Session', sessionSchema);
