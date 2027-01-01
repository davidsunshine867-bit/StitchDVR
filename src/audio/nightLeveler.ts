/**
 * Night Whisper: keeps voices at a steady level and holds gunfire and explosions close to them.
 *
 * The browser's own compressor can't do this. It turns everything up again afterwards (8 dB or
 * more), reacts after a shot has begun, and works on each speaker pair without knowing how loud the
 * voices are. This one listens 8 ms ahead, so a shot is already turned down when it is heard.
 */
const NAME = "stitch-night-leveler";

const CODE = `registerProcessor("${NAME}", class extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const sr = sampleRate;
    this.ahead = Math.round(sr * 0.008);
    this.size = this.ahead + 1024;
    this.lines = [];
    this.pos = 0;
    this.strength = options.processorOptions.strength;
    this.port.onmessage = (e) => { this.strength = e.data; };
    // Voice level, in dB, measured between about 250 and 3500 Hz
    this.voiceDb = -26;
    // Finds the level of this movie quickly in the first seconds, then follows it slowly
    this.learning = 40;
    this.lift = 0;
    this.hpA = 1 - Math.exp(-2 * Math.PI * 250 / sr);
    this.lpA = 1 - Math.exp(-2 * Math.PI * 3500 / sr);
    this.hp = 0; this.lp = 0;
    this.blockSum = 0; this.blockN = 0;
    this.blockSize = Math.round(sr * 0.1);
    // Loudness over some milliseconds: quick to rise, slow to fall
    this.up = 1 - Math.exp(-1 / (sr * 0.003));
    this.down = 1 - Math.exp(-1 / (sr * 0.05));
    const step = 8 / sr;
    this.attack = 1 - Math.exp(-step / 0.0016);
    this.release = 1 - Math.exp(-step / 0.35);
    this.holdSteps = Math.round(0.12 / step);
    // Two groups in surround: the center with the voices, and everything else
    this.groups = [0, 1].map(() => ({ env: 0, want: 0, db: 0, hold: 0, gain: 1 }));
  }

  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    const channels = input.length, n = output[0].length;
    while (this.lines.length < output.length) this.lines.push(new Float32Array(this.size));
    const surround = channels >= 6;
    const TARGET = -24;
    const s = this.strength;
    const room = 9 - 8 * s;
    const slope = 1 - 1 / (4 + 16 * s);
    // Everything is measured against the voices as they are heard now, also in a movie with quiet ones
    const anchor = Math.max(-42, Math.min(TARGET + 4, this.voiceDb + this.lift));
    const peakTop = anchor + 17 - 8 * s;

    // How loud the voices are: the center, or what left and right share
    for (let i = 0; i < n; i++) {
      let v = 0;
      if (surround) {
        v = input[2][i];
        if (!this.centerDb) v = (input[0][i] + input[1][i]) * 0.5;
      } else if (channels > 1) v = (input[0][i] + input[1][i]) * 0.5;
      else if (channels) v = input[0][i];
      this.hp += (v - this.hp) * this.hpA;
      this.lp += (v - this.hp - this.lp) * this.lpA;
      this.blockSum += this.lp * this.lp;
      if (surround) this.centerSum = (this.centerSum || 0) + input[2][i] * input[2][i];
    }
    this.blockN += n;
    if (this.blockN >= this.blockSize) {
      const db = 10 * Math.log10(this.blockSum / this.blockN + 1e-12);
      // A movie without a center channel sends silence there
      if (surround) {
        if (this.centerSum / this.blockN > 1e-7) { this.centerDb = 1; this.centerQuiet = 0; }
        else if ((this.centerQuiet = (this.centerQuiet || 0) + 1) > 100) this.centerDb = 0;
      }
      this.blockSum = 0; this.blockN = 0; this.centerSum = 0;
      // Pauses and silence say nothing about the voices, and a bang only counts a little
      if (db > -52 && this.learning > 0) {
        this.learning--;
        this.voiceDb += Math.min(db - this.voiceDb, 5) * 0.1;
      } else if (db > -52 && db > this.voiceDb - 15) {
        const diff = Math.min(db - this.voiceDb, 5);
        this.voiceDb += diff * (diff > 0 ? 0.03 : 0.015);
      } else if (db > -52) this.voiceDb -= 0.1;
      const wanted = Math.max(-6, Math.min(12, TARGET - this.voiceDb));
      this.lift += (wanted - this.lift) * 0.2;
    }
    const lift = Math.pow(10, this.lift / 20);

    const count = surround ? 2 : 1;
    for (let at = 0; at < n; at += 8) {
      const end = Math.min(n, at + 8);
      for (let g = 0; g < count; g++) {
        const grp = this.groups[g];
        let peak = 0, top = 0;
        for (let i = at; i < end; i++) {
          let sum = 0;
          for (let c = 0; c < channels; c++) {
            if (surround && (c === 2) !== (g === 0)) continue;
            const x = input[c][i] * lift;
            sum += x * x;
            const a = x < 0 ? -x : x;
            if (a > peak) peak = a;
          }
          if (!surround && channels > 1) sum *= 0.5;
          grp.env += (sum - grp.env) * (sum > grp.env ? this.up : this.down);
          if (grp.env > top) top = grp.env;
        }
        const loudDb = 10 * Math.log10(top + 1e-12);
        const over = loudDb - (anchor + room - (surround && g === 1 ? 4 : 0));
        let want = over > 0 ? -over * slope : 0;
        const peakOver = 20 * Math.log10(peak + 1e-9) - peakTop + (surround && g === 1 ? 4 : 0);
        if (peakOver > 0 && -peakOver < want) want = -peakOver;
        if (want <= grp.want) { grp.want = want; grp.hold = this.holdSteps; }
        else if (grp.hold > 0) grp.hold--;
        else grp.want += (want - grp.want) * this.release;
        grp.db += (grp.want - grp.db) * this.attack;
        const next = Math.pow(10, grp.db / 20) * lift;
        const from = grp.gain, stepGain = (next - from) / (end - at);
        for (let c = 0; c < output.length; c++) {
          if (surround && (c === 2) !== (g === 0)) continue;
          const line = this.lines[c], src = input[c], out = output[c];
          let w = (this.pos + at) % this.size;
          let gain = from;
          for (let i = at; i < end; i++) {
            line[w] = src ? src[i] : 0;
            gain += stepGain;
            out[i] = line[(w - this.ahead + this.size) % this.size] * gain;
            w = w + 1 === this.size ? 0 : w + 1;
          }
        }
        grp.gain = next;
      }
    }
    this.pos = (this.pos + n) % this.size;
    return true;
  }
});`;

/** False if it can't run here; the browser's compressor is used then. */
export async function loadNightLeveler(ctx: BaseAudioContext): Promise<boolean> {
  if (!ctx.audioWorklet) return false;
  const url = URL.createObjectURL(new Blob([CODE], { type: "text/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
    return true;
  } catch (err) {
    console.warn("[KinetiField] Night leveler not available:", err);
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** strength: 0 to 1, how close loud sounds are held to the voices. */
export function createNightLeveler(ctx: BaseAudioContext, strength: number): AudioWorkletNode {
  return new AudioWorkletNode(ctx, NAME, { processorOptions: { strength } });
}
