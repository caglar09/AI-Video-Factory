import type { NextConfig } from "next";
import { CONNECTIONS_HREF, MODELS_HREF, PROJECT_TABS } from "./src/lib/routes";

/**
 * Footage yüklemesi (api/footage) gövdeyi dosyanın kendisi olarak gönderir. Proxy çalışan her isteğin gövdesi Next
 * tarafından kopyalanır ve varsayılan 10 MB'ta sessizce kesilir (16.4.5, `proxyClientMaxBodySize`): büyük video kesik
 * kaydedilirdi. Sınır yükleme sınırının biraz üstünde; asıl sınırı ve 413'ü uç nokta verir. Resim yüklemesi
 * (api/gallery/upload, en çok 20 MB) footage sınırı daha küçük yazılsa da kesilmesin.
 */
const footageMb = Math.max(Number(process.env.YS_FOOTAGE_MAX_MB) || 1024, 20);

const config: NextConfig = {
  // Workspace paketleri derlenmemiş TypeScript kaynağı olarak gelir.
  transpilePackages: ["@ys/core", "@ys/db", "@ys/media-gateway", "@ys/pipeline", "@ys/storage", "@ys/video"],
  serverExternalPackages: ["@aws-sdk/client-s3", "postgres"],
  experimental: { proxyClientMaxBodySize: (footageMb + 1) * 1024 * 1024 },
  async rewrites() {
    return {
      beforeFiles: [{
        source: "/projects/:id/works/:workId",
        missing: [{ type: "query", key: "detail", value: "1" }],
        destination: "/projects/:id/works/:workId/resolve",
      }],
      afterFiles: [],
      fallback: [],
    };
  },
  async redirects() {
    const temporary = (source: string, destination: string) => ({ source, destination, permanent: false });
    // Hedef ekranı hazır olmadığı için kapalı duranlar (plan §9.2) ve açacak fazlar:
    //   /create/* ve /create Stüdyo'ya F10 (foto), F12 (video) ve F13 (kalanlar) ile açıldı
    //   hepsini kalıcı (308) yapmak: F28 (/episodes/<id> F16'da açıldı)
    // /videos listesi F24'te Kütüphane'nin video çipine taşındı; sorgu (series, q, style, sort) olduğu gibi geçer.
    const legacyListKeys = ["series", "q", "queue", "page"];
    return [
      ...legacyListKeys.map((key) => ({
        ...temporary("/", "/library?kind=video"),
        has: [{ type: "query" as const, key }],
        // Video paneli de `series` okur (`/?tool=video&series=…`): araçlı adres liste süzgeci değildir.
        missing: [{ type: "query" as const, key: "tool" }],
      })),
      temporary("/videos", "/library?kind=video"),
      temporary("/create/photo", "/?tool=photo"),
      temporary("/tools/photo", "/?tool=photo"),
      // Eski sekme adı (`kind=footage`) panelin kaynağıdır.
      ...["/create/video", "/tools/video"].flatMap((source) => [
        { ...temporary(source, "/?tool=video&source=:kind"), has: [{ type: "query" as const, key: "kind", value: "(?<kind>topic|footage|youtube|motion)" }] },
        temporary(source, "/?tool=video"),
      ]),
      ...["character", "game-asset", "model3d"].flatMap((kind) => [
        temporary(`/create/${kind}`, `/?tool=${kind}`),
        temporary(`/tools/${kind}`, `/?tool=${kind}`),
      ]),
      temporary("/create", "/"),
      temporary("/tools", "/"),
      temporary("/tools/model3d/:projectId/:workId", "/projects/:projectId/works/:workId?detail=1"),
      {
        ...temporary("/episodes/new", "/?tool=video&source=topic"),
        missing: [{ type: "query", key: "kind" }],
      },
      temporary("/episodes/new", "/?tool=video"),
      // Eski video adresi; sekme karması tarayıcıda kalır ve /videos/<id> onu durağa çevirir.
      temporary("/episodes/:id", "/videos/:id"),
      ...Object.entries(PROJECT_TABS).map(([kind, tab]) => temporary(
        `/projects/:id/${tab}`,
        kind === "library" ? "/projects/:id?view=library" : `/projects/:id?kind=${kind}`,
      )),
      temporary("/gallery", "/library"),
      temporary("/models", MODELS_HREF),
      temporary("/pricing", "/settings/pricing"),
      temporary("/prices", "/settings/pricing"),
      temporary("/rules", "/settings/rules"),
      temporary("/lessons", "/settings/lessons"),
      temporary("/costs", "/settings/costs"),
      temporary("/dev-tools", "/settings/dev-tools"),
      temporary("/settings/agents", CONNECTIONS_HREF),
      temporary("/settings", CONNECTIONS_HREF),
    ];
  },
};

export default config;
