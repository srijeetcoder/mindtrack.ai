// MindTrack mark: a winding trail that loops back on itself — return to the
// exact mistake — ending in a sprout. Gold dot = the mistake you started from.
export default function Logo({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="MindTrack AI" focusable="false">
      <path d="M14 44 C14 28 26 16 38 20 C50 24 52 38 42 45 C34 51 24 46 25 37" fill="none" stroke="currentColor" strokeWidth="5.5" strokeLinecap="round" />
      <circle cx="14" cy="44" r="4" fill="#c9a45c" />
      <path d="M38 20 C38 12 44 7 51 7 C51 15 46 20 38 20Z" fill="#a8b394" />
      <path d="M38 20 C42 15 46 11 51 7" stroke="#3c4f3a" strokeWidth="1.6" fill="none" />
    </svg>
  );
}
