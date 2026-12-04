import type { NextConfig } from "next";

/**
 * Footage yüklemesi (api/footage) gövdeyi dosyanın kendisi olarak gönderir. Proxy çalışan her isteğin gövdesi Next
 * tarafından kopyalanır ve varsayılan 10 MB'ta sessizce kesilir (16.4.5, `proxyClientMaxBodySize`): büyük video kesik
 * kaydedilirdi. Sınır yükleme sınırının biraz üstünde; asıl sınırı ve 413'ü uç nokta verir.
 */
const footageMb = Number(process.env.YS_FOOTAGE_MAX_MB) || 1024;

const config: NextConfig = {
  // Workspace paketleri derlenmemiş TypeScript kaynağı olarak gelir.
  transpilePackages: ["@ys/core", "@ys/db", "@ys/media-gateway", "@ys/pipeline", "@ys/storage", "@ys/video"],
  serverExternalPackages: ["@aws-sdk/client-s3", "postgres"],
  experimental: { proxyClientMaxBodySize: (footageMb + 1) * 1024 * 1024 },
  async redirects() {
    return [
      { source: "/", has: [{ type: "query", key: "series" }], destination: "/videos", permanent: true },
      { source: "/", has: [{ type: "query", key: "q" }], destination: "/videos", permanent: true },
      { source: "/", has: [{ type: "query", key: "queue" }], destination: "/videos", permanent: true },
      { source: "/", has: [{ type: "query", key: "page" }], destination: "/videos", permanent: true },
      { source: "/tools", destination: "/create", permanent: true },
      { source: "/tools/model3d/:projectId/:workId", destination: "/projects/:projectId/works/:workId", permanent: true },
      { source: "/tools/:kind", destination: "/create/:kind", permanent: true },
      { source: "/episodes/new", missing: [{ type: "query", key: "kind" }], destination: "/create/video?kind=topic", permanent: true },
      { source: "/episodes/new", destination: "/create/video", permanent: true },
      { source: "/gallery", destination: "/library", permanent: true },
      { source: "/models", destination: "/settings/agents", permanent: true },
      { source: "/pricing", destination: "/settings/pricing", permanent: true },
      { source: "/prices", destination: "/settings/pricing", permanent: true },
      { source: "/rules", destination: "/settings/rules", permanent: true },
      { source: "/lessons", destination: "/settings/lessons", permanent: true },
      { source: "/costs", destination: "/settings/costs", permanent: true },
      { source: "/dev-tools", destination: "/settings/dev-tools", permanent: true },
      { source: "/settings", destination: "/settings/agents", permanent: true },
    ];
  },
};

export default config;
