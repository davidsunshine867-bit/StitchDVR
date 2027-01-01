/**
 * Channel layouts for the KinetiField audio engine.
 *
 * Web Audio can only mix mono, stereo, quad and 5.1 by itself. Anything else (7.1, 5.0, 6.1...)
 * silently loses every channel after the second one, and stereo-only nodes do the same to 5.1.
 * So every movie is first spread over one fixed 8 channel order, and then folded to the speakers
 * that Windows really has. The mixing levels are the ones the browser uses without the EQ.
 *
 * Fixed order (the browser's own 7.1 order): L, R, C, LFE, back L, back R, side L, side R.
 */
export const FULL_CHANNELS = 8;

const HALF_POWER = Math.SQRT1_2;

/** One connection: input channel, output channel, level. */
type Route = readonly [from: number, to: number, level: number];

/** Also right for stereo, and for a source whose channel count is not known yet: nothing is lost. */
const FROM_51: Route[] = [
  [0, 0, 1],
  [1, 1, 1],
  [2, 2, 1],
  [3, 3, 1],
  [4, 6, 1],
  [5, 7, 1],
  [6, 4, 1],
  [7, 5, 1],
];

const SOURCE_ROUTES: Record<number, Route[]> = {
  1: [
    [0, 0, 1],
    [0, 1, 1],
  ],
  // L, R, C, back center
  4: [
    [0, 0, 1],
    [1, 1, 1],
    [2, 2, 1],
    [3, 6, HALF_POWER],
    [3, 7, HALF_POWER],
  ],
  // 5.0: L, R, C, side L, side R
  5: [
    [0, 0, 1],
    [1, 1, 1],
    [2, 2, 1],
    [3, 6, 1],
    [4, 7, 1],
  ],
  // 6.1: L, R, C, LFE, back center, side L, side R
  7: [
    [0, 0, 1],
    [1, 1, 1],
    [2, 2, 1],
    [3, 3, 1],
    [4, 4, HALF_POWER],
    [4, 5, HALF_POWER],
    [5, 6, 1],
    [6, 7, 1],
  ],
  8: [0, 1, 2, 3, 4, 5, 6, 7].map((ch): Route => [ch, ch, 1]),
};

export function routesForSource(channels: number): Route[] {
  return SOURCE_ROUTES[channels] ?? FROM_51;
}

/** Full order to left and right, with the voices, the surrounds and the bass channel mixed in. */
export const TO_STEREO: Route[] = [
  [0, 0, 1],
  [1, 1, 1],
  [2, 0, HALF_POWER],
  [2, 1, HALF_POWER],
  [3, 0, HALF_POWER],
  [3, 1, HALF_POWER],
  [4, 0, HALF_POWER],
  [5, 1, HALF_POWER],
  [6, 0, HALF_POWER],
  [7, 1, HALF_POWER],
];

/** Full order to 5.1 speakers (L, R, C, LFE, surround L, surround R). */
export const TO_51: Route[] = [
  [0, 0, 1],
  [1, 1, 1],
  [2, 2, 1],
  [3, 3, 1],
  [4, 4, HALF_POWER],
  [5, 5, HALF_POWER],
  [6, 4, 1],
  [7, 5, 1],
];

export interface ChannelMatrix {
  input: ChannelSplitterNode;
  output: ChannelMergerNode;
  setRoutes: (routes: Route[]) => void;
}

export function createChannelMatrix(
  ctx: BaseAudioContext,
  outputs: number,
  routes: Route[],
): ChannelMatrix {
  const input = ctx.createChannelSplitter(FULL_CHANNELS);
  const output = ctx.createChannelMerger(outputs);
  let gains: GainNode[] = [];
  let current: Route[] | null = null;
  const setRoutes = (next: Route[]) => {
    if (next === current) return;
    current = next;
    input.disconnect();
    gains.forEach((g) => g.disconnect());
    gains = next.map(([from, to, level]) => {
      const g = ctx.createGain();
      g.gain.value = level;
      input.connect(g, from);
      g.connect(output, 0, to);
      return g;
    });
  };
  setRoutes(routes);
  return { input, output, setRoutes };
}

const PROBE_NAME = "stitch-channel-probe";
const PROBE_CODE = `registerProcessor("${PROBE_NAME}", class extends AudioWorkletProcessor {
  constructor() { super(); this.n = 0; }
  process(inputs) {
    const n = inputs[0].length;
    if (n && n !== this.n) { this.n = n; this.port.postMessage(n); }
    return true;
  }
});`;

/** Loads the small helper that reports how many channels a movie has. False if it can't run here. */
export async function loadChannelProbe(ctx: BaseAudioContext): Promise<boolean> {
  if (!ctx.audioWorklet) return false;
  const url = URL.createObjectURL(new Blob([PROBE_CODE], { type: "text/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
    return true;
  } catch (err) {
    console.warn("[KinetiField] Channel probe not available:", err);
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Calls onCount whenever the source's channel count changes. The probe itself is silent. */
export function probeChannels(
  ctx: BaseAudioContext,
  source: AudioNode,
  silentOutput: AudioNode,
  onCount: (channels: number) => void,
): void {
  const probe = new AudioWorkletNode(ctx, PROBE_NAME, {
    numberOfInputs: 1,
    numberOfOutputs: 1,
    outputChannelCount: [1],
  });
  probe.port.onmessage = (e) => onCount(Number(e.data));
  source.connect(probe);
  probe.connect(silentOutput);
}
