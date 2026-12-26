# JeffGyn — login que não some (persistência + recuperação)

Correção do erro recorrente "E-mail ou senha incorretos" (25/12/2026).
Causas: contas/sessões/chave de IA ficavam no disco efêmero do Render
grátis e sumiam a cada redeploy/reinício; a mensagem era genérica.

## O que mudou no código

- Erros distintos: `account_not_found` (404, oferece criar conta com o
  e-mail preenchido), `wrong_password` (401, "a conta existe, mas a senha
  não conferiu"), `account_disabled` (403) e servidor indisponível.
- `ADMIN_EMAILS` com os dois e-mails do dono (Gmail + Yahoo). Com dono
  configurado, a primeira conta após um wipe NÃO vira admin.
- `SESSION_SECRET` por variável de ambiente: sessões sobrevivem a
  redeploy. Sem a variável, usa arquivo em `DATA_DIR` (self-host com
  disco persistente). Trocar o segredo desloga todo mundo e torna as
  chaves de IA salvas ilegíveis — gere uma vez e não mexa.
- Token do APK só é apagado em logout ou quando o servidor confirma
  sessão inválida (`session_invalid`); tentativa de login errada e queda
  do servidor não apagam a sessão salva.
- Código de recuperação no cadastro (mostrado uma vez, guardado com
  hash), tela "Esqueci minha senha" e redefinição pelo administrador
  (Admin → aluno → Redefinir senha). Senha nunca passa por chat.
- Persistência externa opcional no Supabase (`jeffgyn_kv`): contas,
  estados dos alunos, entregas, configurações/chave de IA e VAPID são
  espelhados e restaurados na subida. Sem as variáveis, funciona como
  antes (arquivos locais). A chave `service_role` fica só no servidor.

## Passo a passo para publicar com segurança (ordem importa)

1. **Supabase**: criar projeto novo e separado (ex.: `jeffgyn`), plano
   grátis, região sa-east-1 se disponível. No SQL Editor, rodar
   `api/supabase-jeffgyn.sql`. Copiar Project URL e `service_role` key
   (Settings → API) — colar direto no Render, nunca no chat/código.
2. **Render → Environment** (ANTES do deploy): adicionar
   `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
   `SESSION_SECRET` (valor longo aleatório, uma vez só) e confirmar
   `ADMIN_EMAILS=jsafera1@gmail.com,jsafera1@yahoo.com.br`.
   Atenção: salvar variável no Render pode disparar redeploy e apagar o
   disco atual — por isso as variáveis entram antes, juntas.
3. **Backup**: se ainda houver acesso admin, exportar o estado atual
   (contas/treinos) antes; a primeira subida com Supabase semeia o banco
   com o que existir localmente, mas não conte com o disco efêmero.
4. **Publicar uma única vez** (push na main / deploy manual), já com
   persistência e segredo estáveis.
5. Conferir `GET /api/health` → `{"ok":true,"persistence":"supabase"}`.
6. Jefferson entra ou se cadastra com Gmail ou Yahoo (ambos admin),
   guarda o código de recuperação e recadastra a chave de IA se preciso.
7. Testar: sair/entrar, reiniciar o serviço no Render e entrar de novo
   sem recadastrar; aluno comum não vira admin.
8. **APK**: a tela de login mudou (mensagens, esqueci senha, código de
   recuperação), então compilar APK novo assinado com a keystore fixa e
   entregar direto no chat + link. O APK antigo continua entrando, mas
   sem as telas novas.

## Limites honestos

- Supabase grátis pausa projeto sem uso por dias; o JeffGyn acessa o
  banco a cada gravação e na subida. Se pausar, o servidor continua com
  os arquivos locais e volta a espelhar quando o banco responder —
  confira o painel se `persistence` voltar a falhar nos logs.
- Gmail e Yahoo são duas contas separadas (dados separados); os dois
  são admin, mas treino de uma não aparece na outra.
