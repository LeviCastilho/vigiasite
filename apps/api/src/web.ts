import path from "node:path";
import express from "express";
import { unknownRoute } from "./errors";

/** Entrega o painel gerado pelo Vite. As rotas da tela caem todas no index.html. */
export function webRoutes(dir: string): express.Router {
  const router = express.Router();
  // O nome destes arquivos muda a cada build, então o navegador pode guardar para sempre.
  router.use(
    "/assets",
    express.static(path.join(dir, "assets"), { immutable: true, maxAge: "1y" }),
    // Um arquivo de versão antiga precisa ser 404: o index.html no lugar dele quebraria a tela.
    unknownRoute,
  );
  router.use(express.static(dir, { index: false }));
  router.get("/{*path}", (_req, res) => {
    res.sendFile("index.html", {
      root: dir,
      cacheControl: false,
      headers: { "Cache-Control": "no-cache" },
    });
  });
  return router;
}
