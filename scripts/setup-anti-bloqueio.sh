#!/bin/bash
#
# Escudo anti-bloqueio do yt-dlp para o bot rodando na AWS.
#
# Instala duas coisas no próprio servidor, sem nada rodando na sua casa:
#
#   1. Cloudflare WARP em modo proxy (socks5 em 127.0.0.1:40000).
#      Quando YouTube/Insta/X/TikTok bloqueiam o IP da AWS, o bot repete o
#      download por aqui, saindo com IP da Cloudflare. O bot detecta sozinho.
#      Em modo proxy o WARP NÃO mexe na rede do servidor (o SSH continua igual).
#
#   2. Gerador de PO Token (bgutil-ytdlp-pot-provider) para o YouTube.
#      O yt-dlp passa a mandar o token que o YouTube usa para decidir se é
#      robô, o que reduz o "Sign in to confirm you're not a bot".
#
# Uso (no EC2, dentro da pasta do bot):
#   bash scripts/setup-anti-bloqueio.sh
#
# Pode rodar de novo quando quiser: ele atualiza o que já estiver instalado.

set -u

WARP_PORT=40000
POT_PORT=4416
POT_DIR=/opt/bgutil-ytdlp-pot-provider
POT_REPO=https://github.com/Brainicism/bgutil-ytdlp-pot-provider
PLUGIN_DIR=/etc/yt-dlp/plugins

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
CYAN='\033[0;36m'
NC='\033[0m'

ok() { echo -e "${GREEN}✔ $1${NC}"; }
warn() { echo -e "${YELLOW}⚠ $1${NC}"; }
fail() { echo -e "${RED}✖ $1${NC}"; }
step() { echo -e "\n${CYAN}== $1 ==${NC}"; }

if [ "$(id -u)" -eq 0 ]; then
  SUDO=""
else
  SUDO="sudo"
fi

# ---------------------------------------------------------------------------
step "1/3 Cloudflare WARP (proxy)"
# ---------------------------------------------------------------------------

install_warp() {
  if command -v apt-get >/dev/null 2>&1; then
    $SUDO apt-get update -y >/dev/null
    $SUDO apt-get install -y curl gpg lsb-release >/dev/null
    curl -fsSL https://pkg.cloudflareclient.com/pubkey.gpg |
      $SUDO gpg --yes --dearmor --output /usr/share/keyrings/cloudflare-warp-archive-keyring.gpg
    echo "deb [signed-by=/usr/share/keyrings/cloudflare-warp-archive-keyring.gpg] https://pkg.cloudflareclient.com/ $(lsb_release -cs) main" |
      $SUDO tee /etc/apt/sources.list.d/cloudflare-client.list >/dev/null
    $SUDO apt-get update -y >/dev/null
    $SUDO apt-get install -y cloudflare-warp
  elif command -v dnf >/dev/null 2>&1 || command -v yum >/dev/null 2>&1; then
    curl -fsSL https://pkg.cloudflareclient.com/cloudflare-warp-ascii.repo |
      $SUDO tee /etc/yum.repos.d/cloudflare-warp.repo >/dev/null
    if command -v dnf >/dev/null 2>&1; then
      $SUDO dnf install -y cloudflare-warp
    else
      $SUDO yum install -y cloudflare-warp
    fi
  else
    return 1
  fi
}

if ! command -v warp-cli >/dev/null 2>&1; then
  echo "Instalando o WARP..."
  install_warp || fail "Não consegui instalar o WARP neste sistema."
fi

if command -v warp-cli >/dev/null 2>&1; then
  $SUDO systemctl enable --now warp-svc >/dev/null 2>&1
  sleep 2

  W="warp-cli --accept-tos"

  # Registro só na primeira vez.
  if ! $W registration show >/dev/null 2>&1; then
    $W registration new >/dev/null 2>&1 || warn "Registro do WARP falhou (pode já existir)."
  fi

  # IMPORTANTE: modo proxy ANTES de conectar. Em modo túnel o WARP desviaria
  # toda a rede do servidor e derrubaria o SSH.
  $W mode proxy >/dev/null
  $W proxy port "$WARP_PORT" >/dev/null
  $W connect >/dev/null
  sleep 3

  if curl -s --max-time 10 -x "socks5h://127.0.0.1:$WARP_PORT" https://www.cloudflare.com/cdn-cgi/trace | grep -q "warp=on"; then
    ok "WARP ligado em socks5://127.0.0.1:$WARP_PORT"
  else
    fail "O WARP instalou, mas o proxy não respondeu. Veja: warp-cli status"
  fi
fi

# ---------------------------------------------------------------------------
step "2/3 Gerador de PO Token do YouTube"
# ---------------------------------------------------------------------------

POT_TAG=""
POT_RUNNING=false

# Se já tem um gerador respondendo (por exemplo no Docker), não mexe nele:
# instalar outro brigaria pela mesma porta.
if curl -s --max-time 3 "http://127.0.0.1:$POT_PORT/ping" >/dev/null; then
  POT_RUNNING=true
  ok "Já existe um gerador de PO Token na porta $POT_PORT (Docker?). Mantido como está."
  if [ -n "$(ls -A ~/.config/yt-dlp/plugins 2>/dev/null)" ]; then
    ok "Plugin já instalado em ~/.config/yt-dlp/plugins"
  else
    warn "Não achei o plugin em ~/.config/yt-dlp/plugins. Sem ele o yt-dlp não usa o gerador."
  fi
else
  POT_TAG=$(curl -fsSL https://api.github.com/repos/Brainicism/bgutil-ytdlp-pot-provider/releases/latest |
    grep -m1 '"tag_name"' | cut -d '"' -f4)
fi

if [ "$POT_RUNNING" = true ]; then
  :
elif [ -z "$POT_TAG" ]; then
  fail "Não consegui descobrir a versão do bgutil (GitHub fora?). Pulando."
elif ! command -v node >/dev/null 2>&1 || ! command -v git >/dev/null 2>&1; then
  fail "Precisa de node e git instalados. Pulando."
else
  echo "Versão $POT_TAG"

  # Plugin do yt-dlp: a pasta /etc/yt-dlp/plugins vale para o yt-dlp do pip
  # e para o binário, para qualquer usuário.
  $SUDO mkdir -p "$PLUGIN_DIR"
  if $SUDO curl -fsSL -o "$PLUGIN_DIR/bgutil-ytdlp-pot-provider.zip" \
    "$POT_REPO/releases/download/$POT_TAG/bgutil-ytdlp-pot-provider.zip"; then
    ok "Plugin do yt-dlp instalado em $PLUGIN_DIR"
  else
    fail "Não consegui baixar o plugin do yt-dlp."
  fi

  # Servidor que gera os tokens (o plugin conversa com ele na porta 4416).
  $SUDO rm -rf "$POT_DIR"
  $SUDO git clone --quiet --depth 1 --branch "$POT_TAG" "$POT_REPO" "$POT_DIR" &&
    $SUDO chown -R "$(id -un)" "$POT_DIR"

  if [ -d "$POT_DIR/server" ] &&
    (cd "$POT_DIR/server" && npm ci --silent >/dev/null 2>&1 && npx --yes tsc >/dev/null 2>&1) &&
    [ -f "$POT_DIR/server/build/main.js" ]; then

    NODE_BIN=$(command -v node)

    $SUDO tee /etc/systemd/system/bgutil-pot.service >/dev/null <<EOF
[Unit]
Description=Gerador de PO Token do YouTube (bgutil) para o yt-dlp
After=network-online.target

[Service]
User=$(id -un)
WorkingDirectory=$POT_DIR/server
ExecStart=$NODE_BIN build/main.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

    $SUDO systemctl daemon-reload
    $SUDO systemctl enable --now bgutil-pot >/dev/null 2>&1
    $SUDO systemctl restart bgutil-pot
    sleep 3

    if curl -s --max-time 5 "http://127.0.0.1:$POT_PORT/ping" >/dev/null; then
      ok "Gerador de PO Token rodando na porta $POT_PORT (serviço bgutil-pot)"
    else
      fail "O serviço bgutil-pot não respondeu. Veja: journalctl -u bgutil-pot -n 50"
    fi
  else
    fail "Não consegui compilar o servidor do bgutil. O WARP continua valendo."
  fi
fi

# ---------------------------------------------------------------------------
step "3/3 Teste rápido do YouTube"
# ---------------------------------------------------------------------------

TEST_URL="https://www.youtube.com/watch?v=jNQXAC9IVRw"

if ! command -v yt-dlp >/dev/null 2>&1; then
  warn "yt-dlp não está no PATH, pulei o teste."
else
  if yt-dlp --js-runtimes node --simulate --quiet --no-warnings "$TEST_URL" >/dev/null 2>&1; then
    ok "Direto pela AWS: funcionando"
  else
    warn "Direto pela AWS: bloqueado (normal, o bot vai usar o WARP)"
  fi

  if yt-dlp --js-runtimes node --simulate --quiet --no-warnings \
    --proxy "socks5://127.0.0.1:$WARP_PORT" "$TEST_URL" >/dev/null 2>&1; then
    ok "Pelo WARP: funcionando"
  else
    warn "Pelo WARP: bloqueado. Rode 'warp-cli --accept-tos registration delete' e este script de novo para pegar outro IP."
  fi
fi

echo
ok "Pronto. Reinicie o bot para ele detectar o WARP."
