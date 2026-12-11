# Vibration · Z축 각속도 감쇠율 측정

준비 3초 동안 휴대폰을 놓고 엄지와 검지를 양옆에 가볍게 댑니다. 이후 같은 손 위치에서 27초를 기록합니다.

| 측정 시간 | 진동 | 동작                                                                          |
| --------- | ---- | ----------------------------------------------------------------------------- |
| 0~3초     | OFF  | 누르지 않고 단순 접촉을 유지합니다.                                           |
| 3~9초     | ON   | 손을 떼거나 다시 대지 않고 같은 접촉을 유지합니다. 이 구간이 비교 기준입니다. |
| 9~15초    | ON   | 약하게 집습니다.                                                              |
| 15~21초   | ON   | 중간 세기로 집습니다.                                                         |
| 21~27초   | ON   | 강하게 집고 종료 안내 후 손을 풉니다.                                         |

진동 ON 단계의 첫 1초를 제외하고, 각 단계 안에 들어오는 2초 창을 0.5초 간격으로 분석합니다. 단계 대표값은 유효한 창들의 자이로 Z축 AC RMS 중앙값(rad/s)입니다. 감쇠율(%)은 `100 × (1 − 단계 대표값 / 진동 ON 단순 접촉 대표값)`입니다. 무진동 단계는 배경 비교용입니다.

측정 중에는 현재 단계와 시간을 표시합니다. 휴대폰에서 측정이 정상적으로 끝나면 JSON을 앱에 저장하고 공유창을 엽니다. 공유창을 닫았거나 집기 측정의 관찰 응답을 추가했다면 **JSON 공유**로 같은 기록을 다시 보낼 수 있습니다. JSON에는 두 센서의 X·Y·Z 원본(가속도 g, 중력 포함 / 각속도 rad/s), 창별 AC RMS와 구간 분석값이 들어갑니다.

**진동만 측정**은 메인의 ‘측정 시작’ 위에서 엽니다. 준비 3초 동안 휴대폰을 놓고 손을 뗀 뒤, 진동 ON 10초와 OFF 10초를 연속 기록합니다. JSON 9.0의 `vibration_only_comparison`에는 각 상태 안에 완전히 들어온 유효한 2초 창의 축별 AC RMS 중앙값과 ON − OFF 차이를 센서별 X·Y·Z 순서로 저장합니다.

두 측정 화면의 **기종 모델 코드**는 자동으로 채워지며 직접 수정할 수 있습니다. 빈칸으로 두면 감지한 값을 사용합니다. JSON의 `device.model`에는 최종 선택값을, `device.detected_model`에는 자동 감지값을 기록합니다.

공유 파일명은 `모델코드_측정종류_UTC시작시각.json`입니다. 예를 들어 진동만 측정은 `iPhone16,1_vibration-only_20261211T054149123Z.json`, 전체 측정은 `SM-S928N_full_20261211T054149123Z.json`입니다. 파일명에는 영문·숫자로 표기 가능한 모델 코드를 사용하고, 해당 값이 없으면 `unknown-model`로 저장합니다.

## 실행

측정 준비 화면에서 다음 환경을 선택합니다. 선택값은 측정 JSON의 `setup`에 기록됩니다. 다시 측정할 때는 선택을 유지합니다.

| 항목        | 선택                                                           | JSON 필드                                                                                          |
| ----------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 화면 방향   | 화면이 위로 / 아래로                                           | `orientation`: `screen_up_top_away` / `screen_down_top_away`                                       |
| 케이스 재질 | 케이스 없음 / 플라스틱 / 고무                                  | `case_material`: `none` / `plastic` / `rubber`                                                     |
| 받침 종류   | 책상 / 바닥                                                    | `surface_type`: `desk` / `floor`                                                                   |
| 받침 재질   | 목재 / 철재·금속 / 유리 / 석재 / 타일 / 장판 / 콘크리트 / 기타 | `surface_material`: `wood` / `metal` / `glass` / `stone` / `tile` / `vinyl` / `concrete` / `other` |
| 환경 메모   | 기타 재질·특이사항                                             | `note`                                                                                             |

`case_on`은 케이스 재질에서 계산합니다. 이전 필드인 `table_material`은 책상일 때 재질을
기록하고 바닥일 때는 `null`로 남깁니다. 기존 JSON에 없는 케이스 재질은 임의로 채우지 않습니다.
화면이 아래로 향하는 조건은 측정 시작 후 준비 3초 동안 뒤집어 놓도록 안내합니다.

Expo SDK **58.0.26**, React Native **0.88.1**, React **19.3.0**을 유지합니다.
Node.js 24 LTS와 npm을 사용합니다.

```sh
npm install
# Android Expo Go에서 QR 코드로 실행
npm start
# iPhone에 연속 진동 모듈을 포함한 앱 빌드·설치
npm run build:ios
# Android도 별도 앱으로 빌드·설치하려면
npm run build:android
# 이전 번들이 남아 있다면
npm run start:clear
```

- **Android:** Expo Go 또는 직접 빌드한 앱에서 측정합니다. 기본 방식은 전체 측정 길이만큼 연속 진동을 한 번 요청하며, `android.permission.VIBRATE`는 앱 설정에 포함되어 있습니다.
  모든 기기는 기본 방식으로 시작합니다. 진동이 중간에 끊기면 준비 화면에서 **파형 1회**를 선택해 다시 측정합니다.
  별도 앱 빌드에는 Android SDK·JDK와 USB 디버깅을 켠 기기가 필요합니다.
- **iPhone:** 로컬 Core Haptics 모듈을 포함해 빌드한 앱에서 측정합니다. iOS Expo Go에는 해당 모듈이
  없어 연속 진동을 실행할 수 없습니다. 정상 작동하는 Xcode·CocoaPods와 기기 서명이 필요합니다.
  본인 기기 테스트는 무료 Apple 계정의 Personal Team으로 가능하며, 무료 서명은 7일 후 재설치가 필요합니다.
- **웹·시뮬레이터:** **합성 JSON 생성**와 **저장한 JSON 불러오기**를 사용합니다.

[React Native 진동 API](https://reactnative.dev/docs/vibration),
[Expo 로컬 모듈 안내](https://docs.expo.dev/modules/get-started/),
[Apple Personal Team 안내](https://developer.apple.com/help/account/basics/about-your-developer-account/)

## 이전 31초 기록의 iPhone 진동음으로 주파수 후보 확인

Mac 마이크로 녹음한 진동음을 OFF/ON 구간으로 나누어 분석합니다. **소리의 주파수 후보를
찾는 진단이며, 모터의 기계적인 기본 주파수를 확정하는 측정은 아닙니다.** 가장 큰 피크가
배음이나 책상 공진일 수 있으므로 결과의 `motor_frequency_hz`는 항상 `null`입니다.
오디오 분석은 앱의 진동 설정을 변경하지 않습니다. 이전 31초 짝 측정의 iOS 설정은 intensity 1.0, sharpness 미지정이며 네 번의 4초 ON 구간을 사용합니다.

1. iPhone 15 Pro에서 **기본 방식**을 선택합니다. 화면 아래·케이스 없음·목재 책상 조건을
   유지하고, 환경 메모에 `주파수 진단: 전 구간 최소 접촉 유지`를 입력합니다.
2. Mac에서 **QuickTime Player → 파일 → 새로운 오디오 녹음**을 엽니다. 녹음 버튼 옆
   옵션에서 **Mac 내장 마이크**, **품질: 최대**를 선택합니다. 가능한 경우 마이크 모드는
   표준으로 두고 음성 분리·소음 제거를 끕니다. 헤드셋이나 iPhone 마이크를 선택하지 않습니다.
3. iPhone을 Mac 마이크 근처 약 10–20cm에 놓되 Mac 본체와 직접 맞닿지 않게 합니다.
   주변 음악·말소리를 멈추고, 녹음 모니터링 소리가 스피커로 나오지 않게 합니다.
4. 녹음을 시작한 뒤 **5초 동안 진동 없이** 기다립니다. 앱의 측정을 시작하고, 이번 진단에서는
   집기 안내 대신 **31초 내내 처음의 최소 접촉만 유지**합니다. 전화기 위치와 손 위치를 유지합니다.
5. 앱 측정이 끝난 뒤 **5초 더 녹음**하고 저장합니다. 원본 `.aifc`/`.aiff`/`.m4a`와
   해당 회차의 앱 JSON을 함께 보관합니다. 별도 덮어쓰기·음질 보정·잘라내기는 하지 않습니다.
   이 JSON은 집기 힘 비교용이 아닌 주파수 진단용으로 구분합니다.
6. 같은 조건으로 2회 녹음합니다. 원본 파일은 `agent/test_audio/`에 넣어 분석할 수 있습니다.

[Apple의 QuickTime 오디오 녹음 안내](https://support.apple.com/guide/quicktime-player/qtpf25d6f827/mac)

분석 명령 예시입니다. `--off`와 `--on`은 **앱 시간이 아닌 녹음 시작부터의 초**입니다.
예시 시간을 그대로 가정하지 말고, 실제 녹음에서 조용한 OFF 구간과 일정한 진동 ON 구간을
선택합니다. 각 구간은 3초 이상이어야 하며 클릭·말소리·손 이동·진동 시작/종료는 제외합니다.

```sh
npm run analyze:frequency -- agent/test_audio/iphone15pro-standard-01.aifc --off 1:4 --on 15:25
```

WAV는 직접 읽고 AIFF·M4A 등은 macOS의 `afconvert`로 임시 PCM WAV에 디코딩합니다.
원본은 바꾸지 않으며 별도 패키지 설치나 iPhone 재빌드는 필요 없습니다. `--channel 2`로
다른 채널을 선택할 수 있고, `--out 경로.json`으로 출력 위치를 지정할 수 있습니다.
기존 출력 파일은 덮어쓰지 않습니다.

분석은 평균을 제거한 Hann 창과 50% 중첩 FFT를 사용합니다. 40–1000Hz에서 OFF보다
6dB 이상 커지고 주변보다 10dB 이상 뚜렷하며 ON 창의 75% 이상에서 지속되는 음향 피크를
후보로 남깁니다. 이 기준은 탐색용이며 통계적 신뢰도나 모터 동작 증명이 아닙니다.
결과 JSON에는 원본 해시, 실제 오디오 샘플률, 분석 구간, OFF/ON 스펙트럼, 배음 관계 후보,
클리핑 여부를 기록합니다. 후보가 없으면 `inconclusive`로 남기며 임의의 Hz 값을 만들지 않습니다.

## Mac·유료 Apple 멤버십 없는 사용자의 iPhone 테스트

레포의 GitHub Actions가 **서명 전 Release IPA**를 만들고, 각 사용자는 Windows 또는 Mac의
[Sideloadly](https://sideloadly.io/)에서 **본인의 무료 Apple 계정**으로 서명·설치합니다.
JavaScript와 로컬 Core Haptics 모듈이 앱에 포함되므로 설치 후 Metro 연결은 필요 없습니다.
Apple 계정·비밀번호·인증서·프로비저닝 프로파일을 GitHub Secrets에 등록할 필요가 없습니다.

### 개발자: 코드 수정부터 IPA 전달까지

1. **자동 빌드 설정을 브랜치에 반영합니다.**
   `.github/workflows/ios-unsigned.yml`은 모든 브랜치의 push에서 실행됩니다.
   `main`, `develop`, `feature/이름`, `fix/이름` 모두 포함하며 문서만 수정해도 빌드합니다.
   태그 push는 자동 빌드 대상이 아닙니다. 기존 브랜치에는 이 변경을 merge 또는 cherry-pick으로
   반영해야 합니다. 새 브랜치는 변경이 포함된 `main`에서 만들면 됩니다.
2. **작업 브랜치에서 코드를 수정하고 검사합니다.**
   파일을 저장하고 `npm run check`를 실행해 타입·테스트·린트·포맷을 확인합니다.
   로컬에서 수정만 한 상태로는 GitHub 빌드에 포함되지 않습니다.
3. **수정한 파일을 커밋하고 작업 브랜치에 push합니다.**
   최초 브랜치 push는 `git push -u origin HEAD`, 이후에는 `git push`를 사용합니다.
   브랜치를 `main`에 합치지 않아도 그 브랜치의 코드로 자동 빌드합니다.
4. **GitHub에서 실행과 브랜치를 확인합니다.**
   [레포 Actions](https://github.com/PREX-BIO/vibration_front/actions) →
   **Build iOS IPA (unsigned)** → **iOS IPA · 브랜치명 · #실행번호**를 선택합니다.
   테스트하려는 브랜치·커밋이 맞는지 확인하고 초록색 성공 표시를 기다립니다.
   같은 브랜치에 연달아 push하면 진행 중이던 이전 빌드를 취소하고 최신 빌드를 실행합니다.
   다른 브랜치의 빌드는 서로 취소하지 않습니다.
5. **성공한 실행의 IPA를 다운로드합니다.**
   실행 화면 아래 **Artifacts → Vibration-iOS-unsigned-실행번호**를 내려받고 ZIP을 풉니다.
   안에 있는 `Vibration-unsigned.ipa`가 설치 파일입니다. `.ipa` 자체는 압축을 풀지 않습니다.
   `Vibration-iOS-logs-실행번호`는 설치 파일이 아닌 문제 확인용 로그입니다.
6. **팀원에게 IPA와 빌드 정보를 함께 전달합니다.**
   브랜치명·실행번호·수정 내용을 같이 전달하면 어떤 버전을 테스트하는지 구분할 수 있습니다.
   Artifacts 직접 다운로드에는 GitHub 로그인과 레포 읽기 권한이 필요합니다.
   GitHub 계정 없는 테스터에게는 소유자가 내려받은 IPA 파일을 전달하면 됩니다.

수동 실행은 **Actions → Build iOS IPA (unsigned) → Run workflow → Branch 선택 → Run workflow**입니다.
버튼이 없으면 워크플로 파일이 기본 브랜치에 올라갔는지 확인합니다.
선택한 브랜치에도 워크플로 파일이 있어야 합니다.
워크플로가 차단되면 레포 **Settings → Actions → General**에서 Actions 및
`actions/checkout`, `actions/setup-node`, `actions/upload-artifact` 실행이 허용되는지 확인합니다.

### 테스터: 최초 설치

1. [Sideloadly 공식 사이트](https://sideloadly.io/)에서 Windows 또는 Mac용 프로그램을 설치합니다.
   Windows는 공식 사이트가 안내하는 웹 설치판 iTunes·iCloud 구성 요소도 설치합니다.
2. 잠금을 해제한 iPhone을 데이터 전송 가능한 USB 케이블로 연결하고 **이 컴퓨터를 신뢰**를 선택합니다.
   Sideloadly의 기기 목록에 iPhone이 표시되는지 확인합니다.
3. Sideloadly에서 iPhone을 선택하고 `Vibration-unsigned.ipa`를 넣습니다.
   본인의 무료 Apple 계정으로 로그인한 뒤 **Start**를 누릅니다. 암호·2단계 인증 요청에 응답하고
   설치 완료를 기다립니다. 팀원마다 자신의 계정으로 설치합니다.
4. iPhone **설정 → 개인정보 보호 및 보안 → 개발자 모드**를 켜고 재시동 안내를 따릅니다.
   **설정 → 일반 → VPN 및 기기 관리**에서 본인 계정의 개발자 앱을 신뢰합니다.
5. **Vibration**을 실행하고 진동 시험·측정을 진행합니다. Expo Go나 `npm start`는 필요 없습니다.

이 파일은 서명 전 IPA이므로 iPhone의 Safari에서 파일을 누르는 것만으로 설치되지는 않습니다.

### 수정한 버전으로 업데이트

1. 새 빌드의 IPA를 다운로드하거나 개발자에게 전달받습니다.
2. Sideloadly에 새 IPA를 넣고 **이전과 같은 Apple 계정·번들 ID**로 **Start**를 누릅니다.
   기존 앱을 삭제하지 않고 덮어 설치합니다. 중요한 측정 기록은 앱의 JSON 공유로 별도 보관합니다.
3. 설치가 끝나면 iPhone에서 Vibration을 다시 실행해 변경 내용을 확인합니다.

현재 배포 방식은 Release IPA이므로 JavaScript·화면 수정도 새 IPA 설치 후 반영됩니다.
브랜치가 달라도 번들 ID는 같으므로, 마지막으로 설치한 빌드가 기존 Vibration 앱을 교체합니다.
자동 갱신을 쓰고 있다면 새 IPA를 설치할 때도 자동 갱신 옵션을 켜 둡니다.
Sideloadly가 갱신 대상으로 보관하는 IPA도 새 버전으로 업데이트됩니다.

### 무료 Apple 계정의 7일 서명 갱신

**설치/재서명 시점부터 약 7일 동안 앱을 실행할 수 있습니다.** 기한이 지나면 다시 서명·설치해야 합니다.
팀원마다 설치한 시각이 다르므로 만료 시점도 다릅니다. 코드가 바뀌지 않았다면 **새 GitHub 빌드는 필요 없습니다.**

수동 갱신은 다음 순서입니다.

1. 이전에 설치한 IPA 파일을 PC에 보관합니다.
2. 만료되기 전, 예를 들어 설치 5~6일 뒤에 iPhone을 PC에 연결합니다.
3. Sideloadly에서 같은 IPA·같은 Apple 계정·같은 번들 ID로 **Start**를 누릅니다.
4. 다시 서명·설치가 완료되면 그 시점부터 다시 약 7일 동안 사용할 수 있습니다.
   이미 만료되어 앱이 열리지 않아도 같은 방법으로 갱신합니다. 앱을 삭제할 필요는 없습니다.

자동 갱신을 사용하려면 Sideloadly의 자동 갱신 옵션을 켜고 설치합니다.
갱신 시에는 **PC가 켜져 있고 잠들지 않아야 하며, Sideloadly Daemon이 실행 중**이어야 합니다.
아이폰도 USB로 연결되어 있거나, 최초 USB 페어링·Wi-Fi 동기화 설정 후 PC와 같은 네트워크에 있어야 합니다.
Windows의 Wi-Fi 동기화는 iTunes의 기기 **요약 → 옵션 → Wi-Fi로 이 iPhone 동기화 → 적용**에서 설정합니다.
Mac은 Finder에서 기기를 선택해 **일반 → Wi-Fi에 연결되어 있을 때 이 iPhone 보기 → 적용**을 사용합니다.
PC가 꺼져 있거나 기기를 찾지 못하면 자동 갱신이 진행되지 않으므로 갱신 성공 여부를 확인합니다.
갱신 후 앱을 사용하는 동안에는 PC 연결이 필요 없습니다.

| 구분                       | 기준 시점                | 7일이 지나면                  | 필요한 작업                                              |
| -------------------------- | ------------------------ | ----------------------------- | -------------------------------------------------------- |
| GitHub Artifacts 보관 기간 | 빌드 결과물 업로드       | GitHub 다운로드 파일이 만료됨 | IPA를 이미 PC에 보관했다면 그대로 사용. 없으면 다시 빌드 |
| 무료 Apple 계정 서명 기간  | 각 기기에 서명·설치/갱신 | 설치된 앱이 실행되지 않음     | 기존 IPA를 다시 서명·설치. 새 빌드는 불필요              |

무료 계정의 동시 사이드로드 앱 수는 3개로 제한됩니다.

### 빌드 환경과 문제 확인

워크플로는 Node.js 24, 표준 `xcode-27` macOS 러너의 Xcode 27.2를 사용합니다.
`npm ci` → `npm run check` → Expo Prebuild → CocoaPods → 서명 없는 Release 빌드 → IPA 포장 순서입니다.
`ios/`는 저장소에 올리지 않고 매번 생성하며, 로컬 모듈과 config plugin을 적용합니다.
Apple 서명은 끄고 실제 기기용 arm64 실행 파일·JS 번들·진동 모듈 등록을 검사합니다.
빌드 실패 시 해당 실행의 실패 단계와 **Vibration-iOS-logs-실행번호**를 확인합니다.
GitHub의 성공 표시는 빌드·포장 성공이며, 각 iPhone의 무료 계정 서명·실행은 별도 확인해야 합니다.

Mac에서 같은 IPA 생성 과정을 확인하려면, 기존 iOS 프로젝트와 Pods가 있는 상태에서 실행합니다.

```sh
npm run build:ios:unsigned
# 결과: .test-build/ios-unsigned/Vibration-unsigned.ipa
```

[GitHub 수동 실행 안내](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow),
[러너 및 사용량 안내](https://docs.github.com/en/actions/reference/runners/github-hosted-runners),
[Sideloadly 설치·갱신 안내](https://sideloadly.io/faq)

## 이전 31초 OFF/ON 짝 측정 기록 (schema 5.0)

1. 측정자 이름과 휴대폰 방향·케이스·책상/바닥 재질을 입력합니다.
2. 진동 방식 선택 후 **진동 시험 → 네, 느껴졌어요**를 누릅니다. 전체 진동 OFF 대조 측정은 **진동 끄기**를 선택하면 시험을 건너뜁니다.
3. **측정 시작** 후 별도 준비 3초를 거쳐 아래 31초 시간표를 진행합니다.
4. **OFF가 시작될 때만** 힘을 바꾸고, ON이 시작되어도 같은 힘을 유지합니다. 28초에 힘을 풉니다.
5. 가속도·각속도별 OFF/ON 주기 성분, 남은 진동 성분 추정값, 가벼운 접촉 대비 감소율을 확인합니다.
6. 전체 가속도·각속도 그래프와 원본을 함께 확인하고 **JSON 저장·공유**로 내보냅니다.

결과 화면 상단의 가속도·각속도 **감쇠율 그래프**에는 접촉·약·중·강 단계마다 `─○` 하나가 표시됩니다.
가로선은 각 ON 구간의 마지막 2초를 표시하고, 오른쪽 원의 높이는 표에 있는 단계별 최종 감쇠율을 나타냅니다.
계산할 수 없는 단계는 비워 둡니다. 표의 손 동작을 누르면 해당 단계의 분석 구간 끝으로 이동합니다.
OFF/ON 원본 값·주파수·측정 환경은 **OFF/ON 비교·원본 상세**에서
펼쳐 봅니다. 계산식과 JSON 값은 표시 방식에 따라 바뀌지 않습니다.

| 손 동작            | OFF     | ON      | OFF 분석          | ON 분석 |
| ------------------ | ------- | ------- | ----------------- | ------- |
| 가벼운 접촉 유지   | 0–3초   | 3–7초   | 1–3초             | 5–7초   |
| 약하게 집고 유지   | 7–10초  | 10–14초 | 8–10초            | 12–14초 |
| 중간으로 집고 유지 | 14–17초 | 17–21초 | 15–17초           | 19–21초 |
| 강하게 집고 유지   | 21–24초 | 24–28초 | 22–24초           | 26–28초 |
| 힘 풀기            | 28–31초 | —       | 29–31초 별도 요약 | —       |

OFF 첫 1초에 힘을 바꾸고 유지합니다. ON 첫 2초는 분석에서 제외합니다. 분석 구간은
`[시작, 끝)`인 정확한 2초 창입니다. 힘 풀기 전체 3초 원본은 보존하며 기준값에는 사용하지 않습니다.
약함·중간·강함은 주관적 노력 2/10·4/10·6/10 정도이며 실제 힘 단위로 해석하지 않습니다.

### iOS와 Android 출력

- iOS: 하나의 네이티브 Core Haptics 패턴에 상대 시각 0·7·14·21초의 4초 이벤트를 넣고 측정 3초에 시작하도록 예약합니다. 네 번 모두 **intensity 1.0, sharpness 미지정**입니다. 기본 방식/파형 1회 선택 모두 이 짝 시간표를 따릅니다. sharpness 생략 시 [Core Haptics 기본값](https://developer.apple.com/documentation/corehaptics/representing-haptic-patterns-in-ahap-files)을 사용하며 실제 모터 주파수를 지정한 것은 아닙니다.
- Android: 기본 방식은 각 ON 시작에 4초 길이를 요청합니다. 파형 1회는 각 ON에 `[0, 4000]`을 반복 없이 요청합니다. 시작이 늦으면 해당 ON 종료까지 남은 길이만 요청합니다. 각 ON 종료에 취소하고, 요청·취소 시각을 개별 기록합니다. 진폭은 기존 플랫폼 기본값입니다.
- 네 번의 ON 합계는 16초입니다. 첫 ON 시작에서 마지막 ON 끝까지의 패턴 전체 길이는 25초입니다. `vibration.duration_s`는 16, `duration_ms`는 실제 요청 ON 길이 합계입니다. iOS 예약 시작/종료는 첫 ON 시작과 마지막 ON 끝입니다.
- 수동 중단·배경 전환·화면 이탈 시 출력과 구독을 정리합니다. iOS는 엔진 완료·중단·리셋도 기록합니다. 실제 물리적 모터 발생 시각은 검증하지 않았습니다.

**iOS 네이티브 API v5가 필요합니다. Xcode의 `ios/Vibration.xcworkspace`에서 iPhone을 선택하고 ⌘R로 다시 빌드·설치하세요.**
Metro 새로고침만으로 새 패턴을 적용할 수 없습니다. 이전 바이너리는 재빌드를 안내합니다.
Android Expo Go에서는 JS 새로고침으로 적용되며, 코드를 내장한 설치본은 새로 빌드합니다.

### 전체 진동 OFF 대조 측정

**진동 방식 → 진동 끄기 → 측정 시작**으로 실행합니다. 동일한 안내·수집·분석 구간을 사용하지만
모터 준비·예약·재생을 호출하지 않습니다. 이때 ON이라는 구간명은 비교 시간표상의 자리이며 실제
진동 ON이 아닙니다. 화면에 대조 기록임을 명시합니다. 같은 시간 구간의 관측 주기 성분을 비교하며
모터 감쇠로 해석하지 않습니다. JSON은 `config.vibration_enabled=false`, `vibration.api=none`,
진동 길이 0, 요청·성공 여부 `null`과 `vibration_disabled` 이벤트를 저장합니다.
다시 측정할 때 선택을 유지하므로 진동을 켜려면 기본 방식 또는 파형 1회를 선택하세요.

### 이전 짝 측정 계산·시간·품질

- 두 센서 모두 10ms(100Hz)를 요청하며 실제 timestamp와 JS 수신 시각을 기록합니다.
- OFF의 전체 변동은 축별 평균을 제거한 3축 AC RMS입니다. 집은 상태의 떨림·센서 변동을 포함하며 사람이 만든 성분만 분리한 값은 아닙니다. 가속도는 JSON에서 g, 화면에서 mg이고 각속도는 rad/s입니다.
- 각 센서에서 가벼운 접촉 ON의 **5–7초**로 관측 주파수를 독립적으로 정합니다. 각 축에 `offset + a*cos(2πft) + b*sin(2πft)`를 native timestamp 기준으로 최소제곱 적합합니다. 주기 성분의 3축 합성 RMS가 가장 큰 주파수를 선택합니다. [동일한 floating-mean 정현파 적합의 설명](https://docs.scipy.org/doc/scipy/reference/generated/scipy.signal.lombscargle.html).
- 탐색 범위는 5–45Hz이며 실제 표본 속도의 45% 이하로 제한합니다. 0.25Hz 탐색 후 인근을 0.01Hz 간격으로 세분화합니다. 이는 탐색 격자이며 2초 기록의 물리적 주파수 정확도를 보장하지 않습니다. 관측 주파수는 alias 가능성을 포함하며 실제 모터 주파수로 확정하지 않습니다.
- 기준 주파수를 정한 뒤 모든 단계 OFF/ON에서 **같은 주파수**만 적합합니다. 단계마다 더 큰 다른 피크를 찾아 갈아타지 않습니다. 평균을 뺀 적합 신호의 RMS가 주기 성분 크기이며, 나머지 RMS와 설명된 분산 비율도 JSON에 남깁니다.
- 단계별 추정값은 `√(ON² − OFF²)`이며, 두 값은 해당 센서의 같은 주파수에서 측정한 RMS입니다. 같은 힘에서 OFF가 ON 동안의 배경을 대표하고 배경과 모터 성분이 비상관이라고 가정한 추정입니다.
- `감소율 = 100 × (1 − 해당 단계 추정값 / 가벼운 접촉 추정값)`입니다. 예를 들어 가벼운 접촉에서 OFF 3·ON 5, 강한 집기에서 OFF 4·ON 5이면 추정값은 각각 4와 3, 감소율은 +25%입니다.
- 임의의 ON/OFF 배수 기준은 없습니다. ON < OFF이면 부호 있는 제곱 차이는 기록하고 추정값·감소율은 비웁니다. ON = OFF이면 추정값은 0이며 이를 분모로 쓰지 않습니다. 전체 진동 OFF 대조 기록은 두 구간의 관측값을 보존하고 모터 성분 추정값·감소율을 비웁니다.
- 해당 단계 OFF 또는 ON 표본이 부족하면 그 센서의 단계 추정값과 감소율만 비웁니다. 가벼운 접촉의 보정 기준이 없거나 0이면 다른 단계의 유효한 추정값은 유지하고 감소율만 비웁니다.
- 기존 센서 품질 기준(표본 80개, 수신 범위 1800ms, native 최대 간격 100ms, 수신 최대 간격 250ms, 실제 속도 50Hz)을 유지합니다. 타이밍 지연은 경고로 기록하고 계산 가능한 수치를 숨기지 않습니다.
- 결과는 각 ON 구간이 끝나는 7·14·21·28초에 확정합니다. 2초 이동 RMS 그래프는 수집 내내 유지하며 전체 변동과 주기 성분 감소율을 구분합니다. 291개의 겹치는 이동 창을 독립 반복 실험으로 세지 않습니다.
- 완료된 고정 창의 적합 결과를 캐시해 수집 중 중복 연산을 줄입니다. 원본 JSON 재계산 시 캐시를 비우며 원본 수정도 다시 반영합니다.

과거 v3/v4 기록의 시간표·전체 RMS 기준·배경 보정은 각 기록의 분석 버전으로 재계산합니다.
새 짝 측정에 이전 OFF 배경 제곱 차감 보정을 적용하지 않습니다.

### 이전 짝 측정 저장·재생

측정 준비 화면에서 측정자 이름을 입력해야 새 측정을 시작할 수 있습니다. 이름의 앞뒤 공백을
제거하여 `session.participant_name`에 저장하며, 결과 화면에서도 확인할 수 있습니다.
같은 화면에서 다음 측정을 준비할 때 이름은 유지되므로 사람이 바뀌면 수정해 주세요.
이름이 없는 과거 JSON도 불러올 수 있으며, 결과에는 ‘미기록’으로 표시됩니다.

과거 v5 파일명은 `damping_YYYYMMDDTHHMMSSZ_<sessionId>.json`이었습니다.

- `schema_version=5.0`
- `protocol_version=expo_paired_off_on_31s_ios_v1` 또는 `expo_paired_off_on_31s_android_v1`
- `analysis_version=paired_off_on_fixed_frequency_power_difference_31s_v2` (기존 짝 측정 v1은 당시 ON 기준 계산으로 재생)
- `metric_scope=paired_periodic_component_comparison`, `motor_isolation=not_established`
- 세션 실제/계획 길이, 기기·센서 지원/권한, 자세·환경, 전체 분석 설정
- 실제 구간 전환·진동 명령·timestamp reset·누락·중단 이벤트
- 플랫폼에 맞는 `vibration_mode`와 진동 API·요청 시간·실제 요청 성공 여부
- 두 센서 전체 원본, 전체 변동 이동 창 `features`, 센서별 짝 분석 `paired`
- `paired.references`: 센서별 기준 구간·관측 주파수·기준 ON 주기 RMS·보정 기준값(`baseline_estimated_periodic_rms`)·탐색 범위
- `paired.pairs[].sensors`: OFF/ON 구간과 원본 표본 ID, 품질, 전체·주기·잔여 RMS, 설명 분산, 진폭 차이, 부호 있는 제곱 차이(`periodic_power_difference`), 추정값(`estimated_periodic_rms`), 감소율
- 각 센서의 `off`·`on`·힘 풀기 창에 `axis_ac_rms`(전체 변동)와 `axis_periodic_rms`(해당 센서의 기준 주파수 성분)를 [X, Y, Z] 순서로 저장합니다. 단위는 가속도 g, 각속도 rad/s입니다. 유효한 전체 변동은 주파수 적합이 불가능해도 남습니다. 이전 짝 측정 JSON도 원본을 불러오면 축별 값이 재계산됩니다.
- 측정 중에는 축별 전체 변동 표를 확인하고, 가속도·각속도 그래프 위의 **합성 / X / Y / Z**로 시간에 따른 변화를 볼 수 있습니다. 결과에서 손 동작이나 그래프 시점을 선택하면 해당 단계의 축별 OFF·ON과 가벼운 접촉 기준값을 비교할 수 있습니다. 가속도는 화면에 mg로 표시합니다.
- `paired.release`: 힘을 푼 후 별도 요약; `config.periodic_analysis`: 알고리즘·탐색 간격·판정 정책
- 새 분석은 기존 `baseline` 필드를 사용하지 않으며 paired의 센서별 기준을 사용합니다.
- 과거 보정 v2에만 `background`, `features[].background_corrected`, `summary.phases[].background_corrected_*` 포함
- 사용자 이동·추가 접촉 관찰(미응답 null)

네이티브는 앱 문서 영역의 `damping-sessions/`에 임시 파일을 쓴 뒤 최종 파일로 이동합니다.
내부 파일 생성 완료와 사용자의 외부 파일 저장 완료를 구분합니다. 공유 취소 후에도 기록은 남습니다.
웹은 큰 원본을 보존하기 위해 IndexedDB에 저장한 뒤 다운로드를 제공합니다.

수동 중단·배경 전환·화면 이탈은 `aborted`와 사유를 기록합니다. 진동 취소를 먼저 시도하고 자신의
센서 구독과 타이머만 정리합니다. 마지막 불완전한 2초 창은 일반 특징으로 만들지 않고 원본만 남깁니다.
준비 카운트다운 취소는 세션 파일을 만들지 않습니다. 프로세스 강제 종료 복구는 포함하지 않습니다.

**JSON 불러오기**는 원본을 덮어쓰지 않고 새 ID의 `replay` 기록을 만듭니다. v3/v4/v5/v6는 저장된 설정과 실제
시각으로 재계산합니다. 이전 v1/v2의 35초 파일은 원래 프로토콜·35초 시간축을 유지하고, 2초 분석을
적용한 별도 결과로 저장합니다. `source_session_id`, 원본 스키마·분석 버전을 남기고 없는 각속도는 만들지 않습니다.
이전 분석 v1의 기록은 OFF 배경을 빼지 않은 계산을 유지합니다. 과거 보정 v2의 배경·보정
파생값은 원본에서 재계산하며 당시 설정을 보존합니다. 같은 schema 4.0에서 분석 버전으로 구분합니다.
이전 기준 구간이 새 창 조건을 충족하지 않으면 감소율은 비우며 원본·A를 유지합니다.

제공된 이전 실측 파일을 새 분석으로 읽은 예시는 [별도 재생 JSON](artifacts/shared-record-damping-v3.json)에 있습니다.
이 기록은 실제 안내 경계와 2초 창 정렬상 기준에 포함되는 창이 없어 감소율이 null입니다. 이전 v2 재계산
산출물은 변경하지 않았습니다. 31초 짝 기록은 v5입니다. 과거 72초 v3 파일은 자체 시간표와 분석 버전을 유지합니다.

## 코드와 검증

```text
src/config/dampingProtocol.ts  # 연속 집기 및 이전 측정 시간표
src/types/damping.ts           # 측정 JSON 형식 및 구버전 호환
src/lib/dampingController.ts   # 두 센서 수집·실제 안내·진동·중단
src/lib/dampingSignal.ts       # 순수 RMS·품질·기준·감소율·분위수
src/lib/dampingReplay.ts       # 합성 시험·v3/v4/v5 재생·이전 파일 변환
src/lib/pairedSignal.ts        # 고정 주파수 적합·OFF/ON 짝 비교
src/components/PairedResults.tsx # 센서별 주기 성분·차이·감소율
src/lib/dampingChart.ts        # 공통 frame 선택·누락/문맥별 그래프 분리
src/components/DampingCharts.tsx # 세 그래프·명령 띠·원본 축 그래프
src/hooks/usePinchSession.ts   # Expo 센서·권한·수명주기·저장
src/lib/continuousVibration.ts # iOS Core Haptics / Android Vibration 연결
src/lib/continuousVibrationDriver.ts # 플랫폼별 연속 진동 준비·실행·취소
modules/continuous-vibration/  # iOS Core Haptics 연속 진동·취소
src/screens/PinchDemoScreen.tsx # 준비·진행·결과·탐색 화면
src/lib/sessionFile*.ts        # 네이티브/웹 저장·내보내기
```

이전 `sessionController.ts`, `signal.ts`, 힘 모델 파일은 기존 기록 호환 및 회귀 테스트용으로 남아 있습니다.
현재 실측은 `DampingController`와 `dampingSignal`을 사용합니다.
iOS 프로토콜은 `ios_core_haptics_continuous` 모드로만 완료 처리합니다. Android는 같은 시간표를
`gyro_z_four_levels_24s_android_v1`로 구분해 저장합니다.

기존 연속 진동 모듈(API 5)이 설치된 개발 빌드에서는 Metro 리로드로 이번 시간표와 분석을 적용합니다. 처음 설치할 때는 Xcode의 `ios/Vibration.xcworkspace`에서 iPhone을 선택하고 ⌘R로 빌드합니다.
빌드 스크립트 호환 설정은 로컬 Expo config plugin으로 유지합니다.

```sh
npm run check  # 타입 검사 + 테스트 + ESLint + Prettier
npm run export # iOS·Android·웹 JS 번들 생성
npm run web    # 웹에서 합성 시험·재생 화면 확인
```

현재 검증: 기존 JSON 호환, 정확한 네 OFF/ON 쌍과 마지막 2초 창, 단계별 제곱 차이와 보정 기준 대비 감소율,
작거나 역전된 OFF/ON 차이의 수치 유지, 고정 주파수 유지, 센서별 누락·0 기준·중단,
원본 재계산 일치, iOS 4이벤트 패턴과 Android 각 ON 요청·취소, 진동 OFF 대조 측정입니다.
`npm run test:ios-haptics`는 실제 Core Haptics 패턴을 내보내 이벤트 시각·길이·파라미터를 검사합니다.
합성 시험은 계산 검증용이며 모터의 물리적 응답을 모사하지 않습니다.
실제 iPhone·Android의 체감 출력·센서·권한·네이티브 공유 동작은 기기에서 확인해야 합니다.
