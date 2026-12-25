/** Remounts when the section changes, so each page arrives with one short movement. Today staggers its own tiles. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>;
}
