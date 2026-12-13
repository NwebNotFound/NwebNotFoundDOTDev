// Run with Node after changing the synth. No licensed samples or user audio.
import { mkdirSync, writeFileSync } from "node:fs";
import { pattern } from "../public/design/studio-beat.js";
import { pcmWave } from "../public/design/studio-format.js";
const dir = new URL("../public/design/kit/", import.meta.url);
mkdirSync(dir, {recursive:true});
const rate = 44100;
for (const [name, lane, step] of [
  ["kick",0,0], ["snare",1,0], ["hat",2,0],
  ["bass-a",3,0], ["bass-e",3,8], ["bass-c",3,12],
]) {
  const masks = [0,0,0,0];
  masks[lane] = 1 << step;
  const samples = pattern({bpm:120, masks});
  const offset = Math.round(step * samples.length / 16);
  const wav = pcmWave(samples.slice(offset, offset + rate * .38), rate);
  writeFileSync(new URL(name + ".wav", dir), new Uint8Array(await wav.arrayBuffer()));
}
