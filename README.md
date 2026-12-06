# KLIF Baba Manager

Aplicação web responsiva para organizar partidas recorrentes de futebol de quadra. O projeto segue a arquitetura e o escopo do arquivo `arquitetura_baba_manager.pdf`.

## Executar localmente

```sh
npm install
npm run dev
```

Copie `.env.example` para `.env.local` e informe a URL do projeto Supabase e a publishable key. Nunca use a chave `service_role` no frontend.

## Estado inicial

O aplicativo começa sem grupos, jogadores, partidas ou contas demonstrativas. Crie sua conta pelo formulário do app; os perfis e demais dados serão adicionados conforme forem cadastrados. Não há troca de usuário demonstrativa.

## Painéis implementados

- **Visão geral:** cartões pessoais de grupos, gols e partidas; as listas de grupos abrem ao selecionar os respectivos cartões.
- **Grupos:** caminhos separados para grupos gerenciados e grupos em que o usuário é jogador. Administradores globais criam grupos diretamente; pedidos de outros usuários aguardam aprovação. Solicitantes podem cancelar pedidos pendentes, e administradores globais podem excluí-los.
- **Agenda automática:** a interface cria e persiste uma partida quando o horário recorrente chega enquanto o app de um administrador está aberto. A execução com o app fechado requer configurar o agendador no backend.
- **Dentro de cada grupo:** resumo, histórico de partidas, elenco e estatísticas com filtros geral, por mês ou por data.
- **Partida:** registro de presença e equipes (Times 1 a 4 ou Reserva), gols com ajuste manual da quantidade e cartões; cada jogador pode receber até dois amarelos e um vermelho por partida. Eventos ficam bloqueados para quem não administra o grupo e entram nas estatísticas somente após finalizar a partida.
- **Elenco:** o administrador pode adicionar, renomear e desativar jogadores. Os registros históricos permanecem associados ao cadastro.

## Regras de negócio confirmadas

- Um grupo pode ter **no máximo uma partida por data**, garantido pela constraint `UNIQUE (group_id, match_date)`.
- Cada jogador pode registrar no máximo **dois cartões amarelos e um vermelho por partida**.
- A agenda semanal usa o horário local do dispositivo. A criação pelo navegador ocorre enquanto o app de um administrador está aberto; não há execução em segundo plano. Grupos com data variável continuam exigindo registro manual.
- Administradores de grupo são uma relação entre usuário e grupo, permitindo vários administradores no mesmo grupo.
- Um administrador de grupo pode gerenciar um grupo; administradores globais não têm limite de grupos administrados.
- Não aplicar unicidade global ao vínculo entre administrador global e grupo.
- Perfis, grupos, elenco, partidas, eventos e solicitações são persistidos no Supabase. A RLS protege os dados e eventos históricos preservam o nome e a função do jogador no momento da partida.

## Integração Supabase

O cliente Supabase e a tela de autenticação estão configurados. A chave usada é pública (`publishable key`) e nunca deve ser substituída pela `service_role`.

1. A migration inicial já foi aplicada. Execute, em ordem, as migrations `20261206193000_lock_profile_privileges.sql`, `20261206200000_rls_and_request_limits.sql`, `20261206210000_platform_admin_group_creation.sql`, `20261206223000_delete_pending_group_requests.sql` e `20261206233000_match_entry_limits_and_teams.sql` no **SQL Editor**.
2. Crie sua conta pelo aplicativo e confirme o e-mail, se solicitado.
3. Depois, no **SQL Editor**, promova somente a conta cujo e-mail você usou no cadastro. Substitua o endereço no script:

```sql
do $$
declare
  target_user_id uuid;
begin
  select id into target_user_id
  from auth.users
  where lower(email) = lower('SEU_EMAIL_DE_CADASTRO');

  if target_user_id is null then
    raise exception 'Conta não encontrada. Crie e confirme a conta antes de promovê-la.';
  end if;

  update public.profiles
  set is_platform_admin = true
  where id = target_user_id;

  if not found then
    raise exception 'Perfil ainda não foi criado para esta conta.';
  end if;
end;
$$;
```

4. Recarregue o app. Seu perfil terá permissões de administrador global e poderá criar grupos diretamente. Outros usuários continuam enviando solicitações para aprovação.

Para publicar no Vercel, configure `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` nas variáveis de ambiente do projeto para os ambientes Production, Preview e Development.

## Próximas etapas

1. Configurar o agendador recorrente no backend para criar partidas sem manter o app aberto.
2. Criar fluxo para associar contas de jogadores ao elenco sem depender de nomes exibidos.
3. Testar instalação PWA e experiência em dispositivos móveis.

Não coloque segredos ou a chave `service_role` no frontend. A aplicação usa somente a chave pública do Supabase e políticas RLS.
