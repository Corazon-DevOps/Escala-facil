# Escala Fácil — estratégia de gestão por turmas (18/12/2026)

Pedido do Geovane com 37 colaboradores cadastrados: definir novos admins,
organizar cada colaborador numa turma (A, B, C ou Adm), mapa de escala por
turno com folgas e cobertura, agendar banco de horas a partir do mapa
(aparecendo no calendário do colaborador) e gráfico do painel refeito.
**Regra de ouro: nada muda nem quebra para o usuário final.**

## Princípios de segurança da mudança

1. **Só adições.** Nenhuma tabela, coluna, policy ou tela existente é
   alterada em comportamento. `main.ts` (tela do colaborador) não é tocado.
2. **Turma mora fora de `escalas`.** Tabela nova `colaborador_turmas`
   (user_id → turma). Se a turma fosse coluna de `escalas`, atribuir turma a
   quem ainda não montou a escala exigiria criar uma escala falsa — e o
   colaborador pularia o onboarding. Com tabela separada, dá para classificar
   qualquer cadastrado sem tocar na experiência dele.
3. **RLS fechado nas tabelas novas** (sem policies, igual a `admins`): pelo
   app ninguém lê/escreve direto; só RPCs `security definer` que conferem
   `eh_admin()` antes de qualquer coisa.
4. **Banco agendado = marcação comum com origem marcada.** O admin agenda
   inserindo em `marcacoes` um `banco_horas` com `origem='admin'` e título
   "Banco de horas (agendado pela gestão)". O calendário do colaborador já
   lê `marcacoes` — o banco aparece sozinho, sem mudar uma linha da tela
   dele. Marcações antigas ganham `origem='usuario'` por default.
5. **Degradação graciosa:** se o deploy subir antes da migração, o painel
   continua abrindo (KPIs, gráfico, lista) e as seções novas mostram o aviso
   para rodar a migração. Nada trava.

## Modelo de dados (migração 20261218060000)

| Objeto | O quê |
|---|---|
| `colaborador_turmas` | user_id (PK, FK auth.users), turma `A/B/C/ADM`, atualizado_por, updated_at |
| `cobertura_minima` | turma (PK) → minimo int (quantos precisam estar trabalhando) |
| `marcacoes.origem` | `'usuario'` (default) ou `'admin'` |
| `marcacoes.criado_por` | e-mail do admin que agendou (auditoria) |

RPCs novas, todas só-admin: `admin_listar_admins`, `admin_definir_admin`
(não deixa remover a si mesmo), `admin_definir_turma` (null limpa),
`admin_definir_cobertura`, `admin_agendar_banco` (sem duplicar banco admin
no mesmo dia), `admin_remover_banco` (só remove origem admin),
`admin_bancos_agendados(inicio, fim)`. `admin_colaboradores` ganha as
colunas `turma` e `eh_admin` (drop + recreate, mesma consulta + 2 joins).

## Como o mapa funciona

- A escala individual já calculada alimenta tudo: para cada colaborador com
  escala, `infoDoDia()` (mesma função do app do colaborador) diz trabalho ou
  folga em cada dia do mês. Zero duplicação de regra.
- Grade do mês: linhas = colaboradores agrupados por turma, colunas = dias.
  Folga = célula areia/mar com sol; trabalho = ponto; banco agendado pela
  gestão = anel laranja com relógio; hoje destacado.
- **Cobertura** por dia = quem está de trabalho **e** sem banco agendado
  naquele dia (banco agendado tira a pessoa da cobertura). Rodapé da grade
  mostra o número por dia; abaixo do mínimo configurado da turma, o dia
  acende em vermelho — é o sinal de "vai ficar sem cobertura".
- Mínimo configurável por turma (A/B/C/Adm) no próprio mapa, salvo no banco.
  Sem mínimo definido, o rodapé só informa, sem alarme.
- Tocar numa célula de trabalho abre a folha "Agendar banco de horas" com a
  cobertura daquele dia antes/depois; confirmar grava a marcação e o mapa
  recalcula. Tocar num banco já agendado permite remover.
- Quem está sem escala aparece na lista (dá para atribuir turma), mas fora
  da conta de cobertura, marcado como "sem escala".

## Administradores

Seção própria no painel: lista quem é admin, adiciona por e-mail, remove
(exceto a si mesmo). Também dá para promover/rebaixar direto no detalhe do
colaborador. O novo admin enxerga o link "Admin" ao entrar de novo (a porta
é o `eh_admin()` do banco, não lista fixa no código).

## Gráfico

Cadastros por dia refeito: curva suave, área em degradê animada, média móvel
de 7 dias tracejada, pico anotado, ponto de hoje pulsante, tooltip ao tocar.
Barras e donut ganham degradê/brilho no mesmo padrão visual.

## O que depende do Geovane

Rodar `supabase/migrations/20261218060000_gestao_turmas.sql` no SQL Editor
(idempotente, não apaga nada). Antes disso, turmas/admins/banco agendado
ficam em modo aviso; o resto do painel funciona.
