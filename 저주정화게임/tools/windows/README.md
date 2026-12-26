# Windows x64 로컬 실행 파일 만들기

Python 3.11 이상과 Go 1.24 이상의 표준 라이브러리를 사용합니다. Linux에서도 Windows용 단일 콘솔 실행 파일을 만들 수 있습니다.

1. [공식 Node.js 24.22.3 Windows x64 압축 파일](https://nodejs.org/dist/v24.22.3/node-v24.22.3-win-x64.zip)을 저장소 밖에 내려받습니다. 압축을 풀지 마세요. 빌드 스크립트가 SHA-256을 확인합니다.
2. 저장소의 `저주정화게임` 폴더에서 아래 명령으로 캐시 검증 테스트와 빌드를 실행합니다.

```sh
go test tools/windows/cache.go tools/windows/cache_test.go
python tools/windows/build.py ../../node-v24.22.3-win-x64.zip ../../Inyeon-2.5-Preview-Windows-x64.exe
```

빌드 스크립트는 임시 폴더에 실행에 필요한 파일과 Node 실행 파일, 라이선스를 묶습니다. 개인 DB, 초대 정보와 환경 설정 파일은 제외합니다. 배포할 파일은 생성한 EXE 하나입니다. 원본 파일과 Python, zlib, Go 버전을 맞추면 동일한 빌드를 재현할 수 있습니다.

실행 파일을 열면 Windows 사용자 폴더 `%LOCALAPPDATA%\InyeonLocal\app` 아래에 묶음별로 게임이 풀리고 기본 브라우저가 열립니다. 브라우저 자동 실행을 생략하려면 `--no-browser`를 사용합니다. 종료는 콘솔에서 Ctrl+C를 누르세요.

매번 파일 목록과 SHA-256을 확인합니다. 캐시가 손상되면 게임을 닫고 오류가 난 `app` 아래의 해당 버전 폴더만 다른 위치로 옮긴 뒤 다시 실행하세요. 게임 기록 `%LOCALAPPDATA%\InyeonLocal\local.sqlite`는 이 폴더 바깥에 보관됩니다. 인도네시아판은 같은 위치의 `local.sqlite.id.sqlite`에 저장합니다. [v2.5 실행과 검증 안내](../../INDONESIA.md)를 참고하세요.

## 지인 초대 서버용 EXE

빌드할 때 [cloudflared 2026.12.2 Windows x64](https://github.com/cloudflare/cloudflared/releases/download/2026.12.2/cloudflared-windows-amd64.exe)와 [Apache 2.0 라이선스](https://raw.githubusercontent.com/cloudflare/cloudflared/2026.12.2/LICENSE)를 각각 `cloudflared-windows-amd64.exe`, `cloudflared-LICENSE`로 외부 폴더에 원본 그대로 저장합니다. 두 파일의 SHA-256을 빌드 도구에서 확인합니다.

```sh
python tools/windows/build.py --server ../../cloudflared ../../node-v24.22.3-win-x64.zip ../../Inyeon-Server-2.5-Preview-Windows-x64.exe
```

서버판은 desktop.js로 시작합니다. 기본 데이터 위치는 `%LOCALAPPDATA%\InyeonServer`입니다. [서버 실행 안내](../../WINDOWS_SERVER.md)를 참고하세요. 터널 실행 시 번들 안의 빈 설정 파일을 지정하고 사용자 터널 환경 변수를 전달하지 않습니다. Windows 자동 검사 스크립트는 windows-x64 브랜치의 server_smoke.py에 있습니다.

## 세 프로젝트 통합 테스트용 EXE

저장소 최상위에서 공식 Node.js ZIP을 지정합니다. 이 빌드에는 두 게임과 Suara 테스트 서버, 브라우저 시작 화면이 포함됩니다.

```sh
python 저주정화게임/tools/windows/build.py --demo ../node-v24.22.3-win-x64.zip ../AdCurse-Local-0.2-Windows-x64.exe
```

실행하면 `%LOCALAPPDATA%\AdCurseDemo\app`에 프로그램을 검증하고 설치합니다. 기본 브라우저로 http://127.0.0.1:3200/ 을 엽니다. `--no-browser`로 자동 열기를 끌 수 있습니다. 외부 접속용 터널은 포함하지 않습니다. 빌드 결과에는 코드 서명이 없어 Windows에서 경고가 표시될 수 있습니다.

## 두 게임 초대 서버판

저장소 최상위에서 실행합니다. `../cloudflared`에 위의 공식 Windows AMD64 터널 프로그램과 라이선스를 준비합니다. 빌드할 때 각각의 SHA-256이 일치해야 합니다.

```sh
python 저주정화게임/tools/windows/build.py --beta ../cloudflared ../node-v24.22.3-win-x64.zip ../AdCurse-Beta-0.2-Windows-x64.exe
```

프로그램과 기록은 `%LOCALAPPDATA%\AdCurseBeta`에 저장합니다. 기본 입장 주소는 http://127.0.0.1:3240/ 이며 자동으로 외부 공유를 시작하지 않습니다. [운영과 복구 절차](../../../BETA.md)를 참고하세요.
