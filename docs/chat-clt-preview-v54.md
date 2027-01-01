# Chat CLT — prévia v54 (handoff para Muse)

## Escopo
Refinamento de interface inspirado na referência visual enviada por Geovane (não uma cópia literal). O piloto é somente uma demonstração privada, sem envio a colegas reais. A lista é a tela inicial; no celular a conversa ocupa a tela inteira e no desktop há dois painéis. A navegação mantém Conversas, Pessoas, Perfil e Moderação, sem stories/feed conforme a decisão anterior registrada no código. Avatares sem foto usam iniciais. As funções de ligação e vídeo não foram simuladas.

## Auditoria da v53
- Perfil obrigatório ou canal aberto em vez da lista inicial; drawer lateral móvel fazia a experiência parecer um painel de canais.
- Cabeçalhos e barras de navegação duplicados na conversa; muitos botões disputando o composer em telas pequenas.
- Recurso de gravação incompatível com a política de permissões da Vercel (microphone=()); a opção de arquivo de áudio continua, usando blob local para respeitar media-src.
- A sondagem chat_perfis e as escritas chat_mensagens não correspondem à migração comunidade_* do repositório. Sucesso da sondagem não demonstra segurança, integridade ou entrega; removida toda conexão automática nesta prévia.
- A resposta simulada usava o ID da conversa ativa no momento do timer e podia aparecer no destinatário errado. Timers podiam renderizar o módulo após sair; rascunho podia reaparecer após enviar.
- A chave localStorage não era segmentada por usuário.

## Proteção do piloto
A navegação é oferecida à conta proprietária conhecida pelo helper existente emailEhAdmin; abrir #comunidade exige sessão, essa conta e a RPC eh_admin positiva sem fallback. As verificações são duplicadas antes/depois do carregamento dinâmico; ao sair, a prévia não retoma a tela por timer. A demonstração não usa Supabase de chat, storage remoto, presença real, Web Push, alterações de escala, novos avisos de versão ou SQL. A chave local é por ID de sessão e não migra os dados demo anteriores. O código frontend é baixável; não é uma barreira de autorização para dados reais. A futura implementação live precisa de RLS por participante/canal, convites, isolamento, bucket privado e teste de conta não participante. A migração antiga não foi alterada nem aplicada.

## Validação
TypeScript sem erros; build Vite; testes existentes de escala; teste local da lógica DOM para lista, filtros, envio, resposta no destino original, rascunho, negativa de acesso, saída e chave por usuário. O materializador de ativos depende dos binários já presentes no repositório GitHub, não modificados nesta alteração.

## Próximos passos (sem merge automático)
1. Abrir a branch de prévia e testar como proprietário autenticado. Se a RPC rejeitar, manter acesso bloqueado.
2. Conferir 320, 390 e 1024 px, dark mode e teclado móvel; validar também conta não-admin, saída e recarga.
3. Aprovar estética antes de integrar backend real. Não aplicar migração antiga para habilitar chat nem alterar cabeçalhos globais de CSP.
4. Muse: trabalhar nesta branch (ou outra baseada nela), não na main até autorização explícita. Nenhuma chamada externa à Muse foi efetuada.
