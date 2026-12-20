/** A problem with the microphone, with a message that tells the user what to do. */
export class MicrophoneError extends Error {}

export async function openMicrophone(): Promise<MediaStream> {
  // Typed as always present, but browsers leave it out on pages without HTTPS.
  const devices = navigator.mediaDevices as MediaDevices | undefined;
  if (!devices) {
    throw new MicrophoneError('The microphone only works over HTTPS or on localhost.');
  }
  try {
    return await devices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : '';
    if (name === 'NotAllowedError') {
      throw new MicrophoneError(
        'Microphone access is blocked. Allow it in your browser settings and try again.',
      );
    }
    if (name === 'NotFoundError') {
      throw new MicrophoneError('No microphone was found. Connect one and try again.');
    }
    if (name === 'NotReadableError') {
      throw new MicrophoneError('The microphone is in use by another app.');
    }
    throw new MicrophoneError('The microphone could not be started.');
  }
}

export function closeStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}
