# stick survival

탑다운 졸라맨 무한 생존 (PC 웹). 고정 맵에서 화면 밖으로부터 끝없이 몰려오는 졸라맨을 버텨라. 적끼리도 서로 싸우는 난전. Three.js + Vite + TypeScript.

## 실행
```bash
npm install
npm run dev        # http://127.0.0.1:5188
npm run build      # dist/ 에 배포용 빌드
```

## 조작
| 입력 | 동작 |
|---|---|
| WASD / 방향키 | 이동 |
| 마우스 | 조준 |
| 왼쪽 클릭 (누르고 있기) | 발사 — 쏘는 동안 이동속도 62% |
| Space | 자동 발사 켜기/끄기 |
| 1 / 2 / 3 | 레벨업 스킬 선택 (선택하는 동안 게임 정지) |
| Esc / P | 일시정지 |
| M | 소리 끄기/켜기 |
| F3 | 성능 표시 (FPS, 드로우콜, 파티클 수) |
| F4 | 파티클 3,000개 스트레스 테스트 |

## 구조
```
src/
  data/weapons.ts   무기 12종 수치
  data/skills.ts    스킬 26종 정의
  game/game.ts      적 스폰(화면 밖)·정예, 공격, 투사체, 피해, 픽업, 파티클
  game/bots.ts      적 AI (난전: 가까운 상대·반격 대상, 거리 유지·옆걸음, 예측 사격)
  game/world.ts     장애물, 공간 격자
  game/pools.ts     고정 크기 SoA 풀 (투사체 3000 / 파티클 6000 / 장판 800 / 픽업 900)
  render/view.ts    종류별 InstancedMesh 배치 렌더 (드로우콜 약 21)
  ui/hud.ts         HUD, 미니맵, 킬피드, 레벨업 카드
scripts/qa.mjs      브라우저 자동 QA (npm run build && npm run preview 후 실행)
```

## 성능 설계
- 모양별 InstancedMesh 1개 = 드로우콜 1회. 조명·그림자·후처리 없음, 안티에일리어싱 끔.
- 게임 중 객체 할당 없음(고정 풀 + swap-remove) → GC 끊김 없음.
- 투사체·장판·픽업 ↔ 캐릭터 충돌은 공간 격자(셀 4유닛)로 근처만 검사.
- 파티클은 판정 없는 장식. 풀이 차면 기존 슬롯 재사용.
- 시뮬레이션 60Hz 고정, 렌더 가변. FPS가 2초 이상 48 미만이면 파티클 40%·해상도 1.0배로 자동 하향.
- 한글 폰트는 UI 글자만 남겨 약 210KB (`npm run fonts`로 재생성, UI 문구를 바꾸면 다시 실행).

## 배포
`main`에 push하면 GitHub Actions(`.github/workflows/deploy.yml`)가 빌드해서 GitHub Pages에 올립니다.
저장소 Settings → Pages → Source를 **GitHub Actions**로 두면 됩니다. 주소: https://sylee0604.github.io/stick_survival/
