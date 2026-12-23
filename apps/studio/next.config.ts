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
    const legacyRedirect = (source: string, destination: string) => ({ source, destination, permanent: true });
    // Hedef ekranı hazır olmadığı için kapalı duranlar (plan §9.2) ve açacak fazlar:
    //   /create/* ve /create Stüdyo'ya F10 (foto), F12 (video) ve F13 (kalanlar) ile açıldı
    // /videos listesi F24'te Kütüphane'nin video çipine taşındı; sorgu (series, q, style, sort) olduğu gibi geçer.
    const legacyListKeys = ["series", "q", "queue", "page", "status", "stylePack"];
    return [
      ...legacyListKeys.map((key) => ({
        ...legacyRedirect("/", "/library?kind=video"),
        has: [{ type: "query" as const, key }],
        // Video paneli de `series` okur (`/?tool=video&series=…`): araçlı adres liste süzgeci değildir.
        missing: [{ type: "query" as const, key: "tool" }],
      })),
      legacyRedirect("/videos", "/library?kind=video"),
      legacyRedirect("/create/photo", "/?tool=photo"),
      legacyRedirect("/tools/photo", "/?tool=photo"),
      // Eski sekme adı (`kind=footage`) panelin kaynağıdır.
      ...["/create/video", "/tools/video"].flatMap((source) => [
        { ...legacyRedirect(source, "/?tool=video&source=:kind"), has: [{ type: "query" as const, key: "kind", value: "(?<kind>topic|footage|youtube|motion)" }] },
        legacyRedirect(source, "/?tool=video"),
      ]),
      ...["character", "game-asset", "model3d"].flatMap((kind) => [
        legacyRedirect(`/create/${kind}`, `/?tool=${kind}`),
        legacyRedirect(`/tools/${kind}`, `/?tool=${kind}`),
      ]),
      legacyRedirect("/create", "/"),
      legacyRedirect("/tools", "/"),
      legacyRedirect("/tools/model3d/:projectId/:workId", "/projects/:projectId/works/:workId?detail=1"),
      {
        ...legacyRedirect("/episodes/new", "/?tool=video&source=topic"),
        missing: [{ type: "query", key: "kind" }],
      },
      legacyRedirect("/episodes/new", "/?tool=video"),
      // Eski video adresi; sekme karması tarayıcıda kalır ve /videos/<id> onu durağa çevirir.
      legacyRedirect("/episodes/:id", "/videos/:id"),
      // Proje galerisi artık Kütüphane'nin proje süzgecidir; eski süzgeç alanları (characterId, stylePack, q…)
      // sorguyla geçer. Sistem projesinin işleri Kütüphane'de "projesiz" sayılır.
      ...["/projects/:id/library", "/projects/:id"].flatMap((source) => {
        const view = source.endsWith("library") ? {} : { has: [{ type: "query" as const, key: "view", value: "library" }] };
        return [
          { ...legacyRedirect(source.replace(":id", "projesiz"), "/library?project=none"), ...view },
          { ...legacyRedirect(source, "/library?project=:id"), ...view },
        ];
      }),
      ...Object.entries(PROJECT_TABS).map(([kind, tab]) => legacyRedirect(`/projects/:id/${tab}`, `/projects/:id?kind=${kind}`)),
      legacyRedirect("/gallery", "/library"),
      legacyRedirect("/models", MODELS_HREF),
      legacyRedirect("/pricing", "/settings/pricing"),
      legacyRedirect("/prices", "/settings/pricing"),
      legacyRedirect("/rules", "/settings/rules"),
      legacyRedirect("/lessons", "/settings/lessons"),
      legacyRedirect("/costs", "/settings/costs"),
      legacyRedirect("/dev-tools", "/settings/dev-tools"),
      legacyRedirect("/settings/agents", CONNECTIONS_HREF),
      legacyRedirect("/settings", CONNECTIONS_HREF),
    ];
  },
};

export default config;
