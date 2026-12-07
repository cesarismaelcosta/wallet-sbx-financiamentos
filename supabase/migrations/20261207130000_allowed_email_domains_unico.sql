-- =============================================================================
-- Domínios permitidos: um domínio só uma vez
--
-- allowed_email_domains não tinha índice único no domínio. A create_backoffice_domain já converte
-- unique_violation em 'domain_in_use' (a tela mostra "Este domínio já está cadastrado."), mas sem o
-- índice o banco aceitava o repetido.
-- 1) Remove os repetidos, guardando o mais antigo de cada domínio (comparação sem maiúsculas e espaços).
--    Se algum repetido estiver ativo e o mais antigo não, o mais antigo fica ativo.
-- 2) Cria o índice único em lower(btrim(domain)).
-- Não muda função, tela nem permissão. Nenhuma tabela aponta (FK) para allowed_email_domains.
-- =============================================================================

begin;

-- Conferir antes: domínios com mais de uma linha
select lower(btrim(domain)) as dominio, count(*) as linhas
  from public.allowed_email_domains
 group by 1 having count(*) > 1;

with ranked as (
  select id, lower(btrim(domain)) as d, is_active,
         row_number() over (partition by lower(btrim(domain)) order by created_at, id) as rn
    from public.allowed_email_domains
)
update public.allowed_email_domains a
   set is_active = true
  from ranked k
 where a.id = k.id and k.rn = 1 and not a.is_active
   and exists (select 1 from ranked x where x.d = k.d and x.rn > 1 and x.is_active);

delete from public.allowed_email_domains a
 using (
   select id, row_number() over (partition by lower(btrim(domain)) order by created_at, id) as rn
     from public.allowed_email_domains
 ) k
 where a.id = k.id and k.rn > 1;

create unique index if not exists allowed_email_domains_domain_key
  on public.allowed_email_domains (lower(btrim(domain)));

comment on index public.allowed_email_domains_domain_key is
  'Um domínio só uma vez (sem maiúsculas e espaços). create_backoffice_domain devolve domain_in_use.';

-- Conferir depois: nenhuma linha
select lower(btrim(domain)) as dominio, count(*) as linhas
  from public.allowed_email_domains
 group by 1 having count(*) > 1;

commit;
