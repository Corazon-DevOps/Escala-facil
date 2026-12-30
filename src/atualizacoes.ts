// Central de atualizações do Escala Fácil (v32).
//
// Timeline de tudo que já chegou ao app, em linguagem simples para o
// colaborador — sem jargão técnico. Quando uma versão nova entra, ela
// ganha uma entrada aqui no topo e o sininho avisa todo mundo uma vez
// (notificacoes.ts, tipo 'novidades_app'); tocar no aviso abre esta
// central. Acesso também pela sidebar ("Novidades do app").
//
// Para lançar a próxima versão: adicione a entrada no topo de
// HISTORICO, suba VERSAO_ATUAL e ajuste o texto do aviso. O aviso é
// único por versão (aparelho + banco), então ninguém recebe repetido.

export const VERSAO_CENTRAL = 'central-v45-atualizacoes';
export const VERSAO_ATUAL = 'v45';

export const AVISO_NOVIDADES = {
  titulo: `🎆 Novidades no Escala Fácil · ${VERSAO_ATUAL}`,
  corpo:
    'A abertura de fim de ano trocou: agora é o salto de 2026 para ' +
    '2027, com fogos — uma vez por dia até 2 de janeiro. Feliz Ano Novo!',
};

interface VersaoApp {
  versao: string;
  data: string;
  emoji: string;
  titulo: string;
  resumo: string;
  itens: string[];
  destaque?: boolean;
}

// Da mais nova para a mais antiga. Datas reais de quando cada
// novidade entrou no app.
export const HISTORICO: VersaoApp[] = [
  {
    versao: 'v45',
    data: '30/12/2026',
    emoji: '🎆',
    titulo: 'Abertura de Ano Novo',
    resumo: 'O Papai Noel deu lugar ao salto de 2026 para 2027.',
    itens: [
      'Nova abertura em vídeo: o salto do penhasco de 2026 para 2027, com fogos, sem som, uma vez por dia até 2 de janeiro',
      'Botão Pular continua fechando na hora, e quem prefere menos movimento ou economiza dados vê a imagem com a mensagem',
      'Que 2027 traga saúde, descanso e folgas bem aproveitadas — e se for comemorar, bebeu, não dirija',
    ],
    destaque: true,
  },
  {
    versao: 'v44',
    data: '26/12/2026',
    emoji: '🌦️',
    titulo: 'Clima & Tempo com a cara do Escala Fácil',
    resumo: 'A página do tempo trocou o azul-marinho pela identidade do app.',
    itens: [
      'Fundo bege quente, cartões creme, verde-petróleo nos destaques e laranja do sol como acento — combinando com o calendário',
      'O céu muda na mesma paleta: dourado de dia, âmbar no pôr do sol, verde profundo com lua e estrelas à noite, verde-acinzentado na chuva',
      'Mesmo layout responsivo: nada cortado, nada sobreposto, em qualquer tela',
      'No tema escuro do app, a página do tempo acompanha em verde profundo',
    ],
  },
  {
    versao: 'v43',
    data: '26/12/2026',
    emoji: '🌦️',
    titulo: 'Clima & Tempo responsivo de verdade',
    resumo: 'Página do tempo nas proporções certas: nada cortado, nada sobreposto.',
    itens: [
      'Cards de métricas compactos e proporcionais, como no modelo aprovado',
      'Vento com a bússola sem sobrepor, selo do UV dentro do card e nascer/pôr do sol inteiros',
      'Cabeçalho firme no topo sem cobrir o conteúdo ao rolar',
      'Conferido para telas de 360, 390 e 412px de largura',
    ],
  },
  {
    versao: 'v42',
    data: '26/12/2026',
    emoji: '🌦️',
    titulo: 'Clima & Tempo em página própria',
    resumo: 'Toque na faixa do tempo e ele abre em tela cheia, sem espremer no calendário.',
    itens: [
      'O painel do tempo saiu de dentro do calendário: agora é uma página dedicada, em tela cheia, com respiro para tudo',
      'Botão Voltar bem visível no topo — e o botão voltar do celular também retorna ao calendário, no mesmo mês e na mesma posição',
      'Tudo do Clima & Tempo continua: céu que muda pela hora, próximas horas deslizando, próximos dias, métricas, alertas e Atualizar Dados',
      'A faixa compacta no calendário segue igual, sem ocupar a tela',
    ],
  },
  {
    versao: 'v41',
    data: '26/12/2026',
    emoji: '🌦️',
    titulo: 'Clima & Tempo premium',
    resumo: 'Painel novo do tempo: céu vivo, próximos dias e métricas completas.',
    itens: [
      'Toque na faixa do tempo no calendário: abre o Clima & Tempo, painel azul-marinho com temperatura gigante, sensação térmica e condição do momento',
      'O céu muda sozinho pela hora e pelo clima real: sol de dia, pôr do sol à tarde, noite com lua e estrelas, chuva caindo quando chove',
      'Próximas horas deslizando com o dedo e previsão dos próximos dias — toque num dia para ver os detalhes dele',
      'Umidade, vento com direção, chance de chuva, índice UV, nascer e pôr do sol, pressão e visibilidade em cartões',
      'Alertas inteligentes de calor extremo, UV alto, chuva forte e vento — só quando o clima real pede; no trabalho, o alerta lembra de se hidratar',
      'Botão Atualizar Dados busca o tempo na hora; abrir o painel também atualiza sozinho',
    ],
  },
  {
    versao: 'v40',
    data: '26/12/2026',
    emoji: '🌦️',
    titulo: 'Tempo de volta ao visual aprovado',
    resumo: 'Faixa compacta no calendário; detalhes completos só ao tocar.',
    itens: [
      'O cartão do tempo voltou a ser a faixa compacta e minimalista: cidade, temperatura de agora, sensação e chance de chuva, sem ocupar a tela',
      'Tocou na faixa: abrem os detalhes — próximas horas, umidade, vento, índice UV, nascer e pôr do sol',
      'Botões de usar minha localização e trocar cidade ficam dentro dos detalhes',
      'Tempo em tempo real, alerta de hidratação no calor e tempo do dia clicado continuam como estavam',
    ],
  },
  {
    versao: 'v36',
    data: '26/12/2026',
    emoji: '🌦️',
    titulo: 'Tempo minimalista: detalhes só ao tocar',
    resumo: 'Faixa compacta no calendário; a previsão completa abre no toque.',
    itens: [
      'O cartão do tempo virou uma faixa elegante e compacta: cidade, temperatura de agora, sensação e chance de chuva, sem ocupar a tela',
      'Tocou na faixa: abrem os detalhes sofisticados — próximas horas, umidade, vento, índice UV, nascer e pôr do sol',
      'Botões de usar minha localização e trocar cidade ficam dentro dos detalhes',
      'Tempo em tempo real, alerta de hidratação no calor e tempo do dia clicado continuam como estavam',
    ],
  },
  {
    versao: 'v35',
    data: '26/12/2026',
    emoji: '🌡️',
    titulo: 'Tempo em tempo real e alerta de calor',
    resumo: 'Temperatura do momento, próximas horas e aviso para se hidratar no trabalho.',
    itens: [
      'Cartão do tempo em tempo real: temperatura agora, sensação térmica, umidade, vento e as próximas horas, atualizando sozinho',
      'Onda de calor em dia de trabalho? Ao abrir o app, um aviso lembra de beber água e se cuidar no turno',
      'Tocou num dia do calendário: primeiro aparece o tempo daquele dia, depois a opção de marcar banco de horas ou compromisso',
    ],
  },
  {
    versao: 'v34',
    data: '26/12/2026',
    emoji: '📍',
    titulo: 'Tempo com a sua localização',
    resumo: 'O cartão do tempo agora aparece — e puxa o clima de onde você está.',
    itens: [
      'Botão “usar minha localização” no cartão do tempo: um toque e a previsão vem certinha da sua cidade',
      'A localização só é pedida quando você toca no botão, e fica guardada só neste aparelho',
      'Trocar a cidade manualmente continua valendo, para planejar viagem ou folga fora',
      'Se a internet falhar, o cartão avisa e oferece tentar de novo, em vez de sumir',
    ],
  },
  {
    versao: 'v33',
    data: '25/12/2026',
    emoji: '🌦️',
    titulo: 'Previsão do tempo na folga',
    resumo: 'Agora dá para saber se a folga vem com sol ou com chuva.',
    itens: [
      'Cartão do tempo de hoje no calendário, com temperatura e chance de chuva',
      'Sol girando, nuvem deslizando e chuva caindo — animação em cada dia dos próximos 16 dias',
      'Em “Quando você descansa”, cada folga mostra a previsão e uma dica leve para aproveitar',
      'Cidade trocável quando quiser',
    ],
    destaque: true,
  },
  {
    versao: 'v32',
    data: '21/12/2026',
    emoji: '✨',
    titulo: 'Central de atualizações',
    resumo: 'Agora você fica por dentro de tudo que muda no app.',
    itens: [
      'Esta linha do tempo, com todas as novidades desde o lançamento',
      'Aviso no sininho quando uma versão nova chega — uma vez só, sem repetir',
      'Acesso rápido pelo menu: “Novidades do app”',
    ],
    
  },
  {
    versao: 'v26–v31',
    data: '20/12/2026',
    emoji: '🎄',
    titulo: 'Feriados, Natal e caixa limpa',
    resumo: 'O calendário aprendeu os feriados — e o app entrou no clima de fim de ano.',
    itens: [
      'Feriados marcados no calendário, cada um com sua tela especial: Natal com neve, Finados em preto elegante e muito mais',
      'Aviso no sininho quando tem feriado chegando na semana, para você se programar',
      'Conselhos de cuidado em cada feriado — se beber, não dirija e lembre do bafômetro na volta',
      'Abertura de Natal ao abrir o app, uma vez por dia até o Ano Novo',
      'Sininho balançando enquanto houver aviso não lido',
      'Botão para limpar a caixa de notificações',
    ],
  },
  {
    versao: 'v24–v25',
    data: '19/12/2026',
    emoji: '🌴',
    titulo: 'Contagem para a folga',
    resumo: 'O app agora conta as horas junto com você.',
    itens: [
      'Cartão no topo mostrando quanto falta para sair do turno — e para a folga, no último dia',
      'Quando a folga chega: festa na tela e mensagem de cuidado no sininho 🎉',
      'Na véspera de voltar: “Amanhã é dia de voltar com força total 💪”',
      'Sem internet? Tela animada de “você está desconectado”, que volta sozinha quando a conexão retorna',
      'O modelo de escala agora se chama só “Padrão”',
    ],
  },
  {
    versao: 'v19–v23',
    data: '19/12/2026',
    emoji: '🌙',
    titulo: 'Modo noturno, menu novo e saldo',
    resumo: 'O app ficou mais bonito de usar — de dia e de noite.',
    itens: [
      'Modo noturno com botão sol/lua, salvo no seu aparelho',
      'Menu lateral novo, deslizando do canto da tela, com seu perfil',
      'Saldo de banco de horas no menu: adicione as horas do sistema da empresa e cada banco tirado desconta sozinho',
      'Dá para adicionar e também descontar horas, com o contador animado',
      'Exportar suas folgas para o calendário do celular',
      'Compartilhar sua folga com quem você quiser',
    ],
  },
  {
    versao: 'v16–v18',
    data: '18/12/2026',
    emoji: '🔔',
    titulo: 'Turmas, mapa e sininho',
    resumo: 'A gestão ganhou visão da equipe — e você, avisos na hora.',
    itens: [
      'Sininho de notificações: quando a gestão agenda um banco para você, o aviso chega aqui e dá para curtir ❤️',
      'Turmas A, B, C e Adm organizadas no painel da gestão',
      'Mapa de cobertura: a gestão vê quem está de folga antes de agendar banco, para o turno não ficar descoberto',
      'Painel do administrador mais rápido e bonito no celular e no computador',
    ],
  },
  {
    versao: 'v1',
    data: '17/12/2026',
    emoji: '☀️',
    titulo: 'O Escala Fácil nasceu',
    resumo: 'Sua folga, planejada — sem conta de cabeça.',
    itens: [
      'Cadastro com nome, e-mail e senha, e sua escala salva na sua conta',
      'Modelos prontos de escala e escala personalizada, do seu jeito',
      'Calendário do mês com trabalho e folga, próxima folga e contagem dos dias',
      'Marcar banco de horas e eventos tocando no dia',
      'App instalável na tela inicial do celular, com ícone próprio',
      'Painel do administrador para acompanhar quem já está usando',
    ],
  },
];

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

function versaoHTML(v: VersaoApp, indice: number): string {
  return `<article class="central-versao${v.destaque ? ' destaque' : ''}" style="--central-atraso:${Math.min(indice, 6) * 70}ms">
    <span class="central-ponto" aria-hidden="true">${v.emoji}</span>
    <div class="central-cartao">
      <p class="central-meta"><span class="central-selo">${esc(v.versao)}</span>
        <span>${esc(v.data)}</span>${v.destaque ? '<span class="central-novo">novidade</span>' : ''}</p>
      <h3>${esc(v.titulo)}</h3>
      <p class="central-resumo">${esc(v.resumo)}</p>
      <ul class="central-itens">
        ${v.itens.map((item) => `<li>${esc(item)}</li>`).join('')}
      </ul>
    </div>
  </article>`;
}

/**
 * Abre a central de atualizações por cima de qualquer tela (inclusive
 * do sininho). Fecha no ✕, tocando fora ou com Esc, e devolve a
 * rolagem da página ao fechar.
 */
export function abrirCentralAtualizacoes() {
  document.querySelector('.central-fundo')?.remove();
  const fundo = document.createElement('div');
  fundo.className = 'folha-fundo central-fundo';
  fundo.dataset.versao = VERSAO_CENTRAL;
  fundo.innerHTML = `<div class="folha central-folha" role="dialog" aria-modal="true"
      aria-label="Central de atualizações do Escala Fácil">
    <span class="folha-alca" aria-hidden="true"></span>
    <button class="folha-fechar" aria-label="Fechar">✕</button>
    <p class="kicker">✨ Novidades do app</p>
    <h2 class="folha-titulo central-titulo">Central de <em>atualizações</em></h2>
    <p class="muted central-intro">Tudo que já chegou ao Escala Fácil, da novidade
      mais recente até o dia em que ele nasceu. Feito para você se programar
      para o que mais importa: sua folga. 🌴</p>
    <div class="central-timeline">
      ${HISTORICO.map(versaoHTML).join('')}
    </div>
    <p class="central-rodape">Projeto elaborado por Geovane Santos ☕<br>
      <span class="muted">Quando uma versão nova chegar, o sininho avisa você.</span></p>
    <button class="btn btn-dark detalhe-fechar-btn" type="button" data-fechar>Entendi, obrigado!</button>
  </div>`;
  document.body.appendChild(fundo);
  document.body.classList.add('sem-rolagem');
  requestAnimationFrame(() => fundo.classList.add('aberta'));
  const folha = fundo.querySelector<HTMLElement>('.central-folha');
  if (folha) folha.scrollTop = 0;
  fundo.querySelector<HTMLButtonElement>('.folha-fechar')?.focus({ preventScroll: true });

  const fechar = () => {
    fundo.classList.remove('aberta');
    document.removeEventListener('keydown', aoTeclar);
    // Só devolve a rolagem se nenhuma outra folha estiver aberta atrás.
    if (!document.querySelector('.folha-fundo:not(.central-fundo)')) {
      document.body.classList.remove('sem-rolagem');
    }
    window.setTimeout(() => fundo.remove(), 220);
  };
  const aoTeclar = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
  document.addEventListener('keydown', aoTeclar);
  fundo.addEventListener('click', (e) => { if (e.target === fundo) fechar(); });
  fundo.querySelector('.folha-fechar')?.addEventListener('click', fechar);
  fundo.querySelector('[data-fechar]')?.addEventListener('click', fechar);
}
