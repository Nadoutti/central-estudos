#!/usr/bin/env bash
# Instala: comando `central-estudos` em ~/.local/bin, atalho no menu de apps
# e (opcional) serviço systemd de usuário pro servidor iniciar com o login.
set -euo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"

mkdir -p ~/.local/bin ~/.local/share/applications ~/.local/share/icons/hicolor/scalable/apps
ln -sf "$DIR/central-estudos" ~/.local/bin/central-estudos
cp "$DIR/static/icon.svg" ~/.local/share/icons/hicolor/scalable/apps/central-estudos.svg
sed "s|@DIR@|$DIR|g" "$DIR/extras/central-estudos.desktop" > ~/.local/share/applications/central-estudos.desktop
echo "✓ comando ~/.local/bin/central-estudos e atalho no menu instalados"

if [[ "${1:-}" == "--service" ]]; then
  mkdir -p ~/.config/systemd/user
  sed "s|@DIR@|$DIR|g" "$DIR/extras/central-estudos.service" > ~/.config/systemd/user/central-estudos.service
  systemctl --user daemon-reload
  systemctl --user enable --now central-estudos.service
  echo "✓ serviço systemd de usuário ativado (central-estudos.service)"
fi
