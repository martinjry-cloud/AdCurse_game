# 인연록 v2.3 β · 일주일 비공개 테스트 운영 안내

**권장 규모는 첫날 3~5명, 이후 최대 20명으로 시작합니다.** 초대 코드를 비밀번호처럼 다뤄 주세요. 초대받은 사람은 게시판과 게임에 참여할 수 있습니다. 주소를 아는 사람은 로그인 화면과 정적 이미지 파일까지 볼 수 있습니다.

소수 지인과 Windows PC에서 임시로 열려면 [지인 초대 서버 실행 안내](WINDOWS_SERVER.md)를 따르세요. 아래 명령은 소스에서 직접 실행하거나 서버 한 대를 별도로 운영할 때 사용합니다.

## 오늘 내 컴퓨터에서 확인하기

Node.js 24가 설치된 컴퓨터에서 압축을 풀고 저장소 최상위 또는 `저주정화게임` 폴더에서 다음 두 명령을 차례로 실행합니다. 별도 npm 설치 과정은 없습니다.

```sh
node admin.js invite 1
npm start
```

첫 줄 출력에서 앞의 번호를 제외한 코드를 복사합니다. 브라우저에서 http://127.0.0.1:3000 을 열고 붙여 넣습니다. 이 방식은 본인 컴퓨터에서만 접속됩니다. 배포용 코드는 아래 서버에서 따로 발급합니다.

## D-7~D-5 · 서버와 주소 준비

1. Linux 서버 한 대와 도메인 또는 하위 도메인을 준비합니다. Docker Engine과 Compose v2가 필요합니다. 예산과 지역에 맞게 선택하세요. 첫 테스트는 2 vCPU, 메모리 2GB 이상에서 시작하는 것을 권장합니다.
2. 도메인의 A 레코드를 서버의 공인 IPv4로 연결합니다. IPv6를 제공하지 않는 경우 잘못된 AAAA 레코드를 남기지 마세요. 방화벽에서 웹용 TCP 80, 443을 열고 관리용 SSH는 운영자만 접근하게 합니다. 3000번 포트는 열지 않습니다.
3. 소스 ZIP을 풀어 고정된 경로에 두고, `compose.yaml`이 있는 저장소 최상위에 `.env` 파일을 만듭니다. 아래 주소 대신 실제 도메인을 사용합니다. https:// 나 경로를 넣지 않습니다.

```ini
DOMAIN=game.example.com
```

4. 같은 폴더에서 실행합니다. Caddy가 인증서를 발급받을 때까지 잠시 기다립니다. 데이터베이스는 Docker 볼륨에 생성됩니다.

```sh
docker compose up -d --build --wait
docker compose ps
curl -fsS https://game.example.com/healthz
```

예상 응답은 ok 입니다. 실패하면 도메인 연결, 80·443 포트, 아래 로그 순서로 확인합니다. 브라우저에서 인증서 경고가 나오면 초대를 중단합니다.

```sh
docker compose logs --tail=40 game web
```

## D-4~D-2 · 테스트 진행

아래 첫 명령은 5명분의 번호와 코드 5쌍을 한 번만 표시합니다. 번호와 수신인 관계는 안전하게 별도 관리하세요. 개인별로 다른 코드 한 개씩만 전달합니다. 같은 코드를 쓰면 게임 진행과 댓글 권한이 공유됩니다. 새 기기에서도 같은 코드로 들어갈 수 있습니다. 메모는 동기화되지 않습니다.

```sh
docker compose exec -T game node admin.js invite 5
docker compose exec -T game node admin.js list
```

**초대 문구 예시**

> 인연록 비공개 테스트에 초대합니다. [주소]에서 [개인 코드]로 들어와 주세요. 코드는 다른 사람에게 공유하지 마세요. 저주인형에서 못을 대고 10번 두드린 뒤, 정화의 사도에서 못을 모두 뽑아 보세요. 실명이나 연락처는 쓰지 마세요. 첫 타격이 쉬웠는지, 언제 반복이 지루해졌는지, 다시 해 보고 싶은지 알려주시면 좋겠습니다. 오류 제보 시 기기와 브라우저를 적어 주세요. 코드와 개인 메모는 가려 주세요.

- iPhone Safari와 Android Chrome 실기기에서 소리, 연타, 입력창, 화면 잠금 후 복귀를 확인합니다. 다른 기기 로그인과 로그아웃도 확인합니다.
- [진영전 테스트 항목](V2.md)에 따라 음악 복귀, 순위 공개 범위, 모의 보상과 진영 방어를 확인합니다.
- 상대가 1명일 때 공동 결계를 보내 개인 돌파로 전환되는지 확인합니다. 5인 방어를 시험할 때는 상대 진영 5명이 공격 직전 120초 안에 한 번씩 플레이해야 합니다.
- 두 계정으로 원본과 정화 복제본을 비교합니다. 게시판 신고와 삭제 후 당일 재작성 차단을 확인합니다.
- 첫 주에는 확률·태그·시즌 시간을 변경하지 않습니다. 월요일 0시 한국 시간에 기록이 초기화되므로 일요일에 초대할 때 미리 안내합니다.

## D-1~오픈 당일

백업 파일과 상태를 확인합니다. 접속 오류, 기록 유실, 코드 노출이나 다른 계정에서 메모가 보이는 문제가 있으면 초대를 멈추세요. 조건을 통과한 경우에만 추가 코드를 발급합니다. 배포 직후 첫 자동 백업은 비어 있을 수 있어 초대 코드를 발급한 뒤 수동 백업을 만드세요.

```sh
docker compose exec -T game node admin.js check
docker compose exec -T game node admin.js status
docker compose exec -T game ls -lh /backups
docker compose exec -T game node admin.js backup /backups/before-open.sqlite
docker compose exec -T game node admin.js preflight /backups/before-open.sqlite
docker compose cp game:/backups/before-open.sqlite ./before-open.sqlite
```

preflight는 운영 DB와 별도 백업의 무결성, 필수 테이블, 활성 초대 정보 일치 여부, 백업에 로그인 세션이 없는지를 검사합니다. 초대 코드는 출력하지 않습니다. 초대를 추가·폐기·재발급한 뒤에는 다른 파일명으로 새 백업을 만들고 다시 검사하세요. 기존 백업은 덮어쓰지 않습니다. check와 backup은 잘못된 경로에 DB를 새로 만들지 않습니다.

**초대 발송 직전**에는 다음 항목을 모두 확인하세요.

- [ ] preflight가 OK를 출력하고 활성 초대 수가 운영자가 발급한 수와 일치합니다.
- [ ] 외부 네트워크에서 실제 도메인의 HTTPS 접속과 로그인, 로그아웃이 됩니다. 주소만으로는 플레이할 수 없습니다.
- [ ] 실제 휴대폰 두 대에서 서로 다른 코드로 입장해 한 명은 10회 타격하고 다른 한 명은 복제본을 정화합니다. 원본 타격 수는 그대로이며 상대방의 메모가 보이지 않습니다.
- [ ] 백업을 서버 밖에도 보관했고 복구본으로 테스트할 수 있습니다. preflight만으로 외부 접속이나 전체 복구가 검증되지는 않습니다.

자동 백업은 서버 시작 시 및 15분마다 당일 파일이 없을 때 생성하고 한국 시간 기준 오늘 포함 7일분을 같은 서버의 별도 볼륨에 보관합니다. 서버 장애를 대비해 중요 백업을 암호화한 별도 저장소에도 보관하세요. 수동 백업은 자동 만료되지 않으므로 7일 이내 폐기하고 참가자에게 보관 정책을 안내하세요. DB, 백업, 코드 목록을 소스와 함께 공유하지 마세요.

## 운영자 명령

아래의 3은 관리할 초대 번호 예시입니다. 재발급은 플레이 기록을 보존하며 기존 코드와 모든 로그인 세션을 즉시 해제합니다. revoke는 접근을 중지하며 기록은 유지합니다. 사용자 본인은 설정에서 참여 종료로 기록을 지울 수 있습니다.

```sh
docker compose exec -T game node admin.js reissue 3
docker compose exec -T game node admin.js revoke 3
docker compose exec -T game node admin.js reports
docker compose exec -T game node admin.js remove POST_ID
docker compose exec -T game node admin.js restore POST_ID
```

신고된 글은 즉시 숨겨집니다. POST_ID는 reports에서 확인합니다. remove는 삭제, restore는 재게시입니다. 테스트를 일시 중단하려면 docker compose stop web 을 실행합니다. 전체 중단은 docker compose stop 입니다. 재개는 docker compose up -d --wait 입니다. 볼륨을 삭제하는 down -v는 사용하지 마세요.

## 백업 복구

진행 중인 테스트를 중단하고 백업 이후의 기록이 사라진다는 점을 참가자에게 알립니다. 아래 절차는 기존 데이터 폴더를 그대로 보존하고 새 파일을 선택합니다. 예시의 before-open.sqlite는 복구할 백업 파일 이름으로 바꿉니다.

```sh
docker compose stop web game
docker compose run --rm --no-deps game node admin.js check
docker compose run --rm --no-deps game node -e "require('node:fs').copyFileSync('/backups/before-open.sqlite','/data/restored.sqlite',1)"
docker compose run --rm --no-deps -e DB=/data/restored.sqlite game node admin.js check
```

기존 DB가 손상되어 첫 check가 실패하는 경우 그 DB는 그대로 두고 복사본의 검사 결과를 확인합니다. 복구본 검사가 OK일 때만 .env에 GAME_DB=/data/restored.sqlite 를 추가합니다. 다시 복구할 때는 겹치지 않는 새 파일 이름을 씁니다.

```sh
docker compose up -d --wait game
docker compose exec -T game node admin.js list
```

복구하면 로그인 세션은 재사용되지 않습니다. 백업 이후 폐기한 코드와 삭제 요청을 다시 반영하고, 삭제된 개인 기록이 복원되지 않았는지 확인한 다음 docker compose up -d --wait web 으로 접속을 재개합니다.
