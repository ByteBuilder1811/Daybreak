export default function Loading() {
  return (
    <div aria-busy="true" aria-label="Loading">
      <div className="skeleton mb-6 h-12 w-44" />
      <div className="skeleton h-80" />
      <div className="skeleton mt-6 h-20" />
      <div className="skeleton mt-6 h-48" />
    </div>
  );
}
