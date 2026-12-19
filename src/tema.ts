// Modo noturno do Escala Fácil (pedido dos colaboradores).
//
// - Preferência salva no aparelho (localStorage), por navegador.
// - Primeira visita: respeita o tema do sistema (prefers-color-scheme).
// - Sem flash: o script inline no index.html já aplica data-tema no
//   <html> antes da primeira pintura; aqui só mantemos e alternamos.
// - O tema claro não muda: o escuro é uma camada de variáveis e
//   ajustes em style.css, escopada em :root[data-tema="escuro"].

export const VERSAO_TEMA = 'tema-v19-noturno';

export type Tema = 'claro' | 'escuro';

const CHAVE = 'escala-facil-tema';
const COR_BARRA: Record<Tema, string> = { claro: '#0a3f36', escuro: '#07120f' };

function preferenciaSalva(): Tema | null {
  try {
    const valor = localStorage.getItem(CHAVE);
    return valor === 'claro' || valor === 'escuro' ? valor : null;
  } catch {
    return null; // modo privado/sem storage: segue o sistema
  }
}

function temaDoSistema(): Tema {
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro';
}

export function temaAtual(): Tema {
  return document.documentElement.dataset.tema === 'escuro' ? 'escuro' : 'claro';
}

function sincronizarToggle() {
  const escuro = temaAtual() === 'escuro';
  document.querySelectorAll<HTMLButtonElement>('.toggle-tema').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(escuro));
    btn.setAttribute('aria-label', escuro ? 'Ativar modo claro' : 'Ativar modo noturno');
    btn.title = escuro ? 'Modo claro' : 'Modo noturno';
  });
}

function aplicarTema(tema: Tema, salvar: boolean) {
  document.documentElement.dataset.tema = tema;
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => { meta.content = COR_BARRA[tema]; });
  if (salvar) {
    try { localStorage.setItem(CHAVE, tema); } catch { /* sem storage: vale só nesta visita */ }
  }
  sincronizarToggle();
}

let transicao: number | undefined;

function alternarTema() {
  const proximo: Tema = temaAtual() === 'escuro' ? 'claro' : 'escuro';
  // Transição suave de cores só durante a troca (não interfere nas
  // animações do dia a dia nem na rolagem).
  const raiz = document.documentElement;
  raiz.classList.add('tema-trocando');
  aplicarTema(proximo, true);
  window.clearTimeout(transicao);
  transicao = window.setTimeout(() => raiz.classList.remove('tema-trocando'), 450);
}

const SOL_TOGGLE = `<svg class="toggle-icone toggle-sol" viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="4" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 3v1.8M12 19.2V21M3 12h1.8M19.2 12H21M5.6 5.6l1.3 1.3M17.1 17.1l1.3 1.3M18.4 5.6l-1.3 1.3M6.9 17.1l-1.3 1.3"/></g></svg>`;
const LUA_TOGGLE = `<svg class="toggle-icone toggle-lua" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M20.4 14.2A8.6 8.6 0 0 1 9.8 3.6a.7.7 0 0 0-.9-.9 10.4 10.4 0 1 0 12.4 12.4.7.7 0 0 0-.9-.9Z" fill="currentColor"/></svg>`;

// Toggle sol/lua do topo. O clique é ouvido por delegação (iniciarTema),
// então funciona em qualquer tela, mesmo após re-renderizar o cabeçalho.
export function toggleTemaHTML(): string {
  const escuro = temaAtual() === 'escuro';
  return `<button type="button" class="toggle-tema" aria-pressed="${escuro}"
    aria-label="${escuro ? 'Ativar modo claro' : 'Ativar modo noturno'}"
    title="${escuro ? 'Modo claro' : 'Modo noturno'}">
    <span class="toggle-trilha" aria-hidden="true">
      <span class="toggle-estrelas"><i></i><i></i><i></i></span>
      <span class="toggle-bola">${SOL_TOGGLE}${LUA_TOGGLE}</span>
    </span>
  </button>`;
}

let iniciado = false;

export function iniciarTema() {
  if (iniciado) return;
  iniciado = true;
  console.info('[escala]', VERSAO_TEMA);
  // O script inline já pintou o tema certo; aqui confirmamos a fonte:
  // preferência salva manda; sem ela, o sistema decide.
  aplicarTema(preferenciaSalva() ?? temaDoSistema(), false);

  document.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.toggle-tema')) alternarTema();
  });

  // Sem preferência salva, acompanha a troca de tema do aparelho ao vivo.
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (!preferenciaSalva()) aplicarTema(temaDoSistema(), false);
  });

  // Outra aba trocou o tema: acompanha aqui também.
  window.addEventListener('storage', (e) => {
    if (e.key === CHAVE && (e.newValue === 'claro' || e.newValue === 'escuro')) {
      aplicarTema(e.newValue, false);
    }
  });
}
