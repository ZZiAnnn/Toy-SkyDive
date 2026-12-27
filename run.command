#!/bin/zsh
set -eu
cd "${0:A:h}"
node=$(command -v node || true)
if [[ -z "$node" ]]; then node="/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/node/bin/node"; fi
if [[ ! -x "$node" ]]; then node="/Applications/ChatGPT.app/Contents/Resources/node"; fi
if [[ " $* " != *" --app "* && " $* " != *" --doctor "* ]]; then
  [[ -d ".build/OpenSkydive Lab.app" && ".build/OpenSkydive Lab.app/Contents/MacOS/OpenSkydiveLab" -nt Lab.swift ]] || sh build.sh
  open ".build/OpenSkydive Lab.app"
  sleep 0.85
  set -- --reset "$@"
fi
exec "$node" cli.mjs "$@"
