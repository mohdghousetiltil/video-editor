// The finish on spoken lines: video models and cheap voices come out dry and sharp, as if recorded in a vacuum. The
// finish softens the harsh frequencies, evens the level and adds a little room (see room). Optional per character
// pitch, in semitones. Timing never changes, so lips stay in step. Applied to speech only, never to the narrator.
const WARM = "highpass=f=90,equalizer=f=220:t=q:w=1:g=-1.5,equalizer=f=3600:t=q:w=1.2:g=-3.5,equalizer=f=7800:t=q:w=1:g=-2," +
  "acompressor=threshold=-20dB:ratio=2:attack=12:release=180"; // the room is added below
// A little room: the voice is convolved with a quarter second of fading noise, thousands of tiny reflections as in a
// real room, mixed well under the dry voice. The noise has a fixed seed, so every shot sits in the same room.
const room = (tag) => `aformat=sample_rates=48000:channel_layouts=stereo,asplit[rd${tag}][rs${tag}];` +
  `anoisesrc=r=48000:c=white:a=0.5:d=0.25:seed=7,afade=t=out:st=0:d=0.25:curve=exp,highpass=f=200,lowpass=f=5000,adelay=12[ri${tag}];` +
  `[rs${tag}][ri${tag}]afir=dry=1:wet=1[rw${tag}];[rd${tag}][rw${tag}]amix=inputs=2:weights='1 4':normalize=0:duration=first`;
const steps = (v) => Math.max(-3, Math.min(3, Math.round(Number(v) || 0)));
// rubber = this ffmpeg has the rubberband filter (keeps the voice's character); without it a resample does the shift
function pitchFilter(semitones, rubber = true) {
  const n = steps(semitones);
  if (!n) return "";
  const r = Math.pow(2, n / 12).toFixed(6);
  return rubber ? `rubberband=pitch=${r}:formant=preserved:pitchq=quality` : `aresample=48000,asetrate=48000*${r},aresample=48000,atempo=${(1 / r).toFixed(6)}`;
}
// the filters for one shot's speech track ("" = leave it as it is). A shot the narrator speaks in is left alone;
// pitch is only moved when one character speaks in the shot
function shotFilter({ lines = [], narrated = false, finish = true, pitch = {}, rubber = true, tag = 0, roomy = true }) {
  if (!lines.length || narrated) return "";
  const who = [...new Set(lines.map((l) => l.who))];
  return [who.length === 1 ? pitchFilter(pitch[who[0]], rubber) : "", finish ? WARM + (roomy ? "," + room(tag) : "") : ""].filter(Boolean).join(",");
}
module.exports = { WARM, room, pitchFilter, shotFilter, steps };
