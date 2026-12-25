/** The mark: the sun half above the horizon. */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden className="shrink-0">
      <rect width="28" height="28" rx="14" fill="var(--pop)" />
      <path d="M7.5 17a6.5 6.5 0 0 1 13 0Z" fill="#16140f" />
      <path d="M5.5 20.25h17" stroke="#16140f" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}
export function Logo() {
  return <span className="inline-flex items-center gap-2.5 wide text-lg font-bold"><Mark /> Daybreak</span>;
}
