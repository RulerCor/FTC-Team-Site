// Each department has a distinct silhouette even at 20px. Keep custom folders neutral.
const shapes: Record<string, React.ReactNode> = {
  mechanical: (
    <>
      <path d="m12 2 8.7 5v10L12 22l-8.7-5V7Z" />
      <circle cx="12" cy="12" r="4.2" />
    </>
  ),
  electrical: (
    <>
      <rect x="5" y="5" width="14" height="14" rx="1" />
      <path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3M10 10h4v4h-4z" />
    </>
  ),
  outreach: (
    <>
      <path d="M3 9h5l10-5v15L8 14H3ZM8 9v5m1 1 1 6H6l-1-6m16-6v5" />
    </>
  ),
  it: (
    <>
      <path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 3l-4 18" />
    </>
  ),
  all: (
    <>
      <path d="m12 2 10 5-10 5L2 7Zm-10 10 10 5 10-5M2 17l10 5 10-5" />
    </>
  ),
};
export function SectionIcon({ id, size = 24 }: { id: string; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
    >
      {Object.hasOwn(shapes, id || 'all') ? shapes[id || 'all'] : <path d="M2 5h7l2 3h11v12H2zM2 11h20" />}
    </svg>
  );
}
