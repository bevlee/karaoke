interface Props {
  pitch: number;
  onChange: (semitones: number) => void;
}

const MIN = -12;
const MAX = 12;

export default function PitchControl({ pitch, onChange }: Props) {
  const clamp = (v: number) => Math.max(MIN, Math.min(MAX, v));

  return (
    <div className="flex flex-col items-center gap-4 bg-gray-800 rounded-2xl p-6 w-full max-w-md">
      <h2 className="text-gray-300 text-xl font-semibold uppercase tracking-widest">Pitch</h2>

      <div className="text-6xl font-bold text-purple-400 w-32 text-center">
        {pitch > 0 ? `+${pitch}` : pitch}
      </div>

      <input
        type="range"
        min={MIN}
        max={MAX}
        step={1}
        value={pitch}
        onChange={e => onChange(Number(e.target.value))}
        className="w-full h-4 accent-purple-500 cursor-pointer"
      />
      <div className="flex justify-between w-full text-gray-500 text-sm">
        <span>{MIN}</span>
        <span>0</span>
        <span>+{MAX}</span>
      </div>

      <div className="flex gap-4 items-center mt-2">
        <button
          onClick={() => onChange(clamp(pitch - 1))}
          className="bg-gray-700 hover:bg-gray-600 text-white text-3xl w-16 h-16 rounded-full font-bold transition-colors"
        >
          −
        </button>
        <button
          onClick={() => onChange(0)}
          className="bg-gray-600 hover:bg-gray-500 text-white text-lg px-6 h-16 rounded-full font-semibold transition-colors"
        >
          Reset
        </button>
        <button
          onClick={() => onChange(clamp(pitch + 1))}
          className="bg-gray-700 hover:bg-gray-600 text-white text-3xl w-16 h-16 rounded-full font-bold transition-colors"
        >
          +
        </button>
      </div>
    </div>
  );
}
