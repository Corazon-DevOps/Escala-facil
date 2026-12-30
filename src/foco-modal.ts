// Foco de modal (v46, acessibilidade invisível): enquanto um
// diálogo aria-modal está aberto, o Tab circula só dentro dele;
// ao fechar, o foco volta para quem abriu. Não muda nada visual
// e não interfere nos fechamentos que cada modal já tem.

const SELETOR_FOCAVEL =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), ' +
  'textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

let instalado = false;
const pilha: Array<{ dialogo: Element; anterior: Element | null }> = [];

function dialogoDoTopo(): Element | null {
  const dialogos = document.querySelectorAll('[role="dialog"][aria-modal="true"]');
  return dialogos.length ? dialogos[dialogos.length - 1] : null;
}

export function observarModais() {
  if (instalado) return;
  instalado = true;

  const observador = new MutationObserver((mutacoes) => {
    for (const mutacao of mutacoes) {
      mutacao.addedNodes.forEach((no) => {
        if (!(no instanceof Element)) return;
        const dialogo = no.matches('[role="dialog"][aria-modal="true"]')
          ? no
          : no.querySelector('[role="dialog"][aria-modal="true"]');
        if (dialogo && !pilha.some((p) => p.dialogo === dialogo)) {
          pilha.push({ dialogo, anterior: document.activeElement });
        }
      });
      mutacao.removedNodes.forEach((no) => {
        if (!(no instanceof Element)) return;
        for (let i = pilha.length - 1; i >= 0; i--) {
          if (no === pilha[i].dialogo || no.contains(pilha[i].dialogo)) {
            const { anterior } = pilha[i];
            pilha.splice(i, 1);
            // Devolve o foco a quem abriu, se ainda estiver na tela
            // e nenhum outro modal segurar o foco.
            if (!dialogoDoTopo() && anterior instanceof HTMLElement && anterior.isConnected) {
              anterior.focus({ preventScroll: true });
            }
          }
        }
      });
    }
  });
  observador.observe(document.body, { childList: true, subtree: true });

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab') return;
    const dialogo = dialogoDoTopo();
    if (!dialogo) return;
    const focaveis = [...dialogo.querySelectorAll<HTMLElement>(SELETOR_FOCAVEL)]
      .filter((el) => el.offsetParent !== null || el === document.activeElement);
    if (!focaveis.length) { e.preventDefault(); return; }
    const primeiro = focaveis[0];
    const ultimo = focaveis[focaveis.length - 1];
    const atual = document.activeElement;
    if (e.shiftKey && (atual === primeiro || !dialogo.contains(atual))) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && (atual === ultimo || !dialogo.contains(atual))) {
      e.preventDefault();
      primeiro.focus();
    }
  }, true);
}
