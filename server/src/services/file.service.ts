import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { LIMITS } from '@chat/shared';
import { fileTypeFromBuffer } from 'file-type';
import { imageSize } from 'image-size';
import { parseBuffer } from 'music-metadata';
import type { Attachment } from '../models/Message';
import { BadRequestError, PayloadTooLargeError } from '../utils/AppError';

export interface UploadedFile {
  buffer: Buffer;
  originalname: string;
}

// SVG is left out on purpose: it can contain scripts.
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']);
const FILE_TYPES = new Set([
  'application/pdf',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'audio/mpeg',
  'audio/wav',
  'video/mp4',
  'video/webm',
]);
const TEXT_EXTENSIONS = new Set(['.txt', '.md', '.csv', '.log', '.json']);
/** Recorders write audio into containers that are also used for video. */
const VOICE_TYPES: Record<string, string> = {
  'video/webm': 'audio/webm',
  'audio/webm': 'audio/webm',
  'audio/ogg': 'audio/ogg',
  'audio/ogg; codecs=opus': 'audio/ogg',
  'video/mp4': 'audio/mp4',
  'audio/mp4': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
};

/** Encoders round durations, so allow slightly more than the recorder's own limit. */
const DURATION_TOLERANCE_MS = 2000;

const mb = (bytes: number) => `${bytes / 1024 / 1024} MB`;

/** Removes folders and control characters, and makes the extension match the real content. */
function safeName(original: string, extension?: string): string {
  const base = original.split(/[\\/]/).pop() ?? '';
  const name = base.replace(/\p{C}/gu, '').trim().slice(-150) || 'file';
  if (!extension) return name;
  const current = extname(name).slice(1).toLowerCase().replace('jpeg', 'jpg');
  return current === extension ? name : `${name}.${extension}`;
}

function isPlainText(buffer: Buffer): boolean {
  if (buffer.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return true;
  } catch {
    return false;
  }
}

function measureImage(buffer: Buffer): { width: number; height: number } {
  try {
    const { width, height, orientation = 1 } = imageSize(buffer);
    // Orientations 5 to 8 are photos stored on their side.
    return orientation >= 5 ? { width: height, height: width } : { width, height };
  } catch {
    throw new BadRequestError('That image could not be read');
  }
}

export type InspectedFile = Omit<Attachment, 'key'>;

const noMedia = { width: null, height: null, durationMs: null, waveform: [] };

export async function inspectAvatar({ buffer }: UploadedFile): Promise<{ mimeType: string }> {
  if (buffer.length > LIMITS.avatarBytes) {
    throw new PayloadTooLargeError(`Use an image smaller than ${mb(LIMITS.avatarBytes)}`);
  }
  const type = await fileTypeFromBuffer(buffer);
  if (!type || !IMAGE_TYPES.has(type.mime)) {
    throw new BadRequestError('Use a JPEG, PNG, GIF or WebP image');
  }
  measureImage(buffer);
  return { mimeType: type.mime };
}

/** Decides what a file is from its content. The type claimed by the browser is ignored. */
export async function inspectAttachment(
  file: UploadedFile,
): Promise<InspectedFile & { type: 'image' | 'file' }> {
  const { buffer, originalname } = file;
  if (buffer.length === 0) throw new BadRequestError('That file is empty');
  const detected = await fileTypeFromBuffer(buffer);
  const common = { ...noMedia, size: buffer.length };

  if (detected && IMAGE_TYPES.has(detected.mime)) {
    return {
      ...common,
      ...measureImage(buffer),
      type: 'image',
      name: safeName(originalname, detected.ext),
      mimeType: detected.mime,
    };
  }
  if (detected && FILE_TYPES.has(detected.mime)) {
    const name = safeName(originalname, detected.ext);
    return { ...common, type: 'file', name, mimeType: detected.mime };
  }
  const name = safeName(originalname);
  if (!detected && TEXT_EXTENSIONS.has(extname(name).toLowerCase()) && isPlainText(buffer)) {
    return { ...common, type: 'file', name, mimeType: 'text/plain' };
  }
  throw new BadRequestError('That type of file is not supported');
}

export async function inspectVoice(
  { buffer }: UploadedFile,
  claimed: { durationMs?: number | undefined; waveform: number[] },
): Promise<InspectedFile & { type: 'voice' }> {
  if (buffer.length > LIMITS.voiceBytes) {
    throw new PayloadTooLargeError(`Voice messages can be at most ${mb(LIMITS.voiceBytes)}`);
  }
  const detected = await fileTypeFromBuffer(buffer);
  const mimeType = detected && VOICE_TYPES[detected.mime];
  if (!mimeType) throw new BadRequestError('That recording could not be read');

  const metadata = await parseBuffer(buffer, { mimeType }, { duration: true }).catch(() => null);
  const measuredMs = Math.round((metadata?.format.duration ?? 0) * 1000);
  // Some recorders leave the duration out of the file. The size limit still applies to those.
  const durationMs = measuredMs || claimed.durationMs;
  if (!durationMs) throw new BadRequestError('That recording is empty');
  if (durationMs > LIMITS.voiceMs + DURATION_TOLERANCE_MS) {
    throw new BadRequestError('That recording is too long');
  }
  return {
    ...noMedia,
    type: 'voice',
    name: `voice-message.${detected.ext}`,
    mimeType,
    size: buffer.length,
    durationMs,
    waveform: claimed.waveform,
  };
}

export const newStorageKey = (folder: 'avatars' | 'attachments') => `${folder}/${randomUUID()}`;
