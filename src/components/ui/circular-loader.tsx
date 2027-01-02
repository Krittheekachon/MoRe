export function CircularLoader({ label = "กำลังโหลดข้อมูล…" }: { label?: string }) {
  return (
    <div className="circular-loader" role="status" aria-live="polite" aria-busy="true">
      <div className="circular-loader-ring" aria-hidden="true">
        <svg viewBox="0 0 56 56" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle className="circular-loader-track" cx="28" cy="28" r="23" />
          <circle className="circular-loader-arc" cx="28" cy="28" r="23" pathLength="100" />
        </svg>
      </div>
      <p className="circular-loader-label">{label}</p>
    </div>
  );
}
