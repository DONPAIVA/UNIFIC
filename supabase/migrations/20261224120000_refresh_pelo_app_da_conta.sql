-- ============================================================================
-- RENOVACAO AUTOMATICA: SO COM O APP QUE AUTORIZOU A CONTA
-- Execute no SQL Editor. Pode rodar mais de uma vez. Nao contem segredo.
-- ============================================================================
--
-- O agendador renovava TODAS as contas com o app guardado no Vault. O Mercado
-- Livre so renova um token pelo mesmo app que o emitiu; com outro, responde
-- invalid_grant, e a conta virava "reautorizacao necessaria" sem o dono ter
-- revogado nada.
--
-- Agora a funcao pula as contas de outro app. Conta sem registro de app
-- (app_client_id nulo) e do app antigo: so entra enquanto o Vault ainda tiver
-- um app que nao foi cadastrado na Central (tabela ml_apps).
--
-- Nao reativa conta caida: isso depende de o dono autorizar de novo.
-- Requer 20260815160000 e 20261022120000.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.ml_disparar_refresh()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, vault
AS $$
DECLARE
  conta     record;
  v_id      text;
  v_secret  text;
  v_request bigint;
  v_total   integer := 0;
BEGIN
  SELECT trim(decrypted_secret) INTO v_id     FROM vault.decrypted_secrets WHERE name = 'ml_client_id';
  SELECT trim(decrypted_secret) INTO v_secret FROM vault.decrypted_secrets WHERE name = 'ml_client_secret';

  IF v_id IS NULL OR v_secret IS NULL THEN
    RAISE WARNING 'Segredos do Mercado Livre ausentes no Vault — nenhuma renovação disparada.';
    RETURN 0;
  END IF;

  FOR conta IN
    SELECT c.id, c.ml_user_id, c.refresh_token
      FROM public.ml_connections c
     WHERE c.provider = 'mercado_livre'
       AND c.owner_user_id IS NOT NULL
       AND c.status IN ('active', 'syncing', 'error')
       AND c.refresh_token IS NOT NULL
       AND c.refresh_token <> ''
       -- só contas autorizadas pelo app que está no Vault
       AND (
         c.app_client_id = v_id
         OR (
           c.app_client_id IS NULL
           AND NOT EXISTS (SELECT 1 FROM public.ml_apps a WHERE a.client_id = v_id)
         )
       )
       -- margem de segurança: renova 10 min antes de vencer
       AND (c.expires_at IS NULL OR c.expires_at < now() + interval '10 minutes')
       -- trava livre ou já expirada
       AND (c.refresh_lock_at IS NULL OR c.refresh_lock_at < now() - interval '2 minutes')
       -- backoff crescente após falhas seguidas: 1, 4, 9, 16… min (teto 60)
       AND (
         c.refresh_attempts = 0
         OR c.last_refresh_at IS NULL
         OR c.last_refresh_at < now() - (least(power(c.refresh_attempts, 2), 60) * interval '1 minute')
       )
       AND c.refresh_attempts < 8
     ORDER BY c.expires_at NULLS FIRST
     LIMIT 50
  LOOP
    -- Trava ANTES de disparar: duas execuções nunca renovam a mesma conta.
    UPDATE public.ml_connections
       SET refresh_lock_at = now()
     WHERE id = conta.id
       AND (refresh_lock_at IS NULL OR refresh_lock_at < now() - interval '2 minutes');

    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    SELECT net.http_post(
      url     := 'https://api.mercadolibre.com/oauth/token',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
      body    := jsonb_build_object(
                   'grant_type',    'refresh_token',
                   'client_id',     v_id,
                   'client_secret', v_secret,
                   'refresh_token', conta.refresh_token
                 ),
      timeout_milliseconds := 20000
    ) INTO v_request;

    INSERT INTO public.ml_refresh_jobs (request_id, account_id, ml_user_id)
    VALUES (v_request, conta.id, conta.ml_user_id)
    ON CONFLICT (request_id) DO NOTHING;

    v_total := v_total + 1;
  END LOOP;

  RETURN v_total;
END $$;

REVOKE ALL ON FUNCTION public.ml_disparar_refresh() FROM public, anon, authenticated;
