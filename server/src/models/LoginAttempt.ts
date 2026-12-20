import { model, Schema } from 'mongoose';

/** Counts recent password failures for one account, or for one unknown identifier. */
export interface LoginAttempt {
  key: string;
  count: number;
  expiresAt: Date;
}

const loginAttemptSchema = new Schema<LoginAttempt>({
  key: { type: String, required: true, unique: true },
  count: { type: Number, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
});

export const LoginAttemptModel = model<LoginAttempt>('LoginAttempt', loginAttemptSchema);
