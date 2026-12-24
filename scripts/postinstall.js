// Roda sozinho depois de cada `npm install`.
import { execSync } from "node:child_process";

const run = (command) => execSync(command, { stdio: "inherit" });

run("npm run db:generate");

// Há hospedagem que instala as dependências mas não oferece um comando de build
// para escolher. Em produção, o painel e a API já saem prontos da instalação.
if (process.env.NODE_ENV === "production") run("npm run build");
