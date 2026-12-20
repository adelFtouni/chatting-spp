import { model, Schema, type Types } from 'mongoose';

export interface User {
  _id: Types.ObjectId;
  username: string;
  email: string;
  displayName: string;
  bio: string;
  /** Not selected by default; ask for it with `.select('+passwordHash')`. */
  passwordHash: string;
  avatar: { key: string; mimeType: string } | null;
  emailVerifiedAt: Date | null;
  passwordReset: { tokenHash: string; expiresAt: Date } | null;
  blockedUserIds: Types.ObjectId[];
  lastSeenAt: Date | null;
  /** Deleted accounts keep an anonymous record so old messages still have a sender. */
  deletedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<User>(
  {
    username: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true },
    displayName: { type: String, required: true },
    bio: { type: String, default: '' },
    passwordHash: { type: String, required: true, select: false },
    avatar: {
      type: new Schema({ key: String, mimeType: String }, { _id: false }),
      default: null,
    },
    emailVerifiedAt: { type: Date, default: null },
    passwordReset: {
      type: new Schema({ tokenHash: String, expiresAt: Date }, { _id: false }),
      default: null,
      select: false,
    },
    blockedUserIds: { type: [Schema.Types.ObjectId], ref: 'User', default: [] },
    lastSeenAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
userSchema.index({ 'passwordReset.tokenHash': 1 }, { sparse: true });

export const UserModel = model<User>('User', userSchema);
