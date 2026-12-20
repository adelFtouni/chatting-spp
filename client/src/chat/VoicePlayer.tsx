import { LoaderCircle, Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatDuration } from '../lib/format';
import { showToast } from '../stores/ui';

const SPEEDS = [1, 1.5, 2];
const FALLBACK_BARS = Array.from({ length: 32 }, () => 25);

interface Loaded {
  audio: HTMLAudioElement;
  url: string;
}

/** Only one voice message plays at a time. */
let playing: HTMLAudioElement | null = null;

async function load(src: string | Blob): Promise<Loaded> {
  let blob = src;
  if (typeof blob === 'string') {
    const res = await fetch(blob);
    if (!res.ok) throw new Error(`Download failed with status ${res.status}`);
    blob = await res.blob();
  }
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  await new Promise((resolve, reject) => {
    audio.onloadedmetadata = resolve;
    audio.onerror = () => reject(new Error('This browser cannot play the recording'));
  });
  // Chrome records without writing the length, and can only seek once it has looked for the end.
  if (audio.duration === Infinity) {
    await new Promise((resolve) => {
      audio.ondurationchange = resolve;
      audio.currentTime = Number.MAX_SAFE_INTEGER;
    });
    audio.ondurationchange = null;
    audio.currentTime = 0;
  }
  return { audio, url };
}

interface VoicePlayerProps {
  /** An address is downloaded when the message is first played. */
  src: string | Blob;
  durationMs: number;
  /** Bar heights from 0 to 100. */
  bars: number[];
}

export function VoicePlayer({ src, durationMs, bars }: VoicePlayerProps) {
  const duration = durationMs / 1000;
  const player = useRef<Loaded | null>(null);
  const mounted = useRef(false);
  const [state, setState] = useState<'paused' | 'loading' | 'playing'>('paused');
  const [position, setPosition] = useState(0);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (!player.current) return;
      player.current.audio.pause();
      URL.revokeObjectURL(player.current.url);
      player.current = null;
    };
  }, []);

  // `timeupdate` fires only four times per second, which looks jumpy.
  useEffect(() => {
    if (state !== 'playing') return;
    let frame = requestAnimationFrame(function update() {
      if (player.current) setPosition(player.current.audio.currentTime);
      frame = requestAnimationFrame(update);
    });
    return () => cancelAnimationFrame(frame);
  }, [state]);

  const play = async () => {
    setState('loading');
    try {
      if (!player.current) {
        const loaded = await load(src);
        if (!mounted.current) {
          URL.revokeObjectURL(loaded.url);
          return;
        }
        player.current = loaded;
        const { audio } = loaded;
        audio.onplay = () => setState('playing');
        audio.onpause = () => setState('paused');
        audio.onended = () => {
          audio.currentTime = 0;
          setPosition(0);
        };
        audio.currentTime = position;
      }
      const { audio } = player.current;
      if (playing !== audio) playing?.pause();
      playing = audio;
      audio.playbackRate = speed;
      await audio.play();
    } catch (err) {
      setState('paused');
      // Pausing right after starting is not a problem.
      if (err instanceof DOMException && err.name === 'AbortError') return;
      showToast('This voice message could not be played', 'error');
    }
  };

  const seek = (seconds: number) => {
    setPosition(seconds);
    if (player.current) player.current.audio.currentTime = seconds;
  };

  const nextSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] ?? 1;
    setSpeed(next);
    if (player.current) player.current.audio.playbackRate = next;
  };

  const shownBars = bars.length > 0 ? bars : FALLBACK_BARS;
  const progress = duration > 0 ? position / duration : 0;
  const Icon = state === 'loading' ? LoaderCircle : state === 'playing' ? Pause : Play;
  return (
    <div className="flex w-64 max-w-full items-center gap-2.5 py-1">
      <button
        type="button"
        aria-label={state === 'playing' ? 'Pause voice message' : 'Play voice message'}
        disabled={state === 'loading'}
        onClick={() => (state === 'playing' ? player.current?.audio.pause() : void play())}
        className="grid size-10 shrink-0 place-items-center rounded-full bg-accent text-accent-ink hover:bg-accent-hover"
      >
        <Icon aria-hidden className={`size-5 ${state === 'loading' ? 'animate-spin' : ''}`} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="relative h-8 rounded has-focus-visible:outline-2 has-focus-visible:outline-accent">
          <div aria-hidden className="flex h-full items-center gap-px">
            {shownBars.map((height, index) => (
              <span
                key={index}
                style={{ height: `${Math.max(10, height)}%` }}
                className={`flex-1 rounded-full bg-accent ${index / shownBars.length < progress ? '' : 'opacity-35'}`}
              />
            ))}
          </div>
          <input
            type="range"
            aria-label="Position"
            aria-valuetext={`${formatDuration(position)} of ${formatDuration(duration)}`}
            min={0}
            max={duration}
            step={0.1}
            value={Math.min(position, duration)}
            onChange={(event) => seek(Number(event.target.value))}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </div>
        <p className="text-xs text-muted tabular-nums">
          {formatDuration(position > 0 ? position : duration)}
        </p>
      </div>
      <button
        type="button"
        onClick={nextSpeed}
        aria-label={`Playback speed ${speed}×`}
        title="Playback speed"
        className="min-h-8 w-10 shrink-0 rounded-full bg-black/5 text-xs font-semibold hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/20"
      >
        {speed}×
      </button>
    </div>
  );
}
