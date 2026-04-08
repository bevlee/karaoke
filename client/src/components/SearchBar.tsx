import { useState } from 'react';
import type { KeyboardEvent } from 'react';

interface Props {
  onSearch: (query: string) => void;
  isLoading: boolean;
}

export default function SearchBar({ onSearch, isLoading }: Props) {
  const [query, setQuery] = useState('');

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') onSearch(query);
  };

  return (
    <div className="flex gap-4 w-full max-w-3xl">
      <input
        type="text"
        value={query}
        onChange={e => setQuery(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder="Search for a song..."
        className="flex-1 bg-gray-800 text-white text-2xl px-6 py-4 rounded-xl border border-gray-600 focus:outline-none focus:border-purple-500 placeholder-gray-500"
      />
      <button
        onClick={() => onSearch(query)}
        disabled={isLoading}
        className="bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-2xl px-8 py-4 rounded-xl font-semibold transition-colors"
      >
        {isLoading ? '...' : 'Search'}
      </button>
    </div>
  );
}
