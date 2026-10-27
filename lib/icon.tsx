import { ImageResponse } from "next/og";

export function renderIcon(size: number, maskable = false) {
  const pad = maskable ? size * 0.2 : size * 0.1;
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "linear-gradient(145deg,#1b4a37,#0b1a14)" }}>
        <div style={{ width: size - pad * 2, height: size - pad * 2, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: maskable ? 0 : size * 0.22, color: "#c4f25a", fontSize: size * 0.56, fontWeight: 700, fontFamily: "serif" }}>
          D
        </div>
      </div>
    ),
    { width: size, height: size },
  );
}
