/** A 1x1 PNG. */
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** Writes one EBML element: id, 8-byte size, data. */
function element(id: string, data: Buffer): Buffer {
  const size = Buffer.alloc(8);
  size.writeBigUInt64BE(BigInt(data.length) | (1n << 56n));
  return Buffer.concat([Buffer.from(id, 'hex'), size, data]);
}

function uint(id: string, value: number): Buffer {
  const data = Buffer.alloc(4);
  data.writeUInt32BE(value);
  return element(id, data);
}

const text = (id: string, value: string) => element(id, Buffer.from(value));

/**
 * Builds a WebM recording of the given length. Like real MediaRecorder output, its header does
 * not say how long it is; that only follows from the times of the audio blocks.
 */
export function webm(durationMs: number): Buffer {
  const opusHead = Buffer.from('4f707573486561640101380180bb0000000000', 'hex');
  const audio = element(
    'e1',
    Buffer.concat([element('b5', Buffer.from('473b8000', 'hex')), uint('9f', 1)]),
  );
  const track = element(
    'ae',
    Buffer.concat([
      uint('d7', 1),
      uint('73c5', 1),
      uint('83', 2),
      text('86', 'A_OPUS'),
      element('63a2', opusHead),
      audio,
    ]),
  );
  const clusters: Buffer[] = [];
  for (let time = 0; time < durationMs; time += 1000) {
    // Track 1, time 0 within the cluster, keyframe, then one Opus frame.
    const block = element('a3', Buffer.from('81000080fcfffe', 'hex'));
    clusters.push(element('1f43b675', Buffer.concat([uint('e7', time), block])));
  }
  return Buffer.concat([
    element(
      '1a45dfa3',
      Buffer.concat([
        uint('4286', 1),
        uint('42f7', 1),
        uint('42f2', 4),
        uint('42f3', 8),
        text('4282', 'webm'),
        uint('4287', 4),
        uint('4285', 2),
      ]),
    ),
    element(
      '18538067',
      Buffer.concat([
        element('1549a966', uint('2ad7b1', 1_000_000)),
        element('1654ae6b', track),
        ...clusters,
      ]),
    ),
  ]);
}
