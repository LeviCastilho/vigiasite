import type { SubmitEvent } from "react";

/**
 * Envia os campos sem recarregar a página. Fica no lugar de <form action>, que no
 * React 19 limpa tudo ao enviar: aqui, se der erro, o que foi digitado continua lá.
 */
export const onSubmit =
  (send: (form: FormData) => void) => (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    send(new FormData(event.currentTarget));
  };
