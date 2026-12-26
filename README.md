# AdCurse · Windows 10/11 64비트 로컬 통합 테스트

**[통합 실행 파일 다운로드](https://github.com/martinjry-cloud/AdCurse_game/raw/refs/heads/windows-x64/AdCurse-TEST-Windows-x64.exe)** · [SHA-256 확인값](AdCurse-TEST-Windows-x64.exe.sha256) · [게임과 광고 콘솔 이용 방법](https://github.com/martinjry-cloud/AdCurse_game/blob/main/README.md)

실행하면 브라우저에서 음성 퀴즈, 저주정화게임과 광고 콘솔을 선택할 수 있습니다. 자동으로 열리지 않으면 http://127.0.0.1:3200/ 을 여세요. 실행 창의 광고 콘솔 키는 공유하지 마세요. 서버를 종료할 때는 Ctrl+C를 누르세요.

한 PC에서 사용하는 코드 서명 전 테스트 빌드입니다. 인터넷 공개나 실제 결제 기능은 없습니다. 기록과 서버 키는 `%LOCALAPPDATA%\AdCurseDemo`에 저장되며 이전 단독 실행판의 기록과 분리됩니다. 기본 광고는 3초의 자체 테스트 음성입니다. Node.js 런타임 라이선스와 글꼴 라이선스를 프로그램에 포함했습니다.

---

# 인연록 v2.3 · Windows 10/11 64비트

**[지인 초대 서버 다운로드](https://github.com/martinjry-cloud/AdCurse_game/raw/refs/heads/windows-x64/Inyeon-Server-2.3-Windows-x64.exe)** · [서버용 확인값](Inyeon-Server-2.3-Windows-x64.exe.sha256) · [운영 방법](https://github.com/martinjry-cloud/AdCurse_game/blob/main/저주정화게임/WINDOWS_SERVER.md)

서버 운영자만 위 파일을 실행합니다. 처음 표시되는 코드는 본인이 보관하세요. 창에 숫자를 입력한 뒤 Enter를 누릅니다. 1을 누를 때마다 지인 한 명의 초대 코드를 만듭니다. 2를 입력하면 Cloudflare가 중계하는 임시 HTTPS 주소로 게임 접속 화면이 공개됩니다. 주소가 나온 뒤 각자에게 주소와 본인의 코드만 전달하세요. 3은 공유 중지, 0은 서버 종료입니다. 기록은 `%LOCALAPPDATA%\InyeonServer`에 저장됩니다.

**[혼자 하기 다운로드](https://github.com/martinjry-cloud/AdCurse_game/raw/refs/heads/windows-x64/Inyeon-2.3-Windows-x64.exe)** · [혼자 하기 확인값](Inyeon-2.3-Windows-x64.exe.sha256) · [게임 소스](https://github.com/martinjry-cloud/AdCurse_game/tree/main)

이전 로컬 버전을 실행 중이면 Ctrl+C로 종료하고 혼자 하기 파일을 실행하세요. 초대 없이 진행하며 기록은 `%LOCALAPPDATA%\InyeonLocal\local.sqlite`에 저장됩니다. 메모는 브라우저와 접속 주소마다 별도로 보관합니다.

두 파일 모두 코드 서명이 없는 테스트 빌드입니다. Node.js 24.22.3 라이선스는 실행 후 각 저장 폴더의 `app` 아래 버전 폴더 내 `runtime\LICENSE`에 있습니다. 서버판에 포함한 Cloudflare cloudflared 2026.12.2의 Apache 2.0 라이선스는 `runtime\cloudflared-LICENSE`에 있습니다.
