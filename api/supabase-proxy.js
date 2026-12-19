// Proxy same-origin (Vercel serverless) para as consultas do painel admin.
//
// Por quê: em 17/12/2026 as consultas autenticadas do navegador direto ao
// Supabase penduravam por >20s de forma intermitente, embora o banco
// respondesse em <1s em testes externos. Repassando server-side pela
// própria origem (escala-facil-seven.vercel.app/api/...), o navegador só
// fala com a Vercel e quem chama o PostgREST é a função.
//
// Contrato:
//   POST /api/supabase-proxy  { "caminho": "rpc/admin_painel", "corpo": {} }
//   POST /api/supabase-proxy  { "caminho": "planos?select=...", "metodo": "GET" }
//   GET  /api/supabase-proxy?caminho=planos%3Fselect%3D...
// O header Authorization do usuário é repassado como veio (nunca logado);
// a apikey sai das variáveis de ambiente do servidor. Só caminhos da
// allowlist abaixo passam — isto NÃO é um proxy aberto para o PostgREST.

const TIMEOUT_PADRAO_MS = 8_000;
const TIMEOUT_MAX_MS = 30_000;

// Permite à função serverless viver até 30s (lista de colaboradores
// em background pede esse orçamento; o padrão da Vercel pode ser menor).
export const config = { maxDuration: 30 };

// Allowlist estrita: RPCs do painel (POST) e tabelas de monetização (GET).
const PERMITIDOS = [
  { padrao: /^rpc\/(eh_admin|admin_painel|admin_resumo|admin_colaboradores|admin_listar_admins|admin_definir_admin|admin_definir_turma|admin_definir_cobertura|admin_agendar_banco|admin_remover_banco|admin_bancos_agendados|admin_cobertura|admin_banco_saldos|admin_banco_movimentacoes|admin_banco_lancar|admin_definir_banco_config|banco_configuracao)$/, metodo: 'POST' },
  { padrao: /^planos(\?[A-Za-z0-9_=&.,%*()-]+)?$/, metodo: 'GET' },
  { padrao: /^espacos_anuncio(\?[A-Za-z0-9_=&.,%*()-]+)?$/, metodo: 'GET' },
];

function responder(res, status, corpo) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  // Marca que a resposta veio DESTE proxy (e não de uma página 404
  // estática): o cliente usa isso para decidir o fallback direto.
  res.setHeader('X-Escala-Proxy', '1');
  res.end(JSON.stringify(corpo));
}

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    // A Vercel já entrega req.body parseado quando é JSON; em outros
    // ambientes (node puro) lemos o stream.
    if (req.body !== undefined && req.body !== null) {
      if (typeof req.body === 'string') {
        try { resolve(req.body ? JSON.parse(req.body) : {}); } catch { reject(new Error('json')); }
      } else {
        resolve(req.body);
      }
      return;
    }
    let bruto = '';
    req.on('data', (trecho) => {
      bruto += trecho;
      if (bruto.length > 65_536) reject(new Error('grande'));
    });
    req.on('end', () => {
      try { resolve(bruto ? JSON.parse(bruto) : {}); } catch { reject(new Error('json')); }
    });
    req.on('error', reject);
  });
}

export default async function handler(req, res) {
  const baseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '';
  if (!baseUrl || !anonKey) {
    return responder(res, 500, {
      message: 'proxy sem configuração (faltam SUPABASE_URL/SUPABASE_ANON_KEY ou as VITE_ equivalentes)',
      code: 'proxy_sem_config',
    });
  }

  let caminho;
  let corpo;
  let metodoPedido;
  let timeoutMs = TIMEOUT_PADRAO_MS;
  try {
    if (req.method === 'GET') {
      const url = new URL(req.url, 'http://localhost');
      caminho = url.searchParams.get('caminho') ?? '';
      metodoPedido = 'GET';
    } else if (req.method === 'POST') {
      const dados = await lerCorpo(req);
      caminho = typeof dados?.caminho === 'string' ? dados.caminho : '';
      corpo = dados?.corpo;
      metodoPedido = typeof dados?.metodo === 'string' ? dados.metodo.toUpperCase() : undefined;
      if (Number.isFinite(dados?.timeoutMs)) {
        timeoutMs = Math.min(TIMEOUT_MAX_MS, Math.max(1_000, Math.round(dados.timeoutMs)));
      }
    } else {
      return responder(res, 405, { message: 'método não permitido', code: 'proxy_metodo' });
    }
  } catch {
    return responder(res, 400, { message: 'corpo inválido', code: 'proxy_corpo_invalido' });
  }

  // Normaliza e valida contra a allowlist (sem .., sem URL absoluta,
  // sem barra inicial escapando do /rest/v1/).
  caminho = caminho.trim().replace(/^\/+/, '');
  const regra = PERMITIDOS.find((r) => r.padrao.test(caminho));
  if (!regra || caminho.includes('..') || caminho.includes('://')) {
    return responder(res, 400, { message: 'caminho não permitido', code: 'proxy_caminho_negado' });
  }
  const metodo = regra.metodo;
  if (metodoPedido && metodoPedido !== metodo) {
    return responder(res, 400, { message: 'método não permitido para este caminho', code: 'proxy_metodo' });
  }

  const autorizacao = req.headers?.authorization;
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), timeoutMs);
  try {
    const resp = await fetch(`${baseUrl}/rest/v1/${caminho}`, {
      method: metodo,
      headers: {
        apikey: anonKey,
        Authorization: autorizacao || `Bearer ${anonKey}`,
        ...(metodo === 'POST' ? { 'Content-Type': 'application/json' } : {}),
      },
      body: metodo === 'POST' ? JSON.stringify(corpo ?? {}) : undefined,
      signal: controle.signal,
    });
    const texto = await resp.text();
    let dados = null;
    try { dados = texto ? JSON.parse(texto) : null; } catch { dados = { message: texto }; }
    return responder(res, resp.status, dados);
  } catch (e) {
    if (controle.signal.aborted) {
      return responder(res, 504, {
        message: `tempo limite excedido no proxy (${Math.round(timeoutMs / 1000)}s)`,
        code: 'proxy_timeout',
        timeout: true,
      });
    }
    // Nunca logar token/headers; só o tipo do erro de rede.
    console.error('[proxy] falha de rede ao chamar o Supabase:', e?.name ?? 'erro');
    return responder(res, 502, { message: 'falha ao chamar o Supabase', code: 'proxy_rede' });
  } finally {
    clearTimeout(relogio);
  }
}
