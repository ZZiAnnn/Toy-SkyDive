#!/bin/zsh
set -eu
cd "${0:A:h}"
node=$(command -v node || true)
if [[ -z "$node" ]]; then node="/Applications/DeepSeek Harness.app/Contents/Resources/runtime/primary-runtime/dependencies/node/bin/node"; fi
if [[ ! -x "$node" ]]; then node="/Applications/ChatGPT.app/Contents/Resources/node"; fi
if (( $# == 0 )); then
  print 'OpenSkydive / macOS'
  "$node" mac.mjs --list
  read -r 'apps?应用 Bundle ID（多个用英文逗号分隔）> '
  read -r 'task?任务 > '
  read -r 'goal?完成时应出现的文字 > '
  print '本次只发送任务、应用与窗口标识、普通按钮名称给模型，保护已有窗口。'
  read -r 'mode?输入 run 执行，其他输入只预览 > '
  set -- --allow "$apps" --task "$task" --goal "$goal" --controls
  if [[ "$mode" == run ]]; then set -- "$@" --execute; fi
fi
exec "$node" mac.mjs "$@"
