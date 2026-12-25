// Ayrı süreçte kilit isteyen yardımcı (render yok): "go" gelince dener, işte "release" gelene kadar kalır.
const { ifRenderFree } = await import(process.env.LOCK_MODULE);
process.on("message", async (m) => {
  if (m !== "go") return;
  await ifRenderFree(
    () =>
      new Promise((resolve) => {
        process.once("message", resolve);
        process.send("in");
      }),
  );
  process.send("done");
});
process.send("ready");
