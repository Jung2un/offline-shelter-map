# 지도 데이터 · 2026-12-21

- 대피소 6,946곳 중 서울 25개 구 2,901곳은 12월 21일 서울열린데이터광장 인허가 자료를 반영했습니다. 경기 31개 시군 4,045곳은 경기데이터드림 원본 서버 응답 오류로 11월 2일 수집본을 유지했습니다.
- 서울 마트 1,039곳은 대규모점포·기타식품판매업 자료에서 선별하고 OpenStreetMap으로 보완했습니다. 누락이나 중복이 있을 수 있습니다.
- 전체 7,985곳 중 좌표가 없는 21곳은 지도에 표시하지 않습니다. 사용 중단·휴업·폐업 등 12곳은 기존 즐겨찾기에서 상태를 확인할 수 있도록 manifest의 retired에 별도로 보존합니다. 개인 핀과 즐겨찾기는 배포 데이터에 포함되지 않습니다.
- 시설 개방 여부와 영업 상태는 실시간 정보가 아닙니다. 지하 여부는 명칭을 기준으로 분류했습니다.
- Geofabrik South Korea 2026-12-20 21:21 UTC (한국 12월 21일 06:21) 기반 개요·상세 타일 7,962개, 역 1,316개, 수도권 노선 24개를 수록했습니다. 역과 노선은 실제 운행 상황과 다를 수 있습니다. Natural Earth 육지 경계는 유지했습니다.
- 출처와 이용 조건은 [manifest](../www/data/manifest.json), [OpenStreetMap](https://www.openstreetmap.org/copyright), [Geofabrik](https://download.geofabrik.de/asia/south-korea.html), [Natural Earth](https://www.naturalearthdata.com/)를 참고하세요.

## 이번 스냅샷 재생성

기존 ID를 유지하기 위해 직전 버전(296f11f)의 www/data에서 시작합니다. Python 3.12와 osmium 4.4.0, pyproj가 필요합니다. 서울열린데이터광장 OA-16149, OA-16096, OA-16080의 12월 21일 CSV(CP949)를 raw/에 숫자 파일명으로 저장하고 Geofabrik south-korea-261220.osm.pbf를 raw/kr.pbf로 준비합니다.

```sh
python scripts/osm_tiles.py raw/kr.pbf raw/generated
python scripts/refresh_places.py
python scripts/check_snapshot.py raw/generated
```

raw/generated에서 places, manifest, labels, stations, transit, tile-index JSON 및 tiles 디렉터리만 검토 후 www/data로 교체합니다. 기존 타일과 섞이지 않도록 주의하세요. 다음 갱신 때는 날짜와 원본 해시, 선별 기준, 시설 ID 변동을 검토하고 DEV.md에 따라 새 Release와 두 빌드 설정을 함께 갱신합니다.
