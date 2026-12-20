/** Plays simple tones, so no sound files are needed. */

const PATTERNS = {
  incoming: { frequencies: [660, 880], beepMs: 180, repeatMs: 1500, volume: 0.15 },
  outgoing: { frequencies: [440], beepMs: 900, repeatMs: 3000, volume: 0.05 },
};

let context: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | undefined;

function beep(audio: AudioContext, pattern: (typeof PATTERNS)[keyof typeof PATTERNS]): void {
  pattern.frequencies.forEach((frequency, index) => {
    const start = audio.currentTime + (index * pattern.beepMs) / 1000;
    const end = start + pattern.beepMs / 1000;
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = frequency;
    // Fading in and out avoids a click.
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(pattern.volume, start + 0.02);
    gain.gain.setValueAtTime(pattern.volume, end - 0.04);
    gain.gain.linearRampToValueAtTime(0, end);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(end);
  });
}

export function startRinging(kind: keyof typeof PATTERNS): void {
  stopRinging();
  const audio = new AudioContext();
  context = audio;
  // Browsers stay silent until the user has interacted with the page.
  beep(audio, PATTERNS[kind]);
  timer = setInterval(() => beep(audio, PATTERNS[kind]), PATTERNS[kind].repeatMs);
}

export function stopRinging(): void {
  clearInterval(timer);
  void context?.close();
  context = null;
}
