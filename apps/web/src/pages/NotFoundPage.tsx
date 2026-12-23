import { Link } from "react-router";
import { PageHeader } from "../components/ui";
import { buttonClass } from "../lib/button-class";

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="Página não encontrada">
        O endereço pode ter mudado ou você não tem acesso a ele.
      </PageHeader>
      <Link to="/" className={buttonClass("secondary")}>
        Voltar ao painel
      </Link>
    </>
  );
}
