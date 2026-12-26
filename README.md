# AdCurse_game

두 게임과 오디오 광고 콘솔을 PC 한 대에서 실행하는 **로컬 테스트 버전**입니다. 기본 게임은 무료이고 보상용 오디오는 매번 동의를 받은 뒤에만 재생됩니다. 외부 광고망과 결제는 연결하지 않았습니다.

## 바로 시작하기

**[Windows 10/11 64비트 통합 실행 파일 다운로드](https://github.com/martinjry-cloud/AdCurse_game/raw/98129a2d321ed47c518fce440d73328c517c9503/AdCurse-TEST-Windows-x64.exe)** · [SHA-256 확인값](https://github.com/martinjry-cloud/AdCurse_game/blob/98129a2d321ed47c518fce440d73328c517c9503/AdCurse-TEST-Windows-x64.exe.sha256)

Windows에서 내려받은 `AdCurse-TEST-Windows-x64.exe`를 실행하면 브라우저가 열립니다. 코드 서명 전 테스트 빌드라 Windows에서 경고가 표시될 수 있습니다. 실행 창에 표시된 로그인 키는 광고 관리용입니다. 게임에는 키가 필요 없습니다.

소스에서 실행할 때는 Node.js 24 최신 버전으로 저장소 최상위에서 다음 명령을 실행하세요. 별도 패키지 설치는 필요 없습니다.

```sh
npm run demo
```

**[시작 화면 열기](http://127.0.0.1:3200/)** · 소스 폴더의 Windows용 `Start.cmd`도 같은 명령을 실행합니다. 이용 중에는 서버 창을 열어 두고, 종료할 때 Ctrl+C를 누르세요.

| 프로젝트 | 실행 화면 | 테스트할 내용 |
| --- | --- | --- |
| [음성광고게임](음성광고게임/) | [Kuis Kicau](http://127.0.0.1:3220/) | 인도네시아어 OX 퀴즈 5문제, 음성 또는 터치, 보너스 자연 상식 |
| [저주정화게임](저주정화게임/) | [Boneka Apes](http://127.0.0.1:3230/id) · [인연록 한국판](http://127.0.0.1:3230/) | 리듬에 맞춰 타격과 정화. 인도네시아판에만 공통 광고 서버 연결 |
| [독립오디오광고플랫폼](독립오디오광고플랫폼/) | [Suara 콘솔](http://127.0.0.1:3210/) | 광고 등록과 검토, 재생 내역, 가상 예산과 원장, 중단 및 CSV |

### 보상 확인 순서

1. **Kuis Kicau**에서 **Mulai main**을 눌러 5문제를 풀고 **Bonus alam · Iklan**으로 들어갑니다. **Ya, dengarkan**을 누른 뒤 끝까지 재생하면 보너스 티켓 1장을 받습니다. **Main bonus alam**으로 사용합니다. 기본 문제 24개와 보너스 문제 12개가 들어 있습니다.
2. **Boneka Apes**에서 **Alat → Audio uji → Putar audio**를 누릅니다. 끝까지 재생하면 일반 못 1개를 받습니다. 자카르타 날짜 기준 하루 한 번입니다.
3. **Suara**에서 서버 창에 표시된 관리자 키로 로그인한 뒤 **Segarkan**으로 새로고침하세요. 두 게임의 완료와 보상 전달을 확인합니다. 기본 광고는 3초짜리 인도네시아어 테스트 음성입니다.
4. 거절, 재생 중단, 공급 없음도 각각 확인하세요. 이 경우 보상이 없으며 기본 플레이는 유지됩니다. 브라우저의 재생 기록만으로 실제 청취 여부를 확인할 수는 없습니다.

Android 테스트 앱은 PC의 음성 게임 서버와 USB 연결이 필요합니다. [기기 연결과 설치 안내](음성광고게임/android/)를 참고하세요. 음성 인식은 선택 사항이며 기기 음성 서비스가 발화를 외부로 전송할 수 있습니다. 게임 서버에는 답변 선택지만 저장합니다.

## 기록과 운영 범위

- 모든 서버는 이 PC에서만 열립니다. 관리자, 광고주, 재무 담당의 임시 키는 매번 바뀝니다. 화면 공유나 캡처 시 서버 창을 가리세요.
- 통합 실행 데이터는 Windows의 `%LOCALAPPDATA%\AdCurseDemo`, Linux의 `$XDG_DATA_HOME/AdCurseDemo` 또는 `~/.local/share/AdCurseDemo`에 저장합니다. `ADCURSE_DEMO_DIR`로 바꿀 수 있습니다. 단독 실행 기록과 분리합니다.
- `local.sqlite`, `local.sqlite.id.sqlite`, `voice.sqlite`, `ads.sqlite`와 게임별 서버 키 파일 `publisher-keys.json`은 비공개로 보관하세요. 백업할 때는 서버를 종료한 뒤 같은 시점의 DB, 남은 WAL 파일과 키 파일을 함께 복사합니다.
- 광고주 1곳과 가상 예산으로 테스트합니다. 실광고 계약, 결제·정산, 스토어 배포, 공개 서버 운영을 지원하지 않습니다. 기기 검증 및 인도네시아어 콘텐츠와 법률 검토가 남아 있습니다.

## 개발과 기존 실행 방식

| 명령 | 용도 |
| --- | --- |
| `npm test` | 세 프로젝트와 통합 테스트. 임시 DB와 로컬 포트를 사용합니다. |
| `node --test demo.test.js` | 두 게임 동시 재생, 보상, 지급 제한, 광고 중단과 무료 진행 확인 |
| `npm run local` | 기존 저주정화게임 단독 실행과 저장 기록 사용 |
| `npm start` | 기존 저주정화게임 초대 서버 실행 |
| `node desktop.js` | 기존 PC 초대 서버 콘솔 실행 |

[개발 인수인계](CODEX_HANDOFF.md) · [Windows 빌드](저주정화게임/tools/windows/) · [오디오 API](독립오디오광고플랫폼/openapi.yaml) · [인도네시아판](저주정화게임/INDONESIA.md) · [기존 초대 서버](저주정화게임/WINDOWS_SERVER.md)
