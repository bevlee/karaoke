# Audio Pitch Shifting - Future Improvements

Currently using Tone.js `PitchShift` with tuned granular parameters (windowSize: 0.1s). Works reasonably well but has inherent limitations of Web Audio API granular approach.

## Option 1: Server-side Rubber Band

[Rubber Band Library](https://breakfastquay.com/rubberband/) is the gold standard for time-stretching and pitch shifting. Install via `brew install rubberband`, then process audio server-side before streaming:

```bash
rubberband -p <semitones> input.webm output.webm
```

- Best quality available for pitch shifting full mixes
- Adds server-side processing time (a few seconds per song)
- Could be done as part of a preload/cache pipeline

## Option 2: SoundTouch.js (Client-side WASM)

[SoundTouch.js](https://github.com/nicholasgasior/soundtouch-js) — WebAssembly port of the SoundTouch library. Uses WSOLA (waveform similarity overlap-add) algorithm which handles polyphonic audio better than granular synthesis.

- Runs in the browser, no server processing needed
- Better quality than Tone.js PitchShift for full mixes
- More CPU-intensive on the client
