/**
 * Sites fictícios da demonstração. O domínio .example é reservado e nunca existe na
 * internet, então o worker não tem o que checar: a medição é inventada aqui.
 *
 * O resultado depende só do site e do instante. Por isso o histórico montado de uma vez e
 * as checagens que o worker grava depois contam a mesma história.
 */

type Outage = {
  /** Repete a cada tantos dias, sempre no mesmo horário de São Paulo. */
  everyDays: number;
  startsAt: `${number}:${number}`;
  minutes: number;
  statusCode: number | null;
  error: string;
};

type SimulatedSite = {
  client: string;
  name: string;
  url: string;
  slug: string;
  intervalMinutes: number;
  averageMs: number;
  /** Dias até o certificado vencer. Não diminui: é um cenário, não um calendário. */
  certificateDays: number;
  outage?: Outage;
};

export const sites: [SimulatedSite, ...SimulatedSite[]] = [
  {
    client: "Padaria Dois Fornos",
    name: "Padaria Dois Fornos",
    url: "https://padaria-dois-fornos.example/",
    slug: "demo-padaria-dois-fornos",
    intervalMinutes: 5,
    averageMs: 240,
    certificateDays: 71,
    outage: {
      everyDays: 9,
      startsAt: "14:20",
      minutes: 25,
      statusCode: 503,
      error: "O servidor respondeu com erro 503",
    },
  },
  {
    client: "Clínica Vila Serena",
    name: "Clínica Vila Serena",
    url: "https://clinica-vila-serena.example/",
    slug: "demo-clinica-vila-serena",
    intervalMinutes: 5,
    averageMs: 380,
    certificateDays: 45,
    outage: {
      everyDays: 13,
      startsAt: "03:05",
      minutes: 50,
      statusCode: null,
      error: "Sem resposta em 10 segundos",
    },
  },
  {
    client: "Pet Shop Focinho Feliz",
    name: "Pet Shop Focinho Feliz",
    url: "https://focinho-feliz.example/",
    slug: "demo-focinho-feliz",
    intervalMinutes: 15,
    averageMs: 610,
    certificateDays: 9,
    // Mais curto que uma semana: o gráfico de 7 dias sempre tem uma queda para mostrar.
    outage: {
      everyDays: 5,
      startsAt: "09:40",
      minutes: 45,
      statusCode: 502,
      error: "O servidor respondeu com erro 502",
    },
  },
  {
    client: "Escola Girassol Azul",
    name: "Escola Girassol Azul",
    url: "https://escola-girassol-azul.example/",
    slug: "demo-escola-girassol-azul",
    intervalMinutes: 15,
    averageMs: 190,
    certificateDays: 118,
  },
];

export type SimulatedCheck = {
  ok: boolean;
  statusCode: number | null;
  responseMs: number | null;
  sslExpiresAt: Date | null;
  error: string | null;
};

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** São Paulo não tem horário de verão. Conta fixa, porque roda dezenas de milhares de vezes. */
const UTC_OFFSET = 3 * 60 * MINUTE;

/** Undefined quando o endereço não é de um site fictício e precisa ser checado de verdade. */
export function simulateCheck(url: string, at: Date): SimulatedCheck | undefined {
  const site = sites.find((candidate) => candidate.url === url);
  if (!site) return undefined;

  const midnight = at.getTime() - ((at.getTime() - UTC_OFFSET) % DAY);
  const outage = site.outage;
  const down = outage && isDown(outage, midnight, at.getTime());
  if (down && outage.statusCode === null) {
    return {
      ok: false,
      statusCode: null,
      responseMs: null,
      sslExpiresAt: null,
      error: outage.error,
    };
  }

  const dayShare = (at.getTime() - midnight) / DAY;
  // Mais lento no meio da tarde e mais rápido de madrugada.
  const rush = 1 + 0.25 * Math.sin(2 * Math.PI * (dayShare - 0.375));
  const chance = noise(Math.floor(at.getTime() / MINUTE) + site.averageMs);
  const spike = chance > 0.985 ? 2.6 : 1;
  return {
    ok: !down,
    statusCode: down ? outage.statusCode : 200,
    responseMs: Math.round(site.averageMs * rush * (0.85 + 0.3 * chance) * spike),
    sslExpiresAt: new Date(midnight + (site.certificateDays + 1) * DAY - 1000),
    error: down ? outage.error : null,
  };
}

function isDown(outage: Outage, midnight: number, at: number): boolean {
  if (Math.round(midnight / DAY) % outage.everyDays !== 0) return false;
  const [hour, minute] = outage.startsAt.split(":").map(Number);
  const start = midnight + (hour! * 60 + minute!) * MINUTE;
  return at >= start && at < start + outage.minutes * MINUTE;
}

/** Número entre 0 e 1 que parece sorteado, mas é sempre o mesmo para a mesma entrada. */
function noise(seed: number): number {
  const value = Math.sin(seed * 12.9898) * 43_758.5453;
  return value - Math.floor(value);
}
