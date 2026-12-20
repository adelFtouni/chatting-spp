import { REPORT_REASONS, type ReportReason } from '@chat/shared';
import { model, Schema, type Types } from 'mongoose';

export interface Report {
  _id: Types.ObjectId;
  reporter: Types.ObjectId;
  reportedUser: Types.ObjectId;
  message: Types.ObjectId | null;
  reason: ReportReason;
  details: string;
  createdAt: Date;
}

const objectId = Schema.Types.ObjectId;

const reportSchema = new Schema<Report>(
  {
    reporter: { type: objectId, ref: 'User', required: true },
    reportedUser: { type: objectId, ref: 'User', required: true, index: true },
    message: { type: objectId, ref: 'Message', default: null },
    reason: { type: String, enum: REPORT_REASONS, required: true },
    details: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

export const ReportModel = model<Report>('Report', reportSchema);
