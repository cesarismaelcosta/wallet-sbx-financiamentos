-- Trava de envio do notification-gateway [2026-12-17]
-- O gateway passa a notificação de 'processing' para 'sending' numa única operação antes de enviar.
-- Uma chamada repetida (mesmo capturada e reenviada) não consegue travar de novo e não envia.
-- Fluxo: 'pending' -> 'processing' (dispatcher) -> 'sending' (gateway) -> sai da fila (enviada)
-- ou volta a 'pending'/'dead_letter' (erro antes do envio terminar).
-- Aplicar ANTES de publicar o notification-gateway novo: sem 'sending' na regra, o gateway não
-- consegue travar e nenhum e-mail sai.

alter table public.notification_outbox drop constraint if exists notification_outbox_status_check;

alter table public.notification_outbox add constraint notification_outbox_status_check
  check (status = any (array['pending'::text, 'processing'::text, 'sending'::text, 'dead_letter'::text]));

comment on column public.notification_outbox.status is
  'pending (na fila) -> processing (dispatcher pegou) -> sending (gateway travou e está enviando). dead_letter: tentativas esgotadas. Enviada sai da fila e vai para notifications.';
