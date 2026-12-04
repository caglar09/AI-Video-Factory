# Katkı rehberi

Küçük ve odaklı bir dal açın, değişikliğin nedenini ve test kanıtını açıklayarak `main` dalına PR gönderin. Geliştirme için Node.js 24+ ve `package.json` içinde sabitlenmiş pnpm 11.25.0 gerekir; `pnpm install` ve `pnpm doctor:setup` ile başlayın (`setup`, pnpm'in kendi komutudur). `.env` dosyasını commit etmeyin.

Kod yorumları Türkçe yazılır. Stüdyo metinleri `msg()`/i18n üzerinden hem Türkçe hem İngilizce eklenir; hata ve log metinleri `LocalizedError` ve `packages/core/src/messages/` kataloğunu kullanır. Testler gerçek sağlayıcı çağrısı yapmaz; ajan ve medya geçitlerini sahteler. Bağımlılık sürümlerini tam sabitleyin.

PR öncesinde şu komutlar geçmeli:

```sh
pnpm typecheck && pnpm test && pnpm test:coverage
```

Satır, dal, fonksiyon ve ifade kapsamı %100'dür. Yeni davranışlara test ekleyin; kapsam eşiğini düşürmeyin.
