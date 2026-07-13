import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // SSE(text/event-stream)が圧縮バッファリングで遅延しないようにする(ローカルアプリのため圧縮不要)
  compress: false,
};

export default nextConfig;
