import { LIMITS } from '@chat/shared';
import { closeStream, MicrophoneError, openMicrophone } from '../lib/microphone';
import type { OutgoingFile } from '../stores/outbox';

// Older versions of Safari cannot record WebM.
const FORMATS = [
  { mimeType: 'audio/webm;codecs=opus', extension: 'webm' },
  { mimeType: 'audio/mp4', extension: 'm4a' },
  { mimeType: 'audio/ogg;codecs=opus', extension: 'ogg' },
];
const SAMPLE_MS = 50;
const BITS_PER_SECOND = 32_000;

/** Reduces the measured levels to a few bars, scaled so that quiet recordings show up too. */
export function toWaveform(levels: number[], bars: number = LIMITS.waveformBars): number[] {
  const count = Math.min(bars, levels.length);
  const loudest = levels.reduce((max, level) => Math.max(max, level), 0.01);
  return Array.from({ length: count }, (_, index) => {
    const start = Math.floor((index * levels.length) / count);
    const end = Math.floor(((index + 1) * levels.length) / count);
    return Math.round((Math.max(...levels.slice(start, end)) / loudest) * 100);
  });
}

export interface VoiceRecording {
  startedAt: number;
  /** The most recent volume, from 0 to 1. */
  level: () => number;
  /** Ends the recording and returns it. */
  finish: () => Promise<OutgoingFile>;
  cancel: () => void;
}

/** Opens the microphone and records until `finish` or `cancel`. */
export async function startRecording(): Promise<VoiceRecording> {
  const format =
    'MediaRecorder' in window
      ? FORMATS.find(({ mimeType }) => MediaRecorder.isTypeSupported(mimeType))
      : undefined;
  if (!format) throw new MicrophoneError('This browser cannot record voice messages.');
  const stream = await openMicrophone();

  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 1024;
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const levels: number[] = [];
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    levels.push(samples.reduce((max, sample) => Math.max(max, Math.min(1, Math.abs(sample))), 0));
  }, SAMPLE_MS);

  const recorder = new MediaRecorder(stream, {
    mimeType: format.mimeType,
    audioBitsPerSecond: BITS_PER_SECOND,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = ({ data }) => chunks.push(data);
  const startedAt = Date.now();
  let durationMs = 0;
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => {
      durationMs = Math.min(Date.now() - startedAt, LIMITS.voiceMs);
      clearInterval(timer);
      closeStream(stream);
      void context.close();
      resolve();
    };
  });
  const stop = () => {
    if (recorder.state !== 'inactive') recorder.stop();
  };
  recorder.start();

  return {
    startedAt,
    level: () => levels.at(-1) ?? 0,
    cancel: stop,
    finish: async () => {
      stop();
      await stopped;
      const type = format.mimeType.replace(/;.*/, '');
      return {
        blob: new Blob(chunks, { type }),
        name: `voice-message.${format.extension}`,
        kind: 'voice',
        durationMs,
        waveform: toWaveform(levels),
      };
    },
  };
}
