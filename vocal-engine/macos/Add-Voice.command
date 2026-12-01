#!/bin/bash
set -euo pipefail
ROOT="$HOME/Library/Application Support/J-WOO Vocal Engine/v1"
FILE=$(/usr/bin/osascript -e 'POSIX path of (choose file with prompt "공식 한국어 DiffSinger 모델 ZIP 선택")')
GENDER=$(/usr/bin/osascript -e 'choose from list {"남성", "여성"} with prompt "보컬 실제 성별 선택"')
[[ "$GENDER" != false ]]
CREDIT=$(/usr/bin/osascript -e 'text returned of (display dialog "모델 공식 크레딧" default answer "")')
TERMS=$(/usr/bin/osascript -e 'text returned of (display dialog "공식 이용약관 HTTPS URL" default answer "https://")')
/usr/bin/open "$TERMS"
/usr/bin/osascript -e 'display dialog "한국어 지원 및 사용 목적(가이드 제작, 상업·종교 활동 포함)에 필요한 권리를 확인했습니다. 모델은 공식 파일이며 재배포되지 않습니다." buttons {"취소", "확인 후 등록"} default button "확인 후 등록" cancel button "취소"' >/dev/null
VOCODER=$(/usr/bin/osascript -e 'button returned of (display dialog "OpenVPI Vocoder(52.8MB)를 공식 배포처에서 추가 설치하시겠습니까? CC BY-NC-SA 4.0 모델이며, 생성 음악의 상업 이용은 제작자 안내에 따릅니다. 약관을 확인한 후 선택하세요. https://openvpi.github.io/vocoders/" buttons {"취소", "건너뛰기", "약관 확인 후 설치"} default button "건너뛰기" cancel button "취소")')
EXTRA=()
if [[ "$VOCODER" == "약관 확인 후 설치" ]]; then EXTRA=(I_ACCEPT_OPENVPI_VOCODER_TERMS); fi
"$ROOT/runtime/node" "$ROOT/voice-import.mjs" "$FILE" "$GENDER" "$CREDIT" "$TERMS" I_HAVE_RIGHTS ${EXTRA[@]+"${EXTRA[@]}"}
